-- 구조 비교용 목록(확장·트리거·정책·함수·색인·칸·제약·역할 설정): 복원·이전 뒤 옛 DB와 새 DB에서 각각 돌려 diff한다.
-- grants-check.sql(권한)과 함께 쓴다. 2026-12-18 이전 때 auth.users에 붙은 가입 트리거가 빠진 것을 12/23에야 이 비교로 찾았다.
-- 사용: node scripts/db-query.mjs --file infra/db-server/structure-check.sql | jq -r '.[].x' > after.txt
-- 정의에 표 이름이 스키마까지 나오도록 search_path를 비운다(비우지 않으면 접속 설정에 따라 전부 다르게 보인다).
set search_path to '';
select x from (
 select 'ROLESET '||coalesce(r.rolname,'*')||' '||coalesce(d.datname,'*')||' '||regexp_replace(c,'(app\.settings\.jwt_secret|pgrst\.jwt)[^,]*','(hidden)') x from pg_db_role_setting s left join pg_roles r on r.oid=s.setrole left join pg_database d on d.oid=s.setdatabase, unnest(s.setconfig) c
   where coalesce(r.rolname,'*') in ('anon','authenticated','authenticator','service_role','*') and c !~* 'secret|password'
 union all select 'EXT '||extname||' '||nspname from pg_extension e join pg_namespace n on n.oid=e.extnamespace
 union all select 'TRG '||n.nspname||'.'||c.relname||' '||t.tgname||' '||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname not in ('storage','realtime','cron','vault','supabase_functions','net')
 union all select 'POL '||schemaname||'.'||tablename||' '||policyname||' '||cmd||' '||md5(coalesce(qual,'')||'|'||coalesce(with_check,'')) from pg_policies where schemaname not in ('storage','realtime')
 union all select 'FN '||n.nspname||'.'||p.proname||' '||md5(regexp_replace(p.prosrc,'\s+',' ','g'))||' '||coalesce(array_to_string(p.proconfig,','),'')||' def='||p.prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','company_business_private','market_cause_private')
 union all select 'IDX '||schemaname||'.'||indexname||' '||md5(indexdef) from pg_indexes where schemaname in ('public','company_business_private','market_cause_private')
 union all select 'COL '||table_schema||'.'||table_name||' '||md5(string_agg(column_name||data_type||is_nullable||coalesce(column_default,''),',' order by column_name)) from information_schema.columns where table_schema in ('public','company_business_private','market_cause_private') group by table_schema,table_name
 union all select 'CON '||n.nspname||'.'||conrelid::regclass||' '||conname||' '||convalidated||' '||md5(pg_get_constraintdef(c.oid)) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname in ('public','company_business_private','market_cause_private')
) z order by 1;
