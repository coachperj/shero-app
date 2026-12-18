-- 8 AM Manila daily summary email to the studio (edge function "digest"), Perj 2026-12-19.
select cron.schedule('shero-digest', '0 0 * * *', $$
  select net.http_post(
    url := 'https://omhxdjnrzsqiieuyedco.supabase.co/functions/v1/digest',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select value from public.server_secrets where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$$);
