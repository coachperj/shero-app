-- Pickup is off (Dec 2026): every shop order ships via J&T.
-- app_settings 'free_shipping_until' (a date): until then every order ships free (Perj: free J&T shipping until Dec 31).
insert into app_settings(key, value) values ('free_shipping_until', '2026-12-31') on conflict (key) do update set value = excluded.value;
create policy "public reads free shipping promo" on app_settings for select to anon, authenticated using (key = 'free_shipping_until');

CREATE OR REPLACE FUNCTION public.place_order(p_name text, p_email text, p_mobile text, p_fulfillment text, p_address text, p_items jsonb)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare it jsonb; inv merch_inventory; lines jsonb := '[]'; total numeric := 0; used int; new_id text; extra numeric; nm text; fees jsonb; fee numeric := 0;
  ful text := coalesce(nullif(p_fulfillment, ''), 'Delivery'); all_free boolean := true; promo text;
begin
  if coalesce(trim(p_name), '') = '' or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter your name and a valid email.'; end if;
  if length(regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g')) < 10 then raise exception 'Enter your mobile number.'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'Your cart is empty.'; end if;
  if ful = 'Pickup' then raise exception 'Pickup is not available right now. Every order ships via J&T.'; end if;
  select value into promo from app_settings where key = 'free_shipping_until';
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
  if promo ~ '^\d{4}-\d{2}-\d{2}$' and promo::date >= (now() at time zone 'Asia/Manila')::date then all_free := true; end if;
  if coalesce(trim(p_address), '') = '' then raise exception 'Enter the delivery address.'; end if;
  if ful = 'Delivery' and all_free then fee := 0;
  else
    select value::jsonb into fees from app_settings where key = 'delivery_fees';
    if fees is null or not (fees ? ful) then raise exception 'Choose one of the delivery areas.'; end if;
    fee := case when all_free then 0 else (fees ->> ful)::numeric end;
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
notify pgrst, 'reload schema';
