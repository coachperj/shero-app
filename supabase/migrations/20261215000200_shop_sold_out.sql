-- In-stock items (not pre-order) with nothing left, so the shop can show them as sold out.
-- Same rule as Admin Inventory: received − sold − held by unpaid orders that haven't expired.
create or replace function public.shop_sold_out() returns setof text
language sql stable security definer set search_path = public as $$
  with used as (
    select it->>'sku' sku, sum((it->>'qty')::int) n
    from merch_orders o, jsonb_array_elements(o.items) it
    where o.status in ('Paid','Ready for pickup','Shipped','Completed','For verification')
       or (o.status = 'Awaiting payment' and (o.expires_at is null or o.expires_at > now()))
    group by 1)
  select i.sku from merch_inventory i left join used u on u.sku = i.sku
  where i.active and not coalesce(i.preorder, false) and i.stock_added - coalesce(u.n, 0) <= 0;
$$;
grant execute on function public.shop_sold_out() to anon, authenticated;
