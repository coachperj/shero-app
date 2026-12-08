-- Member status like Gymdesk: Member, Visitor, Frozen, Canceled, Lead (imported from the Gymdesk export).
alter table public.students add column if not exists member_status text;
update public.students set member_status = case when lead_status is not null then 'Lead' when active then 'Member' else 'Canceled' end where member_status is null;

-- Attendance by searching names (admin and coaches). Coaches only see names and belts through these functions.
create or replace function public.att_list(p_slot text, p_date date)
returns table (student_id text, name text, belt text, status text, recent boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (has_role('admin') or has_role('coach')) then raise exception 'not allowed'; end if;
  return query
  with marked as (select a.student_id, a.status from student_attendance a where a.slot_id = p_slot and a.date = p_date and a.status <> 'Removed'),
  recent as (select distinct a.student_id from student_attendance a where a.slot_id = p_slot and a.date between p_date - 42 and p_date - 1 and a.status in ('Present','Late')
             union select r.student_id from student_roster r where r.slot_id = p_slot and r.start_date <= p_date and (r.end_date is null or r.end_date >= p_date))
  select s.id, s.name, s.belt, m.status, (m.student_id is null)
  from students s left join marked m on m.student_id = s.id
  where s.merged_into is null and (s.id in (select student_id from marked) or s.id in (select student_id from recent))
  order by s.name;
end $$;

create or replace function public.att_search(p_q text)
returns table (student_id text, name text, belt text, member_status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (has_role('admin') or has_role('coach')) then raise exception 'not allowed'; end if;
  return query select s.id, s.name, s.belt, s.member_status from students s
    where s.merged_into is null and coalesce(s.member_status, '') <> 'Lead' and s.id not like 'test-%' and s.name ilike '%' || trim(p_q) || '%'
    order by (s.member_status = 'Member') desc, s.name limit 12;
end $$;

create or replace function public.att_mark(p_student text, p_slot text, p_date date, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (has_role('admin') or has_role('coach')) then raise exception 'not allowed'; end if;
  if p_status is null then
    update student_attendance set status = 'Removed' where student_id = p_student and slot_id = p_slot and date = p_date;
    return;
  end if;
  if p_status not in ('Present','Late','Absent','Excused') then raise exception 'bad status'; end if;
  insert into student_attendance (student_id, slot_id, date, status) values (p_student, p_slot, p_date, p_status)
  on conflict (student_id, slot_id, date) do update set status = excluded.status;
end $$;
grant execute on function public.att_list(text, date), public.att_search(text), public.att_mark(text, text, date, text) to authenticated;

-- Counts for the dashboards.
create or replace function public.member_status_counts()
returns table (status text, n bigint) language sql stable security definer set search_path = public as $$
  select coalesce(member_status, 'Member'), count(*) from students
  where merged_into is null and id not like 'test-%' and (has_role('admin') or has_role('finance'))
  group by 1;
$$;
grant execute on function public.member_status_counts() to authenticated;
update students s set member_status=v.st from (values ('gd-13383346','Member'),('gd-13377706','Member'),('gd-13320193','Lead'),('gd-13274516','Visitor'),('gd-13232909','Member'),('gd-13224428','Member'),('gd-13204305','Visitor'),('gd-13183635','Visitor'),('gd-13183184','Member'),('gd-13160102','Member'),('gd-13149463','Visitor'),('gd-13133162','Lead'),('gd-13074228','Member'),('gd-13054741','Member'),('gd-13045708','Visitor'),('gd-12986908','Visitor'),('gd-12978332','Lead'),('gd-12859865','Member'),('gd-12913154','Visitor'),('gd-12876051','Lead'),('gd-12863964','Visitor'),('gd-12805470','Lead'),('gd-12775727','Lead'),('gd-12761220','Visitor'),('gd-12685480','Visitor'),('gd-12655195','Visitor'),('gd-12654745','Lead'),('gd-12622413','Member'),('gd-12622424','Member'),('gd-12532606','Lead'),('gd-12429292','Lead'),('gd-12419049','Member'),('gd-12321777','Visitor'),('gd-12201033','Visitor'),('gd-12307163','Visitor'),('gd-12289542','Visitor'),('gd-12209319','Lead'),('gd-12193306','Member'),('gd-12178396','Lead'),('gd-12130443','Visitor'),('gd-12129233','Lead'),('gd-12129223','Lead'),('gd-12122494','Lead'),('gd-12115911','Visitor'),('gd-12099551','Visitor'),('gd-12089550','Lead'),('gd-11601962','Member'),('gd-12064658','Member'),('gd-12044696','Lead'),('gd-12003189','Visitor'),('gd-11994491','Lead'),('gd-11994413','Frozen'),('gd-11994096','Member'),('gd-11561987','Lead'),('gd-11950597','Visitor'),('gd-11932985','Visitor'),('gd-11930866','Member'),('gd-11929061','Member'),('gd-11925007','Visitor'),('gd-11922758','Lead'),('gd-11922731','Member'),('gd-11922350','Member'),('gd-11922205','Visitor'),('gd-11835302','Visitor'),('gd-11828578','Visitor'),('gd-11812389','Visitor'),('gd-11739871','Member'),('gd-11794893','Visitor'),('gd-11775291','Visitor'),('gd-11740031','Member'),('gd-11731505','Lead'),('gd-11725011','Member'),('gd-11710004','Lead'),('gd-11700560','Frozen'),('gd-11698085','Member'),('gd-11690054','Member'),('gd-11689018','Member'),('gd-11678448','Visitor'),('gd-11673038','Lead'),('gd-11672963','Member'),('gd-11668592','Member'),('gd-11668181','Lead'),('gd-11650943','Visitor'),('gd-11649708','Member'),('gd-11636813','Visitor'),('gd-11621929','Frozen'),('gd-11621884','Frozen'),('gd-11602805','Visitor'),('gd-11594938','Visitor'),('gd-11589134','Visitor'),('gd-11564427','Frozen'),('gd-11564096','Visitor'),('gd-11535789','Member'),('gd-11524797','Lead'),('gd-11523543','Visitor'),('gd-11523533','Visitor'),('gd-11512509','Member'),('gd-11495238','Canceled'),('gd-11479840','Visitor'),('gd-11479085','Visitor'),('gd-11466396','Member'),('gd-11448749','Visitor'),('gd-11434593','Member'),('gd-11425643','Visitor'),('gd-11425626','Lead'),('gd-11402895','Visitor'),('gd-11385983','Visitor'),('gd-11385972','Lead'),('gd-11374708','Lead'),('gd-9688957','Member'),('gd-11309052','Visitor'),('gd-11278600','Member'),('gd-11208836','Frozen'),('gd-11267795','Lead'),('gd-11264804','Frozen'),('gd-11262567','Visitor'),('gd-11226624','Lead'),('gd-10911982','Member'),('gd-10607119','Visitor'),('gd-11162258','Visitor'),('gd-11987194','Member'),('gd-11144939','Member'),('gd-11009330','Member'),('gd-10547429','Member'),('gd-11031642','Lead'),('gd-10992014','Frozen'),('gd-10954562','Member'),('gd-10915568','Visitor'),('gd-10896967','Member'),('gd-10910439','Member'),('gd-10905604','Member'),('gd-10904299','Visitor'),('gd-10897031','Visitor'),('gd-10879689','Member'),('gd-10860846','Member'),('gd-10649511','Member'),('gd-10860352','Lead'),('gd-10821529','Member'),('gd-10771145','Member'),('gd-10795978','Member'),('gd-10792157','Member'),('gd-10784454','Member'),('gd-10767717','Visitor'),('gd-10666830','Visitor'),('gd-10652576','Frozen'),('gd-10648842','Lead'),('gd-10648738','Member'),('gd-10609023','Member'),('gd-10596529','Visitor'),('gd-10548037','Lead'),('gd-10512414','Member'),('gd-10482972','Member'),('gd-10472372','Lead'),('gd-10471879','Member'),('gd-10432712','Member'),('gd-10419722','Visitor'),('gd-10419093','Lead'),('gd-10409184','Lead'),('gd-10408856','Frozen'),('gd-10406352','Member'),('gd-10388028','Lead'),('gd-10388045','Lead'),('gd-10388057','Lead'),('gd-10388064','Lead'),('gd-10375854','Lead'),('gd-10357164','Lead'),('gd-10351132','Frozen'),('gd-10338992','Lead'),('gd-10333145','Visitor'),('gd-9301848','Frozen'),('gd-10290615','Lead'),('gd-10230862','Lead'),('gd-9759394','Member'),('gd-9924308','Member'),('gd-10227918','Visitor'),('gd-10184319','Frozen'),('gd-10173359','Frozen'),('gd-10173245','Visitor'),('gd-10173234','Lead'),('gd-10097288','Visitor'),('gd-10166354','Visitor'),('gd-10122177','Visitor'),('gd-10102862','Visitor'),('gd-10058407','Lead'),('gd-10038887','Visitor'),('gd-10033756','Member'),('gd-10014529','Member'),('gd-10013726','Lead'),('gd-10005378','Lead'),('gd-10004836','Lead'),('gd-9995122','Canceled'),('gd-9767228','Member'),('gd-8587251','Member'),('gd-9976181','Visitor'),('gd-9973458','Lead'),('gd-9947050','Frozen'),('gd-9937850','Lead'),('gd-9916868','Frozen'),('gd-9916713','Lead'),('gd-9915702','Lead'),('gd-9877476','Member'),('gd-9869653','Frozen'),('gd-9845716','Lead'),('gd-9845710','Visitor'),('gd-9845250','Frozen'),('gd-8587092','Frozen'),('gd-9844536','Member'),('gd-9830521','Member'),('gd-9779781','Lead'),('gd-9777973','Member'),('gd-9767623','Member'),('gd-9766834','Visitor'),('gd-8587258','Member'),('gd-9742070','Visitor'),('gd-9733467','Visitor'),('gd-9735873','Member'),('gd-9686939','Visitor'),('gd-9638953','Member'),('gd-9191512','Lead'),('gd-9151557','Visitor'),('gd-9137882','Lead'),('gd-9092489','Frozen'),('gd-9068018','Member'),('gd-8587265','Member'),('gd-8587064','Frozen'),('gd-8587257','Frozen'),('gd-8587256','Member'),('gd-8587254','Frozen'),('gd-9009048','Member'),('gd-9009066','Member'),('gd-9008999','Frozen'),('gd-8587247','Lead'),('gd-8587241','Lead'),('gd-8587250','Lead'),('gd-8587252','Lead'),('gd-8587248','Lead'),('gd-8587243','Lead'),('gd-8587255','Lead'),('gd-8587242','Lead'),('gd-8587253','Lead'),('gd-8587246','Lead'),('gd-8587249','Lead'),('gd-8587244','Lead'),('gd-8587245','Lead'),('gd-8587074','Lead'),('gd-8587089','Lead'),('gd-8587060','Member'),('gd-8587065','Member'),('gd-8587096','Lead'),('gd-8587078','Lead'),('gd-8587058','Lead'),('gd-8587063','Member'),('gd-8587084','Frozen'),('gd-8587067','Member'),('gd-8587059','Lead'),('gd-8587070','Member'),('gd-8587068','Member'),('gd-8587093','Lead'),('gd-8587088','Member'),('gd-8587086','Frozen'),('gd-8587083','Member'),('gd-8587079','Lead'),('gd-8587056','Frozen'),('gd-8587057','Frozen'),('gd-8587075','Frozen'),('gd-8587081','Lead'),('gd-8587080','Member'),('gd-8587061','Member'),('gd-8587062','Member'),('gd-8587082','Lead'),('gd-8587091','Member'),('gd-8587071','Frozen'),('gd-8587094','Member'),('gd-8587069','Member'),('gd-8587066','Member'),('gd-8587072','Frozen'),('gd-8587073','Member'),('gd-8587085','Member'),('gd-8587087','Member')) v(id,st) where s.id=v.id;
