-- Substitute conflicts an admin marked as handled (e.g. sorted outside the app), hidden from the conflicts list.
create table if not exists public.coverage_resolved (
  date date not null, slot_id text not null, coach_id text not null,
  note text, resolved_by text, resolved_at timestamptz not null default now(),
  primary key (date, slot_id, coach_id)
);
alter table public.coverage_resolved enable row level security;
create policy "admin coverage resolved" on public.coverage_resolved for all to authenticated using (has_role('admin')) with check (has_role('admin'));
grant select, insert, update, delete on public.coverage_resolved to authenticated;
