-- 알림 종류 ON/OFF와 무음 시간대를 계정에 저장한다.
--
-- 배경 (2026-12-01 재감사 #3): 설정 화면의 알림 끄기가 그 기기의 localStorage에만 저장돼,
-- 서버 크론(check-alerts·monthly-d3-reminder)은 끈 알림도 그대로 푸시했다.
-- 이제 크론이 이 표를 읽어 꺼진 종류와 무음 시간대를 발송 전에 거른다. 행이 없으면 기본값(모두 켬)이다.
--
-- 본인 행만 읽고 쓴다. 삭제는 계정 삭제(auth.users cascade)로만 한다. 반복 적용해도 같은 상태가 된다.
begin;
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  categories jsonb not null default '{}'::jsonb,
  quiet_hours boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint notification_preferences_categories_shape check (
    jsonb_typeof(categories) = 'object' and octet_length(categories::text) <= 1000
  )
);
alter table public.notification_preferences enable row level security;
revoke all on public.notification_preferences from public, anon, authenticated;
grant select, insert, update on public.notification_preferences to authenticated;

drop policy if exists notification_preferences_select_own on public.notification_preferences;
create policy notification_preferences_select_own on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists notification_preferences_insert_own on public.notification_preferences;
create policy notification_preferences_insert_own on public.notification_preferences for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists notification_preferences_update_own on public.notification_preferences;
create policy notification_preferences_update_own on public.notification_preferences for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
commit;
