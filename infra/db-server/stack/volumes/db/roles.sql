-- 서버 안 계정 비밀번호 맞추기. 공식 예제와 달리, 우리가 빼 둔 부품(함수·저장소)의 계정은 있을 때만 바꾼다.
\set pgpass `echo "$POSTGRES_PASSWORD"`
select set_config('joobi.pgpass', :'pgpass', false);
do $$
declare r text;
begin
  foreach r in array array['authenticator','pgbouncer','supabase_auth_admin','supabase_functions_admin','supabase_storage_admin'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('alter user %I with password %L', r, current_setting('joobi.pgpass'));
    end if;
  end loop;
end $$;
