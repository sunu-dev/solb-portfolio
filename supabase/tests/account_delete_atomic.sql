-- Run against a disposable, empty PostgreSQL 16 database (never a shared or production one):
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/account_delete_atomic.sql
-- It builds a minimal fixture that mirrors the production foreign-key actions found on 2026-12-02
-- (cascade, NO ACTION, set null, a text user key, a table without any FK), installs
-- 20261202000200_account_delete_atomic.sql, and checks:
--   1. a failure in any table leaves every row (and the auth user) in place,
--   2. success removes the user's rows everywhere, keeps shared rows with the link cleared,
--      and leaves other users untouched,
--   3. a second call reports false, 4. browser roles cannot call it.
\set ON_ERROR_STOP on

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create schema if not exists auth;
create table auth.users (id uuid primary key);

create table public.user_portfolios (id bigserial primary key, user_id uuid not null references auth.users(id) on delete cascade, stocks jsonb);
create table public.joobi_conversation_history (id bigserial primary key, user_id uuid not null references auth.users(id) on delete cascade, body text);
create table public.api_logs (id bigserial primary key, user_id uuid references auth.users(id));          -- NO ACTION
create table public.user_credits (id bigserial primary key, user_id uuid references auth.users(id));      -- NO ACTION
create table public.codes (id bigserial primary key, code text, created_by uuid references auth.users(id)); -- shared, NO ACTION
create table public.code_uses (id bigserial primary key, used_by uuid references auth.users(id), code_id bigint);
create table public.config_audit_log (id bigserial primary key, changed_by uuid references auth.users(id), note text);
create table public.ai_usage (id bigserial primary key, user_id uuid references auth.users(id) on delete set null);
create table public.ai_chok_cache (id bigserial primary key, user_key text not null);                       -- text key, no FK
create table public.alert_log (id bigserial primary key, user_id uuid);                                      -- no FK
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade);

\i supabase/migrations/20261202000200_account_delete_atomic.sql

insert into auth.users(id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2');
insert into public.profiles(id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2');
insert into public.user_portfolios(user_id, stocks) values
  ('00000000-0000-4000-8000-0000000000a1', '{}'), ('00000000-0000-4000-8000-0000000000b2', '{}');
insert into public.joobi_conversation_history(user_id, body) values ('00000000-0000-4000-8000-0000000000a1', 'q');
insert into public.api_logs(user_id) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2');
insert into public.user_credits(user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.codes(code, created_by) values ('INVITE-A1', '00000000-0000-4000-8000-0000000000a1');
insert into public.code_uses(used_by, code_id) values ('00000000-0000-4000-8000-0000000000a1', 1), ('00000000-0000-4000-8000-0000000000b2', 1);
insert into public.config_audit_log(changed_by, note) values ('00000000-0000-4000-8000-0000000000a1', 'mode');
insert into public.ai_usage(user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.ai_chok_cache(user_key) values ('00000000-0000-4000-8000-0000000000a1'), ('00000000-0000-4000-8000-0000000000b2');
insert into public.alert_log(user_id) values ('00000000-0000-4000-8000-0000000000a1');

-- 1. Inject a failure late in the run (alert_log is visited after user_portfolios and consents).
create function pg_temp.fail_delete() returns trigger language plpgsql as $$
begin raise exception 'injected delete failure'; end $$;
create trigger fail_alert_log before delete on public.alert_log for each row execute function pg_temp.fail_delete();

do $$ begin
  begin
    perform public.delete_account('00000000-0000-4000-8000-0000000000a1');
    raise exception 'TEST FAILED: delete_account succeeded despite the injected failure';
  exception when others then
    if sqlerrm like 'TEST FAILED%' then raise; end if;
  end;
  if (select count(*) from auth.users where id = '00000000-0000-4000-8000-0000000000a1') <> 1
    or (select count(*) from public.user_portfolios where user_id = '00000000-0000-4000-8000-0000000000a1') <> 1
    or (select count(*) from public.joobi_conversation_history) <> 1
    or (select count(*) from public.code_uses where used_by = '00000000-0000-4000-8000-0000000000a1') <> 1
    or (select created_by from public.codes where code = 'INVITE-A1') is distinct from '00000000-0000-4000-8000-0000000000a1'::uuid
  then raise exception 'TEST FAILED: a failed delete left partial changes'; end if;
end $$;
drop trigger fail_alert_log on public.alert_log;

-- 4. Browser roles cannot run it (checked before the real delete so the user still exists).
do $$ begin
  set local role authenticated;
  begin
    perform public.delete_account('00000000-0000-4000-8000-0000000000b2');
    raise exception 'TEST FAILED: authenticated could call delete_account';
  exception when insufficient_privilege then null; end;
  reset role;
  set local role anon;
  begin
    perform public.delete_account('00000000-0000-4000-8000-0000000000b2');
    raise exception 'TEST FAILED: anon could call delete_account';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;

-- 2. Success as service_role.
set role service_role;
do $$ begin
  if public.delete_account('00000000-0000-4000-8000-0000000000a1') is not true then
    raise exception 'TEST FAILED: delete_account did not report the auth user as deleted';
  end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from auth.users where id = '00000000-0000-4000-8000-0000000000a1') <> 0
    or (select count(*) from public.profiles where id = '00000000-0000-4000-8000-0000000000a1') <> 0
    or (select count(*) from public.user_portfolios where user_id = '00000000-0000-4000-8000-0000000000a1') <> 0
    or (select count(*) from public.joobi_conversation_history) <> 0
    or (select count(*) from public.api_logs where user_id = '00000000-0000-4000-8000-0000000000a1') <> 0
    or (select count(*) from public.user_credits) <> 0
    or (select count(*) from public.code_uses where used_by = '00000000-0000-4000-8000-0000000000a1') <> 0
    or (select count(*) from public.ai_usage) <> 0
    or (select count(*) from public.ai_chok_cache where user_key = '00000000-0000-4000-8000-0000000000a1') <> 0
    or (select count(*) from public.alert_log) <> 0
  then raise exception 'TEST FAILED: user rows remain after a successful delete'; end if;
  if (select count(*) from public.codes where code = 'INVITE-A1' and created_by is null) <> 1
    or (select count(*) from public.config_audit_log where changed_by is null) <> 1
  then raise exception 'TEST FAILED: shared rows were removed or still point at the deleted user'; end if;
  if (select count(*) from auth.users) <> 1
    or (select count(*) from public.user_portfolios) <> 1
    or (select count(*) from public.api_logs) <> 1
    or (select count(*) from public.code_uses) <> 1
    or (select count(*) from public.ai_chok_cache) <> 1
  then raise exception 'TEST FAILED: another user''s rows changed'; end if;
end $$;

-- 3. Repeating the call is harmless and reports that no auth user was deleted.
set role service_role;
do $$ begin
  if public.delete_account('00000000-0000-4000-8000-0000000000a1') is not false then
    raise exception 'TEST FAILED: second delete did not report false';
  end if;
end $$;
reset role;

select 'account_delete_atomic: all checks passed' as result;
