-- Payroll paid date/method and when the payslip email went out.
alter table public.payroll_runs add column if not exists paid_on date, add column if not exists paid_method text, add column if not exists payslip_sent_at timestamptz;
