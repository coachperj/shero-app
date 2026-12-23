-- Classes by date for the public schedule page (no sign-in): weekly classes with that day's changes applied.
-- Leaves out special classes, coaches and the reason for a cancellation. Trial fields follow trial_slots().
create or replace function public.public_schedule(p_from date, p_to date)
returns table (slot_id text, class_date date, label text, start_time time, end_time time, cancelled boolean, trial boolean, trial_belts text, min_age int, max_age int)
language sql stable security definer set search_path = public as $$
  select s.id, d::date, coalesce(nullif(o.edit_name, ''), s.class_name), coalesce(o.edit_start, s.start_time), coalesce(o.edit_end, s.end_time),
         coalesce(o.status = 'Cancelled', false),
         coalesce(s.trial, false) and d::date > (now() at time zone 'Asia/Manila')::date and d::date <= (now() at time zone 'Asia/Manila')::date + 28,
         coalesce(s.trial_belts, 'white'), s.trial_min_age, s.trial_max_age
  from class_slots s
  cross join generate_series(greatest(p_from, (now() at time zone 'Asia/Manila')::date), least(p_to, (now() at time zone 'Asia/Manila')::date + 60), interval '1 day') d
  left join schedule_overrides o on o.slot_id = s.id and o.date = d::date
  where s.active and s.family_enrollment and not coalesce(s.is_special, false) and extract(dow from d) = s.day_of_week
    and o.status is distinct from 'Deleted'
  order by 2, 4;
$$;
grant execute on function public.public_schedule(date, date) to anon, authenticated;
