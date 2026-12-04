-- Feed posts work like social posts: reactions and comments (admin can turn comments off per post).
-- Applied 2026-12-04 through execute_sql; see the live functions can_see_post, post_social, react_post, my_display_name, comment_post, hide_comment.
alter table public.family_announcements add column if not exists comments_enabled boolean not null default true;
create table if not exists public.post_reactions (
  post_id text not null references public.family_announcements(id), email text not null, emoji text,
  updated_at timestamptz not null default now(), primary key (post_id, email));
create table if not exists public.post_comments (
  id text primary key default gen_random_uuid()::text, post_id text not null references public.family_announcements(id),
  email text not null, author_name text not null, body text not null check (length(body) between 1 and 1000),
  hidden boolean not null default false, created_at timestamptz not null default now());
alter table public.post_reactions enable row level security;
alter table public.post_comments enable row level security;
-- No table policies: everything goes through the security-definer functions, so emails stay private.
