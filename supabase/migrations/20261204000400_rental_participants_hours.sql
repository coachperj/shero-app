-- Studio rentals list the people coming (they don't need to be SHERO students), and studio hours bound the free times families see.
alter table public.studio_rentals add column if not exists participants text;
insert into public.app_settings(key,value) values ('studio_hours','07:00-21:00') on conflict (key) do nothing;
