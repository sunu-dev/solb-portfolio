-- Run against a disposable, empty PostgreSQL 16 database (never a shared or production one):
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/market_watch_skip_unchanged.sql
-- Installs 20261015000100_market_watch.sql, then 20261207000100_market_watch_skip_unchanged.sql
-- (twice), and checks that publish_market_watch:
--   1. inserts new events,
--   2. does not rewrite a row when only lastObservedAt moved (row version unchanged),
--   3. does not rewrite for a lastNotableAt move under an hour, but does for a larger one,
--   4. rewrites when anything else in the payload changed,
--   5. refreshes a row whose stored observation is more than a day old (30-day retention holds),
--   6. never lets an older observation overwrite a newer one,
--   7. still refuses a caller without the lease, and stays closed to browser roles.
\set ON_ERROR_STOP on

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

\ir ../migrations/20261015000100_market_watch.sql
\ir ../migrations/20261207000100_market_watch_skip_unchanged.sql
\ir ../migrations/20261207000100_market_watch_skip_unchanged.sql

create function pg_temp.publish(p_events jsonb) returns boolean language plpgsql as $$
declare owner uuid := '00000000-0000-4000-8000-000000000001';
begin
  if not public.claim_market_watch('market', owner) then raise exception 'claim failed'; end if;
  return public.publish_market_watch('market', owner, p_events, '{"scope":"market"}'::jsonb);
end $$;

create function pg_temp.event(p_summary text, p_observed timestamptz, p_notable timestamptz default null) returns jsonb
language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('id', 'kospi-move', 'title', '코스피', 'summary', p_summary,
    'updatedAt', '2026-12-07T00:00:00.000Z', 'lastObservedAt', to_char(p_observed at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'lastNotableAt', to_char(p_notable at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
$$;

create temp table t0 as select date_trunc('second', now()) - interval '3 hours' as base;
create function pg_temp.at(p_minutes int) returns timestamptz language sql as $$ select base + make_interval(mins => p_minutes) from t0 $$;
create function pg_temp.version() returns text language sql as $$ select xmin::text from public.market_watch_events where id = 'kospi-move' $$;
create temp table seen(step text, version text);

-- 1. insert
select pg_temp.publish(jsonb_build_array(pg_temp.event('1% 올랐어요', pg_temp.at(0), pg_temp.at(0))));
do $$ begin
  if (select count(*) from public.market_watch_events) <> 1 then raise exception '1: event was not inserted'; end if;
end $$;
insert into seen select 'inserted', pg_temp.version();

-- 2. only lastObservedAt moved: no rewrite
select pg_temp.publish(jsonb_build_array(pg_temp.event('1% 올랐어요', pg_temp.at(10), pg_temp.at(0))));
do $$ begin
  if pg_temp.version() <> (select version from seen where step = 'inserted') then raise exception '2: unchanged event was rewritten'; end if;
  if (select last_observed_at from public.market_watch_events) <> pg_temp.at(0) then raise exception '2: observation time moved without a rewrite'; end if;
end $$;

-- 3a. lastNotableAt moved 50 minutes: no rewrite
select pg_temp.publish(jsonb_build_array(pg_temp.event('1% 올랐어요', pg_temp.at(50), pg_temp.at(50))));
do $$ begin
  if pg_temp.version() <> (select version from seen where step = 'inserted') then raise exception '3a: small lastNotableAt move rewrote the row'; end if;
end $$;
-- 3b. lastNotableAt moved 70 minutes past the stored one: rewrite
select pg_temp.publish(jsonb_build_array(pg_temp.event('1% 올랐어요', pg_temp.at(70), pg_temp.at(70))));
do $$ begin
  if pg_temp.version() = (select version from seen where step = 'inserted') then raise exception '3b: lastNotableAt an hour later was not saved'; end if;
  if (select payload->>'lastNotableAt' from public.market_watch_events) <> to_char(pg_temp.at(70) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    then raise exception '3b: saved lastNotableAt is wrong'; end if;
  if (select last_observed_at from public.market_watch_events) <> pg_temp.at(70) then raise exception '3b: observation time not saved'; end if;
end $$;
insert into seen select 'notable', pg_temp.version();

-- 4. content changed: rewrite
select pg_temp.publish(jsonb_build_array(pg_temp.event('2% 올랐어요', pg_temp.at(80), pg_temp.at(70))));
do $$ begin
  if pg_temp.version() = (select version from seen where step = 'notable') then raise exception '4: changed summary was not saved'; end if;
  if (select payload->>'summary' from public.market_watch_events) <> '2% 올랐어요' then raise exception '4: wrong summary saved'; end if;
end $$;

-- 6. an older observation with different content never overwrites a newer one
select pg_temp.publish(jsonb_build_array(pg_temp.event('예전 내용', pg_temp.at(75), pg_temp.at(70))));
do $$ begin
  if (select payload->>'summary' from public.market_watch_events) <> '2% 올랐어요' then raise exception '6: older observation overwrote newer'; end if;
end $$;

-- 5. stored observation older than a day is refreshed even when nothing else changed
update public.market_watch_events set last_observed_at = now() - interval '30 hours',
  payload = jsonb_set(payload, '{lastObservedAt}', to_jsonb(to_char((now() - interval '30 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
insert into seen select 'aged', pg_temp.version();
select pg_temp.publish(jsonb_build_array(pg_temp.event('2% 올랐어요', pg_temp.at(90), pg_temp.at(70))));
do $$ begin
  if pg_temp.version() = (select version from seen where step = 'aged') then raise exception '5: day-old observation was not refreshed'; end if;
  if (select last_observed_at from public.market_watch_events) <> pg_temp.at(90) then raise exception '5: refreshed observation time is wrong'; end if;
end $$;

-- malformed lastNotableAt in storage is treated as a change, not an error
update public.market_watch_events set payload = jsonb_set(payload, '{lastNotableAt}', '"not-a-time"');
insert into seen select 'malformed', pg_temp.version();
select pg_temp.publish(jsonb_build_array(pg_temp.event('2% 올랐어요', pg_temp.at(100), pg_temp.at(70))));
do $$ begin
  if pg_temp.version() = (select version from seen where step = 'malformed') then raise exception 'malformed stored time was kept'; end if;
end $$;

-- 7. lease and roles
do $$ begin
  perform public.claim_market_watch('market', '00000000-0000-4000-8000-000000000002');
  if public.publish_market_watch('market', '00000000-0000-4000-8000-000000000003', '[]'::jsonb, null) then
    raise exception '7: publish without the lease succeeded';
  end if;
  if has_function_privilege('anon', 'public.publish_market_watch(text, uuid, jsonb, jsonb, text)', 'execute')
    or has_function_privilege('authenticated', 'public.publish_market_watch(text, uuid, jsonb, jsonb, text)', 'execute')
    or has_function_privilege('anon', 'public.market_watch_time(text)', 'execute')
    or not has_function_privilege('service_role', 'public.publish_market_watch(text, uuid, jsonb, jsonb, text)', 'execute')
  then raise exception '7: function privileges are wrong'; end if;
end $$;

select 'market_watch_skip_unchanged: all checks passed' as result;
