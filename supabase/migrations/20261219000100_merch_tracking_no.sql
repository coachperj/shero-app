-- J&T tracking number on shipped shop orders (Perj 2026-12-19); shown on the public order page via order_info.
alter table merch_orders add column if not exists tracking_no text;
create or replace function public.order_info(p_order text) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('status', status, 'total_php', total_php, 'items', items, 'expires_at', expires_at, 'fulfillment', fulfillment, 'tracking_no', tracking_no, 'now', now())
  from merch_orders where id = p_order;
$$;
notify pgrst, 'reload schema';
