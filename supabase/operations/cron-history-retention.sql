-- Disk IO (2026-12-07): pg_cron writes one cron.job_run_details row per run and never removes it
-- (72,621 rows / 12 MB in production, oldest 2026-10-22). Keep 7 days, as Supabase recommends.
-- Re-running cron.schedule with the same job name updates the job rather than duplicating it.
-- Run against production only with the user's confirmation.
select cron.schedule('joobi-cron-history-retention', '40 19 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
-- One-off first cleanup (the job would do the same at 19:40 UTC / 04:40 KST).
delete from cron.job_run_details where end_time < now() - interval '7 days';
select jobname, schedule, active from cron.job order by jobname;
