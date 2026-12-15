-- 시장 소식 저장에서 바뀌지 않은 행의 잠금 쓰기를 없앤다 (2026-12-15, Supabase Disk IO 경고 대응).
--
-- 20261207000100은 바뀌지 않은 소식을 ON CONFLICT ... DO UPDATE ... WHERE로 건너뛰게 했다. 하지만 PostgreSQL은
-- WHERE가 거짓이어도 충돌한 행에 행 잠금(xmax)을 기록해 페이지를 더럽힌다. 10분마다 최근 소식 약 90행이 그렇게
-- 다시 기록됐고, 이 표를 읽기만 하는 쿼리도 그 흔적을 정리하느라 쓰기를 일으켰다(pg_stat_statements:
-- publish_market_watch 8,031회에 230,936블록 dirtied, 읽기 쿼리 7,134회에 124,237블록).
--
-- 바꾼 점: 저장 전에 같은 조건으로 '새 소식이거나 실제로 바뀐 소식'만 골라 INSERT에 넘긴다. 바뀌지 않은 행은 아예
-- 충돌 경로에 들어가지 않아 잠기지 않는다. ON CONFLICT의 WHERE는 그대로 둔다(동시 실행 때의 마지막 안전장치).
-- 저장 결과(어떤 행이 언제 바뀌는지)는 이전과 같다.

create or replace function public.publish_market_watch(p_scope text, p_owner uuid, p_events jsonb, p_run jsonb, p_error text default null::text)
returns boolean
language plpgsql
set search_path to 'public'
as $function$
declare owned boolean;
begin
  select true into owned from public.market_watch_runs
  where scope = p_scope and lease_owner = p_owner and lease_until > now() for update;
  if owned is distinct from true then return false; end if;
  if p_error is null then
    insert into public.market_watch_events(id, scope, payload, last_observed_at)
    select incoming.id, p_scope, incoming.event, incoming.observed
    from (
      select event->>'id' as id, event, (event->>'lastObservedAt')::timestamptz as observed
      from jsonb_array_elements(p_events) as event
    ) as incoming
    left join public.market_watch_events as current on current.id = incoming.id
    where current.id is null
      or (
        current.scope = p_scope
        and current.last_observed_at <= incoming.observed
        and (
          (current.payload - 'lastObservedAt' - 'lastNotableAt')
            is distinct from (incoming.event - 'lastObservedAt' - 'lastNotableAt')
          or current.last_observed_at < incoming.observed - interval '1 day'
          or (incoming.event ? 'lastNotableAt' and (
            not (current.payload ? 'lastNotableAt')
            or public.market_watch_time(current.payload->>'lastNotableAt') is null
            or public.market_watch_time(incoming.event->>'lastNotableAt') is null
            or public.market_watch_time(current.payload->>'lastNotableAt')
              < public.market_watch_time(incoming.event->>'lastNotableAt') - interval '1 hour'))
        )
      )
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
$function$;
