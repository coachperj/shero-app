-- Admins manage who can open which portal, and link coach records to sign-in emails.
create policy "admin manage access" on portal_access for all to authenticated
  using (has_role('admin')) with check (has_role('admin'));
create policy "admin update coaches" on coaches for update to authenticated
  using (has_role('admin')) with check (has_role('admin'));
grant select, insert, update, delete on portal_access to authenticated;
grant update on coaches to authenticated;
-- Perj can open every portal to review them.
insert into portal_access (email, role) values ('coachperj@gmail.com','finance'),('coachperj@gmail.com','member')
  on conflict (email, role) do update set active = true;
