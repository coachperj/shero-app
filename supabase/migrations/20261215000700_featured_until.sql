-- A featured product can run until a date: the shop banner shows "Limited time only" with a countdown, then stops featuring it.
alter table merch_inventory add column if not exists featured_until date;
update merch_inventory set featured_until = '2026-12-31' where sku like 'OVE-RLAG-%';
