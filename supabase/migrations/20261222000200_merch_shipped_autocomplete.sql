alter table merch_orders add column if not exists shipped_at timestamptz;
update merch_orders set shipped_at = '2026-12-19 12:00+08' where status = 'Shipped' and shipped_at is null;

create or replace function merch_set_shipped_at() returns trigger language plpgsql as $$
begin
  if new.status = 'Shipped' and (tg_op = 'INSERT' or old.status is distinct from 'Shipped') then
    new.shipped_at := now();
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'merch_orders_shipped_at') then
    create trigger merch_orders_shipped_at before insert or update of status on merch_orders
      for each row execute function merch_set_shipped_at();
  end if;
end $$;

-- Shipped parcels count as delivered after 10 days unless marked Returned. No email is sent.
create or replace function shop_autocomplete() returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update merch_orders set status = 'Completed',
    notes = trim(both E'\n' from coalesce(notes, '') || E'\nAuto-completed 10 days after shipping.')
  where status = 'Shipped' and shipped_at < now() - interval '10 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function shop_autocomplete() from public, anon, authenticated;

select cron.schedule('shero-shop-autocomplete', '17 1 * * *', 'select shop_autocomplete()');
