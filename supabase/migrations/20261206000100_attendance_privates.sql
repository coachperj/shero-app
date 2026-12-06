-- Coach attendance also covers private classes and extra training.
alter table public.coach_attendance add column if not exists private_id text references public.private_classes(id) on update cascade on delete cascade;
create index if not exists coach_attendance_private on public.coach_attendance(private_id);
