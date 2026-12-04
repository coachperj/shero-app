-- Only skip the coach's approval when the coach sent the request from the Coach portal for themselves
-- (head coach already set to them). A member request from someone who is also a coach still goes to the coach.
create or replace function public.private_approve(p_id text, p_coach text, p_student text, p_price numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pc private_classes; coach_email text;
begin
  if not has_role('admin'::portal_role) then raise exception 'Admins only.'; end if;
  select * into pc from private_classes where id = p_id;
  if not found then raise exception 'Not found.'; end if;
  select email into coach_email from coaches where id = p_coach;
  update private_classes set head_coach_id = p_coach, student_id = coalesce(p_student, student_id), rate_php = p_price,
    approved_by = auth.jwt() ->> 'email', status = 'Awaiting coach'
    where id = p_id;
  if pc.head_coach_id is not null and pc.head_coach_id = p_coach
     and coach_email is not null and lower(coach_email) = lower(pc.created_by) then
    return private_respond_internal(p_id, true);
  end if;
  return jsonb_build_object('status', 'Awaiting coach', 'coach_email', coach_email);
end $$;
