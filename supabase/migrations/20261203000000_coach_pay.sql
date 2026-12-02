-- Coach pay rules. Three kinds:
--   per_session   : rate_per_session_php for each class (e.g. Coach Pau, 1000)
--   monthly       : monthly_rate_php (e.g. Lyka, Raxel)
--   hourly_tiered : first_hour_rate_php for the first hour of a session, then
--                   next_hour_rate_php for each hour after (Andrea, Heza, Perj, Arby: 700 then 200)
alter table coaches
  add column pay_basis text not null default 'per_session'
    check (pay_basis in ('per_session','monthly','hourly_tiered')),
  add column first_hour_rate_php numeric(10,2),
  add column next_hour_rate_php numeric(10,2);

-- Pay for one session of a coach, in pesos.
create or replace function session_pay(c coaches, minutes int) returns numeric
language sql immutable set search_path = public as $$
  select case c.pay_basis
    when 'hourly_tiered' then coalesce(c.first_hour_rate_php,0)
      + greatest(0, ceil((minutes - 60) / 60.0)) * coalesce(c.next_hour_rate_php,0)
    when 'per_session' then coalesce(c.rate_per_session_php,0)
    else 0 end;
$$;
