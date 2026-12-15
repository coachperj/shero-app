-- How many are left of each in-stock item (not pre-order), for "N left" under each size in the shop.
create or replace function public.shop_stock() returns table(sku text, left_qty int)
language sql stable security definer set search_path = public as $$
  with used as (
    select it->>'sku' sku, sum((it->>'qty')::int) n
    from merch_orders o, jsonb_array_elements(o.items) it
    where o.status in ('Paid','Ready for pickup','Shipped','Completed','For verification')
       or (o.status = 'Awaiting payment' and (o.expires_at is null or o.expires_at > now()))
    group by 1)
  select i.sku, greatest(0, i.stock_added - coalesce(u.n, 0))::int from merch_inventory i left join used u on u.sku = i.sku
  where i.active and not coalesce(i.preorder, false);
$$;
grant execute on function public.shop_stock() to anon, authenticated;
