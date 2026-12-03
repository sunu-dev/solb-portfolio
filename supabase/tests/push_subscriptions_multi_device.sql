-- Run against a disposable, empty PostgreSQL 16 database (never a shared or production one):
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/push_subscriptions_multi_device.sql
-- Builds push_subscriptions exactly as production had it on 2026-12-03 (id PK, UNIQUE(user_id),
-- FK auth.users on delete cascade, service_role-only grants), seeds synthetic rows, applies
-- 20261203000100_push_subscriptions_multi_device.sql twice, and checks:
--   1. unusable rows are removed and duplicate endpoints keep only the newest row,
--   2. one account can hold several devices, one device (endpoint) belongs to one row,
--   3. ON CONFLICT (endpoint) moves a device to the account that registered it last,
--   4. endpoint must match the subscription JSON and an owner is required,
--   5. browser roles still cannot touch the table, and account deletion removes every device.
\set ON_ERROR_STOP on

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
-- Supabase's service_role bypasses RLS; the server routes rely on that.
alter role service_role bypassrls;

create schema if not exists auth;
create table auth.users (id uuid primary key);
insert into auth.users(id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-00000000000c');

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete cascade,
  subscription jsonb not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index idx_push_subs_created_at on public.push_subscriptions (created_at);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon, authenticated;
grant usage on schema public to service_role, authenticated;
grant select, insert, update, delete on table public.push_subscriptions to service_role;

insert into public.push_subscriptions(user_id, subscription, updated_at) values
  ('00000000-0000-4000-8000-00000000000a', '{"endpoint":"https://push.example/e1","keys":{"p256dh":"x","auth":"y"}}', now() - interval '3 days'),
  ('00000000-0000-4000-8000-00000000000b', '{"endpoint":"https://push.example/shared","keys":{}}', now() - interval '2 days'),
  ('00000000-0000-4000-8000-00000000000c', '{"endpoint":"https://push.example/shared","keys":{}}', now() - interval '1 day'),
  (null, '{"endpoint":"https://push.example/orphan","keys":{}}', now());
-- A row without an endpoint cannot be delivered. UNIQUE(user_id) forces a fresh synthetic owner.
insert into auth.users(id) values ('00000000-0000-4000-8000-00000000000d');
insert into public.push_subscriptions(user_id, subscription) values ('00000000-0000-4000-8000-00000000000d', '{"keys":{}}');

\ir ../migrations/20261203000100_push_subscriptions_multi_device.sql
\ir ../migrations/20261203000100_push_subscriptions_multi_device.sql

do $$
declare
  v_count integer;
  v_owner uuid;
begin
  -- 1. cleanup
  select count(*) into v_count from public.push_subscriptions;
  if v_count <> 2 then raise exception 'expected 2 rows after cleanup, got %', v_count; end if;
  select user_id into v_owner from public.push_subscriptions where endpoint = 'https://push.example/shared';
  if v_owner <> '00000000-0000-4000-8000-00000000000c' then raise exception 'duplicate endpoint kept the older row'; end if;
  if exists (select 1 from public.push_subscriptions where endpoint like '%orphan%' or user_id = '00000000-0000-4000-8000-00000000000d') then
    raise exception 'unusable rows survived';
  end if;
  if exists (select 1 from pg_constraint where conname = 'push_subscriptions_user_id_key') then
    raise exception 'UNIQUE(user_id) still present';
  end if;

  -- 2. several devices per account, one row per device
  insert into public.push_subscriptions(user_id, endpoint, subscription)
    values ('00000000-0000-4000-8000-00000000000a', 'https://push.example/e2', '{"endpoint":"https://push.example/e2","keys":{}}');
  select count(*) into v_count from public.push_subscriptions where user_id = '00000000-0000-4000-8000-00000000000a';
  if v_count <> 2 then raise exception 'second device for one account was not stored'; end if;
  begin
    insert into public.push_subscriptions(user_id, endpoint, subscription)
      values ('00000000-0000-4000-8000-00000000000b', 'https://push.example/e1', '{"endpoint":"https://push.example/e1","keys":{}}');
    raise exception 'duplicate endpoint accepted';
  exception when unique_violation then null; end;

  -- 3. the same browser registered by another account moves to that account
  insert into public.push_subscriptions(user_id, endpoint, subscription, updated_at)
    values ('00000000-0000-4000-8000-00000000000b', 'https://push.example/e1', '{"endpoint":"https://push.example/e1","keys":{"auth":"new"}}', now())
    on conflict (endpoint) do update set user_id = excluded.user_id, subscription = excluded.subscription, updated_at = excluded.updated_at;
  select user_id into v_owner from public.push_subscriptions where endpoint = 'https://push.example/e1';
  if v_owner <> '00000000-0000-4000-8000-00000000000b' then raise exception 'endpoint upsert did not move the device'; end if;

  -- 4. integrity
  begin
    insert into public.push_subscriptions(user_id, endpoint, subscription)
      values ('00000000-0000-4000-8000-00000000000a', 'https://push.example/e9', '{"endpoint":"https://push.example/other","keys":{}}');
    raise exception 'endpoint mismatch accepted';
  exception when check_violation then null; end;
  begin
    insert into public.push_subscriptions(user_id, endpoint, subscription)
      values (null, 'https://push.example/e8', '{"endpoint":"https://push.example/e8","keys":{}}');
    raise exception 'ownerless device accepted';
  exception when not_null_violation then null; end;
end $$;

-- 5. browser roles stay locked out
set role authenticated;
do $$ begin
  perform 1 from public.push_subscriptions limit 1;
  raise exception 'authenticated role can read push_subscriptions';
exception when insufficient_privilege then null; end $$;
reset role;

delete from auth.users where id = '00000000-0000-4000-8000-00000000000a';
do $$ begin
  if exists (select 1 from public.push_subscriptions where user_id = '00000000-0000-4000-8000-00000000000a') then
    raise exception 'devices survived account deletion';
  end if;
end $$;

select 'push_subscriptions_multi_device: all checks passed' as result;
