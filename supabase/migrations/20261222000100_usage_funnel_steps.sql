-- 이용 기록에 단계(소개 화면·질문·가입 창)를 더한다(2026-12-22). 허용 목록만 넓히며 새 개인정보는 없다.
-- 예전 앱은 그대로 동작한다. 코드보다 먼저 적용한다(먼저 배포돼도 /api/usage가 새 값만 빼고 저장한다).
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
alter table public.usage_samples drop constraint if exists usage_samples_feature_check;
alter table public.usage_samples add constraint usage_samples_feature_check
 check (feature in ('portfolio','analysis','chart','news','fundamentals','assistant','learning','company','insights','other','about','signup')) not valid;
alter table public.usage_samples validate constraint usage_samples_feature_check;
alter table public.usage_samples drop constraint if exists usage_samples_event_check;
alter table public.usage_samples add constraint usage_samples_event_check
 check (event in ('view','explore_step','related_company','brief_read','fresh_news_open','learning_open','learning_read','learning_continue',
   'about_pick','about_brief','about_ask','about_start','about_signup','about_app',
   'ask_open','ask_sent','guest_limit','signup_open','kakao_click')) not valid;
alter table public.usage_samples validate constraint usage_samples_event_check;
commit;
notify pgrst, 'reload schema';
