-- Schedule for later (Perj, 2026-12-24): Feed posts, email blasts, shop announcements and order emails.
-- Admins add rows; the edge function "scheduler" sends the due ones. Each row is claimed once, so nothing goes out twice.
create table public.scheduled_sends (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email', 'post', 'shop')),
  title text not null,
  send_at timestamptz not null,
  payload jsonb not null default '{}'::jsonb,
  ref_id text,                       -- the hidden Feed post to publish (kind 'post')
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Sending', 'Sent', 'Failed', 'Cancelled')),
  result text,
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  sent_at timestamptz
);
create index scheduled_sends_due on public.scheduled_sends (send_at) where status in ('Scheduled', 'Sending');
alter table public.scheduled_sends enable row level security;
create policy "admin all" on public.scheduled_sends for all to authenticated using (has_role('admin')) with check (has_role('admin'));
grant select, insert, update on public.scheduled_sends to authenticated;

-- Every minute, but the function is only called when something is due (or a send stopped partway).
select cron.schedule('shero-scheduler', '* * * * *', $$
  select net.http_post(
    url := 'https://omhxdjnrzsqiieuyedco.supabase.co/functions/v1/scheduler',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select value from public.server_secrets where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
  where exists (select 1 from public.scheduled_sends where (status = 'Scheduled' and send_at <= now()) or (status = 'Sending' and started_at < now() - interval '15 minutes'));
$$);
