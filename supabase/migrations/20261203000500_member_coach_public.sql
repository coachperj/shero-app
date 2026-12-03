-- Member, coach and public access, plus push notification subscriptions.

-- Coach names for schedules (no pay details).
create or replace view public.coach_names as select id, name, color, active from public.coaches;
grant select on public.coach_names to authenticated;

create or replace function public.my_coach_id() returns text language sql stable security definer set search_path = public as $$
  select id from coaches where lower(email) = lower(auth.jwt() ->> 'email') and active limit 1;
$$;

-- ── Members ───────────────────────────────────────────
create policy "member send proof" on public.payment_proofs for insert to authenticated
  with check (status = 'Pending' and lower(submitted_by) = lower(auth.jwt() ->> 'email')
    and charge_id in (select id from student_charges where student_id in (select my_student_ids())));

create policy "member class requests" on public.family_class_requests for select to authenticated using (student_id in (select my_student_ids()));
create policy "member add class request" on public.family_class_requests for insert to authenticated
  with check (status = 'Pending' and student_id in (select my_student_ids()) and lower(email) = lower(auth.jwt() ->> 'email'));

create policy "member package requests" on public.family_package_requests for select to authenticated using (student_id in (select my_student_ids()));
create policy "member add package request" on public.family_package_requests for insert to authenticated
  with check (status = 'Pending' and student_id in (select my_student_ids()) and lower(email) = lower(auth.jwt() ->> 'email'));

create policy "member sign-ups" on public.family_activity_enrollments for select to authenticated using (student_id in (select my_student_ids()));
create policy "member add sign-up" on public.family_activity_enrollments for insert to authenticated with check (student_id in (select my_student_ids()));
create policy "member cancel sign-up" on public.family_activity_enrollments for delete to authenticated using (student_id in (select my_student_ids()));

create policy "member link requests" on public.family_link_requests for select to authenticated using (lower(email) = lower(auth.jwt() ->> 'email'));
create policy "member add link request" on public.family_link_requests for insert to authenticated
  with check (status = 'Pending' and lower(email) = lower(auth.jwt() ->> 'email'));

create policy "families read events" on public.special_events for select to authenticated using (family_visible and status = 'Scheduled');
create policy "families read extra training" on public.private_classes for select to authenticated using (family_visible and status <> 'Cancelled');
create policy "member read own orders" on public.merch_orders for select to authenticated using (lower(email) = lower(auth.jwt() ->> 'email'));

-- ── Coaches ───────────────────────────────────────────
create policy "coach own leave" on public.leave_requests for select to authenticated using (coach_id = my_coach_id());
create policy "coach add leave" on public.leave_requests for insert to authenticated with check (coach_id = my_coach_id() and status = 'Pending');
create policy "coach own availability" on public.availability_rules for select to authenticated using (coach_id = my_coach_id());
create policy "coach add availability" on public.availability_rules for insert to authenticated with check (coach_id = my_coach_id() and approval_status = 'Pending');
create policy "coach own privates" on public.private_classes for select to authenticated
  using (head_coach_id = my_coach_id() or my_coach_id() = any (assistant_coach_ids) or lower(created_by) = lower(auth.jwt() ->> 'email'));
create policy "coach request private" on public.private_classes for insert to authenticated
  with check (my_coach_id() is not null and status = 'Pending' and lower(created_by) = lower(auth.jwt() ->> 'email'));
create policy "coach read events" on public.special_events for select to authenticated using (my_coach_id() is not null);
create policy "coach read lessons" on public.class_lessons for select to authenticated using (my_coach_id() is not null);
create policy "coach read programs" on public.training_programs for select to authenticated using (my_coach_id() is not null);

-- ── Public pages (registration form and shop) ─────────
create policy "public reads packages" on public.packages for select to anon using (active);
create policy "public reads open classes" on public.class_slots for select to anon using (active and family_enrollment);
create policy "public reads shop" on public.merch_inventory for select to anon, authenticated using (active);
create policy "public registers" on public.registration_requests for insert to anon, authenticated
  with check (status = 'Pending' and student_id is null and charge_id is null and reviewed_by is null);
