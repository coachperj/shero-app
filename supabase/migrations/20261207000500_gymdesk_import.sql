-- Gymdesk import: leads kept as inactive students, and private documents (signed waivers) per student.
alter table students add column if not exists lead_status text;
alter table students add column if not exists docs text[] not null default '{}';
insert into storage.buckets (id, name, public) values ('documents', 'documents', false) on conflict (id) do nothing;
create policy "documents admin" on storage.objects for all to authenticated
  using (bucket_id = 'documents' and public.has_role('admin')) with check (bucket_id = 'documents' and public.has_role('admin'));
create policy "documents finance read" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.has_role('finance'));
alter table students add column if not exists merged_ids text[] not null default '{}';
alter table students add column if not exists last_visit date;
alter table students add column if not exists gymdesk_package text;
-- Duplicates merged on 2026-12-07 keep their row with merged_into set (hidden in the app).
alter table students add column if not exists merged_into text;
