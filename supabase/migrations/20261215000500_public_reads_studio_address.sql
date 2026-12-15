-- The shop shows the studio address for pickup, so anyone can read that one setting.
create policy "public reads studio address" on app_settings for select to anon, authenticated using (key = 'studio_address');
