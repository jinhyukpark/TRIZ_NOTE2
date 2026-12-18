alter table public.billing_purchase_tokens
  add constraint billing_purchase_tokens_hash_format
  check (token_hash ~ '^[0-9a-f]{64}$');
create index billing_purchase_tokens_user_id_idx
  on public.billing_purchase_tokens(user_id);
