import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.1.3';
import { googlePlayAccessToken } from '../_shared/google-play-auth.ts';

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const reply = (status: number, error?: string) => error ? Response.json({ error }, { status }) : new Response(null, { status });
const required = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error('NOT_CONFIGURED');
  return value;
};
const uuid = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const tokenHash = async (token: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
};

Deno.serve(async request => {
  if (request.method !== 'POST') return reply(405, 'METHOD_NOT_ALLOWED');
  const bearer = request.headers.get('Authorization') ?? '';
  if (!bearer.startsWith('Bearer ')) return reply(401, 'UNAUTHORIZED');
  try {
    const { payload } = await jwtVerify(bearer.slice(7), googleKeys, {
      issuer: ['accounts.google.com', 'https://accounts.google.com'],
      audience: required('GOOGLE_RTDN_AUDIENCE'),
    });
    if (payload.email !== required('GOOGLE_RTDN_PUSH_SERVICE_ACCOUNT') || payload.email_verified !== true)
      return reply(401, 'UNAUTHORIZED');
  } catch {
    return reply(401, 'UNAUTHORIZED');
  }

  const raw = await request.text();
  if (raw.length > 100_000) return reply(413, 'TOO_LARGE');
  let message: { data?: unknown };
  try {
    const envelope = JSON.parse(raw);
    message = envelope.message;
    if (!message || typeof message.data !== 'string' || message.data.length > 90_000)
      return reply(400, 'INVALID_MESSAGE');
  } catch { return reply(400, 'INVALID_MESSAGE'); }

  let event: {
    packageName?: string;
    testNotification?: unknown;
    subscriptionNotification?: { purchaseToken?: unknown };
    voidedPurchaseNotification?: { purchaseToken?: unknown; productType?: number };
  };
  try {
    event = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(message.data as string), char => char.charCodeAt(0))));
  } catch { return reply(400, 'INVALID_MESSAGE'); }
  if (event.packageName !== required('GOOGLE_PACKAGE_NAME')) return reply(400, 'WRONG_APP');
  if (event.testNotification) return reply(204);
  if (event.voidedPurchaseNotification && event.voidedPurchaseNotification.productType !== 1)
    return reply(204);
  const purchaseToken = event.subscriptionNotification?.purchaseToken
    ?? event.voidedPurchaseNotification?.purchaseToken;
  // This app has only a subscription; unrelated product notifications are acknowledged.
  if (purchaseToken === undefined) return reply(204);
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 8 || purchaseToken.length > 8192)
    return reply(400, 'INVALID_TOKEN');

  try {
    // RTDN is a change hint, not a source of entitlement truth. Always read
    // the current state from Google, including for duplicates or late events.
    const observedAt = new Date().toISOString();
    const hash = await tokenHash(purchaseToken);
    const admin = createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'));
    const { data: existing, error: lookupError } = await admin.from('purchase_records')
      .select('user_id').eq('store', 'google').eq('transaction_id', hash).maybeSingle();
    if (lookupError) throw new Error('LOOKUP_FAILED');
    // A purchase not yet verified by the signed-in client cannot be assigned
    // to an account by a notification alone.
    if (!existing?.user_id || !uuid(existing.user_id)) return reply(204);

    const response = await fetch(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(required('GOOGLE_PACKAGE_NAME'))}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
      { headers: { Authorization: `Bearer ${await googlePlayAccessToken()}` }, signal: AbortSignal.timeout(15000) },
    );
    if (!response.ok) throw new Error('STORE_STATUS_FAILED');
    const state = await response.json();
    const productId = 'triznote_annual';
    const item = state.lineItems?.find((line: { productId?: string }) => line.productId === productId);
    if (!item || !Number.isFinite(Date.parse(item.expiryTime))
      || state.externalAccountIdentifiers?.obfuscatedExternalAccountId !== existing.user_id)
      throw new Error('STATUS_MISMATCH');
    const revoked = !['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
      'SUBSCRIPTION_STATE_CANCELED'].includes(state.subscriptionState);
    const { error } = await admin.rpc('commit_google_subscription_status', {
      p_user: existing.user_id, p_token_hash: hash, p_product: productId,
      p_expires: new Date(item.expiryTime).toISOString(), p_revoked: revoked,
      p_observed_at: observedAt,
    });
    if (error) throw new Error('COMMIT_FAILED');
    return reply(204);
  } catch (error) {
    console.error('Google notification processing failed', error instanceof Error ? error.message : 'UNKNOWN');
    return reply(500, 'PROCESSING_FAILED');
  }
});
