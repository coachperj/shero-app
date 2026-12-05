-- Product descriptions, plus doboks (sizes 100-200 cm) and the full gear set (XS-XL), all pre-order.
-- Added hidden (not selling, price 0) until SHERO sets the prices.
alter table merch_inventory add column if not exists description text;
-- Rows were inserted with execute_sql on 2026-12-05; see Admin > Shop > Inventory.
