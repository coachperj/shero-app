alter table payroll_runs add column if not exists adjustments jsonb not null default '[]'::jsonb;
comment on column payroll_runs.adjustments is 'Manual adjustments: [{label, amount}] (amount negative = deduction); included in total_php';
