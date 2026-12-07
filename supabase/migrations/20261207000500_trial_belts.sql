-- Trial classes by belt: white belts get the beginner classes (by age), coloured belts get intermediate and sparring classes.
alter table public.class_slots add column if not exists trial_belts text; -- 'white' | 'colored'
update public.class_slots set trial_belts = 'white' where trial;
update public.class_slots set trial = true, trial_belts = 'colored' where id in ('SH-8516B5FF','SH-2D88086E','SH-F9D40837','SH-8D3A0C0B','SH-3E9DF536','SH-52DBCE36');
-- trial_slots() replaces trial_options() (adds the belt group); book_trial checks the belt. Applied via SQL on 2026-12-07, see the live definitions.
