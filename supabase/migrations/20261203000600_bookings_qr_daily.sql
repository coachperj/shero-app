-- Member bookings, payment QR codes, package sessions, and the daily automatic-message run.
alter table public.studio_rentals add column if not exists requested_by text;
create policy "member rental requests" on public.studio_rentals for select to authenticated using (lower(requested_by) = lower(auth.jwt() ->> 'email'));
create policy "member request rental" on public.studio_rentals for insert to authenticated
  with check (status = 'Pending' and lower(requested_by) = lower(auth.jwt() ->> 'email') and coalesce(paid_php, 0) = 0);
create policy "member request private" on public.private_classes for insert to authenticated
  with check (status = 'Pending' and lower(created_by) = lower(auth.jwt() ->> 'email') and not family_visible and coach_rate_php is null);

create or replace function public.busy_times(p_from date, p_to date) returns table (date date, start_time time, end_time time, kind text)
language sql stable security definer set search_path = public as $$
  select date, start_time, end_time, 'Rental' from studio_rentals where date between p_from and p_to and status in ('Pending','Confirmed')
  union all select date, start_time, end_time, 'Private' from private_classes where date between p_from and p_to and status in ('Pending','Scheduled') and coalesce(location_type,'Inside') <> 'Outside'
  union all select start_date, start_time, end_time, 'Event' from special_events where start_date between p_from and p_to and status = 'Scheduled' and coalesce(location_type,'Inside') <> 'Outside';
$$;
grant execute on function public.busy_times(date, date) to authenticated;

create or replace function public.payment_details() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('text', (select value from app_settings where key = 'payment_instructions'),
    'qr', coalesce((select value::jsonb from app_settings where key = 'payment_qr'), '[]'::jsonb));
$$;
grant execute on function public.payment_details() to anon, authenticated;

alter table public.packages add column if not exists sessions_included int;

create table if not exists public.notification_log (key text primary key, sent_at timestamptz not null default now());
alter table public.notification_log enable row level security;
create policy "staff read log" on public.notification_log for select to authenticated using (has_role('admin'::portal_role));

create extension if not exists pg_net;
create extension if not exists pg_cron;
insert into public.server_secrets (key, value) values ('cron', encode(gen_random_bytes(24), 'hex')) on conflict (key) do nothing;
select cron.schedule('shero-daily', '0 0 * * *', $$
  select net.http_post(
    url := 'https://omhxdjnrzsqiieuyedco.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select value from public.server_secrets where key = 'cron')),
    body := '{"kind":"daily"}'::jsonb);
$$);

-- Pre-order merch and personalised names (place_order updated in the database to skip stock for pre-orders
-- and add personalize_php per item with a personal_name).
alter table public.merch_inventory add column if not exists preorder boolean not null default false;
alter table public.merch_inventory add column if not exists personalize_php numeric;
alter table public.merch_orders add column if not exists notes text;
