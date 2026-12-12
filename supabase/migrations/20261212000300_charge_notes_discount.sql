-- Invoice notes and discounts (applied 2026-12-12).
alter table public.student_charges add column if not exists notes text;
alter table public.student_charges add column if not exists discount_pct numeric not null default 0 check (discount_pct >= 0 and discount_pct <= 100);
create or replace view public.charge_balances with (security_invoker = true) as
select c.id, c.legacy_id, c.student_id, c.billing_plan_id, c.description, c.due_date, c.amount_php, c.invoice_sent_at, c.invoice_sent_to,
  coalesce(sum(l.amount_php) filter (where l.type = any (array['Student payment','Payment'])), 0::numeric) as paid_php,
  round(c.amount_php * (1 - c.discount_pct / 100), 2) - coalesce(sum(l.amount_php) filter (where l.type = any (array['Student payment','Payment'])), 0::numeric) as balance_php,
  c.notes, c.discount_pct, round(c.amount_php * (1 - c.discount_pct / 100), 2) as net_php
from student_charges c left join finance_ledger l on l.charge_id = c.id group by c.id;
notify pgrst, 'reload schema';
