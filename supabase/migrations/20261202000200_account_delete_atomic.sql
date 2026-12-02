-- 계정 탈퇴를 한 번에 끝나거나 아무것도 바뀌지 않는 하나의 작업으로 만든다.
--
-- 배경 (2026-11-27 점검 P0, 2026-12-01 재감사 #1):
--   /api/account/delete가 표 22개를 각각 지운 뒤 Auth 계정을 지웠다. 표 하나만 실패해도 응답은 500인데
--   나머지 21개는 이미 지워져 포트폴리오·동의·초대 기록이 사라지고 로그인 계정은 남았다. 다시 로그인하면
--   초대 화면에 막혀 앱에서 탈퇴를 다시 시도할 수 없었다. Auth 삭제로만 지워지는 표(대화 기록·사전 등)도
--   Auth 삭제가 실패하면 그대로 남았다.
--
-- 방식: 서버(service_role)만 부를 수 있는 함수 하나가 같은 트랜잭션에서
--   ① 사용자 행 삭제 ② 함께 쓰는 행(발급 코드·설정·감사 기록)의 작성자 연결 해제 ③ auth.users 삭제
--   를 모두 한다. 중간에 하나라도 실패하면 전부 되돌아가 탈퇴 전 상태 그대로 남고, 사용자는 다시 시도할 수 있다.
--   auth.users 삭제는 FK cascade로 세션·인증 수단과 cascade 표도 같이 지운다.
--   운영에는 auth.users를 NO ACTION으로 참조하는 표(api_logs·code_uses·user_credits 등)가 있어
--   그 행을 먼저 지우거나 연결을 끊어야 auth.users 삭제가 성공한다.
--   환경마다 없는 표·열(예: transactions, notification_preferences 적용 전)은 건너뛴다.
--
-- 반복 적용해도 같은 상태가 된다.

begin;

create or replace function public.delete_account(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  v_type pg_catalog.regtype;
  v_deleted integer;
begin
  if p_user_id is null then
    raise exception 'user id is required' using errcode = '22004';
  end if;

  -- 사용자 본인의 행. (표, 사용자 열)
  for t in
    select * from (values
      ('user_portfolios', 'user_id'), ('ai_usage', 'user_id'), ('ai_chok_cache', 'user_key'),
      ('email_subscriptions', 'user_id'), ('push_subscriptions', 'user_id'), ('user_consents', 'user_id'),
      ('ai_chok_recommendations', 'user_id'), ('alert_log', 'user_id'), ('notification_log', 'user_id'),
      ('sent_alerts', 'user_id'), ('ai_feedback', 'user_id'), ('bug_reports', 'user_id'),
      ('api_calls', 'user_id'), ('api_calls', 'user_key'), ('api_logs', 'user_id'),
      ('usage_samples', 'user_id'), ('tour_events', 'user_id'), ('ai_cost_ledger', 'user_id'),
      ('pro_demand_events', 'user_id'), ('user_credits', 'user_id'), ('code_uses', 'used_by'),
      ('joobi_conversation_history', 'user_id'), ('personal_dictionary', 'user_id'),
      ('transactions', 'user_id'), ('digest_deliveries', 'user_id'),
      ('assistant_quality_feedback', 'user_id'), ('assistant_quality_cases', 'user_id'),
      ('subscriptions', 'user_id'), ('portfolio_import_history', 'user_id'),
      ('notification_preferences', 'user_id'), ('profiles', 'id')
    ) as x(tbl, col)
  loop
    v_type := null;
    select a.atttypid::pg_catalog.regtype into v_type
      from pg_catalog.pg_attribute a
      where a.attrelid = pg_catalog.to_regclass('public.' || t.tbl)
        and a.attname = t.col and a.attnum > 0 and not a.attisdropped;
    continue when v_type is null;
    if v_type = 'uuid'::pg_catalog.regtype then
      execute pg_catalog.format('delete from public.%I where %I = $1', t.tbl, t.col) using p_user_id;
    else
      execute pg_catalog.format('delete from public.%I where %I = $1', t.tbl, t.col) using p_user_id::text;
    end if;
  end loop;

  -- 다른 사용자도 쓰는 행은 남기고 탈퇴한 사람과의 연결만 끊는다.
  for t in
    select * from (values
      ('codes', 'created_by'), ('app_config', 'updated_by'),
      ('config_audit_log', 'changed_by'), ('stock_listings', 'reviewed_by')
    ) as x(tbl, col)
  loop
    v_type := null;
    select a.atttypid::pg_catalog.regtype into v_type
      from pg_catalog.pg_attribute a
      where a.attrelid = pg_catalog.to_regclass('public.' || t.tbl)
        and a.attname = t.col and a.attnum > 0 and not a.attisdropped;
    continue when v_type is null;
    if v_type = 'uuid'::pg_catalog.regtype then
      execute pg_catalog.format('update public.%I set %I = null where %I = $1', t.tbl, t.col, t.col) using p_user_id;
    else
      execute pg_catalog.format('update public.%I set %I = null where %I = $1', t.tbl, t.col, t.col) using p_user_id::text;
    end if;
  end loop;

  delete from auth.users where id = p_user_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

comment on function public.delete_account(uuid) is
  '계정 탈퇴: 사용자 행 삭제·공유 행 연결 해제·auth.users 삭제를 한 트랜잭션으로 한다. 실패하면 아무것도 바뀌지 않는다. service_role 전용.';

revoke all on function public.delete_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_account(uuid) to service_role;

commit;