create policy "shop proof upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = 'shop');

-- Places a shop order at today's prices, checking stock. Unpaid orders hold stock for 3 days.
create or replace function public.place_order(p_name text, p_email text, p_mobile text, p_fulfillment text, p_address text, p_items jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare it jsonb; inv merch_inventory; lines jsonb := '[]'; total numeric := 0; used int; new_id text;
begin
  if coalesce(trim(p_name), '') = '' or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter your name and a valid email.'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into inv from merch_inventory where sku = it->>'sku' and active;
    if not found then raise exception 'An item in your cart is no longer available.'; end if;
    if (it->>'qty')::int < 1 or (it->>'qty')::int > 20 then raise exception 'Check the quantities in your cart.'; end if;
    select coalesce(sum((x->>'qty')::int), 0) into used from merch_orders o, jsonb_array_elements(o.items) x
      where x->>'sku' = inv.sku and (o.status in ('Paid','Ready for pickup','Shipped','Completed')
        or (o.status in ('Awaiting payment','For verification') and (o.expires_at is null or o.expires_at > now())));
    if inv.stock_added - used < (it->>'qty')::int then raise exception '% % has only % left.', inv.product, coalesce(inv.size, ''), greatest(inv.stock_added - used, 0); end if;
    lines := lines || jsonb_build_object('sku', inv.sku, 'qty', (it->>'qty')::int, 'price', inv.price_php, 'name', trim(inv.product || ' ' || coalesce(inv.size, '')));
    total := total + inv.price_php * (it->>'qty')::int;
  end loop;
  insert into merch_orders (name, email, mobile, fulfillment, address, items, total_php, status, expires_at)
    values (trim(p_name), lower(trim(p_email)), p_mobile, coalesce(p_fulfillment, 'Pickup'), p_address, lines, total, 'Awaiting payment', now() + interval '3 days')
    returning id into new_id;
  return new_id;
end $$;
grant execute on function public.place_order(text, text, text, text, text, jsonb) to anon, authenticated;

-- Customer sends their payment details for an unpaid order (the order id is only known to them).
create or replace function public.submit_order_payment(p_order text, p_proof text, p_reference text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_proof is not null and p_proof not like 'shop/' || p_order || '/%' then raise exception 'Upload the screenshot again.'; end if;
  update merch_orders set status = 'For verification', proof_path = coalesce(p_proof, proof_path), payment_reference = p_reference, payment_date = p_date
    where id = p_order and status = 'Awaiting payment';
  if not found then raise exception 'This order is no longer waiting for payment.'; end if;
end $$;
grant execute on function public.submit_order_payment(text, text, text, date) to anon, authenticated;

create or replace function public.order_status(p_order text) returns table (status text, total_php numeric, items jsonb, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select status, total_php, items, expires_at from merch_orders where id = p_order;
$$;
grant execute on function public.order_status(text) to anon, authenticated;

-- ── Push notifications ───────────────────────────────
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  email text not null,
  keys jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy "own push subscription" on public.push_subscriptions for all to authenticated
  using (lower(email) = lower(auth.jwt() ->> 'email')) with check (lower(email) = lower(auth.jwt() ->> 'email'));

-- Server-only values (push keys). No policies: only the server can read it.
create table if not exists public.server_secrets (key text primary key, value text not null);
alter table public.server_secrets enable row level security;

create policy "member read plans" on public.billing_plans for select to authenticated using (student_id in (select my_student_ids()));

create or replace function public.payment_info() returns text language sql stable security definer set search_path = public as $$
  select value from app_settings where key = 'payment_instructions';
$$;
grant execute on function public.payment_info() to anon, authenticated;

create policy "admin settings" on public.app_settings for all to authenticated using (has_role('admin'::portal_role)) with check (has_role('admin'::portal_role));
