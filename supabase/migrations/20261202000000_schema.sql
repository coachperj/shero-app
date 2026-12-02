-- SHERO database schema (Supabase / Postgres), draft 1, 2026-12-02
-- IDs are text so the Sheet's existing IDs (e.g. SH-41BB7A12, demo-student-ara) carry over unchanged.
-- Translated from the Google Sheet tabs used by the Apps Script (Code.gs, Portals.gs,
-- Membership.gs, Merchandise.gs). Each table notes the Sheet tab it replaces.
-- Coaches and students are linked by id here; the Sheet linked many of them by name,
-- so the migration script maps names to ids.
-- Row-level security is switched on for every table at the end; policies are in 20261202000200_security.sql.

create extension if not exists pgcrypto;

-- ---------- people and access ----------
create type portal_role as enum ('admin','finance','coach','member');

-- Replaces Portal_Access. Sign-in itself is handled by Supabase Auth (email + Google).
create table portal_access (
  id text primary key default gen_random_uuid()::text,
  email text not null,
  role portal_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (email, role)
);

-- Coaches
create table coaches (
  id text primary key default gen_random_uuid()::text,
  name text not null unique,
  email text,
  role text,
  rate_per_session_php numeric(10,2),
  monthly_rate_php numeric(10,2),
  qualifications text[] not null default '{}',
  color text check (color ~* '^#[0-9a-f]{6}$'),
  notes text,
  active boolean not null default true
);

-- Students
create table students (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  belt text,
  birth_date date,
  guardian_emails text[] not null default '{}',
  student_emails text[] not null default '{}',
  contact_name text, contact_mobile text,
  emergency_name text, emergency_mobile text, emergency_relation text,
  active boolean not null default true
);

-- Family_Requests (parent asks to be linked to a student)
create table family_link_requests (
  id text primary key default gen_random_uuid()::text,
  email text not null,
  student_name text,
  student_id text references students(id),
  link_type text,
  status text not null default 'Pending',
  submitted_at timestamptz not null default now()
);

-- ---------- schedule ----------
-- Weekly_Schedule
create table class_slots (
  id text primary key default gen_random_uuid()::text,
  group_id text,                          -- series id (several weekdays of one class)
  day_of_week smallint not null check (day_of_week between 0 and 6),  -- 0 = Sunday
  class_name text not null,
  start_time time not null,
  end_time time not null,
  head_coach_id text references coaches(id),
  assistant_coach_ids text[] not null default '{}',
  required_qualification text,
  location_type text check (location_type in ('Inside','Outside')),
  external_venue text,
  family_enrollment boolean not null default false,
  registration_label text,
  active boolean not null default true
);

-- Schedule_Overrides (one date of a weekly class: sub, cancel, edit)
create table schedule_overrides (
  id text primary key default gen_random_uuid()::text,
  date date not null,
  slot_id text not null references class_slots(id),
  head_coach_id text references coaches(id),
  assistant_coach_ids text[],
  team_override boolean not null default false,
  status text not null default 'Scheduled',   -- Scheduled | Cancelled | Deleted
  reason text,
  edit_name text, edit_start time, edit_end time, edit_location text, edit_venue text,
  updated_at timestamptz not null default now(),
  unique (date, slot_id)
);

-- Private_Classes (private and extra training sessions)
create table private_classes (
  id text primary key default gen_random_uuid()::text,
  series_id text,
  date date not null,
  start_time time not null, end_time time not null,
  class_name text not null,
  student_name text,
  session_type text,                       -- Private | Extra
  status text not null default 'Scheduled', -- Pending | Scheduled | Completed | Cancelled
  head_coach_id text references coaches(id),
  assistant_coach_ids text[] not null default '{}',
  rate_php numeric(10,2), coach_rate_php numeric(10,2),
  location_type text, external_venue text,
  family_visible boolean not null default false,
  notes text, created_by text,
  updated_at timestamptz not null default now()
);

-- Studio_Rentals
create table studio_rentals (
  id text primary key default gen_random_uuid()::text,
  series_id text,
  date date not null,
  start_time time not null, end_time time not null,
  client_name text not null,
  activity text,
  status text not null default 'Scheduled',
  rate_per_hour_php numeric(10,2), total_php numeric(10,2), paid_php numeric(10,2) default 0,
  notes text
);

-- Special_Events
create table special_events (
  id text primary key default gen_random_uuid()::text,
  event_type text, title text not null,
  start_date date not null, end_date date,
  start_time time, end_time time,
  venue text, location_type text, external_venue text,
  participating_coach_ids text[] not null default '{}',
  family_visible boolean not null default false,
  family_enrollment boolean not null default false,
  status text not null default 'Scheduled',
  notes text
);

