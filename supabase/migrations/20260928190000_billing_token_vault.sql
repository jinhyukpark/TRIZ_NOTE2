-- Purchase tokens are bearer credentials. Only the service role may access
-- their AES-GCM ciphertext; never put them in client-readable purchase_records.
create table public.billing_purchase_tokens (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  ciphertext text not null,
  iv text not null,
  created_at timestamptz not null default now()
);
alter table public.billing_purchase_tokens enable row level security;
revoke all on public.billing_purchase_tokens from public, anon, authenticated;
grant all on public.billing_purchase_tokens to service_role;
