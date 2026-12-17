-- App sign-ups with no student become a Lead in Admin → Members → Leads (once per email).
-- Leads are inactive, so the person's app stays "no student yet" (no Feed) and daily emails, attendance and staff lists skip them.
-- Name: their shop order name if they ordered, else the part of the email before @ (updated when they place an order).
create or replace function public.signup_lead(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email)); nm text;
begin
  if e is null or e = '' or e like '%.local' then return; end if;
  if exists (select 1 from portal_access where lower(email) = e and active and role <> 'member') then return; end if; -- staff
  if exists (select 1 from students s where e in (select lower(x) from unnest(s.guardian_emails || s.student_emails) x)) then return; end if;
  if exists (select 1 from notification_log where key = 'lead:' || e) then return; end if; -- already made once (kept deleted if staff deleted it)
  insert into notification_log (key) values ('lead:' || e);
  select name into nm from merch_orders where lower(email) = e order by created_at desc limit 1;
  insert into students (name, guardian_emails, active, member_status)
    values (coalesce(nullif(trim(nm), ''), split_part(e, '@', 1)), array[e], false, 'Lead');
end $$;
revoke execute on function public.signup_lead(text) from public, anon, authenticated;

create or replace function public.claim_member() returns boolean
language plpgsql security definer set search_path = public as $$
declare e text := lower(auth.jwt() ->> 'email');
begin
  if e is null or e = '' then return false; end if;
  insert into portal_access (email, role, active) values (e, 'member', true) on conflict (email, role) do nothing;
  perform signup_lead(e);
  return exists (select 1 from portal_access where lower(email) = e and active);
end $$;
grant execute on function public.claim_member() to authenticated;

-- A lead still named after their email gets their real name from their first shop order.
create or replace function public.lead_name_from_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update students set name = new.name
    where member_status = 'Lead' and not active and lower(new.email) = any(guardian_emails)
      and upper(name) = upper(split_part(lower(new.email), '@', 1));
  return new;
end $$;
create or replace trigger merch_orders_lead_name after insert on merch_orders for each row execute function lead_name_from_order();

-- Existing sign-ups with no student.
select signup_lead(email) from portal_access where role = 'member' and active;
