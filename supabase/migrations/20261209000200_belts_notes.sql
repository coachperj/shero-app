-- Belt history (imported from Gymdesk "Ranks"), next grading date, and coach notes on students.
create table if not exists belt_history (
  id text primary key default gen_random_uuid()::text,
  student_id text not null references students(id),
  belt text not null,
  awarded_on date not null,
  note text,
  created_by text default (auth.jwt() ->> 'email'),
  created_at timestamptz default now(),
  unique (student_id, belt, awarded_on));
alter table belt_history enable row level security;
create policy "admin write" on belt_history for all using (has_role('admin')) with check (has_role('admin'));
create policy "staff coach read" on belt_history for select using (has_role('finance') or has_role('coach'));
create policy "member read own" on belt_history for select using (student_id in (select my_student_ids()));
grant select, insert, update on belt_history to authenticated;
alter table students add column if not exists next_grading date;
alter table student_notes add column if not exists created_at timestamptz default now();
alter table student_notes alter column date set default (now() at time zone 'Asia/Manila')::date;
alter table student_notes alter column author set default (auth.jwt() ->> 'email');
create policy "coach read notes" on student_notes for select using (has_role('coach'));
create policy "coach add notes" on student_notes for insert with check (has_role('coach') and target_type = 'student' and author = (auth.jwt() ->> 'email'));
grant select, insert on student_notes to authenticated;
