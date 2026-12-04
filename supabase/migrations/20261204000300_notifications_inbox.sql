-- In-app notifications (the bell). The notify function writes one row per person for every push.
create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text, email text not null, title text not null, body text, url text,
  created_at timestamptz not null default now(), read_at timestamptz);
create index if not exists notifications_email on public.notifications (email, created_at desc);
alter table public.notifications enable row level security;
create policy "own notifications" on public.notifications for select to authenticated using (email = lower(auth.jwt() ->> 'email'));
create policy "mark own read" on public.notifications for update to authenticated using (email = lower(auth.jwt() ->> 'email')) with check (email = lower(auth.jwt() ->> 'email'));
-- Greeting-card posts (birthdays) and the person they are about.
alter table public.family_announcements add column if not exists card text, add column if not exists tagged_student_id text references public.students(id), add column if not exists tagged_name text;
