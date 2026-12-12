-- Sent email blasts log, attendance roster RPC, and student names stored in ALL CAPS (original kept in name_original).
create table if not exists email_blasts (
  id uuid primary key default gen_random_uuid(),
  sent_at timestamptz not null default now(),
  sent_by text default (auth.jwt() ->> 'email'),
  subject text, heading text, body text, cta_label text, cta_url text, photo text,
  recipients text[] not null default '{}', student_ids text[] not null default '{}');
alter table email_blasts enable row level security;
create policy "admin all" on email_blasts for all using (has_role('admin')) with check (has_role('admin'));
grant select, insert, update on email_blasts to authenticated;

create or replace function att_roster() returns table (student_id text, name text, belt text, member_status text, active boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (has_role('admin') or has_role('coach')) then raise exception 'not allowed'; end if;
  return query select s.id, s.name, s.belt, s.member_status, s.active from students s
    where s.merged_into is null and coalesce(s.member_status, '') <> 'Lead' and s.id not like 'test-%'
    order by s.active desc, s.name;
end $$;
grant execute on function att_roster() to authenticated;

alter table students add column if not exists name_original text;
update students set name_original = name where name_original is null;
update students set name = upper(trim(name)) where name is distinct from upper(trim(name));
create or replace function students_upper_name() returns trigger language plpgsql as $$
begin new.name := upper(trim(new.name)); return new; end $$;
create trigger students_upper_name before insert or update of name on students for each row execute function students_upper_name();
