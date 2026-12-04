-- Events can be all day (no start or end time).
alter table public.special_events add column if not exists all_day boolean not null default false;
update public.special_events set all_day = true where start_time is null and end_time is null;
