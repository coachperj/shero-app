-- Shop announcement (Admin → Shop → Announcements): JSON in app_settings 'shop_announcement', readable by anyone who opens the shop.
create policy "public reads shop announcement" on public.app_settings for select to anon, authenticated using (key = 'shop_announcement');
