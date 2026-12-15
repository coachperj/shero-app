-- Checkout: mobile number is required; each order line keeps its product photo (for the order page and emails).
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
      select coalesce(sum((x->>'qty')::int), 0) into used from merch_orders o, jsonb_array_elements(o.items) x
        where x->>'sku' = inv.sku and (o.status in ('Paid','Ready for pickup','Shipped','Completed')
          or (o.status in ('Awaiting payment','For verification') and (o.expires_at is null or o.expires_at > now())));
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
    values (trim(p_name), lower(trim(p_email)), p_mobile, ful, p_address, lines, total, 'Awaiting payment', now() + interval '3 days')
    returning id into new_id;
  return new_id;
end $function$;
notify pgrst, 'reload schema';

-- The order page: same as order_status, plus pickup or delivery.
create or replace function public.order_info(p_order text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('status', status, 'total_php', total_php, 'items', items, 'expires_at', expires_at, 'fulfillment', fulfillment)
  from merch_orders where id = p_order;
$$;
grant execute on function public.order_info(text) to anon, authenticated;
