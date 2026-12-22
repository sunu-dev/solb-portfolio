-- 투자 기록 암호화 2단계 보완(2026-12-22): 20261214000200은 v2 저장 함수만 막았다. 더 옛 v1 저장 함수도
-- 로그인 사용자가 실행할 수 있어 평문 저장 길로 남아 있었다(정책을 지우면 RLS로 막히지만, 함수 권한도 같이 닫는다).
-- 앱은 이 함수를 쓰지 않는다(저장은 /api/portfolio → save_user_portfolio_sealed, service role).
revoke execute on function public.save_user_portfolio_if_current(jsonb, jsonb, jsonb, timestamptz) from authenticated;
revoke execute on function public.save_user_portfolio_if_current(jsonb, jsonb, jsonb, timestamptz) from anon;
revoke execute on function public.save_user_portfolio_if_current(jsonb, jsonb, jsonb, timestamptz) from public;
-- v2도 PUBLIC·anon 경로로 실행 권한이 이어지지 않게 닫는다(20261214000200은 authenticated에서만 회수).
revoke execute on function public.save_user_portfolio_if_current_v2(uuid, jsonb, jsonb, jsonb, timestamptz) from anon;
revoke execute on function public.save_user_portfolio_if_current_v2(uuid, jsonb, jsonb, jsonb, timestamptz) from public;
