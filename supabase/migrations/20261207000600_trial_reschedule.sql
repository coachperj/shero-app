-- Trials: when a class is cancelled, booked trials on that date are flagged and the family is emailed a link to pick a new date.
alter table public.trial_bookings add column if not exists needs_new_date boolean not null default false,
  add column if not exists rescheduled_from date;

-- Public (the booking id is the secret link): see your trial booking.
create or replace function public.trial_lookup(p_id text) returns table (student_name text, belt text, birth_date date, slot_id text, class_date date, class_label text, start_time time, end_time time, status text, needs_new_date boolean)
language sql stable security definer set search_path = public as $$
  select t.student_name, t.belt, t.birth_date, t.slot_id, t.class_date, t.class_label, s.start_time, s.end_time, t.status, t.needs_new_date
  from trial_bookings t left join class_slots s on s.id = t.slot_id where t.id = p_id;
$$;
grant execute on function public.trial_lookup(text) to anon, authenticated;

-- Public: move a trial to another open date (same belt and age rules as booking).
create or replace function public.reschedule_trial(p_id text, p_slot text, p_date date) returns void
language plpgsql security definer set search_path = public as $$
declare t record; o record; yrs int;
begin
  select * into t from trial_bookings where id = p_id;
  if not found or t.status not in ('For verification', 'Confirmed') then raise exception 'This trial booking can no longer be changed. Message SHERO at info@shero.com.ph.'; end if;
  if t.class_date < (now() at time zone 'Asia/Manila')::date then raise exception 'This trial class has already passed.'; end if;
  select * into o from trial_slots() x where x.slot_id = p_slot and x.class_date = p_date;
  if not found then raise exception 'That class is not available. Please pick another date.'; end if;
  if (coalesce(t.belt, 'White belt') ilike 'white%') <> (o.belts = 'white') then raise exception 'This class is not for the student''s belt.'; end if;
  if t.birth_date is not null then
    yrs := extract(year from age(p_date, t.birth_date));
    if (o.min_age is not null and yrs < o.min_age) or (o.max_age is not null and yrs > o.max_age) then raise exception 'This class is for a different age group.'; end if;
  end if;
  update trial_bookings set rescheduled_from = class_date, slot_id = p_slot, class_date = p_date, class_label = o.label, needs_new_date = false where id = p_id;
end $$;
grant execute on function public.reschedule_trial(text, text, date) to anon, authenticated;

-- A class is cancelled: flag the trials booked on it and ask notify to email those families.
create or replace function public.trial_class_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record; k text;
begin
  if new.status not in ('Cancelled', 'Deleted') then return new; end if;
  select value into k from server_secrets where key = 'cron';
  for r in update trial_bookings set needs_new_date = true
    where slot_id = new.slot_id and class_date = new.date and status in ('For verification', 'Confirmed') and not needs_new_date returning id loop
    perform net.http_post(url := 'https://omhxdjnrzsqiieuyedco.supabase.co/functions/v1/notify',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
      body := jsonb_build_object('kind', 'trial-moved', 'id', r.id));
  end loop;
  return new;
end $$;
create trigger trial_class_cancelled after insert or update of status on public.schedule_overrides
  for each row execute function public.trial_class_cancelled();
