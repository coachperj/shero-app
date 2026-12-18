-- Admin Shop: "Mark packed" step for paid delivery orders (Perj 2026-12-18). Status stays Paid; no email.
alter table merch_orders add column if not exists packed_at timestamptz, add column if not exists packed_by text;
notify pgrst, 'reload schema';
