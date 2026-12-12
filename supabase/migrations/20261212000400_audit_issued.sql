-- Change history for finance records, and an editable invoice date (applied 2026-12-12).
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text,
  table_name text not null,
  row_id text,
  action text not null,
  changes jsonb,
  student_id text
);
alter table public.audit_log enable row level security;
create policy "staff read audit" on public.audit_log for select using (has_role('admin'::portal_role) or has_role('finance'::portal_role));
grant select on public.audit_log to authenticated;
create index if not exists audit_log_at on public.audit_log (at desc);

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
        n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
        d jsonb := '{}'; k text; sid text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if (o -> k) is distinct from (n -> k) then d := d || jsonb_build_object(k, jsonb_build_array(o -> k, n -> k)); end if;
    end loop;
    if d = '{}' then return new; end if;
  else
    d := coalesce(n, o);
  end if;
  sid := coalesce(n, o) ->> 'student_id';
  if sid is null and coalesce(n, o) ? 'charge_id' then
    select student_id into sid from student_charges where id::text = coalesce(n, o) ->> 'charge_id';
  end if;
  insert into audit_log (actor, table_name, row_id, action, changes, student_id)
  values (nullif(auth.jwt() ->> 'email', ''), tg_table_name, coalesce(n, o) ->> 'id', lower(tg_op), d, sid);
  return coalesce(new, old);
end $$;

create trigger audit after insert or update on public.student_charges for each row execute function audit_row();
create trigger audit after insert or update on public.finance_ledger for each row execute function audit_row();
create trigger audit after insert or update on public.billing_plans for each row execute function audit_row();
create trigger audit after insert or update on public.payment_proofs for each row execute function audit_row();
create trigger audit_removed after delete on public.student_charges for each row execute function audit_row();
create trigger audit_removed after delete on public.finance_ledger for each row execute function audit_row();
create trigger audit_removed after delete on public.billing_plans for each row execute function audit_row();
create trigger audit_removed after delete on public.payment_proofs for each row execute function audit_row();

alter table public.student_charges add column if not exists issued_on date;
create or replace view public.charge_balances with (security_invoker = true) as
select c.id, c.legacy_id, c.student_id, c.billing_plan_id, c.description, c.due_date, c.amount_php, c.invoice_sent_at, c.invoice_sent_to,
  coalesce(sum(l.amount_php) filter (where l.type = any (array['Student payment','Payment'])), 0::numeric) as paid_php,
  round(c.amount_php * (1 - c.discount_pct / 100), 2) - coalesce(sum(l.amount_php) filter (where l.type = any (array['Student payment','Payment'])), 0::numeric) as balance_php,
  c.notes, c.discount_pct, round(c.amount_php * (1 - c.discount_pct / 100), 2) as net_php, c.issued_on
from student_charges c left join finance_ledger l on l.charge_id = c.id group by c.id;
notify pgrst, 'reload schema';

-- Active and Status stay in step: untick Active -> Frozen, tick -> Member; Frozen/Canceled/Lead -> inactive, Member/Visitor -> active.
create or replace function public.students_sync_status() returns trigger language plpgsql as $$
begin
  if new.active is distinct from old.active and new.member_status is not distinct from old.member_status then
    if new.active and coalesce(new.member_status, '') not in ('Member', 'Visitor') then new.member_status := 'Member';
    elsif not new.active and coalesce(new.member_status, '') in ('Member', 'Visitor', '') then new.member_status := 'Frozen'; end if;
  elsif new.member_status is distinct from old.member_status and new.active is not distinct from old.active then
    if new.member_status in ('Member', 'Visitor') then new.active := true;
    elsif new.member_status in ('Frozen', 'Canceled', 'Lead') then new.active := false; end if;
  end if;
  return new;
end $$;
create trigger students_sync_status before update on public.students for each row execute function students_sync_status();