-- Day_Blackouts (studio closed)
create table day_blackouts (
  id text primary key default gen_random_uuid()::text,
  date date not null unique,
  status text, reason text
);

-- ---------- coaches: requests, time, payroll ----------
-- Availability_Rules (schedule preferences)
create table availability_rules (
  id text primary key default gen_random_uuid()::text,
  coach_id text not null references coaches(id),
  start_date date not null, end_date date not null,
  days_of_week smallint[] not null,
  start_time time, end_time time,
  status text not null check (status in ('Available','Unavailable')),
  approval_status text not null default 'Pending',
  active boolean not null default true,
  notes text
);

-- Leave_Requests
create table leave_requests (
  id text primary key default gen_random_uuid()::text,
  coach_id text not null references coaches(id),
  start_date date not null, end_date date not null,
  reason text,
  status text not null default 'Pending',
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz
);

-- Attendance (coach attendance per class)
create table coach_attendance (
  id text primary key default gen_random_uuid()::text,
  date date not null,
  slot_id text references class_slots(id),
  coach_id text not null references coaches(id),
  status text not null,
  notes text,
  recorded_at timestamptz not null default now()
);

-- Coach_Time_Logs (GPS time in / out)
create table coach_time_logs (
  id text primary key default gen_random_uuid()::text,
  coach_id text not null references coaches(id),
  date date not null,
  time_in timestamptz, time_out timestamptz,
  lat_in double precision, lng_in double precision, accuracy_in_m real,
  lat_out double precision, lng_out double precision, accuracy_out_m real,
  updated_at timestamptz not null default now()
);

-- Payroll (saved runs)
create table payroll_runs (
  id text primary key default gen_random_uuid()::text,
  period_start date not null, period_end date not null,
  coach_id text not null references coaches(id),
  regular_sessions int not null default 0,
  private_sessions int not null default 0,
  extra_sessions int not null default 0,
  pay_basis text, rate_php numeric(10,2),
  total_php numeric(12,2) not null,
  status text not null default 'Draft'
);

-- ---------- training content ----------
create table training_programs (       -- Training_Programs
  id text primary key default gen_random_uuid()::text,
  month text not null, program_name text not null, objectives text, status text
);
create table lesson_sessions (         -- Lesson_Sessions
  id text primary key default gen_random_uuid()::text,
  date date not null, slot_id text references class_slots(id), lesson_plan text, status text
);
create table class_lessons (           -- Class_Lessons (files move to Supabase Storage)
  id text primary key default gen_random_uuid()::text,
  slot_id text references class_slots(id),
  cadence text, period_start date, title text, plan text,
  file_path text, file_name text
);

-- ---------- students in classes ----------
create table student_roster (          -- Student_Roster
  id text primary key default gen_random_uuid()::text,
  student_id text not null references students(id),
  slot_id text not null references class_slots(id),
  start_date date not null, end_date date
);
create table student_attendance (      -- Student_Attendance (marked by Admin for now)
  id text primary key default gen_random_uuid()::text,
  student_id text not null references students(id),
  slot_id text references class_slots(id),
  date date not null,
  status text not null check (status in ('Present','Absent','Late','Excused')),
  unique (student_id, slot_id, date)
);
create table student_notes (           -- Student_Notes
  id text primary key default gen_random_uuid()::text,
  target_type text not null check (target_type in ('Student','Class')),
  target_id text not null,
  date date not null, note text not null, author text
);

-- ---------- registration and family requests ----------
create table registration_requests (   -- Registration_Requests
  id text primary key default gen_random_uuid()::text,
  submitted_at timestamptz not null default now(),
  email text not null,
  first_name text, middle_name text, last_name text, athlete text,
  birth_date date, belt text,
  contact text, mobile text, relationship text, guardian_relation text,
  emergency_name text, emergency_mobile text, emergency_relation text,
  package_id text, package text, price_php numeric(10,2), price_details text,
  preferred_start date, preferred_class_ids text[], preferred_class_labels text[],
  notes text, consent_at timestamptz,
  status text not null default 'Pending',
  reviewed_by text, reviewed_at timestamptz,
  enrollment_plan jsonb,
  student_id text references students(id),
  enrollment_ids text[], charge_id text,
  receipt_email_status text, enrollment_email_status text
);
create table family_class_requests (   -- Family_Class_Requests
  id text primary key default gen_random_uuid()::text,
  email text not null,
  student_id text not null references students(id),
  slot_id text references class_slots(id),
  date date, class_name text,
  status text not null default 'Pending',
  requested_at timestamptz not null default now(), reviewed_at timestamptz
);
create table family_activity_enrollments (  -- Family_Activity_Enrollments (events, extra training)
  id text primary key default gen_random_uuid()::text,
  student_id text not null references students(id),
  activity_id text not null,
  kind text not null,
  date date, title text,
  enrolled_at timestamptz not null default now()
);
create table family_announcements (    -- Family_Announcements
  id text primary key default gen_random_uuid()::text,
  title text not null, message text not null,
  start_date date not null, end_date date,
  pinned boolean not null default false,
  instagram_url text,
  active boolean not null default true
);

