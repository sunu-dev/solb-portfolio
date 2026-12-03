-- Run against a disposable, empty PostgreSQL 16 database (never a shared or production one):
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/signup_waitlist.sql
-- Builds the invite tables with the production columns used by apply_signup_code
-- (docs/sql_invite_system.sql), installs 20260918000100_personal_invite_chain.sql and
-- 20261203000200_signup_waitlist.sql (twice), and checks with synthetic users:
--   1. only a waitlisted account can be admitted, and admission is the normal signup-code path
--      (one-use code, signup use row, invitation recorded, personal invite code issued),
--   2. a second call reports already admitted without a new code,
--   3. a full beta leaves nothing behind (no code, no use row, still waiting),
--   4. an account that joined with another code is only marked admitted,
--   5. browser roles cannot read the table or run the function; account deletion removes the request.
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

create table public.app_config (key text primary key, value text);
create table public.codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  type text not null check (type in ('invite', 'referral', 'discount', 'promo')),
  created_by uuid references auth.users(id),
  created_at timestamptz default now(),
  expires_at timestamptz,
  max_uses int default 1,
  use_count int default 0,
  is_active boolean default true,
  rewards jsonb default '{}',
  description text,
  metadata jsonb default '{}'
);
create table public.code_uses (
  id uuid primary key default gen_random_uuid(),
  code_id uuid references public.codes(id) on delete cascade,
  code text not null,
  used_by uuid references auth.users(id),
  used_at timestamptz default now(),
  context text default 'signup',
  reward_granted boolean default false,
  reward_data jsonb default '{}'
);
create unique index uniq_code_uses_code_user on public.code_uses (code, used_by) where used_by is not null;
create table public.user_credits (id bigserial primary key, user_id uuid references auth.users(id), amount int, source text, source_ref uuid);
create table public.user_portfolios (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stocks jsonb,
  invited_by_code text
);
grant usage on schema public to service_role, authenticated, anon;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

\ir ../migrations/20260918000100_personal_invite_chain.sql
\ir ../migrations/20261203000200_signup_waitlist.sql
\ir ../migrations/20261203000200_signup_waitlist.sql

insert into auth.users(id) values
  ('00000000-0000-4000-8000-0000000000a1'),  -- waits, then admitted
  ('00000000-0000-4000-8000-0000000000b2'),  -- never asked
  ('00000000-0000-4000-8000-0000000000c3'),  -- waits while the beta is full
  ('00000000-0000-4000-8000-0000000000d4'),  -- waits, then joins with a friend's code
  ('00000000-0000-4000-8000-0000000000e5');  -- an existing member (fills seats)
insert into public.app_config(key, value) values ('beta_max_users', '0');
insert into public.signup_waitlist(user_id) values
  ('00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000c3'),
  ('00000000-0000-4000-8000-0000000000d4');

set role service_role;
do $$
declare
  v_result jsonb;
  v_code text;
  v_count integer;
