-- Feed: announcements now go to members, coaches or everyone, with an optional photo.
alter table public.family_announcements add column if not exists audience text not null default 'Members',
  add column if not exists photo_path text, add column if not exists link_url text,
  add column if not exists created_by text, add column if not exists created_at timestamptz not null default now();
alter policy "everyone reads announcements" on public.family_announcements
  using (active and (audience <> 'Coaches' or my_coach_id() is not null or has_role('admin'::portal_role)));

-- Coach to-do list: admin assigns to one or more coaches, coaches add their own. Each coach ticks it off for themselves.
create table if not exists public.coach_todos (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  notes text,
  due_date date,
  coach_ids text[] not null default '{}',
  done_by text[] not null default '{}',
  created_by text,
  created_at timestamptz not null default now()
);
alter table public.coach_todos enable row level security;
create policy "admin todos" on public.coach_todos for all to authenticated using (has_role('admin'::portal_role)) with check (has_role('admin'::portal_role));
create policy "coach read todos" on public.coach_todos for select to authenticated using (my_coach_id() = any (coach_ids));
create policy "coach add own todos" on public.coach_todos for insert to authenticated
  with check (coach_ids = array[my_coach_id()] and lower(created_by) = lower(auth.jwt() ->> 'email'));
create policy "coach edit own todos" on public.coach_todos for update to authenticated
  using (coach_ids = array[my_coach_id()] and lower(created_by) = lower(auth.jwt() ->> 'email'))
  with check (coach_ids = array[my_coach_id()] and lower(created_by) = lower(auth.jwt() ->> 'email'));
-- Coaches remove their own to-dos through todo_remove (it unassigns them).
create or replace function public.todo_remove(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update coach_todos set coach_ids = '{}', notes = coalesce(notes, '') || ' (removed by coach)'
    where id = p_id and coach_ids = array[my_coach_id()] and lower(created_by) = lower(auth.jwt() ->> 'email');
  if not found then raise exception 'You can only remove your own to-dos.'; end if;
end $$;
grant execute on function public.todo_remove(text) to authenticated;

create or replace function public.todo_toggle(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := my_coach_id();
begin
  if me is null or not exists (select 1 from coach_todos where id = p_id and me = any (coach_ids)) then raise exception 'Not your to-do.'; end if;
  update coach_todos set done_by = case when me = any (done_by) then array_remove(done_by, me) else done_by || me end where id = p_id;
end $$;
grant execute on function public.todo_toggle(text) to authenticated;

-- Private classes: member requests → admin approves (coach, price) → coach accepts → invoice → paid → Scheduled.
alter table public.private_classes add column if not exists student_id text references public.students(id),
  add column if not exists charge_id text, add column if not exists approved_by text;

-- Admin approval. With a price, the coach confirms next (or it goes straight to payment when the coach asked for it).
create or replace function public.private_approve(p_id text, p_coach text, p_student text, p_price numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pc private_classes; coach_email text;
begin
  if not has_role('admin'::portal_role) then raise exception 'Admins only.'; end if;
  select * into pc from private_classes where id = p_id;
  if not found then raise exception 'Not found.'; end if;
  select email into coach_email from coaches where id = p_coach;
  update private_classes set head_coach_id = p_coach, student_id = coalesce(p_student, student_id), rate_php = p_price,
    approved_by = auth.jwt() ->> 'email',
    status = case when coalesce(p_price, 0) = 0 then 'Scheduled' else 'Awaiting coach' end
    where id = p_id;
  -- The coach asked for this class themselves: no need to ask them again.
  if coalesce(p_price, 0) > 0 and coach_email is not null and lower(coach_email) = lower(pc.created_by) then
    return private_respond_internal(p_id, true);
  end if;
  return jsonb_build_object('status', case when coalesce(p_price, 0) = 0 then 'Scheduled' else 'Awaiting coach' end, 'coach_email', coach_email);
end $$;

create or replace function public.private_respond_internal(p_id text, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pc private_classes; chid text; due date; today date := (now() at time zone 'Asia/Manila')::date;
begin
  select * into pc from private_classes where id = p_id;
  if not p_accept then
    update private_classes set status = 'Declined by coach' where id = p_id;
    return jsonb_build_object('status', 'Declined by coach');
  end if;
  if pc.student_id is null then raise exception 'Pick the student first so the invoice goes to the right family.'; end if;
  due := greatest(today, pc.date - 2);
  insert into student_charges (legacy_id, student_id, description, due_date, amount_php)
    values ('private-' || pc.id, pc.student_id, pc.class_name || ' · ' || to_char(pc.date, 'Mon FMDD') || ' ' || to_char(pc.start_time, 'FMHH12:MI AM'), due, pc.rate_php)
    on conflict do nothing returning id into chid;
  if chid is null then select id into chid from student_charges where legacy_id = 'private-' || pc.id; end if;
  update private_classes set status = 'Awaiting payment', charge_id = chid where id = p_id;
  return jsonb_build_object('status', 'Awaiting payment', 'charge_id', chid);
end $$;

create or replace function public.private_respond(p_id text, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from private_classes where id = p_id and status = 'Awaiting coach' and (head_coach_id = my_coach_id() or has_role('admin'::portal_role)))
    then raise exception 'This class is not waiting for you.'; end if;
  return private_respond_internal(p_id, p_accept);
end $$;
grant execute on function public.private_approve(text, text, text, numeric) to authenticated;
grant execute on function public.private_respond(text, boolean) to authenticated;

-- Paid in full → the private class is confirmed.
create or replace function public.private_paid_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.charge_id is not null then
    update private_classes p set status = 'Scheduled' from charge_balances b
      where p.charge_id = new.charge_id and b.id = new.charge_id and b.balance_php <= 0 and p.status = 'Awaiting payment';
  end if;
  return new;
end $$;
create trigger private_paid after insert or update on public.finance_ledger for each row execute function private_paid_sync();

-- No payment, no private class: unpaid ones expire after the due date (2 days before the class).
create or replace function public.private_expire() returns void
language sql security definer set search_path = public as $$
  update student_charges c set amount_php = 0, description = c.description || ' (expired, not paid)'
    from private_classes p, charge_balances b
    where p.charge_id = c.id and b.id = c.id and p.status = 'Awaiting payment' and b.paid_php = 0 and c.due_date < (now() at time zone 'Asia/Manila')::date;
  update private_classes set status = 'Expired'
    where status = 'Awaiting payment' and charge_id in (select id from student_charges where description like '%(expired, not paid)');
  update private_classes set status = 'Expired'
    where status in ('Pending', 'Awaiting coach') and date < (now() at time zone 'Asia/Manila')::date;
$$;
select cron.schedule('shero-private-expire', '5 16 * * *', 'select public.private_expire()');

-- Requests waiting on the coach or on payment still hold the studio time.
create or replace function public.busy_times(p_from date, p_to date) returns table (date date, start_time time, end_time time, kind text)
language sql stable security definer set search_path = public as $$
  select date, start_time, end_time, 'Rental' from studio_rentals where date between p_from and p_to and status in ('Pending','Confirmed')
  union all select date, start_time, end_time, 'Private' from private_classes where date between p_from and p_to and status in ('Pending','Awaiting coach','Awaiting payment','Scheduled') and coalesce(location_type,'Inside') <> 'Outside'
  union all select start_date, start_time, end_time, 'Event' from special_events where start_date between p_from and p_to and status = 'Scheduled' and coalesce(location_type,'Inside') <> 'Outside';
$$;

-- Note: private_respond_internal and private_expire check the caller inside (see the live definitions).
