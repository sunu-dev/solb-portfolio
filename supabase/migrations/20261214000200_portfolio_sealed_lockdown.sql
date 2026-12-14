-- 투자 기록 서버 쪽 암호화 2단계 (2026-12-14, A안). 적용 조건:
--   1) 20261214000100 적용, 2) /api/portfolio 코드 운영 배포, 3) 모든 행에 sealed_data가 채워짐(cleanup-pii 실행 확인).
-- 브라우저가 user_portfolios에 평문을 직접 쓰는 길을 닫는다. 읽기·본인 행 삭제(전체 초기화)는 그대로 둔다.
-- 저장은 서버(/api/portfolio → save_user_portfolio_sealed, service role)만 한다.

revoke execute on function public.save_user_portfolio_if_current_v2(uuid, jsonb, jsonb, jsonb, timestamptz) from authenticated;
drop policy if exists "Users can insert own portfolio" on public.user_portfolios;
drop policy if exists "Users can update own portfolio" on public.user_portfolios;

-- 암호문으로 옮겨진 행에 평문 이력·일별 합계가 남아 있지 않게 한 번 더 비운다(저장 함수가 이미 비우지만 확인용).
update public.user_portfolios
set daily_snapshots = '[]'::jsonb, portfolio_history = '[]'::jsonb
where sealed_data is not null
  and (daily_snapshots <> '[]'::jsonb or portfolio_history <> '[]'::jsonb);
