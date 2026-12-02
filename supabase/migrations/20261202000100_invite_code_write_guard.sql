-- 초대 기록(user_portfolios.invited_by_code)은 서버의 가입 코드 적용 함수만 기록한다.
--
-- 배경 (2026-12-01 재감사 N1):
--   본인 행 정책(운영 'Users can insert/update own portfolio', 로컬 정의 user_portfolios_own_records)은
--   `auth.uid() = user_id`만 확인하므로 본인 행이면 모든 열을 쓸 수 있다. 초대받지 않은 사용자가 브라우저에서
--   `upsert({ user_id, invited_by_code: 'SELF-MADE' })`만 보내면 초대제 베타를 통과했다.
--   열 권한 revoke는 supabase/proposals/portfolio_vault_v1.sql에만 있고 적용된 적이 없다.
--
-- 방식: BEFORE INSERT/UPDATE 트리거.
--   - 열 권한(revoke + 열 단위 grant)은 운영 테이블의 실제 열 목록·기존 grant에 따라 결과가 달라지고,
--     PostgREST upsert가 기존 값을 그대로 보내는 경우까지 거절한다. 트리거는 "값이 바뀌는가"만 본다.
--   - 브라우저 역할(anon·authenticated)은 초대 기록을 새로 쓰거나 바꾸거나 지울 수 없다.
--     같은 값을 다시 보내는 upsert와 초대 기록을 건드리지 않는 포트폴리오 저장은 그대로 통과한다.
--   - apply_signup_code(security invoker)는 service_role로만 실행되므로 통과한다.
--     운영자(postgres·supabase_admin)와 테이블 소유자도 통과한다.
--   - 판정 실패는 조용히 값을 되돌리지 않고 42501로 거절한다(거짓 성공 금지).
--
-- 반복 적용해도 같은 상태가 된다.

begin;

-- 운영에는 docs/sql_invite_system.sql §5로 이미 있다. 새 환경에서도 같은 열을 갖게 한다.
alter table public.user_portfolios add column if not exists invited_by_code text;

create or replace function public.guard_user_portfolio_invitation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_existing text;
begin
  -- 신뢰 역할: service_role(서버 가입 함수), 슈퍼유저·RLS 우회 역할(운영자), 테이블 소유자.
  -- security invoker라 current_user는 실제 문장을 실행한 역할이다.
  if current_user = 'service_role'
    or current_user = (select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid)
    or exists (
      select 1 from pg_catalog.pg_roles r
      where r.rolname = current_user and (r.rolsuper or r.rolbypassrls)
    ) then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.invited_by_code is distinct from old.invited_by_code then
      raise exception 'invited_by_code is managed by the server'
        using errcode = '42501', hint = 'Use /api/codes/validate (apply_signup_code).';
    end if;
    return new;
  end if;

  -- INSERT: 새 행은 초대 기록 없이 만든다.
  -- 예외는 upsert가 본인 행의 현재 값을 그대로 다시 보내는 경우뿐이다(충돌 시 UPDATE 검사가 한 번 더 확인한다).
  if new.invited_by_code is not null then
    select p.invited_by_code into v_existing
      from public.user_portfolios p
      where p.user_id = new.user_id;
    if v_existing is distinct from new.invited_by_code then
      raise exception 'invited_by_code is managed by the server'
        using errcode = '42501', hint = 'Use /api/codes/validate (apply_signup_code).';
    end if;
  end if;
  return new;
end;
$$;

comment on function public.guard_user_portfolio_invitation() is
  '브라우저 역할이 user_portfolios.invited_by_code를 쓰거나 바꾸지 못하게 막는다. 기록은 apply_signup_code(service_role)만 한다.';

-- 트리거 함수는 직접 호출 대상이 아니다. 트리거 실행에는 EXECUTE 권한이 필요 없다.
revoke all on function public.guard_user_portfolio_invitation() from public, anon, authenticated;

drop trigger if exists user_portfolios_invitation_guard on public.user_portfolios;
create trigger user_portfolios_invitation_guard
  before insert or update on public.user_portfolios
  for each row execute function public.guard_user_portfolio_invitation();

commit;
