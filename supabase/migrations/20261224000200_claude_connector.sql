-- Claude connector (https://app.shero.com.ph/mcp): the keys the connector hands out after Perj signs in and taps Allow.
-- Only SHA-256 fingerprints are stored, never the keys themselves. Only the "connector" edge function can touch this table.
create table if not exists public.connector_tokens (
  hash text primary key,
  kind text not null check (kind in ('code', 'access', 'refresh')),
  grant_id uuid not null,             -- one per "Allow"; every key made from it shares this id
  user_id uuid not null,
  client_id text not null,
  redirect_uri text,                  -- code only
  challenge text,                     -- code only (PKCE S256)
  expires_at timestamptz not null,
  used_at timestamptz,                -- codes and refresh keys work once
  created_at timestamptz not null default now()
);
create index if not exists connector_tokens_grant on public.connector_tokens (grant_id);
alter table public.connector_tokens enable row level security;  -- no policies: nobody signed in to the app can read it
revoke all on public.connector_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.connector_tokens to service_role;
