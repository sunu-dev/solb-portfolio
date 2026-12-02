-- 초대 기록 쓰기 보호 확인 — migration 20261202000100_invite_code_write_guard.sql 적용 전·후에 실행한다.
--
-- 1~7은 읽기 전용 카탈로그·건수 조회다. 데이터·권한·설정을 바꾸지 않고 개인 식별자를 출력하지 않는다.
-- 8은 선택 항목이다. 존재하지 않는 합성 계정으로 쓰기를 시도한 뒤 반드시 실패하고 rollback한다(저장되는 행 없음).
--
-- 기대 결과
--   적용 전: 3 trigger 0행, 2 authenticated invite_col_insert/update = true, 8 ERROR 23503(외래키) = RLS는 통과했다는 뜻.
--   적용 후: 3 user_portfolios_invitation_guard 1행(tgenabled = O),
--            4 guard 함수 anon/authenticated_exec = false, apply_signup_code service_exec = true,
--            8 ERROR 42501 "invited_by_code is managed by the server".
--   2의 열 권한은 트리거 방식이라 적용 후에도 true로 남는다(값 변경은 트리거가 거절).
--   5에서 service_role의 rolbypassrls가 false여도 트리거는 이름으로 service_role을 허용한다.
--   6의 unknown_code·no_signup_use가 0보다 크면 서버 가입 함수 없이 기록된 값 후보다. 정리는 운영자 판단.

-- 1. user_portfolios RLS 정책
select 'policy' as check_name, policyname, cmd, roles::text as roles, qual, with_check
from pg_catalog.pg_policies
where schemaname = 'public' and tablename = 'user_portfolios'
order by policyname;

-- 2. 브라우저 역할의 표·열 권한
select 'privilege' as check_name, r.role_name,
  has_table_privilege(r.role_name, 'public.user_portfolios', 'INSERT') as table_insert,
  has_table_privilege(r.role_name, 'public.user_portfolios', 'UPDATE') as table_update,
  has_column_privilege(r.role_name, 'public.user_portfolios', 'invited_by_code', 'INSERT') as invite_col_insert,
  has_column_privilege(r.role_name, 'public.user_portfolios', 'invited_by_code', 'UPDATE') as invite_col_update
from (values ('anon'), ('authenticated')) as r(role_name);

-- 3. user_portfolios 사용자 트리거
select 'trigger' as check_name, t.tgname, t.tgenabled, pg_catalog.pg_get_triggerdef(t.oid) as definition
from pg_catalog.pg_trigger t
where t.tgrelid = 'public.user_portfolios'::regclass and not t.tgisinternal
order by t.tgname;

-- 4. 초대 관련 함수의 보안 방식과 실행 권한
select 'function' as check_name, p.oid::regprocedure::text as function_name, p.prosecdef as security_definer,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec
from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('apply_signup_code', 'ensure_personal_invite_code', 'guard_user_portfolio_invitation')
order by function_name;

-- 5. 트리거가 신뢰하는 역할 속성
select 'role' as check_name, rolname, rolsuper, rolbypassrls
from pg_catalog.pg_roles
where rolname in ('anon', 'authenticated', 'service_role', 'postgres', 'supabase_admin')
order by rolname;

-- 6. 기존 초대 기록 점검(건수만)
select 'invite_rows' as check_name,
  count(*) filter (where p.invited_by_code is not null) as invited_rows,
  count(*) filter (where p.invited_by_code is not null and btrim(p.invited_by_code) = '') as blank_codes,
  count(*) filter (where p.invited_by_code is not null and not exists (
    select 1 from public.codes c where c.code = p.invited_by_code)) as unknown_code,
  count(*) filter (where p.invited_by_code is not null and not exists (
    select 1 from public.code_uses u
    where u.used_by = p.user_id and u.code = p.invited_by_code and u.context = 'signup')) as no_signup_use
from public.user_portfolios p;

-- 7. 현재 서비스 모드
select 'config' as check_name, key, value
from public.app_config
where key in ('service_mode', 'invite_required', 'beta_max_users')
order by key;

-- 8. (선택) 행동 확인 — 존재하지 않는 합성 계정으로 시도하고 rollback한다. 이 블록만 따로 실행한다.
-- begin;
-- set local role authenticated;
-- select set_config('request.jwt.claim.sub', '7f0c2a9e-5b1d-4c3e-9a8f-00000000c0de', true);
-- insert into public.user_portfolios(user_id, stocks, invited_by_code)
--   values ('7f0c2a9e-5b1d-4c3e-9a8f-00000000c0de', '{}'::jsonb, 'PROBE-ONLY');
-- rollback;
