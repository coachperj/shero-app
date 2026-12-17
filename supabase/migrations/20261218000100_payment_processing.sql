-- Payment screenshots that still say "Processing": staff tap "Still processing", the order stays reserved for 2 days
-- and the customer sends the "Successful" screenshot again from their order page. Reference number is required.
-- Finance ticks each shop payment once it is seen in the bank or GCash (bank_checked_at).
alter table merch_orders add column if not exists bank_checked_at timestamptz, add column if not exists bank_checked_by text;

create or replace function public.merch_used(p_sku text, p_except text default null) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum((x->>'qty')::int), 0)::int from merch_orders o, jsonb_array_elements(o.items) x
  where x->>'sku' = p_sku and o.id is distinct from p_except
    and (o.status in ('Paid','Ready for pickup','Shipped','Completed','For verification')
      or (o.status in ('Awaiting payment','Payment processing') and (o.expires_at is null or o.expires_at > now())));
$$;
revoke execute on function public.merch_used(text, text) from public, anon, authenticated;

create or replace function public.shop_expire() returns void
language sql security definer set search_path = public as $$
  update merch_orders set status = 'Expired' where status in ('Awaiting payment','Payment processing') and expires_at is not null and expires_at <= now();
$$;
revoke execute on function public.shop_expire() from public, anon, authenticated;

create or replace function public.shop_stock() returns table(sku text, left_qty int)
language sql stable security definer set search_path = public as $$
  select i.sku, greatest(0, i.stock_added - merch_used(i.sku))::int from merch_inventory i where i.active and not coalesce(i.preorder, false);
$$;
grant execute on function public.shop_stock() to anon, authenticated;
create or replace function public.shop_sold_out() returns setof text
language sql stable security definer set search_path = public as $$
  select i.sku from merch_inventory i where i.active and not coalesce(i.preorder, false) and i.stock_added - merch_used(i.sku) <= 0;
$$;
grant execute on function public.shop_sold_out() to anon, authenticated;

create or replace function public.submit_order_payment(p_order text, p_proof text, p_reference text, p_date date)
returns void language plpgsql security definer set search_path = public as $$
declare o merch_orders; x jsonb; inv merch_inventory;
begin
  if p_proof is not null and p_proof not like 'shop/' || p_order || '/%' then raise exception 'Upload the screenshot again.'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the reference number from your GCash or bank receipt.'; end if;
  select * into o from merch_orders where id = p_order for update;
  if not found or o.status not in ('Awaiting payment', 'Expired', 'Payment processing') then raise exception 'This order is no longer waiting for payment.'; end if;
  if o.status = 'Expired' or (o.expires_at is not null and o.expires_at <= now()) then
    for x in select * from jsonb_array_elements(o.items) loop
      select * into inv from merch_inventory where sku = x->>'sku';
      if found and not coalesce(inv.preorder, false) and inv.stock_added - merch_used(inv.sku, o.id) < (x->>'qty')::int then
        raise exception 'Time ran out and % % sold out in the meantime. If you already paid, message SHERO at info@shero.com.ph and we will sort it out.', inv.product, coalesce(inv.size, '');
      end if;
    end loop;
  end if;
  update merch_orders set status = 'For verification', proof_path = coalesce(p_proof, proof_path), payment_reference = trim(p_reference), payment_date = p_date
    where id = p_order;
end $$;
grant execute on function public.submit_order_payment(text, text, text, date) to anon, authenticated;
notify pgrst, 'reload schema';
