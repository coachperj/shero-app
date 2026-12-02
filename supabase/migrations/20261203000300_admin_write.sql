-- Admin can add, edit and remove records on every operations table (as in the old Operations Admin).
do $$ declare t text; begin
  foreach t in array array['coaches','students','family_link_requests','class_slots','schedule_overrides','private_classes',
    'studio_rentals','special_events','day_blackouts','availability_rules','leave_requests','coach_attendance','coach_time_logs',
    'payroll_runs','training_programs','lesson_sessions','class_lessons','student_roster','student_attendance','student_notes',
    'registration_requests','family_class_requests','family_activity_enrollments','family_announcements','packages',
    'billing_plans','family_package_requests','merch_inventory','merch_orders','student_charges','finance_ledger','payment_proofs'] loop
    execute format('drop policy if exists "admin write" on %I', t);
    execute format('create policy "admin write" on %I for all to authenticated using (has_role(''admin'')) with check (has_role(''admin''))', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;
-- Stock movements, so Merchandise can show stock history.
create table if not exists merch_stock_moves (
  id text primary key default gen_random_uuid()::text,
  sku text not null references merch_inventory(sku),
  change int not null, reason text, by_email text,
  created_at timestamptz not null default now()
);
alter table merch_stock_moves enable row level security;
create policy "admin write" on merch_stock_moves for all to authenticated using (has_role('admin')) with check (has_role('admin'));
create policy "finance read" on merch_stock_moves for select to authenticated using (has_role('finance'));
grant select, insert, update, delete on merch_stock_moves to authenticated;
