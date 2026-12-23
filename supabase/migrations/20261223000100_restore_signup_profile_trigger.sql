-- 가입 때 profiles 행을 만드는 트리거를 되살린다(2026-12-23).
-- 이 트리거는 auth.users에 붙어 있어서 public 구조만 옮긴 2026-12-18 DB 이전에서 빠졌다. 함수는 그대로 있다.
-- 행이 없어도 앱은 무료 회원으로 처리하지만(userTier.ts), 등급을 올리는 UPDATE는 대상 행이 없어 조용히 실패한다.
-- 이전 뒤 가입자가 없어 빠진 행은 0개였다. 아래 채우기는 적용 전에 가입한 사람이 있을 때를 위한 것이다.
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

insert into public.profiles (id, tier)
select id, 'free' from auth.users
on conflict (id) do nothing;
