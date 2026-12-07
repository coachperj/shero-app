-- Billing plans can create and email their own invoice on each due date (notify daily job).
alter table public.billing_plans add column if not exists auto_invoice boolean not null default false;
