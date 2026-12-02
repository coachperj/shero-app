-- Finance can manage billing, ledger, proofs and shop payments (as in the old Finance portal).
do $$ declare t text; begin
  foreach t in array array['student_charges','finance_ledger','payment_proofs','billing_plans','family_package_requests','merch_orders','studio_rentals'] loop
    execute format('create policy "finance write" on %I for all to authenticated using (has_role(''finance'')) with check (has_role(''finance''))', t);
  end loop;
end $$;

-- Ledger type for tuition payments is 'Student payment' (old Sheet name); count both spellings toward balances.
create or replace view charge_balances with (security_invoker = true) as
select c.*,
  coalesce(sum(l.amount_php) filter (where l.type in ('Student payment','Payment')), 0) as paid_php,
  c.amount_php - coalesce(sum(l.amount_php) filter (where l.type in ('Student payment','Payment')), 0) as balance_php
from student_charges c
left join finance_ledger l on l.charge_id = c.id
group by c.id;

-- Photo storage: merch photos are public; payment screenshots are private to staff and the family who sent them.
insert into storage.buckets (id, name, public) values ('merch','merch',true) on conflict (id) do update set public = true;
insert into storage.buckets (id, name, public) values ('proofs','proofs',false) on conflict (id) do nothing;
create policy "merch photos admin" on storage.objects for all to authenticated
  using (bucket_id = 'merch' and public.has_role('admin')) with check (bucket_id = 'merch' and public.has_role('admin'));
create policy "proofs upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "proofs read" on storage.objects for select to authenticated
  using (bucket_id = 'proofs' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role('admin') or public.has_role('finance')));
