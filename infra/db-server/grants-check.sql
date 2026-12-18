-- 권한 비교용 목록(anon·authenticated·service_role): 복원·이전 뒤 옛 DB와 새 DB에서 각각 돌려 결과를 diff한다(차이 0이어야 함).
-- 사용: node scripts/db-query.mjs --file infra/db-server/grants-check.sql | jq -r '.[].x' > after.txt
-- 2026-12-18 복원 때 pg_dump 복원이 Supabase 기본 권한(ALTER DEFAULT PRIVILEGES)으로 anon에게 SECURITY DEFINER 함수 실행·서비스 전용 표 권한을 줬다(12/19 수정).
select x from (
 select 'T '||n.nspname||'.'||c.relname||' '||r.rolname||' '||string_agg(p.priv, ',' order by p.priv) as x
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
 cross join (values ('SELECT'),('INSERT'),('UPDATE'),('DELETE')) p(priv)
 where c.relkind in ('r','v','m','p') and n.nspname in ('public','company_business_private','market_cause_private')
   and has_table_privilege(r.rolname, c.oid, p.priv)
 group by n.nspname, c.relname, r.rolname
 union all
 select 'F '||n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||r.rolname
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
 where n.nspname in ('public','company_business_private','market_cause_private') and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
 union all
 select 'R '||n.nspname||'.'||c.relname||' rls='||c.relrowsecurity||' force='||c.relforcerowsecurity
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','company_business_private','market_cause_private')
 union all
 select 'S '||nspname||' '||r.rolname from pg_namespace cross join (values ('anon'),('authenticated')) r(rolname) where nspname in ('public','company_business_private','market_cause_private') and has_schema_privilege(r.rolname, nspname, 'USAGE')
) z order by 1;
