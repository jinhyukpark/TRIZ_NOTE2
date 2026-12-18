const encoder = new TextEncoder();
async function keyBytes(): Promise<Uint8Array> {
  const encoded = Deno.env.get('BILLING_TOKEN_ENCRYPTION_KEY');
  if (encoded) {
    const bytes = Uint8Array.from(atob(encoded), x => x.charCodeAt(0));
    if (bytes.length !== 32) throw Error('BILLING_TOKEN_KEY_INVALID');
    return bytes;
  }
  // Supabase always supplies this server-only high-entropy key to Edge Functions.
  // Domain separation avoids using its raw bytes as an AES key. Rotation requires
  // users to restore purchases; it never falls back to stale entitlements.
  const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceRole) throw Error('BILLING_TOKEN_KEY_MISSING');
  return new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode('triz-note/billing-token/v1/'+serviceRole)));
}
function base64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}
async function key(): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await keyBytes(), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptPurchaseToken(token: string): Promise<{ciphertext:string;iv:string}> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, await key(), encoder.encode(token)));
  return {ciphertext:base64(ciphertext),iv:base64(iv)};
}
export async function decryptPurchaseToken(row:{ciphertext:string;iv:string}): Promise<string> {
  const iv = Uint8Array.from(atob(row.iv), x => x.charCodeAt(0));
  const bytes = Uint8Array.from(atob(row.ciphertext), x => x.charCodeAt(0));
  if (iv.length !== 12) throw Error('INVALID_TOKEN_IV');
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv}, await key(), bytes));
}
