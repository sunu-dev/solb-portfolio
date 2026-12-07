-- Read-only Disk IO check (2026-12-07). Run before and some hours after a change and compare
-- the counters per hour. Counters are cumulative since the last statistics reset.
select now() as at_time,
  (select n_tup_upd from pg_stat_all_tables where relid = 'public.market_watch_events'::regclass) as market_watch_event_updates,
  (select n_tup_ins from pg_stat_all_tables where relid = (select reltoastrelid from pg_class where oid = 'public.market_watch_events'::regclass)) as market_watch_toast_inserts,
  (select n_tup_ins from pg_stat_all_tables where relid = 'cron.job_run_details'::regclass) as cron_run_log_inserts,
  (select count(*) from cron.job_run_details) as cron_run_log_rows,
  (select pg_size_pretty(pg_total_relation_size('cron.job_run_details'))) as cron_run_log_size,
  (select jsonb_object_agg(jobname, schedule) from cron.job) as cron_jobs,
  (select round(sum(wal_bytes) / 1048576.0, 1) from extensions.pg_stat_statements) as statement_wal_mb;
