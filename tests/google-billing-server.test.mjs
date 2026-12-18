import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../supabase/functions/verify-purchase/index.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source.replace(/^import .*;\n/gm, ''), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
const owner = '11111111-1111-4111-8111-111111111111';
const expiry = new Date(Date.now() + 86400000).toISOString();

function harness({ state = 'SUBSCRIPTION_STATE_ACTIVE', accountId = owner, apiStatus = 200 } = {}) {
  let handler;
  const commits = [];
  const admin = {
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: table => {
      const chain = {
        select: () => chain, eq: () => chain,
        upsert: async () => ({ error: null }),
        single: async () => ({ data: table === 'store_products' ? { kind: 'subscription' } : { active: true, expires_at: expiry }, error: null }),
      };
      return chain;
    },
    rpc: async (name, args) => { commits.push({ name, args }); return { error: null }; },
  };
  const requests = [];
  const context = {
    Deno: { env: { get: name => ({ BILLING_ENABLED: 'true', GOOGLE_PACKAGE_NAME: 'com.triznote.app', SUPABASE_URL: 'https://example.com', SUPABASE_SERVICE_ROLE_KEY: 'service' })[name] }, serve: fn => { handler = fn; } },
    createClient: () => admin,
    googlePlayAccessToken: async () => 'federated-access-token',
    encryptPurchaseToken: async () => ({ ciphertext: 'encrypted-test-value', iv: 'random-test-iv' }),
    fetch: async (url, options) => {
      requests.push({ url, auth: options.headers.Authorization });
      return Response.json({
        subscriptionState: state,
        externalAccountIdentifiers: { obfuscatedExternalAccountId: accountId },
        lineItems: [{ productId: 'triznote_annual', expiryTime: expiry }],
      }, { status: apiStatus });
    },
    Response, Request, URL, URLSearchParams, AbortSignal, crypto, TextEncoder, Date,
  };
  vm.runInNewContext(code, context);
  return {
    commits, requests,
    call: () => handler(new Request('https://example.com/verify', {
      method: 'POST', headers: { Authorization: 'Bearer test' },
      body: JSON.stringify({ store: 'google', productId: 'triznote_annual', purchaseToken: 'valid-looking-test-token' }),
    })),
  };
}

test('Google purchase uses a short-lived federated token and commits only a token hash', async () => {
  const h = harness();
  const response = await h.call();
  assert.equal(response.status, 200);
  assert.equal(h.requests[0].auth, 'Bearer federated-access-token');
  assert.match(h.requests[0].url, /^https:\/\/androidpublisher\.googleapis\.com\/androidpublisher\/v3\/applications\/com\.triznote\.app\/purchases\/subscriptionsv2\/tokens\//);
  assert.equal(h.commits[0].name, 'commit_google_subscription_status');
  assert.match(h.commits[0].args.p_token_hash, /^[0-9a-f]{64}$/);
  assert.equal(h.commits[0].args.p_revoked, false);
});

test('Google cancellation retains prepaid access, while expiry revokes it', async () => {
  const canceled = harness({ state: 'SUBSCRIPTION_STATE_CANCELED' });
  assert.equal((await canceled.call()).status, 200);
  assert.equal(canceled.commits[0].args.p_revoked, false);
  const expired = harness({ state: 'SUBSCRIPTION_STATE_EXPIRED' });
  assert.equal((await expired.call()).status, 200);
  assert.equal(expired.commits[0].args.p_revoked, true);
});

test('mismatched Google account or failed Play API never grants access', async () => {
  const mismatch = harness({ accountId: '22222222-2222-4222-8222-222222222222' });
  assert.equal((await mismatch.call()).status, 400);
  assert.equal(mismatch.commits.length, 0);
  const invalid = harness({ apiStatus: 400 });
  assert.equal((await invalid.call()).status, 400);
  assert.equal(invalid.commits.length, 0);
});
