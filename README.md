# SHERO app

One installable web app (home-screen app) for SHERO Studio's four portals: Members, Coaches, Admin and Finance.
It replaces the Google Apps Script portals. Data lives in Supabase (Postgres, sign-in, file storage).

## Run locally
1. `npm install`
2. Copy `.env.example` to `.env.local` and add the Supabase URL and anon key.
3. `npm run dev`

## Database
SQL migrations are in `supabase/migrations/`. `20261202000000_schema.sql` mirrors every tab of the old Google Sheet.
Set the studio location before coaches can time in:
`insert into app_settings values ('studio_gps_lat','<lat>'),('studio_gps_lng','<lng>');`

## Status
- Done: app shell, sign-in (email + Google), role routing, Member Home, Coach GPS time in/out
- Next: row-level security policies, the rest of each portal, data import from the Sheet
- Student roll call is not in the Coach portal for now (Admin marks attendance).

`docs/preview.html` is the clickable design preview the app follows.
