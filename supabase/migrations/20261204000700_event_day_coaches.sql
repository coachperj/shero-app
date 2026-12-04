-- Multi-day events and competitions: a different set of coaches per day ({ "YYYY-MM-DD": [coach ids] }).
-- Days not listed use participating_coach_ids.
alter table public.special_events add column if not exists day_coaches jsonb not null default '{}'::jsonb;
