-- Keep one authoritative row per Apple subscription lineage. For Apple rows,
-- transaction_id is originalTransactionId; latest_store_transaction_id tracks
-- the current renewal. Google rows retain their existing identity scheme.
alter table public.purchase_records
  add column latest_store_transaction_id text,
  add column store_environment text check (store_environment in ('Production', 'Sandbox')),
  add column observed_at timestamptz not null default now();

create function public.commit_apple_subscription_status(
  p_user uuid,
  p_original text,
  p_latest text,
  p_product text,
  p_expires timestamptz,
  p_revoked boolean,
  p_observed_at timestamptz,
  p_environment text
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare entitlement_key text; current_owner uuid; changed integer;
begin
  if p_original !~ '^[0-9]{1,40}$' or p_latest !~ '^[0-9]{1,40}$'
     or p_expires is null or p_observed_at is null
     or p_environment not in ('Production', 'Sandbox') then
    raise exception 'Invalid Apple subscription state';
  end if;

  select entitlement into strict entitlement_key
    from public.store_products
   where store = 'apple' and product_id = p_product and kind = 'subscription';

  perform pg_advisory_xact_lock(hashtextextended('apple:' || p_original, 0));
  select user_id into current_owner
    from public.purchase_records
   where store = 'apple' and transaction_id = p_original;
  if current_owner is not null and current_owner <> p_user then
    raise exception 'Subscription belongs to another account';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || entitlement_key, 0));
  insert into public.purchase_records
    (store, transaction_id, user_id, product_id, expires_at, revoked,
     latest_store_transaction_id, store_environment, observed_at, verified_at)
  values
    ('apple', p_original, p_user, p_product, p_expires, p_revoked,
     p_latest, p_environment, p_observed_at, now())
  on conflict (store, transaction_id) do update
    set product_id = excluded.product_id,
        expires_at = excluded.expires_at,
        revoked = excluded.revoked,
        latest_store_transaction_id = excluded.latest_store_transaction_id,
        store_environment = excluded.store_environment,
        observed_at = excluded.observed_at,
        verified_at = now()
  where public.purchase_records.observed_at < excluded.observed_at;
  get diagnostics changed = row_count;
  if changed = 0 then return false; end if;

  insert into public.entitlements(user_id, entitlement, active, expires_at, verified_at)
  select p_user, entitlement_key,
    coalesce(bool_or(not r.revoked and (r.expires_at is null or r.expires_at > now())), false),
    case when coalesce(bool_or(not r.revoked and r.expires_at is null), false)
         then null else max(r.expires_at) filter (where not r.revoked) end,
    now()
  from public.purchase_records r
  join public.store_products p using (store, product_id)
  where r.user_id = p_user and p.entitlement = entitlement_key
  on conflict (user_id, entitlement) do update
    set active = excluded.active,
        expires_at = excluded.expires_at,
        verified_at = now();
  return true;
end;
$$;

revoke all on function public.commit_apple_subscription_status(uuid,text,text,text,timestamptz,boolean,timestamptz,text)
  from public, anon, authenticated;
grant execute on function public.commit_apple_subscription_status(uuid,text,text,text,timestamptz,boolean,timestamptz,text)
  to service_role;
