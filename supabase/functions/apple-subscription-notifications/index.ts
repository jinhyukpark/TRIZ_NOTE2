import { createClient } from 'npm:@supabase/supabase-js@2.116.0';
import { SignJWT, importPKCS8 } from 'npm:jose@6.1.3';
import { verifyAppleJws } from '../_shared/apple-jws.ts';
function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error('NOT_CONFIGURED');
  return value;
}
async function apiToken(): Promise<string> {
  const key = await importPKCS8(required('APPLE_PRIVATE_KEY').replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({ bid: required('APPLE_BUNDLE_ID') })
    .setProtectedHeader({ alg: 'ES256', kid: required('APPLE_KEY_ID'), typ: 'JWT' })
    .setIssuer(required('APPLE_ISSUER_ID')).setAudience('appstoreconnect-v1')
    .setIssuedAt().setExpirationTime('5m').sign(key);
}
function validId(id: unknown): id is string { return typeof id === 'string' && /^\d{1,40}$/.test(id); }
function validUser(id: unknown): id is string { return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id); }

Deno.serve(async request => {
  if (request.method !== 'POST') return Response.json({ error: 'METHOD_NOT_ALLOWED' }, { status: 405 });
  const body = await request.text();
  if (body.length > 100000) return Response.json({ error: 'TOO_LARGE' }, { status: 413 });
  let signedPayload: unknown;
  try { signedPayload = JSON.parse(body).signedPayload; } catch { return Response.json({ error: 'INVALID_REQUEST' }, { status: 400 }); }
  if (typeof signedPayload !== 'string' || signedPayload.length > 90000) return Response.json({ error: 'INVALID_REQUEST' }, { status: 400 });

  try {
    let verified: Record<string, unknown>;
    try { verified = await verifyAppleJws(signedPayload); }
    catch { return Response.json({ error: 'INVALID_SIGNATURE' }, { status: 400 }); }
    const data = verified.data as { bundleId?: string; appAppleId?: number; environment?: string; signedTransactionInfo?: string } | undefined;
    if (data?.bundleId !== required('APPLE_BUNDLE_ID') || (data.environment === 'Production' && data.appAppleId !== 6816484384)
      || !['Production', 'Sandbox'].includes(data.environment ?? '')) return Response.json({ error: 'WRONG_APP' }, { status: 400 });
    // Apple test notifications contain no purchase transaction.
    if (verified.notificationType === 'TEST') return Response.json({ received: true });
    if (!data?.signedTransactionInfo) return Response.json({ error: 'MISSING_TRANSACTION' }, { status: 400 });
    const tx = await verifyAppleJws(data.signedTransactionInfo);
    if (!validId(tx.transactionId) || !validId(tx.originalTransactionId) || !validUser(tx.appAccountToken)
      || tx.productId !== 'triznote_annual' || tx.type !== 'Auto-Renewable Subscription'
      || tx.bundleId !== required('APPLE_BUNDLE_ID') || tx.environment !== data.environment)
      return Response.json({ error: 'UNRECOGNIZED_TRANSACTION' }, { status: 400 });

    const environment = data.environment;
    if (environment !== 'Production' && environment !== 'Sandbox') return Response.json({ error: 'INVALID_ENVIRONMENT' }, { status: 400 });
    const observedAt = new Date().toISOString();
    const host = environment === 'Production' ? 'https://api.storekit.apple.com' : 'https://api.storekit-sandbox.apple.com';
    const response = await fetch(host + '/inApps/v1/subscriptions/' + encodeURIComponent(tx.originalTransactionId), {
      headers: { Authorization: 'Bearer ' + await apiToken() }, signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error('APPLE_STATUS_FAILED');
    const status = await response.json();
    if (status.bundleId !== required('APPLE_BUNDLE_ID') || status.environment !== environment) throw new Error('STATUS_MISMATCH');
    const items = (status.data ?? []).flatMap((group: { lastTransactions?: { originalTransactionId?: string; status: number; signedTransactionInfo: string; signedRenewalInfo?: string }[] }) => group.lastTransactions ?? []);
    const matches = items.filter((item: { originalTransactionId?: string }) => item.originalTransactionId === tx.originalTransactionId);
    if (matches.length !== 1) throw new Error('STATUS_MISMATCH');
    const item = matches[0];
    const latest = await verifyAppleJws(item.signedTransactionInfo);
    if (latest.originalTransactionId !== tx.originalTransactionId || latest.productId !== tx.productId
      || latest.appAccountToken !== tx.appAccountToken || latest.type !== 'Auto-Renewable Subscription'
      || latest.bundleId !== required('APPLE_BUNDLE_ID') || latest.environment !== environment
      || !validId(latest.transactionId) || typeof latest.expiresDate !== 'number') throw new Error('STATUS_MISMATCH');
    let expires = latest.expiresDate;
    if (item.status === 4 && item.signedRenewalInfo) {
      const renewal = await verifyAppleJws(item.signedRenewalInfo);
      if (renewal.environment !== environment) throw new Error('STATUS_MISMATCH');
      if (typeof renewal.gracePeriodExpiresDate === 'number') expires = renewal.gracePeriodExpiresDate;
    }
    const admin = createClient(required('SUPABASE_URL'), required('SUPABASE_SERVICE_ROLE_KEY'));
    const { error } = await admin.rpc('commit_apple_subscription_status', {
      p_user: tx.appAccountToken, p_original: tx.originalTransactionId, p_latest: latest.transactionId,
      p_product: tx.productId, p_expires: new Date(expires).toISOString(),
      p_revoked: !!latest.revocationDate || ![1, 4].includes(item.status),
      p_observed_at: observedAt, p_environment: environment,
    });
    if (error) throw new Error('COMMIT_FAILED');
    return Response.json({ received: true });
  } catch (error) {
    console.error('Apple notification processing failed', error instanceof Error ? error.message : 'UNKNOWN');
    return Response.json({ error: 'PROCESSING_FAILED' }, { status: 500 });
  }
});
