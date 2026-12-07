-- Trial classes: families book one beginner class, pay ₱700 up front by QR, admin confirms.
alter table public.class_slots add column if not exists trial boolean not null default false,
  add column if not exists trial_min_age int, add column if not exists trial_max_age int;
update public.class_slots set trial = true, trial_min_age = 4 where id = 'SH-67CB0829';                 -- Wed 4-5 PM beginner
update public.class_slots set trial = true, trial_max_age = 8 where id in ('SH-DD6F21B2', 'SH-5B858552'); -- Sat/Sun 2-3 PM Taekis, 8 and below
update public.class_slots set trial = true, trial_min_age = 9 where id in ('SH-451C5309', 'SH-E2450678'); -- Sat/Sun 3-4 PM beginner, 9 and up
insert into public.app_settings (key, value) values ('trial_price', '700') on conflict (key) do nothing;

create table if not exists public.trial_bookings (
  id text primary key default gen_random_uuid()::text,
  slot_id text references public.class_slots(id),
  class_date date not null,
  class_label text,
  student_name text not null,
  birth_date date,
  belt text,
  guardian_name text,
  relationship text,
  email text not null,
  mobile text not null,
  notes text,
  amount_php numeric not null default 700,
  proof_path text,
  payment_reference text,
  payment_date date,
  waiver_name text, waiver_signed_at timestamptz, waiver_text text,
  status text not null default 'For verification', -- For verification | Confirmed | Rejected | Attended | No-show | Invited | Cancelled
  reviewed_by text, reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.trial_bookings enable row level security;
create policy "staff trials" on public.trial_bookings for all to authenticated using (has_role('admin') or has_role('finance')) with check (has_role('admin') or has_role('finance'));
grant select, insert, update on public.trial_bookings to authenticated;

create policy "trial proof upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = 'trial');

-- Public: open trial classes for the next 4 weeks (skips cancelled dates).
create or replace function public.trial_options() returns table (slot_id text, class_date date, label text, start_time time, end_time time, min_age int, max_age int, price numeric)
language sql stable security definer set search_path = public as $$
  select s.id, d::date, s.class_name, s.start_time, s.end_time, s.trial_min_age, s.trial_max_age,
         coalesce((select value from app_settings where key = 'trial_price'), '700')::numeric
  from class_slots s cross join generate_series((now() at time zone 'Asia/Manila')::date + 1, (now() at time zone 'Asia/Manila')::date + 28, interval '1 day') d
  where s.active and s.trial and extract(dow from d) = s.day_of_week
    and not exists (select 1 from schedule_overrides o where o.slot_id = s.id and o.date = d::date and o.status in ('Cancelled', 'Deleted'))
  order by 2, 4;
$$;
grant execute on function public.trial_options() to anon, authenticated;

-- Public: book a trial with the payment screenshot already uploaded.
create or replace function public.book_trial(p_id text, p_slot text, p_date date, p_student text, p_birth date, p_belt text, p_guardian text, p_relationship text,
  p_email text, p_mobile text, p_notes text, p_proof text, p_reference text, p_paid date, p_waiver_name text, p_waiver_text text)
returns void language plpgsql security definer set search_path = public as $$
declare o record; yrs int;
begin
  select * into o from trial_options() t where t.slot_id = p_slot and t.class_date = p_date;
  if not found then raise exception 'That trial class is not available. Please pick another date.'; end if;
  if p_proof is null or p_proof not like 'trial/' || p_id || '/%' then raise exception 'Please upload your payment screenshot.'; end if;
  if coalesce(trim(p_student), '') = '' or p_email !~ '@' or coalesce(trim(p_mobile), '') = '' then raise exception 'Please fill in the student name, email and mobile number.'; end if;
  if p_birth is not null then
    yrs := extract(year from age(p_date, p_birth));
    if (o.min_age is not null and yrs < o.min_age) or (o.max_age is not null and yrs > o.max_age) then raise exception 'This class is for a different age group. Please pick the class that fits the student''s age.'; end if;
  end if;
  insert into trial_bookings (id, slot_id, class_date, class_label, student_name, birth_date, belt, guardian_name, relationship, email, mobile, notes, amount_php,
    proof_path, payment_reference, payment_date, waiver_name, waiver_signed_at, waiver_text)
  values (p_id, p_slot, p_date, o.label, trim(p_student), p_birth, p_belt, p_guardian, p_relationship, lower(trim(p_email)), p_mobile, p_notes, o.price,
    p_proof, p_reference, p_paid, p_waiver_name, case when p_waiver_name is not null then now() end, p_waiver_text);
end $$;
grant execute on function public.book_trial(text, text, date, text, date, text, text, text, text, text, text, text, text, date, text, text) to anon, authenticated;
