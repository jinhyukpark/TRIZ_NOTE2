type TokenResponse = { access_token?: string; expires_in?: number; error?: string };

const required = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error('GOOGLE_BILLING_NOT_CONFIGURED');
  return value;
};

let cached: { token: string; until: number } | undefined;
let pending: Promise<string> | undefined;

async function exchangeToken(): Promise<string> {
  const supabaseUrl = required('SUPABASE_URL');
  const login = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: required('SUPABASE_ANON_KEY') },
    body: JSON.stringify({
      email: required('GOOGLE_WIF_WORKER_EMAIL'),
      password: required('GOOGLE_WIF_WORKER_PASSWORD'),
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!login.ok) throw new Error('GOOGLE_WORKER_LOGIN_FAILED');
  const identity = await login.json();
  if (typeof identity.access_token !== 'string') throw new Error('GOOGLE_WORKER_LOGIN_FAILED');

  const federation = await fetch('https://sts.googleapis.com/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      audience: required('GOOGLE_WIF_AUDIENCE'),
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      subject_token: identity.access_token,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!federation.ok) throw new Error('GOOGLE_FEDERATION_FAILED');
  const federated: TokenResponse = await federation.json();
  if (typeof federated.access_token !== 'string') throw new Error('GOOGLE_FEDERATION_FAILED');

  const serviceAccount = required('GOOGLE_PLAY_SERVICE_ACCOUNT');
  const impersonation = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccount)}:generateAccessToken`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${federated.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope: ['https://www.googleapis.com/auth/androidpublisher'], lifetime: '900s' }),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!impersonation.ok) throw new Error('GOOGLE_IMPERSONATION_FAILED');
  const access = await impersonation.json();
  if (typeof access.accessToken !== 'string' || !Number.isFinite(Date.parse(access.expireTime)))
    throw new Error('GOOGLE_IMPERSONATION_FAILED');
  cached = { token: access.accessToken, until: Date.parse(access.expireTime) - 60_000 };
  return access.accessToken;
}

export async function googlePlayAccessToken(): Promise<string> {
  if (cached && Date.now() < cached.until) return cached.token;
  pending ??= exchangeToken().finally(() => { pending = undefined; });
  return await pending;
}
