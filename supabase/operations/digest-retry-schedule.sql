-- Run only AFTER the migration and authenticated worker route are deployed.
-- Do not execute the worker manually against real recipients for a smoke test.
-- Ten leased messages per run, independent of producer invocation time.
-- 2026-12-07: every 5 minutes (up to 120/hour) instead of every minute, to cut pg_cron run-log
-- writes on the Disk IO budget (1,440 runs/day, almost all idle; digest_deliveries had 0 rows).
-- The morning-brief producer sends its first 10 itself; retries back off 5 and 15 minutes and
-- expire after 6 hours. If a morning queue grows past ~300 messages, go back to '* * * * *'.
select cron.schedule('joobi-digest-retry', '*/5 * * * *', 'select public.enqueue_digest_retry()');
-- Private queued message contents expire after 7 days; terminal status metrics can be aggregated first.
select cron.schedule('joobi-digest-retention', '25 19 * * *',
  $$delete from public.digest_deliveries where created_at < now() - interval '7 days'$$);
