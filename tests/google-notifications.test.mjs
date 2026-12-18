import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../supabase/functions/google-play-notifications/index.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source.replace(/^import .*;\n/gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const owner = '11111111-1111-4111-8111-111111111111';
const endpoint = 'https://example.supabase.co/functions/v1/google-play-notifications';
const packet = event => ({ message: { data: btoa(JSON.stringify(event)) } });

function harness({ authenticated = true, known = true, state = 'SUBSCRIPTION_STATE_ACTIVE',
  account = owner, storeOk = true } = {}) {
  let handler;
  const commits = [];
  const admin = {
    from: () => {
      const chain = { select: () => chain, eq: () => chain,
        maybeSingle: async () => ({ data: known ? { user_id: owner } : null, error: null }) };
      return chain;
    },
    rpc: async (name, args) => { commits.push({ name, args }); return { error: null }; },
  };
  const context = {
    Deno: { env: { get: name => ({ GOOGLE_RTDN_AUDIENCE: endpoint,
      GOOGLE_RTDN_PUSH_SERVICE_ACCOUNT: 'push@example.iam.gserviceaccount.com',
      GOOGLE_PACKAGE_NAME: 'com.triznote.app', SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service' })[name] }, serve: fn => { handler = fn; } },
    createClient: () => admin, createRemoteJWKSet: () => ({}),
    jwtVerify: async () => authenticated
      ? { payload: { email: 'push@example.iam.gserviceaccount.com', email_verified: true } }
      : Promise.reject(Error('bad signature')),
    googlePlayAccessToken: async () => 'store-token',
    fetch: async () => storeOk ? Response.json({ subscriptionState: state,
      externalAccountIdentifiers: { obfuscatedExternalAccountId: account },
      lineItems: [{ productId: 'triznote_annual', expiryTime: '2030-01-01T00:00:00Z' }] })
      : Response.json({}, { status: 500 }),
    Response, Request, URL, AbortSignal, JSON, Date, TextDecoder, TextEncoder,
    Uint8Array, atob, crypto, console,
  };
  vm.runInNewContext(code, context);
  const call = event => handler(new Request(endpoint, { method: 'POST',
    headers: { Authorization: 'Bearer signed-google-oidc' }, body: JSON.stringify(packet(event)) }));
  return { call, commits };
}

test('Google RTDN rejects unsigned push and wrong package before any entitlement update', async () => {
  const event = { packageName: 'com.triznote.app', subscriptionNotification: { purchaseToken: 'valid-token' } };
  const unsigned = harness({ authenticated: false });
  assert.equal((await unsigned.call(event)).status, 401);
  assert.equal(unsigned.commits.length, 0);
  const wrongApp = harness();
  assert.equal((await wrongApp.call({ ...event, packageName: 'com.other.app' })).status, 400);
  assert.equal(wrongApp.commits.length, 0);
});

test('Google RTDN reconciles current store state and revokes an expired purchase', async () => {
  const h = harness({ state: 'SUBSCRIPTION_STATE_EXPIRED' });
  assert.equal((await h.call({ packageName: 'com.triznote.app',
    subscriptionNotification: { purchaseToken: 'valid-token', notificationType: 13 } })).status, 204);
  assert.equal(h.commits.length, 1);
  assert.equal(h.commits[0].name, 'commit_google_subscription_status');
  assert.equal(h.commits[0].args.p_user, owner);
  assert.equal(h.commits[0].args.p_revoked, true);
  assert.match(h.commits[0].args.p_token_hash, /^[0-9a-f]{64}$/);
});

test('Google RTDN does not assign unknown purchases and retries store failures', async () => {
  const event = { packageName: 'com.triznote.app', subscriptionNotification: { purchaseToken: 'valid-token' } };
  const unknown = harness({ known: false });
  assert.equal((await unknown.call(event)).status, 204);
  assert.equal(unknown.commits.length, 0);
  const failed = harness({ storeOk: false });
  assert.equal((await failed.call(event)).status, 500);
  assert.equal(failed.commits.length, 0);
  const mismatch = harness({ account: '22222222-2222-4222-8222-222222222222' });
  assert.equal((await mismatch.call(event)).status, 500);
  assert.equal(mismatch.commits.length, 0);
});

test('Google RTDN acknowledges an unrelated one-time-product void without changing subscriptions', async () => {
  const h = harness();
  assert.equal((await h.call({ packageName: 'com.triznote.app',
    voidedPurchaseNotification: { purchaseToken: 'valid-token', productType: 2 } })).status, 204);
  assert.equal(h.commits.length, 0);
});
