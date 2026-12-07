-- Disk IO (2026-12-07): every market-watch run (10 min market, 2 h industries) rewrote every
-- observed event even when only its observation time had moved. Production had about 30 rows of
-- 2 KB toasted JSON rewritten per run: 203k updates on 953 rows over 44 days, the largest WAL
-- source in the project. A row is now rewritten only when something a reader uses has changed.
--
-- Kept the same:
--   * ownership and lease checks, the run record, the 30-day retention delete;
--   * an older observation never overwrites a newer one.
-- Changed:
--   * payload.lastObservedAt alone does not rewrite a row. It only feeds the 30-day retention
--     (last_observed_at column) and is not shown, so the row is refreshed once it is a day old.
--   * payload.lastNotableAt drives the two-day "still being watched" window. Moving it forward by
--     less than an hour does not rewrite the row; a larger move does.
--   * any other payload change (title, summary, numbers, status, history, ...) rewrites the row.

create or replace function public.market_watch_time(p_value text)
returns timestamptz language plpgsql immutable set search_path = '' as $$
begin
  return p_value::timestamptz;
exception when others then
  return null;
end;
$$;
revoke all on function public.market_watch_time(text) from public, anon, authenticated;
grant execute on function public.market_watch_time(text) to service_role;

create or replace function public.publish_market_watch(p_scope text, p_owner uuid, p_events jsonb, p_run jsonb, p_error text default null)
returns boolean language plpgsql security invoker set search_path = public as $$
declare owned boolean;
begin
  select true into owned from public.market_watch_runs
  where scope = p_scope and lease_owner = p_owner and lease_until > now() for update;
  if owned is distinct from true then return false; end if;
  if p_error is null then
    insert into public.market_watch_events(id, scope, payload, last_observed_at)
    select event->>'id', p_scope, event, (event->>'lastObservedAt')::timestamptz
    from jsonb_array_elements(p_events) as event
    on conflict (id) do update set payload = excluded.payload, last_observed_at = excluded.last_observed_at
    where market_watch_events.scope = excluded.scope
      and market_watch_events.last_observed_at <= excluded.last_observed_at
      and (
        (market_watch_events.payload - 'lastObservedAt' - 'lastNotableAt')
          is distinct from (excluded.payload - 'lastObservedAt' - 'lastNotableAt')
        or market_watch_events.last_observed_at < excluded.last_observed_at - interval '1 day'
        or (excluded.payload ? 'lastNotableAt' and (
          not (market_watch_events.payload ? 'lastNotableAt')
          or public.market_watch_time(market_watch_events.payload->>'lastNotableAt') is null
          or public.market_watch_time(excluded.payload->>'lastNotableAt') is null
          or public.market_watch_time(market_watch_events.payload->>'lastNotableAt')
            < public.market_watch_time(excluded.payload->>'lastNotableAt') - interval '1 hour'))
      );
    delete from public.market_watch_events where last_observed_at < now() - interval '30 days';
  end if;
  update public.market_watch_runs set last_run = case when p_error is null then p_run else last_run end,
    last_error = p_error, lease_owner = null, lease_until = null where scope = p_scope;
  return true;
end;
$$;
revoke all on function public.publish_market_watch(text, uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.publish_market_watch(text, uuid, jsonb, jsonb, text) to service_role;
