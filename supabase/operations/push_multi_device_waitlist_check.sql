-- 읽기 전용 확인 — 20261203000100(푸시 여러 기기)·20261203000200(가입 대기) 적용 전후에 실행한다.
-- 개인 데이터는 읽지 않는다(개수·구조·권한만).
--
-- 적용 전 기대값(2026-12-03 운영): push_subscriptions UNIQUE(user_id) 있음·endpoint 열 없음·0행, signup_waitlist 없음.
-- 적용 후 기대값:
--   push: endpoint NOT NULL, user_id NOT NULL, push_subscriptions_user_id_key 없음,
--         push_subscriptions_endpoint_key(UNIQUE) 있음, push_subscriptions_endpoint_matches(CHECK) 있음, 행 수는 적용 전과 같음
--   waitlist: 표 있음, RLS 켜짐, anon·authenticated 권한 없음, admit_waitlisted_user는 service_role만 실행
select 'push.column' as check_name, column_name || ' ' || data_type || ' nullable=' || is_nullable as detail
  from information_schema.columns where table_schema = 'public' and table_name = 'push_subscriptions'
union all
select 'push.constraint', conname || ' ' || pg_get_constraintdef(oid)
  from pg_constraint where conrelid = 'public.push_subscriptions'::regclass
union all
select 'push.index', indexname from pg_indexes where schemaname = 'public' and tablename = 'push_subscriptions'
union all
select 'push.rows', count(*)::text || ' rows / ' || count(distinct user_id)::text || ' users' from public.push_subscriptions
union all
select 'push.browser_grants', coalesce(string_agg(grantee || ':' || privilege_type, ', '), 'none')
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'push_subscriptions' and grantee in ('anon', 'authenticated')
union all
select 'waitlist.table', case when to_regclass('public.signup_waitlist') is null then 'missing' else 'present' end
union all
select 'waitlist.rls', coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.signup_waitlist')), 'n/a')
union all
select 'waitlist.browser_grants', coalesce(string_agg(grantee || ':' || privilege_type, ', '), 'none')
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'signup_waitlist' and grantee in ('anon', 'authenticated')
union all
select 'waitlist.function_execute', coalesce(string_agg(r.rolname, ', ' order by r.rolname), 'missing')
  from pg_proc p
  cross join lateral (select rolname from pg_roles where has_function_privilege(pg_roles.oid, p.oid, 'execute')
                      and rolname in ('anon', 'authenticated', 'service_role')) r
 where p.oid = to_regprocedure('public.admit_waitlisted_user(uuid)');
