-- Notes on one session (a class on a date, or a private class), written by coaches and admin.
create table if not exists public.session_notes (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  slot_id text references public.class_slots(id),
  private_id text references public.private_classes(id),
  note text not null check (length(trim(note)) > 0),
  author_email text not null default lower(auth.jwt() ->> 'email'),
  author_name text,
  created_at timestamptz not null default now(),
  check (slot_id is not null or private_id is not null)
);
create index if not exists session_notes_slot on public.session_notes (slot_id, date);
create index if not exists session_notes_private on public.session_notes (private_id);
alter table public.session_notes enable row level security;
create policy "staff read session notes" on public.session_notes for select to authenticated
  using (has_role('admin'::portal_role) or my_coach_id() is not null);
create policy "staff add session notes" on public.session_notes for insert to authenticated
  with check ((has_role('admin'::portal_role) or my_coach_id() is not null) and author_email = lower(auth.jwt() ->> 'email'));
create policy "admin manage session notes" on public.session_notes for all to authenticated
  using (has_role('admin'::portal_role)) with check (has_role('admin'::portal_role));
create policy "author edits own session note" on public.session_notes for update to authenticated
  using (author_email = lower(auth.jwt() ->> 'email')) with check (author_email = lower(auth.jwt() ->> 'email'));
grant select, insert, update on public.session_notes to authenticated;
