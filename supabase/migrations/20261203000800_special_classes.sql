-- Special classes (e.g. Pebble Brook) pay coaches their own per-class rates instead of the coach's usual rate.
alter table public.class_slots add column if not exists is_special boolean not null default false,
  add column if not exists head_rate_php numeric, add column if not exists assistant_rate_php numeric;
update public.class_slots set is_special = true, head_rate_php = 1800, assistant_rate_php = 1200, family_enrollment = false where class_name ilike 'pebble brook%';
alter table public.payroll_runs add column if not exists special_sessions int not null default 0, add column if not exists special_php numeric not null default 0;
