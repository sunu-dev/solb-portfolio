-- 투자 기록 서버 쪽 암호화 1단계 (2026-12-14, 사용자 결정: A안).
-- 더하기만 한다. 기존 칸·함수·권한은 그대로라 이 단계만 적용해도 지금 화면은 영향이 없다.
--
-- sealed_data: 서버가 PORTFOLIO_DATA_KEY로 만든 AES-256-GCM 암호문(src/lib/portfolioSeal.ts, 'pd1.' 형식).
--   보유 종목 전체(수량·평단가·목표·메모·증권사), 변경 이력, 일별 합계를 담는다.
-- stocks: 이 함수로 저장하면 종목 코드·이름·통화만 남는다(가격 알림·종목 소식용).
-- daily_snapshots·portfolio_history: 이 함수로 저장하면 비운다(내용은 sealed_data 안에 있다).
--
-- 2단계(별도 파일, 기존 행 암호화 확인 뒤): 브라우저의 직접 쓰기(insert/update 정책, v2 함수 실행)를 막는다.

alter table public.user_portfolios add column if not exists sealed_data text;

comment on column public.user_portfolios.sealed_data is
  '서버 쪽 암호문(AES-256-GCM, 열쇠는 DB 밖). 수량·평단가·메모·이력·일별 합계. src/lib/portfolioSeal.ts';

create or replace function public.save_user_portfolio_sealed(
  p_user_id uuid,
  p_stocks jsonb,
  p_sealed_data text,
  p_expected_updated_at timestamptz
)
returns table(save_status text, saved_updated_at timestamptz)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_saved_at timestamptz;
begin
  if p_user_id is null then
    raise exception 'user required' using errcode = '22023';
  end if;
  if p_sealed_data is null or p_sealed_data not like 'pd1.%' then
    raise exception 'sealed payload required' using errcode = '22023';
  end if;

  if p_expected_updated_at is null then
    insert into public.user_portfolios (user_id, stocks, sealed_data, daily_snapshots, portfolio_history, updated_at)
    values (p_user_id, coalesce(p_stocks, '{}'::jsonb), p_sealed_data, '[]'::jsonb, '[]'::jsonb, clock_timestamp())
    on conflict (user_id) do nothing
    returning updated_at into v_saved_at;
  else
    update public.user_portfolios
    set
      stocks = coalesce(p_stocks, '{}'::jsonb),
      sealed_data = p_sealed_data,
      daily_snapshots = '[]'::jsonb,
      portfolio_history = '[]'::jsonb,
      updated_at = clock_timestamp()
    where user_id = p_user_id
      and updated_at = p_expected_updated_at
    returning updated_at into v_saved_at;
  end if;

  if v_saved_at is null then
    return query
      select 'conflict'::text, up.updated_at
      from public.user_portfolios up
      where up.user_id = p_user_id;
    return;
  end if;

  return query select 'ok'::text, v_saved_at;
end;
$$;

-- 서버(/api/portfolio, service role)만 부른다. 브라우저·익명은 부를 수 없다.
revoke all on function public.save_user_portfolio_sealed(uuid, jsonb, text, timestamptz) from public, anon, authenticated;
grant execute on function public.save_user_portfolio_sealed(uuid, jsonb, text, timestamptz) to service_role;

comment on function public.save_user_portfolio_sealed(uuid, jsonb, text, timestamptz) is
  '서버 전용 투자 기록 저장: 종목 목록(코드·이름·통화) + 암호문, updated_at 비교로 덮어쓰기 방지. 2026-12-14';
