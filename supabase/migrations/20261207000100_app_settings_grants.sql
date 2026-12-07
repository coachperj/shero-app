-- Settings saves (payment QR codes, delivery fees, waiver text) failed: the table had lost its grants.
-- Row-level security still limits writes to admins and public reads to the listed keys.
grant select on public.app_settings to anon, authenticated;
grant insert, update on public.app_settings to authenticated;
