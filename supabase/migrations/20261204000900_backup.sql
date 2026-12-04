-- Nightly backup (applied live 2026-12-04): table list helper, private "backups" bucket, cron at 3 AM Manila.
create or replace function public.backup_tables() returns text[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(table_name::text order by table_name), '{}') from information_schema.tables where table_schema='public' and table_type='BASE TABLE'
$$;
revoke execute on function public.backup_tables() from public, anon, authenticated;
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do nothing;
select cron.schedule('shero-backup', '0 19 * * *', $$
  select net.http_post(
    url := 'https://omhxdjnrzsqiieuyedco.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select value from public.server_secrets where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$$);
