-- Studio rental without an account: pick a free time, pay up front by QR, upload the screenshot; admin confirms.
alter table public.studio_rentals add column if not exists contact_mobile text;

create policy "rental proof upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = 'rental');

-- Everything that blocks the studio (classes, rentals, privates, events), for the public rental form.
create or replace function public.studio_busy(p_from date, p_to date)
returns table(date date, start_time time, end_time time) language sql stable security definer set search_path = public as $$
  select b.date, b.start_time, b.end_time from busy_times(p_from, p_to) b
  union all
  select d::date, coalesce(o.edit_start, s.start_time), coalesce(o.edit_end, s.end_time)
  from class_slots s cross join generate_series(p_from, least(p_to, p_from + 120), interval '1 day') d
  left join schedule_overrides o on o.slot_id = s.id and o.date = d::date
  where s.active and extract(dow from d) = s.day_of_week and coalesce(o.status, 'Scheduled') not in ('Cancelled', 'Deleted')
    and coalesce(o.edit_location, s.location_type, 'Inside') <> 'Outside';
$$;
grant execute on function public.studio_busy(date, date) to anon, authenticated;

create or replace function public.rental_info() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('rate', coalesce((select nullif(value, '')::numeric from app_settings where key = 'rental_rate'), 1500),
    'hours', coalesce((select value from app_settings where key = 'studio_hours'), '07:00-21:00'));
$$;
grant execute on function public.rental_info() to anon, authenticated;

-- Public: book one or more dates with the payment screenshot already uploaded. Price comes from the studio rate.
create or replace function public.request_rental_public(p_id text, p_dates date[], p_start time, p_end time, p_name text, p_email text, p_mobile text,
  p_activity text, p_people text, p_notes text, p_proof text, p_ref text, p_paid date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rate numeric; hrs numeric; d date; n int := 0; e text := lower(trim(p_email));
begin
  if coalesce(trim(p_name), '') = '' or e !~ '@' or coalesce(trim(p_mobile), '') = '' then raise exception 'Please enter your name, email and Viber number.'; end if;
  if p_dates is null or array_length(p_dates, 1) is null or array_length(p_dates, 1) > 60 then raise exception 'Pick between 1 and 60 dates.'; end if;
  if p_end <= p_start or p_end - p_start < interval '1 hour' then raise exception 'A rental is at least 1 hour.'; end if;
  if coalesce(trim(p_activity), '') = '' then raise exception 'Say what the rental is for.'; end if;
  if p_proof is null or p_proof not like 'rental/' || p_id || '/%' then raise exception 'Please upload your payment screenshot.'; end if;
  rate := (rental_info() ->> 'rate')::numeric;
  hrs := extract(epoch from (p_end - p_start)) / 3600;
  foreach d in array p_dates loop
    if d < (now() at time zone 'Asia/Manila')::date then raise exception '% is in the past.', d; end if;
    if exists (select 1 from studio_busy(d, d) b where p_start < b.end_time and p_end > b.start_time) then raise exception 'Sorry, % is no longer free at that time. Pick another time.', to_char(d, 'Mon DD'); end if;
  end loop;
  foreach d in array p_dates loop
    insert into studio_rentals (series_id, date, start_time, end_time, client_name, activity, participants, notes, status, requested_by, contact_mobile,
      rate_per_hour_php, total_php, paid_php, proof_path, payment_reference, payment_date)
    values (p_id, d, p_start, p_end, trim(p_name), trim(p_activity), p_people, nullif(trim(p_notes), ''), 'For verification', e, trim(p_mobile),
      rate, round(rate * hrs, 2), 0, p_proof, nullif(trim(p_ref), ''), p_paid);
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n, 'total', round(rate * hrs * n, 2));
end $$;
grant execute on function public.request_rental_public(text, date[], time, time, text, text, text, text, text, text, text, text, date) to anon, authenticated;
