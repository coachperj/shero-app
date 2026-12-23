-- Which classes each student goes to: attended since p_since, or on a current class list. For the Members class filter (v84).
create or replace function public.member_classes(p_since date) returns table(student_id text, class_name text)
language sql stable security invoker set search_path = public as $$
  select distinct a.student_id::text, upper(coalesce(x.class_name, a.class_label)) from student_attendance a left join class_slots x on x.id = a.slot_id
   where a.date >= p_since and a.status <> 'Removed' and coalesce(x.class_name, a.class_label) is not null
  union
  select distinct r.student_id::text, upper(x.class_name) from student_roster r join class_slots x on x.id = r.slot_id
   where r.end_date is null or r.end_date >= current_date
$$;
grant execute on function public.member_classes(date) to authenticated;