-- ---------- billing ----------
-- SHERO_PACKAGES was hard-coded in the script; it becomes a table Admin can edit.
create table packages (
  id text primary key,
  name text not null,
  price_php numeric(10,2) not null,
  cadence text not null,                 -- e.g. 'per month'
  details text,
  active boolean not null default true
);
create table billing_plans (           -- Billing_Plans
  id text primary key default gen_random_uuid()::text,
  student_id text not null references students(id),
  package_id text references packages(id),
  description text not null,
  amount_php numeric(10,2) not null,
  first_due date not null, last_due date,
  renewal_day smallint check (renewal_day between 1 and 31),
  invoice_email text,
  active boolean not null default true
);
create table family_package_requests ( -- Family_Package_Requests
  id text primary key default gen_random_uuid()::text,
  student_id text not null references students(id),
  email text not null,
  package_id text references packages(id),
  slot_id text references class_slots(id),
  session_date date, effective_date date, renewal_day smallint,
  status text not null default 'Pending',
  requested_at timestamptz not null default now()
);
create table student_charges (         -- Student_Charges
  id text primary key default gen_random_uuid()::text,
  legacy_id text unique,                 -- e.g. 'monthly-<student>-<yyyy-mm>' from the Sheet
  student_id text not null references students(id),
  billing_plan_id text references billing_plans(id),
  description text not null,
  due_date date not null,
  amount_php numeric(10,2) not null,
  invoice_sent_at timestamptz, invoice_sent_to text
);
create table finance_ledger (          -- Finance_Ledger
  id text primary key default gen_random_uuid()::text,
  type text not null,                    -- Payment | Adjustment | Income | Expense
  charge_id text references student_charges(id),
  date date not null,
  category text, description text,
  amount_php numeric(12,2) not null,
  reference text
);
create table payment_proofs (          -- Payment_Proofs (screenshots move to Supabase Storage)
  id text primary key default gen_random_uuid()::text,
  charge_id text not null references student_charges(id),
  submitted_by text not null,
  amount_php numeric(10,2) not null,
  payment_date date, reference text,
  file_path text, file_name text,
  status text not null default 'Pending',
  submitted_at timestamptz not null default now()
);

-- Balance per charge, replacing portalChargeView_()
create view charge_balances as
select c.*,
  coalesce(sum(l.amount_php) filter (where l.type = 'Payment'), 0) as paid_php,
  c.amount_php - coalesce(sum(l.amount_php) filter (where l.type = 'Payment'), 0) as balance_php
from student_charges c
left join finance_ledger l on l.charge_id = c.id
group by c.id;

-- ---------- merchandise ----------
create table merch_inventory (         -- Merch_Inventory
  sku text primary key,
  product text not null, variant text,
  product_type text, color text, size text, photo_path text,
  price_php numeric(10,2) not null,
  stock_added int not null default 0,
  low_stock int not null default 0,
  active boolean not null default true
);
create table merch_orders (            -- Merch_Orders
  id text primary key default gen_random_uuid()::text,
  legacy_id text unique,
  request_id text unique,
  name text not null, email text not null, mobile text,
  fulfillment text, address text,
  items jsonb not null,                  -- was Items_JSON
  total_php numeric(10,2) not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  status text not null default 'Pending',
  invoice_status text,
  proof_path text, payment_reference text, payment_date date,
  ledger_status text
);

-- ---------- helpful indexes ----------
create index on schedule_overrides (date);
create index on private_classes (date);
create index on studio_rentals (date);
create index on coach_time_logs (coach_id, date);
create index on student_roster (student_id);
create index on student_attendance (date);
create index on student_charges (student_id, due_date);
create index on finance_ledger (charge_id);
create index on payment_proofs (status);

-- Studio settings (replaces Script Properties such as SHERO_GPS_LAT / SHERO_GPS_LNG)
create table app_settings (key text primary key, value text not null);

-- Lock every table by default.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
alter view charge_balances set (security_invoker = true);
