-- Each coach has one fixed rate for private classes (head or assistant). "unpaid" coaches (e.g. the owner) get no payroll.
alter table public.coaches add column if not exists private_rate_php numeric;
alter table public.coaches drop constraint if exists coaches_pay_basis_check;
alter table public.coaches add constraint coaches_pay_basis_check check (pay_basis = any (array['per_session','monthly','hourly_tiered','unpaid']));
