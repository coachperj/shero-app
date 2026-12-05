-- Studio rentals from the app are paid up front: the request holds the slot for 24 hours while the renter pays,
-- then SHERO checks the screenshot and confirms.
insert into app_settings (key, value) values ('rental_rate', '1500') on conflict (key) do nothing;
alter policy "public reads delivery fees" on public.app_settings using (key in ('delivery_fees', 'rental_rate'));
alter table studio_rentals add column if not exists expires_at timestamptz;
alter table studio_rentals add column if not exists proof_path text;
alter table studio_rentals add column if not exists payment_reference text;
alter table studio_rentals add column if not exists payment_date date;

-- Busy times also count rentals waiting for payment (until they expire) or being checked.
create or replace function public.busy_times(p_from date, p_to date)
returns table(date date, start_time time, end_time time, kind text) language sql stable security definer set search_path = public as $$
  select date, start_time, end_time, 'Rental' from studio_rentals where date between p_from and p_to
    and (status in ('Pending','Confirmed','For verification') or (status = 'Awaiting payment' and (expires_at is null or expires_at > now())))
  union all select date, start_time, end_time, 'Private' from private_classes where date between p_from and p_to and status in ('Pending','Awaiting coach','Awaiting payment','Scheduled') and coalesce(location_type,'Inside') <> 'Outside'
  union all select start_date, start_time, end_time, 'Event' from special_events where start_date between p_from and p_to and status = 'Scheduled' and coalesce(location_type,'Inside') <> 'Outside';
$$;

-- A signed-in person requests one or more dates. The price comes from the studio rate, never from the app.
create or replace function public.request_rental(p_dates date[], p_start time, p_end time, p_client text, p_activity text, p_people text, p_notes text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e text := lower(auth.jwt() ->> 'email'); rate numeric; hrs numeric; d date; series text := gen_random_uuid()::text; n int := 0;
begin
  if e is null then raise exception 'Please sign in first.'; end if;
  if p_dates is null or array_length(p_dates, 1) is null or array_length(p_dates, 1) > 60 then raise exception 'Pick between 1 and 60 dates.'; end if;
  if p_end <= p_start or p_end - p_start < interval '1 hour' then raise exception 'A rental is at least 1 hour.'; end if;
  if coalesce(trim(p_activity), '') = '' then raise exception 'Say what the rental is for.'; end if;
  select coalesce(nullif(value, '')::numeric, 1500) into rate from app_settings where key = 'rental_rate';
  rate := coalesce(rate, 1500);
  hrs := extract(epoch from (p_end - p_start)) / 3600;
  foreach d in array p_dates loop
    if d < (now() at time zone 'Asia/Manila')::date then raise exception '% is in the past.', d; end if;
    if exists (select 1 from busy_times(d, d) b where p_start < b.end_time and p_end > b.start_time) then raise exception 'Sorry, % is no longer free at that time. Pick another time.', to_char(d, 'Mon DD'); end if;
  end loop;
  foreach d in array p_dates loop
    insert into studio_rentals (series_id, date, start_time, end_time, client_name, activity, participants, notes, status, requested_by, rate_per_hour_php, total_php, paid_php, expires_at)
    values (case when array_length(p_dates, 1) > 1 then series end, d, p_start, p_end, coalesce(nullif(trim(p_client), ''), e), trim(p_activity), p_people, nullif(trim(p_notes), ''),
      'Awaiting payment', e, rate, round(rate * hrs, 2), 0, now() + interval '24 hours');
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n, 'total', round(rate * hrs * n, 2), 'series', case when n > 1 then series end);
end $$;
grant execute on function public.request_rental(date[], time, time, text, text, text, text) to authenticated;

-- The renter sends one payment screenshot for their unpaid rentals (a whole weekly series at once).
create or replace function public.rental_proof(p_ids text[], p_path text, p_ref text, p_date date)
returns int language plpgsql security definer set search_path = public as $$
declare e text := lower(auth.jwt() ->> 'email'); n int;
begin
  if p_path is null or split_part(p_path, '/', 1) <> auth.uid()::text then raise exception 'Upload the screenshot first.'; end if;
  update studio_rentals set status = 'For verification', proof_path = p_path, payment_reference = nullif(trim(p_ref), ''), payment_date = p_date
    where id = any(p_ids) and lower(requested_by) = e and status = 'Awaiting payment';
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.rental_proof(text[], text, text, date) to authenticated;
