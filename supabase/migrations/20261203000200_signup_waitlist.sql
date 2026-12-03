-- 초대 코드가 없는 사람의 가입 대기 신청과 관리자 '입장 허용' (2026-12-03).
--
-- 배경: 초대제 베타에서 코드가 없는 사람은 카카오 인증 뒤 초대 코드 화면에서 멈췄고 코드를 받을 방법도 없었다.
-- 사용자 결정(12/3): 초대 코드는 유지하며 운영하다가 나중에 없앤다. 그동안 코드가 없는 사람은 대기 신청을 남기고,
-- 관리자가 '입장 허용'을 누르면 1회용 초대 코드를 만들어 그 계정에 바로 적용한다.
-- 정원(beta_max_users)·중복 가입 규칙은 apply_signup_code를 그대로 쓴다.
--
-- 담는 것은 계정 ID와 시각뿐이다. 연락처는 받지 않는다(카카오 로그인은 이메일을 받지 않는다).
-- 입장 알림은 그 계정이 켠 푸시 기기로만 보낸다(push_subscriptions).
-- 탈퇴하면 auth.users 삭제와 함께 지워진다(on delete cascade).
-- 브라우저 역할은 읽거나 쓸 수 없다. /api/me/waitlist, /api/admin/waitlist가 서버(service_role)에서만 다룬다.
-- 반복 적용해도 같은 상태가 된다.

begin;

create table if not exists public.signup_waitlist (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  admitted_at timestamptz,
  admitted_code text,
  notified_at timestamptz,
  notify_result text check (notify_result in ('sent', 'no_device', 'failed', 'paused'))
);

create index if not exists signup_waitlist_waiting_idx
  on public.signup_waitlist (requested_at) where admitted_at is null;

comment on table public.signup_waitlist is
  '초대 코드가 없는 계정의 가입 대기 신청. 계정 ID와 시각만 담는다. 서버 전용.';

alter table public.signup_waitlist enable row level security;
revoke all on table public.signup_waitlist from public, anon, authenticated;
grant select, insert, update, delete on table public.signup_waitlist to service_role;

-- 대기 신청한 계정 하나를 입장시킨다. 코드 생성과 적용, 대기 기록 갱신은 한 번에 되거나 하나도 되지 않는다.
-- 반환: {admitted: true, code} / {admitted: true, already: true} / {admitted: false, error}
create or replace function public.admit_waitlisted_user(p_user_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_row public.signup_waitlist%rowtype;
  v_code text;
  v_result jsonb;
  v_attempt integer;
  v_detail text;
begin
  if p_user_id is null then raise exception 'user required'; end if;

  select * into v_row from public.signup_waitlist where user_id = p_user_id for update;
  if not found then
    return jsonb_build_object('admitted', false, 'error', '대기 신청을 찾지 못했어요.');
  end if;
  if v_row.admitted_at is not null then
    return jsonb_build_object('admitted', true, 'already', true);
  end if;

  -- 그사이 다른 초대 코드로 가입한 계정이면 기록만 맞춘다.
  if exists (select 1 from public.code_uses where used_by = p_user_id and context = 'signup') then
    update public.signup_waitlist set admitted_at = now() where user_id = p_user_id;
    return jsonb_build_object('admitted', true, 'already', true);
  end if;

  begin
    for v_attempt in 1..10 loop
      v_code := 'JOOBI-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
      begin
        insert into public.codes(code, type, max_uses, is_active, rewards, description, metadata)
        values (v_code, 'invite', 1, true, '{}'::jsonb, '가입 대기 입장 허용',
                jsonb_build_object('source', 'waitlist'));
        exit;
      exception when unique_violation then
        v_code := null;
      end;
    end loop;
    if v_code is null then
      raise exception using message = 'waitlist_code_failed', detail = '초대 코드를 만들지 못했어요.';
    end if;

    v_result := public.apply_signup_code(v_code, p_user_id);
    if coalesce(v_result->>'applied', 'false') <> 'true' then
      raise exception using message = 'waitlist_not_applied',
        detail = coalesce(nullif(v_result->>'error', ''), '입장을 허용하지 못했어요.');
    end if;

    update public.signup_waitlist
       set admitted_at = now(), admitted_code = v_code
     where user_id = p_user_id;
    return jsonb_build_object('admitted', true, 'code', v_code);
  exception when raise_exception then
    -- 이 블록에서 만든 코드·사용 기록·초대 기록은 모두 되돌려졌다.
    get stacked diagnostics v_detail = pg_exception_detail;
    return jsonb_build_object('admitted', false, 'error', coalesce(nullif(v_detail, ''), '입장을 허용하지 못했어요.'));
  end;
end;
$$;

comment on function public.admit_waitlisted_user(uuid) is
  '가입 대기 계정에 1회용 초대 코드를 만들어 apply_signup_code로 적용한다. 정원·중복 규칙 동일. service_role 전용.';

revoke all on function public.admit_waitlisted_user(uuid) from public, anon, authenticated;
grant execute on function public.admit_waitlisted_user(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
