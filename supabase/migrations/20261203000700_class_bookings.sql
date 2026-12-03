-- Members book classes from the calendar. A booking uses a package session, or adds a single-class invoice.
-- Automatic family emails (birthdays, anniversaries, sessions left) stay off until SHERO switches them on at go-live.
insert into public.app_settings (key, value) values ('auto_emails', 'off'), ('dropin_price', '700') on conflict (key) do nothing;

create table if not exists public.class_bookings (
  id text primary key default gen_random_uuid()::text,
  student_id text not null references public.students(id),
  slot_id text not null references public.class_slots(id),
  date date not null,
  status text not null default 'Booked',
  covered_by text,
  charge_id text,
  booked_by text,
  created_at timestamptz not null default now(),
  unique (student_id, slot_id, date)
);
alter table public.class_bookings enable row level security;
create policy "member read bookings" on public.class_bookings for select to authenticated using (student_id in (select my_student_ids()));
create policy "staff bookings" on public.class_bookings for all to authenticated
  using (has_role('admin'::portal_role) or has_role('finance'::portal_role)) with check (has_role('admin'::portal_role) or has_role('finance'::portal_role));
create policy "coach read bookings" on public.class_bookings for select to authenticated using (my_coach_id() is not null);

-- Sessions used in a plan's current period: classes attended plus classes booked on the plan (each class counted once).
create or replace function public.plan_usage(p_plan text, p_date date)
returns table (period_start date, period_end date, included int, used int)
language plpgsql stable security definer set search_path = public as $$
declare p billing_plans; k packages; s date; e date; d int; last_ch date;
begin
  select * into p from billing_plans where id = p_plan;
  if not found then return; end if;
  select * into k from packages where id = p.package_id;
  if k.sessions_included is null then return; end if;
  if k.cadence ilike 'monthly%' then
    d := least(coalesce(p.renewal_day, extract(day from p.first_due)::int, 1), 28);
    s := make_date(extract(year from p_date)::int, extract(month from p_date)::int, d);
    if s > p_date then s := (s - interval '1 month')::date; end if;
    if p.first_due is not null and s < p.first_due then s := p.first_due; end if;
    e := (s + interval '1 month')::date;
  else
    select max(due_date) into last_ch from student_charges where billing_plan_id = p.id and due_date <= p_date;
    s := coalesce(last_ch, p.first_due, p_date); e := 'infinity';
  end if;
  return query select s, e, k.sessions_included, (select count(*)::int from (
    select a.slot_id, a.date from student_attendance a where a.student_id = p.student_id and a.date >= s and a.date < e and a.status in ('Present', 'Late')
    union
    select b.slot_id, b.date from class_bookings b where b.student_id = p.student_id and b.covered_by = p.id and b.status = 'Booked' and b.date >= s and b.date < e) x);
end $$;
revoke execute on function public.plan_usage(text, date) from public, anon, authenticated;

-- The package with the most sessions left for a student on a date.
create or replace function public.booking_cover(p_student text, p_date date)
returns table (plan_id text, plan_name text, left_count int)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(k.name, p.description), u.included - u.used
  from billing_plans p left join packages k on k.id = p.package_id
  cross join lateral plan_usage(p.id, p_date) u
  where p.student_id = p_student and p.active and (p.first_due is null or p.first_due <= p_date)
  order by u.included - u.used desc limit 1;
$$;
revoke execute on function public.booking_cover(text, date) from public, anon, authenticated;

-- What booking a class would cost, shown before the family confirms.
create or replace function public.booking_quote(p_student text, p_date date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c record;
begin
  if not (p_student in (select my_student_ids()) or has_role('admin'::portal_role)) then raise exception 'Not your student.'; end if;
  select * into c from booking_cover(p_student, p_date);
  return jsonb_build_object('plan', c.plan_name, 'left', c.left_count, 'covered', coalesce(c.left_count, 0) > 0,
    'price', coalesce((select value::numeric from app_settings where key = 'dropin_price'), 700));
end $$;
grant execute on function public.booking_quote(text, date) to authenticated;

create or replace function public.book_class(p_student text, p_slot text, p_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sl class_slots; c record; price numeric; bid text; chid text; today date := (now() at time zone 'Asia/Manila')::date;
begin
  if not (p_student in (select my_student_ids()) or has_role('admin'::portal_role)) then raise exception 'You can only book for your own family.'; end if;
  select * into sl from class_slots where id = p_slot and active;
  if not found or extract(dow from p_date)::int <> sl.day_of_week then raise exception 'That class is not on this day.'; end if;
  if p_date < today or (p_date = today and sl.start_time <= (now() at time zone 'Asia/Manila')::time) then raise exception 'That class has already started.'; end if;
  if exists (select 1 from schedule_overrides where slot_id = p_slot and date = p_date and status = 'Cancelled') then raise exception 'That class is cancelled.'; end if;
  if exists (select 1 from class_bookings where student_id = p_student and slot_id = p_slot and date = p_date and status = 'Booked') then raise exception 'Already booked.'; end if;
  select * into c from booking_cover(p_student, p_date);
  insert into class_bookings (student_id, slot_id, date, status, covered_by, booked_by)
    values (p_student, p_slot, p_date, 'Booked', case when coalesce(c.left_count, 0) > 0 then c.plan_id end, auth.jwt() ->> 'email')
    on conflict (student_id, slot_id, date) do update set status = 'Booked', covered_by = excluded.covered_by, charge_id = null, booked_by = excluded.booked_by, created_at = now()
    returning id into bid;
  if coalesce(c.left_count, 0) > 0 then
    return jsonb_build_object('id', bid, 'covered', true, 'plan', c.plan_name, 'left', c.left_count - 1);
  end if;
  price := coalesce((select value::numeric from app_settings where key = 'dropin_price'), 700);
  insert into student_charges (legacy_id, student_id, description, due_date, amount_php)
    values ('booking-' || bid || '-' || floor(extract(epoch from now()))::text, p_student,
      'Class booking · ' || initcap(sl.class_name) || ' · ' || to_char(p_date, 'Mon FMDD'), p_date, price)
    returning id into chid;
  update class_bookings set charge_id = chid where id = bid;
  return jsonb_build_object('id', bid, 'covered', false, 'charge_id', chid, 'amount', price);
end $$;
grant execute on function public.book_class(text, text, date) to authenticated;

-- Families can cancel until the class starts. An unpaid booking invoice is taken off.
create or replace function public.cancel_booking(p_id text) returns void
language plpgsql security definer set search_path = public as $$
declare b class_bookings; sl class_slots; paid numeric;
begin
  select * into b from class_bookings where id = p_id;
  if not found or not (b.student_id in (select my_student_ids()) or has_role('admin'::portal_role)) then raise exception 'Booking not found.'; end if;
  select * into sl from class_slots where id = b.slot_id;
  if b.date < (now() at time zone 'Asia/Manila')::date or (b.date = (now() at time zone 'Asia/Manila')::date and sl.start_time <= (now() at time zone 'Asia/Manila')::time) then
    raise exception 'This class has already started.'; end if;
  update class_bookings set status = 'Cancelled' where id = p_id;
  if b.charge_id is not null then
    select paid_php into paid from charge_balances where id = b.charge_id;
    if coalesce(paid, 0) = 0 and not exists (select 1 from payment_proofs where charge_id = b.charge_id) then
      update class_bookings set charge_id = null where id = p_id;
      update student_charges set amount_php = 0, description = description || ' (cancelled)' where id = b.charge_id;
    end if;
  end if;
end $$;
grant execute on function public.cancel_booking(text) to authenticated;
