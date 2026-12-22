-- Student profile pictures (v68). Private bucket "avatars", files at <student_id>/<random>.jpg.
alter table public.students add column if not exists photo_path text;

insert into storage.buckets (id, name, public) values ('avatars', 'avatars', false) on conflict (id) do nothing;

create policy "avatars read" on storage.objects for select using (
  bucket_id = 'avatars' and (has_role('admin'::portal_role) or has_role('finance'::portal_role) or has_role('coach'::portal_role)
    or (storage.foldername(name))[1] in (select my_student_ids())));
create policy "avatars upload" on storage.objects for insert with check (
  bucket_id = 'avatars' and (has_role('admin'::portal_role) or (storage.foldername(name))[1] in (select my_student_ids())));

-- Families can't edit students directly, so they set the photo through this.
create or replace function public.set_student_photo(p_student text, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (has_role('admin'::portal_role) or p_student in (select my_student_ids())) then raise exception 'Not allowed'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> p_student then raise exception 'Wrong photo path'; end if;
  update students set photo_path = p_path where id = p_student;
end $$;
grant execute on function public.set_student_photo(text, text) to authenticated;