begin
  -- 1. not on the waitlist
  v_result := public.admit_waitlisted_user('00000000-0000-4000-8000-0000000000b2');
  if (v_result->>'admitted')::boolean then raise exception 'admitted an account that never asked: %', v_result; end if;

  -- 1. normal admission
  v_result := public.admit_waitlisted_user('00000000-0000-4000-8000-0000000000a1');
  if not (v_result->>'admitted')::boolean then raise exception 'admission failed: %', v_result; end if;
  v_code := v_result->>'code';
  if v_code !~ '^JOOBI-[0-9A-F]{8}$' then raise exception 'unexpected code shape %', v_code; end if;
  if not exists (select 1 from public.codes where code = v_code and type = 'invite' and max_uses = 1 and use_count = 1
                 and created_by is null and metadata->>'source' = 'waitlist') then
    raise exception 'waitlist code row missing or not consumed';
  end if;
  if not exists (select 1 from public.code_uses where code = v_code and used_by = '00000000-0000-4000-8000-0000000000a1'
                 and context = 'signup' and reward_granted) then
    raise exception 'signup use row missing';
  end if;
  if not exists (select 1 from public.user_portfolios where user_id = '00000000-0000-4000-8000-0000000000a1' and invited_by_code = v_code) then
    raise exception 'invitation not recorded';
  end if;
  if not exists (select 1 from public.codes where created_by = '00000000-0000-4000-8000-0000000000a1' and type = 'invite') then
    raise exception 'personal invite code not issued';
  end if;
  if not exists (select 1 from public.signup_waitlist where user_id = '00000000-0000-4000-8000-0000000000a1'
                 and admitted_at is not null and admitted_code = v_code) then
    raise exception 'waitlist row not marked admitted';
  end if;

  -- 2. second call
  select count(*) into v_count from public.codes;
  v_result := public.admit_waitlisted_user('00000000-0000-4000-8000-0000000000a1');
  if not coalesce((v_result->>'already')::boolean, false) then raise exception 'second call did not report already: %', v_result; end if;
  if (select count(*) from public.codes) <> v_count then raise exception 'second call created a code'; end if;

  -- 3. full beta: seats = existing signup uses (a1 only) → limit 1
  update public.app_config set value = '1' where key = 'beta_max_users';
  select count(*) into v_count from public.codes;
  v_result := public.admit_waitlisted_user('00000000-0000-4000-8000-0000000000c3');
  if (v_result->>'admitted')::boolean then raise exception 'admitted past the beta limit'; end if;
  if v_result->>'error' <> '현재 베타 참여 인원이 모두 찼어요.' then raise exception 'unexpected full-beta message: %', v_result; end if;
  if (select count(*) from public.codes) <> v_count then raise exception 'full beta left a code behind'; end if;
  if exists (select 1 from public.code_uses where used_by = '00000000-0000-4000-8000-0000000000c3') then
    raise exception 'full beta left a use row';
  end if;
  if exists (select 1 from public.signup_waitlist where user_id = '00000000-0000-4000-8000-0000000000c3' and admitted_at is not null) then
    raise exception 'full beta marked the request admitted';
  end if;
  update public.app_config set value = '0' where key = 'beta_max_users';
end $$;
reset role;

-- 4. joined with a friend's code meanwhile
insert into public.codes(code, type, max_uses, is_active) values ('FRIEND-0001', 'invite', 1, true);
set role service_role;
do $$
declare
  v_result jsonb;
  v_count integer;
begin
  v_result := public.apply_signup_code('FRIEND-0001', '00000000-0000-4000-8000-0000000000d4');
  if not (v_result->>'applied')::boolean then raise exception 'fixture signup failed: %', v_result; end if;
  select count(*) into v_count from public.codes;
  v_result := public.admit_waitlisted_user('00000000-0000-4000-8000-0000000000d4');
  if not coalesce((v_result->>'already')::boolean, false) then raise exception 'joined account not reported already: %', v_result; end if;
  if (select count(*) from public.codes) <> v_count then raise exception 'joined account got another code'; end if;
  if not exists (select 1 from public.signup_waitlist where user_id = '00000000-0000-4000-8000-0000000000d4' and admitted_at is not null) then
    raise exception 'joined account not marked admitted';
  end if;
end $$;
reset role;

-- 5. browser roles and deletion
set role authenticated;
do $$ begin
  begin
    perform 1 from public.signup_waitlist limit 1;
    raise exception 'authenticated role can read signup_waitlist';
  exception when insufficient_privilege then null; end;
  begin
    perform public.admit_waitlisted_user('00000000-0000-4000-8000-0000000000c3');
    raise exception 'authenticated role can admit';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

delete from public.code_uses where used_by = '00000000-0000-4000-8000-0000000000c3';
delete from auth.users where id = '00000000-0000-4000-8000-0000000000c3';
do $$ begin
  if exists (select 1 from public.signup_waitlist where user_id = '00000000-0000-4000-8000-0000000000c3') then
    raise exception 'waitlist request survived account deletion';
  end if;
end $$;

select 'signup_waitlist: all checks passed' as result;
