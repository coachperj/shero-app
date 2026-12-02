-- Helper: does the signed-in user hold this portal role?
create or replace function has_role(r portal_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from portal_access
    where lower(email) = lower(auth.jwt() ->> 'email') and role = r and active);
$$;

-- People can see which portals they have.
create policy "read own access" on portal_access for select to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email'));

-- Staff (admin, finance) can read everything for now; per-portal write rules come next.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' and tablename not in ('portal_access','app_settings') loop
    execute format('create policy "staff read" on public.%I for select to authenticated using (has_role(''admin'') or has_role(''finance''))', t.tablename);
  end loop;
end $$;

-- Members: their own students and those students' records.
create or replace function my_student_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select id from students where lower(auth.jwt() ->> 'email') = any (select lower(x) from unnest(guardian_emails || student_emails) x);
$$;
create policy "member read students" on students for select to authenticated using (id in (select my_student_ids()));
create policy "member read charges" on student_charges for select to authenticated using (student_id in (select my_student_ids()));
create policy "member read ledger" on finance_ledger for select to authenticated using (charge_id in (select id from student_charges where student_id in (select my_student_ids())));
create policy "member read roster" on student_roster for select to authenticated using (student_id in (select my_student_ids()));
create policy "member read attendance" on student_attendance for select to authenticated using (student_id in (select my_student_ids()));
create policy "member read proofs" on payment_proofs for select to authenticated using (charge_id in (select id from student_charges where student_id in (select my_student_ids())));
create policy "everyone reads announcements" on family_announcements for select to authenticated using (active);
create policy "everyone reads schedule" on class_slots for select to authenticated using (true);
create policy "everyone reads overrides" on schedule_overrides for select to authenticated using (true);
create policy "everyone reads blackouts" on day_blackouts for select to authenticated using (true);
create policy "everyone reads packages" on packages for select to authenticated using (active);

-- Coaches: their own profile and time logs (time in/out goes through coach_clock()).
create policy "coach read self" on coaches for select to authenticated using (lower(email) = lower(auth.jwt() ->> 'email'));
create policy "coach read own logs" on coach_time_logs for select to authenticated
  using (coach_id in (select id from coaches where lower(email) = lower(auth.jwt() ->> 'email')));

-- Settings are only read by security-definer functions.
revoke all on app_settings from anon, authenticated;

revoke execute on function has_role(portal_role) from anon, public;
revoke execute on function my_student_ids() from anon, public;
grant execute on function has_role(portal_role) to authenticated;
grant execute on function my_student_ids() to authenticated;
