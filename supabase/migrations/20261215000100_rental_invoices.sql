-- Studio rental invoices: remember when and to whom the invoice was emailed.
alter table public.studio_rentals add column if not exists invoice_sent_at timestamptz;
alter table public.studio_rentals add column if not exists invoice_sent_to text;
-- Finance can link a private class to its invoice (charge_id) and bill it.
create policy "finance bill privates" on public.private_classes for update to authenticated
  using (public.has_role('finance')) with check (public.has_role('finance'));
notify pgrst, 'reload schema';
