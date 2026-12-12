import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { useLookups } from '../lib/lookups';
import { manilaToday, peso } from '../lib/format';
import { addDays } from '../lib/schedule';
import Loading from './Loading';

// Who changed what in Finance: invoices, payments, billing plans and payment screenshots.
type Entry = { id: number; at: string; actor: string | null; table_name: string; row_id: string | null; action: string; changes: Record<string, unknown> | null; student_id: string | null };
const WHAT: Record<string, string> = { student_charges: 'invoice', finance_ledger: 'payment / transaction', billing_plans: 'billing plan', payment_proofs: 'payment screenshot' };
const LABEL: Record<string, string> = {
  amount_php: 'Amount', discount_pct: 'Discount %', due_date: 'Due date', issued_on: 'Invoice date', description: 'Description', notes: 'Note',
  invoice_sent_at: 'Invoice sent', invoice_sent_to: 'Sent to', date: 'Date', type: 'Type', category: 'Category', reference: 'Reference',
  status: 'Status', active: 'Active', first_due: 'First due', last_due: 'Last due', renewal_day: 'Renewal day', auto_invoice: 'Auto invoice',
  invoice_email: 'Invoice email', payment_date: 'Payment date', package_id: 'Package', student_id: 'Student', charge_id: 'Invoice',
};
const HIDE = new Set(['id', 'legacy_id', 'billing_plan_id', 'file_path', 'file_name', 'submitted_at', 'charge_id', 'student_id', 'package_id']);
const show = (k: string, v: unknown) => v == null || v === '' ? '(empty)' : k.endsWith('_php') ? peso(Number(v)) : k.endsWith('_at') ? String(v).slice(0, 16).replace('T', ' ') : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);

export default function ChangeHistory({ studentId }: { studentId?: string }) {
  const today = manilaToday();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [q, setQ] = useState('');
  const L = useLookups();
  const { data, error } = useLoad(`audit:${studentId ?? ''}:${from}:${to}`, async () => {
    let x = supabase.from('audit_log').select('*').gte('at', from + 'T00:00:00+08:00').lte('at', to + 'T23:59:59+08:00').order('at', { ascending: false }).limit(500);
    if (studentId) x = x.eq('student_id', studentId);
    const r = await x; if (r.error) throw r.error; return (r.data ?? []) as Entry[];
  });
  if (!data) return <Loading error={error} />;
  const name = (id: string | null) => id ? L.data?.students.find(s => s.id === id)?.name ?? id : '';
  const lines = data.map(e => {
    const c = e.changes ?? {};
    const parts = e.action === 'update'
      ? Object.entries(c).filter(([k]) => !HIDE.has(k)).map(([k, v]) => { const [a, b] = v as [unknown, unknown]; return `${LABEL[k] ?? k}: ${show(k, a)} → ${show(k, b)}`; })
      : [c.description, c.amount_php != null ? peso(Number(c.amount_php)) : '', c.type, c.reference].filter(Boolean).map(String);
    const verb = e.action === 'insert' ? 'added' : e.action === 'delete' ? 'removed' : 'edited';
    return { e, who: e.actor ?? 'SHERO (automatic)', text: `${verb} ${WHAT[e.table_name] ?? e.table_name}`, student: name(e.student_id), parts };
  }).filter(l => l.parts.length || l.e.action !== 'update')
    .filter(l => !q || (l.who + ' ' + l.text + ' ' + l.student + ' ' + l.parts.join(' ')).toLowerCase().includes(q.toLowerCase()));
  const when = (s: string) => new Date(s).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      {!studentId && <input type="date" className="search" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" style={{ flex: 'none', width: 170 }} />}
      {!studentId && <input type="date" className="search" value={to} onChange={e => setTo(e.target.value)} aria-label="To" style={{ flex: 'none', width: 170 }} />}
      <input className="search" placeholder="Search name, person or change" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
    </div>
    {!lines.length ? <div className="empty">No changes in this period. Changes are recorded from Dec 12, 2026.</div>
      : <div className="list">{lines.map(l => <div className="item" key={l.e.id}><div className="grow">
        <div className="title wrap"><b>{l.who}</b> {l.text}{l.student ? <> for <b>{l.student}</b></> : null}</div>
        {l.parts.length > 0 && <div className="sub wrap">{l.parts.join(' · ')}</div>}
      </div><div className="muted nowrap small">{when(l.e.at)}</div></div>)}</div>}
  </div>;
}
