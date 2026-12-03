-- 푸시 알림을 계정당 여러 기기로 받는다 (2026-12-03).
--
-- 배경: push_subscriptions에 UNIQUE(user_id)가 있고 /api/push/subscribe가 user_id로 덮어썼다.
-- 휴대폰에서 켠 뒤 컴퓨터에서 켜면 휴대폰 구독이 지워져 마지막에 켠 기기 하나만 알림을 받았다.
-- 화면은 두 기기 모두 '켜짐'으로 보였다(브라우저 쪽 구독은 남아 있으므로).
--
-- 바꾸는 것
--   - endpoint 열(브라우저 푸시 주소)을 기기 하나의 식별자로 쓰고 UNIQUE로 만든다.
--     같은 브라우저가 다시 켜면 그 행을 갱신하고, 다른 계정이 같은 브라우저에서 켜면 그 계정으로 옮긴다(앱 라우트).
--   - UNIQUE(user_id)를 없애 한 계정이 여러 기기를 가질 수 있게 한다.
--   - endpoint는 subscription->>'endpoint'와 항상 같다(CHECK). 주인 없는 구독은 둘 수 없다(user_id NOT NULL).
--
-- 적용 순서: 이 migration을 적용한 뒤 바로 앱을 배포한다.
--   적용~배포 사이에는 예전 앱의 구독 저장(onConflict user_id)이 실패한다. 2026-12-03 운영 구독은 0행이었다.
--   예전 앱의 발송·읽기는 그대로 동작한다(열이 하나 늘 뿐 기존 열은 그대로).
-- 권한은 그대로다(20260908000300: 브라우저 역할 차단, service_role만). 반복 적용해도 같은 상태가 된다.

begin;

alter table public.push_subscriptions add column if not exists endpoint text;

update public.push_subscriptions
   set endpoint = subscription->>'endpoint'
 where endpoint is distinct from subscription->>'endpoint';

-- 보낼 곳이 없는 행(주소·주인 없음)은 지운다. 2026-12-03 운영 0행이라 실제로 지워지는 행은 없었다.
delete from public.push_subscriptions
 where user_id is null or endpoint is null or btrim(endpoint) = '';

-- 같은 주소가 여러 행이면 가장 최근에 갱신된 것만 남긴다(UNIQUE를 만들기 전 정리).
delete from public.push_subscriptions older
 using public.push_subscriptions newer
 where older.endpoint = newer.endpoint
   and older.id <> newer.id
   and (coalesce(older.updated_at, older.created_at, 'epoch'::timestamptz), older.id)
     < (coalesce(newer.updated_at, newer.created_at, 'epoch'::timestamptz), newer.id);

alter table public.push_subscriptions alter column endpoint set not null;
alter table public.push_subscriptions alter column user_id set not null;
alter table public.push_subscriptions drop constraint if exists push_subscriptions_user_id_key;

create unique index if not exists push_subscriptions_endpoint_key on public.push_subscriptions (endpoint);
create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions drop constraint if exists push_subscriptions_endpoint_matches;
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_matches
  check (endpoint = subscription->>'endpoint');

comment on column public.push_subscriptions.endpoint is
  '브라우저 푸시 주소. 기기 하나 = 행 하나. 항상 subscription->>''endpoint''와 같다.';

notify pgrst, 'reload schema';

commit;
