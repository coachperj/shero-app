-- Anyone who signs up gets the Member portal. Member data is still limited to students linked to their email (my_student_ids()).
-- An account an admin switched off stays off.
create or replace function public.claim_member() returns boolean
language plpgsql security definer set search_path = public as $$
declare e text := lower(auth.jwt() ->> 'email');
begin
  if e is null or e = '' then return false; end if;
  insert into portal_access (email, role, active) values (e, 'member', true) on conflict (email, role) do nothing;
  return exists (select 1 from portal_access where lower(email) = e and active);
end $$;
grant execute on function public.claim_member() to authenticated;
