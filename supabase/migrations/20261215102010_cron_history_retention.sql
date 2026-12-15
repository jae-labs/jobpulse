-- Bound pg_cron run history and schedule daily crawl history retention.
SELECT cron.schedule(
  'jobpulse-cron-history-retention',
  '17 * * * *',
  $$DELETE FROM cron.job_run_details
    WHERE (status = 'succeeded' AND end_time < now() - interval '1 day')
       OR end_time < now() - interval '14 days';$$
);

SELECT cron.schedule(
  'jobpulse-crawl-history-retention',
  '23 3 * * *',
  $$SELECT public.purge_crawl_history();$$
);
