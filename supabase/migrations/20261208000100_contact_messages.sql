-- "Contact us" messages from the public /contact page. Anyone can send; only admins read and update them.
create table if not exists public.contact_messages (
  id uuid primary key,
  name text not null,
  email text not null,
  mobile text,
  topic text,
  message text not null,
  status text not null default 'New',
  notes text,
  created_at timestamptz not null default now()
);
alter table public.contact_messages enable row level security;
create policy contact_admin_read on public.contact_messages for select using (has_role('admin'));
create policy contact_admin_write on public.contact_messages for update using (has_role('admin')) with check (has_role('admin'));
grant select, update on public.contact_messages to authenticated;

create or replace function public.send_contact(p_id uuid, p_name text, p_email text, p_mobile text, p_topic text, p_message text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_name), '') = '' or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(trim(coalesce(p_message, ''))) < 2 then
    raise exception 'Please enter your name, a valid email and a message.';
  end if;
  -- Light spam guard: at most 5 messages an hour from one email.
  if (select count(*) from contact_messages where lower(email) = lower(trim(p_email)) and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'You have sent a few messages already. We will get back to you soon.';
  end if;
  insert into contact_messages (id, name, email, mobile, topic, message)
  values (p_id, left(trim(p_name), 120), lower(left(trim(p_email), 200)), left(nullif(trim(p_mobile), ''), 40), left(nullif(trim(p_topic), ''), 60), left(trim(p_message), 4000));
end $$;
grant execute on function public.send_contact(uuid, text, text, text, text, text) to anon, authenticated;
