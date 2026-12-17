-- Shop orders are held for 15 minutes (was 3 days). Unpaid holds are marked Expired every minute, which frees the stock.
-- Orders placed before this keep the expires_at they were given (3 days).

-- Stock used by other orders: sold, waiting for a payment check, or held by an unpaid order that hasn't expired.
create or replace function public.merch_used(p_sku text, p_except text default null) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum((x->>'qty')::int), 0)::int from merch_orders o, jsonb_array_elements(o.items) x
  where x->>'sku' = p_sku and o.id is distinct from p_except
    and (o.status in ('Paid','Ready for pickup','Shipped','Completed','For verification')
      or (o.status = 'Awaiting payment' and (o.expires_at is null or o.expires_at > now())));
$$;
revoke execute on function public.merch_used(text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.place_order(p_name text, p_email text, p_mobile text, p_fulfillment text, p_address text, p_items jsonb)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare it jsonb; inv merch_inventory; lines jsonb := '[]'; total numeric := 0; used int; new_id text; extra numeric; nm text; fees jsonb; fee numeric := 0;
  ful text := coalesce(nullif(p_fulfillment, ''), 'Pickup'); all_free boolean := true;
begin
  if coalesce(trim(p_name), '') = '' or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter your name and a valid email.'; end if;
  if length(regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g')) < 10 then raise exception 'Enter your mobile number.'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into inv from merch_inventory where sku = it->>'sku' and active;
    if not found then raise exception 'An item in your cart is no longer available.'; end if;
    if (it->>'qty')::int < 1 or (it->>'qty')::int > 20 then raise exception 'Check the quantities in your cart.'; end if;
    if not inv.free_shipping then all_free := false; end if;
    if not inv.preorder then
      used := merch_used(inv.sku);
      if inv.stock_added - used < (it->>'qty')::int then raise exception '% % has only % left.', inv.product, coalesce(inv.size, ''), greatest(inv.stock_added - used, 0); end if;
    end if;
    nm := nullif(trim(coalesce(it->>'personal_name', '')), '');
    extra := case when nm is not null and inv.personalize_php is not null then inv.personalize_php else 0 end;
    lines := lines || jsonb_build_object('sku', inv.sku, 'qty', (it->>'qty')::int, 'price', inv.price_php + extra,
      'name', trim(inv.product || ' ' || coalesce(inv.variant, '') || ' ' || coalesce(inv.color, '') || ' ' || coalesce(inv.size, '')) || case when nm is not null then ' · name: ' || nm else '' end,
      'personal_name', nm, 'preorder', inv.preorder, 'photo', inv.photo_path, 'free_shipping', inv.free_shipping, 'was', inv.compare_php);
    total := total + (inv.price_php + extra) * (it->>'qty')::int;
  end loop;
  if ful <> 'Pickup' then
    if coalesce(trim(p_address), '') = '' then raise exception 'Enter the delivery address.'; end if;
    if ful = 'Delivery' and all_free then fee := 0;
    else
      select value::jsonb into fees from app_settings where key = 'delivery_fees';
      if fees is null or not (fees ? ful) then raise exception 'Choose pickup or one of the delivery areas.'; end if;
      fee := case when all_free then 0 else (fees ->> ful)::numeric end;
    end if;
  end if;
  if fee > 0 then
    lines := lines || jsonb_build_object('sku', 'DELIVERY', 'qty', 1, 'price', fee, 'name', 'Delivery fee (' || replace(ful, 'Delivery · ', '') || ')');
    total := total + fee;
  end if;
  insert into merch_orders (name, email, mobile, fulfillment, address, items, total_php, status, expires_at)
    values (trim(p_name), lower(trim(p_email)), p_mobile, ful, p_address, lines, total, 'Awaiting payment', now() + interval '15 minutes')
    returning id into new_id;
  return new_id;
end $function$;

-- Sending the payment screenshot. In time: accepted. Late (someone paid just after the 15 minutes):
-- still accepted if the items are still in stock, otherwise the customer is told to message SHERO.
create or replace function public.submit_order_payment(p_order text, p_proof text, p_reference text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare o merch_orders; x jsonb; inv merch_inventory;
begin
  if p_proof is not null and p_proof not like 'shop/' || p_order || '/%' then raise exception 'Upload the screenshot again.'; end if;
  select * into o from merch_orders where id = p_order for update;
  if not found or o.status not in ('Awaiting payment', 'Expired') then raise exception 'This order is no longer waiting for payment.'; end if;
  if o.status = 'Expired' or (o.expires_at is not null and o.expires_at <= now()) then
    for x in select * from jsonb_array_elements(o.items) loop
      select * into inv from merch_inventory where sku = x->>'sku';
      if found and not coalesce(inv.preorder, false) and inv.stock_added - merch_used(inv.sku, o.id) < (x->>'qty')::int then
        raise exception 'Time ran out and % % sold out in the meantime. If you already paid, message SHERO at info@shero.com.ph and we will sort it out.', inv.product, coalesce(inv.size, '');
      end if;
    end loop;
  end if;
  update merch_orders set status = 'For verification', proof_path = coalesce(p_proof, proof_path), payment_reference = p_reference, payment_date = p_date
    where id = p_order;
end $$;
grant execute on function public.submit_order_payment(text, text, text, date) to anon, authenticated;

-- Server side: unpaid holds past their time become Expired (stock is already free once expires_at passes).
create or replace function public.shop_expire() returns void
language sql security definer set search_path = public as $$
  update merch_orders set status = 'Expired' where status = 'Awaiting payment' and expires_at is not null and expires_at <= now();
$$;
revoke execute on function public.shop_expire() from public, anon, authenticated;
select cron.schedule('shero-shop-expire', '* * * * *', 'select public.shop_expire()');

-- The order page also gets the server's clock, so the countdown is right even if the phone's clock is off.
create or replace function public.order_info(p_order text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('status', status, 'total_php', total_php, 'items', items, 'expires_at', expires_at, 'fulfillment', fulfillment, 'now', now())
  from merch_orders where id = p_order;
$$;
grant execute on function public.order_info(text) to anon, authenticated;
notify pgrst, 'reload schema';
