import MemberChart from '../../components/MemberChart';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { manilaToday, peso, time12 } from '../../lib/format';
import { addDays } from '../../lib/schedule';
import { sessionsLeft } from '../../lib/sessions';
import { useLookups } from '../../lib/lookups';
import Shell from '../../components/Shell';
import Records, { studentName, Status, type Row } from '../../components/Records';
import SubTabs, { useSubTab, useView, Views } from '../../components/SubTabs';
import Dialog from '../../components/Dialog';
import MarkPaid from '../../components/MarkPaid';
import SendInvoice from '../../components/SendInvoice';
import ChangeHistory from '../../components/ChangeHistory';
import MemberProfile from '../admin/MemberProfile';
import { MemberList } from '../admin/sections/Members';
import { RentalClients } from '../admin/sections/Schedule';
import PrivateBilling from '../../components/PrivateBilling';

// A student's name that opens their full profile (attendance, invoices, belts, notes, orders).
function StudentLink({ id, name }: { id: string; name: string }) {
  const [s, setS] = useState<Row | null>(null);
  async function open() {
    const { data, error } = await supabase.from('students').select('*').eq('id', id).maybeSingle();
    if (error || !data) return alert(error?.message ?? 'Student not found.');
    setS(data as Row);
  }
  return <><button className="linkbtn" style={{ fontWeight: 700, textAlign: 'left' }} onClick={open}>{name || id}</button>
    {s && <MemberProfile key={s.id} s={s} onClose={() => setS(null)} onOpen={r => setS(r)} />}</>;
}
import Loading from '../../components/Loading';
import Icon from '../../components/Icon';
import { Payroll } from '../admin/sections/Coaches';
import { notify } from '../../lib/notify';
import { postMerch, openShopProof, stillProcessing, bankCheck } from '../../lib/merch';
import { useAuth } from '../../lib/auth';
import { Link, useSearchParams } from 'react-router-dom';
import Screenshots from './Screenshots';
import { viewProof } from '../../lib/viewProof';

// Same sections as the old Finance portal.
export default function FinancePortal() {
  const proofs = useLoad('fin-pending-proofs', pendingProofs);
  const n = proofs.data?.length ?? 0;
  return <Shell wide label="Finance" tabs={[
    { path: 'summary', label: 'Summary', icon: 'chart', element: <Summary /> },
    { path: 'charges', label: 'Charges', icon: 'receipt', element: <Charges /> },
    { path: 'members', label: 'Members', icon: 'users', element: <><Head eyebrow="Finance" title="Members" /><MemberList readOnly /></> },
    { path: 'ledger', label: 'Transactions', icon: 'wallet', element: <Ledger /> },
    { path: 'proofs', label: 'Proofs', icon: 'inbox', element: <Proofs />, badge: n },
    { path: 'more', label: 'Other', icon: 'more', element: <More /> },
    // Old links to Billing plans still open it; it now lives under Other.
    { path: 'plans', label: 'Billing plans', icon: 'calendar', element: <Plans />, hidden: true },
  ]} />;
}

const thisMonth = () => manilaToday().slice(0, 7);
const monthEnd = (m: string) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return addDays(d.toISOString().slice(0, 10), -1); };
const monthLabel = (m: string) => new Date(m + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
const MonthPick = ({ m, set }: { m: string; set: (m: string) => void }) =>
  <input type="month" className="search" value={m} onChange={e => e.target.value && set(e.target.value)} aria-label="Billing month" />;
const Head = ({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) =>
  <div className="section-h"><div className="grow"><div className="eyebrow">{eyebrow}</div><h2 className="h">{title}</h2></div>{children}</div>;

// Monthly due date for a plan, same rule as the old billing: first month uses the first due date, later months use the renewal day.
function dueFor(month: string, first: string, renewal?: number | null) {
  if (month === first.slice(0, 7)) return first;
  const last = Number(monthEnd(month).slice(8));
  return `${month}-${String(Math.min(Number(renewal || first.slice(8)), last)).padStart(2, '0')}`;
}
async function monthData(month: string) {
  const [plans, charges, ledger, students] = await Promise.all([
    supabase.from('billing_plans').select('*').eq('active', true).lte('first_due', monthEnd(month)),
    supabase.from('charge_balances').select('*'),
    supabase.from('finance_ledger').select('*').gte('date', month + '-01').lte('date', monthEnd(month)),
    supabase.from('students').select('id,active'),
  ]);
  const active = new Set((students.data ?? []).filter(s => s.active).map(s => s.id));
  const all = (charges.data ?? []) as Row[];
  const billedIds = new Set(all.map(c => c.legacy_id));
  const unbilled = (plans.data ?? []).filter(p => active.has(p.student_id))
    .map(p => ({ ...p, due: dueFor(month, p.first_due, p.renewal_day), key: `monthly-${p.student_id}-${month}` }))
    .filter(p => (!p.last_due || p.due <= p.last_due) && !billedIds.has(p.key));
  return { all, billed: all.filter(c => String(c.due_date).slice(0, 7) === month), unbilled, ledger: (ledger.data ?? []) as Row[] };
}

// What Finance should act on: payment screenshots to check, and every overdue invoice (all months), with a reminder button.
function Attention({ today }: { today: string }) {
  const { data, error, refresh } = useLoad('fin-attn', async () => {
    const [od, pf, sh] = await Promise.all([
      supabase.from('charge_balances').select('id,student_id,description,due_date,balance_php,legacy_id,invoice_sent_at').gt('balance_php', 0).lt('due_date', today).order('due_date'),
      supabase.from('payment_proofs').select('id', { count: 'exact', head: true }).not('status', 'in', '(Approved,Declined)'),
      supabase.from('merch_orders').select('id', { count: 'exact', head: true }).eq('status', 'For verification'),
    ]);
    const rows = (od.data ?? []) as Row[];
    const ids = [...new Set(rows.map(r => r.student_id))];
    const st = ids.length ? (await supabase.from('students').select('id,name,guardian_emails,student_emails').in('id', ids)).data ?? [] : [];
    const by = Object.fromEntries(st.map(x => [x.id, x]));
    return { rows: rows.map(r => ({ ...r, s: by[r.student_id] }) as Row), proofs: pf.count ?? 0, shop: sh.count ?? 0 };
  });
  const [busy, setBusy] = useState('');
  const [all, setAll] = useState(false);
  if (!data) return <Loading error={error} />;
  const total = data.rows.reduce((n, r) => n + Number(r.balance_php), 0);
  const [send, setSend] = useState<Row | null>(null);
  const remind = (r: Row) => setSend(r);
  const shown = all ? data.rows : data.rows.slice(0, 8);
  return <div className="card">
    <b>Needs attention</b>
    <div className="list">
      <a href="/finance/proofs" className="item"><span className="badge num" style={{ minWidth: 28, textAlign: 'center', fontWeight: 700, color: data.proofs ? 'var(--gold-ink)' : 'var(--faint)' }}>{data.proofs}</span><span className="grow">tuition payment screenshots to check</span><span className="chev">›</span></a>
      <a href="/finance/more?t=Merchandise&v=To+check" className="item"><span className="badge num" style={{ minWidth: 28, textAlign: 'center', fontWeight: 700, color: data.shop ? 'var(--gold-ink)' : 'var(--faint)' }}>{data.shop}</span><span className="grow">shop payments to check</span><span className="chev">›</span></a>
      <div className="item"><span className="badge num" style={{ minWidth: 28, textAlign: 'center', fontWeight: 700, color: data.rows.length ? 'var(--bad)' : 'var(--faint)' }}>{data.rows.length}</span><span className="grow">overdue invoices · <b style={{ color: data.rows.length ? 'var(--bad)' : undefined }}>{peso(total)}</b></span></div>
    </div>
    {data.rows.length > 0 && <div className="list">{shown.map(r => <div className="item" key={r.id} style={{ flexWrap: 'wrap' }}>
      <div className="grow" style={{ minWidth: 180 }}><div className="title wrap"><StudentLink id={r.student_id} name={r.s?.name ?? r.student_id} /></div>
        <div className="sub">{r.description} · due {r.due_date}{String(r.legacy_id ?? '').startsWith('gd-inv-') ? ' · ' : ''}{String(r.legacy_id ?? '').startsWith('gd-inv-') && <span className="pill n">Gymdesk</span>}{r.invoice_sent_at ? ' · reminders on' : ''}</div></div>
      <b style={{ color: 'var(--bad)' }}>{peso(r.balance_php)}</b>
      {!r.invoice_sent_at && <button className="btn ghost sm" disabled={busy === r.id} onClick={() => remind(r)}>{busy === r.id ? 'Sending…' : 'Send reminder'}</button>}
    </div>)}</div>}
    {data.rows.length > 8 && <button className="linkbtn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${data.rows.length}`}</button>}
    {send && <SendInvoice c={send as any} onClose={() => setSend(null)} onSent={refresh} />}
  </div>;
}

// Owner's monthly report: this month against last month.
const PAID = ['Paid', 'Ready for pickup', 'Shipped', 'Completed'];
function MonthReport({ m }: { m: string }) {
  const prev = (() => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  const { data } = useLoad('fin-report:' + m, async () => {
    const a = prev + '-01', z = monthEnd(m);
    const [led, att, ord] = await Promise.all([
      supabase.from('finance_ledger').select('date,type,amount_php').gte('date', a).lte('date', z).limit(5000),
      supabase.from('student_attendance').select('student_id,date,status').gte('date', a).lte('date', z).in('status', ['Present', 'Late']).limit(5000),
      supabase.from('merch_orders').select('created_at,status,items,total_php').gte('created_at', a).lte('created_at', z + 'T23:59:59+08:00').in('status', PAID),
    ]);
    return { led: led.data ?? [], att: att.data ?? [], ord: ord.data ?? [] };
  });
  if (!data) return null;
  const inM = (d: string, mm: string) => String(d).slice(0, 7) === mm;
  const income = (mm: string) => data.led.filter(x => inM(x.date, mm) && /student payment|^payment$|other income/i.test(x.type)).reduce((n, x) => n + Number(x.amount_php), 0);
  const visits = (mm: string) => data.att.filter(x => inM(x.date, mm));
  const who = (mm: string) => new Set(visits(mm).map(x => x.student_id));
  const sales = (mm: string) => data.ord.filter(x => inM(x.created_at, mm)).reduce((n, x) => n + Number(x.total_php), 0);
  const now = who(m), before = who(prev);
  const stopped = [...before].filter(id => !now.has(id)).length;
  const items = new Map<string, number>();
  for (const o of data.ord.filter(x => inM(x.created_at, m))) for (const i of (o.items ?? []) as { qty: number; name?: string; sku?: string }[]) { const k = String(i.name ?? i.sku ?? 'Item').replace(/\s+(Kids|Adult)\s+\S+$/i, '').replace(/\s+\d{2,3}\s*cm$/i, ''); items.set(k, (items.get(k) ?? 0) + Number(i.qty || 0)); }
  const top = [...items.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const tile = (label: string, v: number, p: number, fmt: (n: number) => string = String) => {
    const d = v - p, pct = p ? Math.round(d / p * 100) : null;
    return <div className="card"><span className="v">{fmt(v)}</span><span className="l">{label}</span>
      <span className="small" style={{ color: d > 0 ? 'var(--ok)' : d < 0 ? 'var(--bad)' : 'var(--muted)' }}>{d === 0 ? 'Same as' : (d > 0 ? '▲ ' : '▼ ') + (pct != null ? Math.abs(pct) + '%' : fmt(Math.abs(d)))} {d === 0 ? '' : 'vs'} {monthLabel(prev).split(' ')[0]}</span></div>;
  };
  return <>
    <h3 className="sec">Monthly report · {monthLabel(m)}</h3>
    <div className="stat4">
      {tile('Income', income(m), income(prev), peso)}
      {tile('Classes attended', visits(m).length, visits(prev).length)}
      {tile('Students who trained', now.size, before.size)}
      {tile('Shop sales', sales(m), sales(prev), peso)}
    </div>
    <div className="grid2">
      <div className="card"><b>Who stopped coming</b><span className="small">{stopped ? `${stopped} student${stopped === 1 ? '' : 's'} trained in ${monthLabel(prev)} but not in ${monthLabel(m)} yet.` : `Everyone who trained in ${monthLabel(prev)} came back this month.`}</span>
        {stopped > 0 && <Link className="small" to="/finance/members">Open Members</Link>}</div>
      <div className="card"><b>Shop best sellers</b><span className="small">{top.length ? top.map(([n, q]) => `${titleCaseName(n)} (${q} sold)`).join(', ') : 'No paid shop orders this month.'}</span></div>
    </div>
  </>;
}
const titleCaseName = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

function Summary() {
  const [m, setM] = useState(thisMonth());
  const today = manilaToday();
  const { data, error } = useLoad('fin-sum:' + m, () => monthData(m));
  if (!data) return <Loading error={error} />;
  const sum = (a: Row[], k: string) => a.reduce((n, x) => n + Number(x[k] ?? 0), 0);
  const received = sum(data.ledger.filter(x => /student payment|^payment$/i.test(x.type)), 'amount_php');
  const other = sum(data.ledger.filter(x => /other income/i.test(x.type)), 'amount_php');
  const billed = sum(data.billed.map(c => ({ v: c.net_php ?? c.amount_php })), 'v'), pending = sum(data.billed.filter(c => c.balance_php > 0), 'balance_php');
  const collected = billed - pending, notBilled = sum(data.unbilled, 'amount_php');
  const overdue = sum(data.billed.filter(c => c.balance_php > 0 && c.due_date < today), 'balance_php');
  const allOpen = sum(data.all.filter(c => c.balance_php > 0), 'balance_php');
  const tot = collected + pending + notBilled || 1;
  const p1 = collected / tot * 100, p2 = (collected + pending) / tot * 100;
  return <>
    <Head eyebrow="Finance" title="Summary"><MonthPick m={m} set={setM} /></Head>
    <div className="stat4">
      <div className="card"><span className="v">{peso(received + other)}</span><span className="l">Income received in {monthLabel(m)}</span></div>
      <div className="card"><span className="v">{peso(received)}</span><span className="l">Student payments</span></div>
      <div className="card"><span className="v">{peso(other)}</span><span className="l">Other income</span></div>
      <div className="card"><span className="v" style={allOpen ? { color: 'var(--bad)' } : undefined}>{peso(allOpen)}</span><span className="l">Outstanding, all months</span></div>
    </div>
    <MonthReport m={m} />
    <Attention today={today} />
    <MemberChart />
    <div className="grid2">
      <div className="card"><b>Invoice collection · {monthLabel(m)}</b>
        <div className="row" style={{ gap: 20 }}>
          <div aria-hidden="true" style={{ width: 130, height: 130, borderRadius: '50%', flex: 'none',
            background: `conic-gradient(var(--ok) 0 ${p1}%, var(--gold) 0 ${p2}%, var(--line) 0 100%)`,
            WebkitMask: 'radial-gradient(circle, transparent 54%, #000 55%)', mask: 'radial-gradient(circle, transparent 54%, #000 55%)' }} />
          <div className="small" style={{ display: 'grid', gap: 6 }}>
            <span><i className="dot" style={{ background: 'var(--ok)' }} />Collected: <b>{peso(collected)}</b></span>
            <span><i className="dot" style={{ background: 'var(--gold)' }} />Still to collect: <b>{peso(pending)}</b></span>
            <span><i className="dot" style={{ background: 'var(--line)' }} />Not yet billed: <b>{peso(notBilled)}</b></span>
            {overdue > 0 && <span style={{ color: 'var(--bad)' }}>Overdue this month: <b>{peso(overdue)}</b></span>}
          </div>
        </div>
      </div>
      <div className="card"><b>Upcoming unbilled charges</b>
        {data.unbilled.length === 0 ? <span className="small">Every active plan is billed for {monthLabel(m)}.</span> :
          <UnbilledList rows={data.unbilled} />}
      </div>
    </div>
    <div className="card flush tblwrap"><table className="tbl"><thead><tr><th>Outstanding invoices (all months)</th><th>Due</th><th>Billed</th><th>Paid</th><th>Balance</th></tr></thead>
      <tbody>{data.all.filter(c => c.balance_php > 0).sort((a, b) => a.due_date.localeCompare(b.due_date)).map(c => <OpenRow key={c.id} c={c} today={today} />)}</tbody></table>
      {data.all.every(c => c.balance_php <= 0) && <div className="empty">No outstanding invoices.</div>}</div>
  </>;
}
function UnbilledList({ rows }: { rows: Row[] }) {
  const L = useLookups();
  return <div className="list">{rows.map(r => <div className="item" key={r.key}><div className="grow"><div className="title">{L.data ? studentName(L.data, r.student_id) : ''}</div><div className="sub">{r.description} · due {r.due}</div></div><div className="amt">{peso(r.amount_php)}</div></div>)}</div>;
}
// Billed amount, with the full price crossed out when there is a discount.
export function Billed({ r }: { r: Row }) {
  return Number(r.discount_pct) > 0 ? <><s className="muted">{peso(r.amount_php)}</s> {peso(r.net_php)}<div className="muted">{Number(r.discount_pct)}% off</div></> : <>{peso(r.amount_php)}</>;
}
function OpenRow({ c, today }: { c: Row; today: string }) {
  const L = useLookups();
  return <tr><td><b>{L.data ? studentName(L.data, c.student_id) : ''}</b><div className="muted">{c.description}</div></td>
    <td className="nowrap" style={c.due_date < today ? { color: 'var(--bad)' } : undefined}>{c.due_date}</td>
    <td className="num"><Billed r={c} /></td><td className="num">{peso(c.paid_php)}</td><td className="num"><b>{peso(c.balance_php)}</b></td></tr>;
}

const chargeStatus = (c: Row, today: string) => c.balance_php <= 0 ? 'Paid' : Number(c.paid_php) > 0 ? 'Partly paid' : c.due_date < today ? 'Overdue' : 'Unpaid';

function Charges() {
  const [m, setM] = useState(thisMonth());
  const today = manilaToday();
  const [send, setSend] = useState<{ r: Row; reminder: boolean; reload: () => void } | null>(null);
  const [pay, setPay] = useState<{ r: Row; reload: () => void } | null>(null);
  const L = useLookups();
  const [check, setCheck] = useState(false);
  const [renew, setRenew] = useState(false);
  const [bulkPay, setBulkPay] = useState<Row[] | null>(null);
  const [rk, setRk] = useState(0);
  const proofs = useLoad('fin-pending-proofs', pendingProofs);
  const byCharge = new Map((proofs.data ?? []).map(p => [p.charge_id, p]));
  const ids = [...byCharge.keys()];
  return <>
    <Head eyebrow="Finance" title="Student charges"><MonthPick m={m} set={setM} /></Head>
    <div className="chips" role="tablist">
      <button className="chip" role="tab" aria-selected={!check && !renew} aria-pressed={!check && !renew} onClick={() => { setCheck(false); setRenew(false); }}>{monthLabel(m)}</button>
      <button className="chip" role="tab" aria-selected={check} aria-pressed={check} onClick={() => { setCheck(true); setRenew(false); }}>To check{ids.length ? <span className="cnt">{ids.length}</span> : null}</button>
      <button className="chip" role="tab" aria-selected={renew} aria-pressed={renew} onClick={() => { setRenew(true); setCheck(false); }}>Renewals</button>
    </div>
    {renew ? <Renewals /> : <>
    <Records key={(check ? 'check:' + ids.join() : 'm') + rk} table="student_charges" readTable="charge_balances" title={check ? 'Payment screenshots to check' : 'Invoices · ' + monthLabel(m)} cacheKey={check ? 'fin-charges-check:' + ids.join() : 'fin-charges:' + m} addLabel="Charge"
      filter={q => check ? q.in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']) : q.gte('due_date', m + '-01').lte('due_date', monthEnd(m))} order={[{ col: 'due_date' }]}
      empty={check ? 'No payment screenshots waiting. All checked.' : undefined}
      defaults={{ due_date: today, discount_pct: 0 }} search={(r, L) => studentName(L, r.student_id) + r.description}
      bulk={check ? undefined : [
        { label: 'Send invoice / reminder', primary: true, when: r => Number(r.balance_php) > 0, run: rs => sendMany(rs) },
        { label: 'Mark as paid', when: r => Number(r.balance_php) > 0, run: rs => setBulkPay(rs) },
      ]}
      beforeSave={o => ({ ...o, discount_pct: Math.min(100, Math.max(0, Number(o.discount_pct) || 0)) })}
      fields={[
        { key: 'student_id', label: 'Student', type: 'student', required: true, full: true },
        { key: 'description', label: 'Description', required: true, full: true },
        { key: 'issued_on', label: 'Invoice date', type: 'date', hint: 'Shown as "Issued" on the invoice. Leave empty to use the day it is sent.' },
        { key: 'due_date', label: 'Due date', type: 'date', required: true },
        { key: 'amount_php', label: 'Full price (₱)', type: 'number', required: true },
        { key: 'discount_pct', label: 'Discount (%)', type: 'number', hint: 'Example: 50 for 50% off. The invoice shows the full price crossed out.' },
        { key: 'notes', label: 'Note on the invoice (optional, the family sees it)', type: 'textarea' },
      ]}
      actions={(r, reload) => byCharge.has(r.id) ? (() => { const p = byCharge.get(r.id)!; const done = () => { proofs.refresh(); reload(); }; return <>
        <span className="small muted">Screenshot: {peso(p.amount_php)}{p.reference ? ' · ' + p.reference : ''}</span>
        <button className="btn ghost sm" onClick={() => openProof(p.file_path)}>View screenshot</button>
        <button className="btn sm" onClick={() => approveProof(p, r).then(ok => ok && done())}>Approve</button>
        <button className="btn ghost sm" onClick={() => declineProof(p).then(done)}>Decline</button></>; })() : r.balance_php > 0 ? <><button className="btn sm" onClick={() => setPay({ r, reload })}>Mark as paid</button>{r.invoice_sent_at ? <button className="btn ghost sm" onClick={() => setSend({ r, reminder: true, reload })}>Send reminder</button> : <button className="btn ghost sm" onClick={() => setSend({ r, reminder: false, reload })}>Send invoice</button>}</> : <button className="btn ghost sm" onClick={() => setSend({ r, reminder: false, reload })}>View</button>}
      columns={[
        { label: 'Student', render: (r, L) => <><StudentLink id={r.student_id} name={studentName(L, r.student_id)} /><div className="muted">{r.description}</div></> },
        { label: 'Due', render: r => r.due_date, className: 'nowrap' },
        { label: 'Billed', render: r => <Billed r={r} />, className: 'num' },
        { label: 'Paid', render: r => peso(r.paid_php), className: 'num' },
        { label: 'Balance', render: r => <b>{peso(r.balance_php)}</b>, className: 'num' },
        { label: 'Status', render: r => <Status s={chargeStatus(r, today)} /> },
        { label: 'Invoice sent', render: r => r.invoice_sent_at ? <span className="muted">{String(r.invoice_sent_at).slice(0, 10)} · {r.invoice_sent_to}</span> : <span className="muted">Not sent</span> },
      ]} />
    {send && <SendInvoice c={send.r as any} reminder={send.reminder} onClose={() => setSend(null)} onSent={send.reload} />}
    </>}
    {bulkPay && <BulkPaid rows={bulkPay} onClose={() => setBulkPay(null)} onDone={() => { setBulkPay(null); setRk(k => k + 1); }} />}
    {pay && <MarkPaid c={pay.r as any} label={L.data ? studentName(L.data, pay.r.student_id) : ''} onClose={() => setPay(null)} onDone={pay.reload} />}
  </>;
}

// Packages that ran out (all sessions used) or end within 3 days, with no newer package invoice yet.
// "Draft renewal" copies the last package invoice (same description, price and discount, due today), then opens the invoice preview to send.
function Renewals() {
  const today = manilaToday();
  const [send, setSend] = useState<Row | null>(null);
  const { data, error, refresh } = useLoad('fin-renewals:' + today, async () => {
    const since = addDays(today, -75);
    const [st, ch, att, pk] = await Promise.all([
      supabase.from('students').select('id,name,gymdesk_package').eq('active', true).is('merged_into', null).or('demo.is.null,demo.eq.false'),
      supabase.from('charge_balances').select('id,student_id,description,due_date,amount_php,discount_pct,balance_php,notes').gte('due_date', since),
      supabase.from('student_attendance').select('student_id,date,status').gte('date', addDays(today, -40)).neq('status', 'Removed').limit(5000),
      supabase.from('packages').select('id,name,sessions_included'),
    ]);
    const out: { s: Row; last: Row; name: string; used: number; included: number | null; end: string; why: string }[] = [];
    for (const s of st.data ?? []) {
      const inv = (ch.data ?? []).filter(c => c.student_id === s.id);
      const sl = sessionsLeft(inv as any, (att.data ?? []).filter(a => a.student_id === s.id), (pk.data ?? []) as any, s.gymdesk_package, today);
      if (!sl.start || !sl.end) continue;
      const last = inv.filter(i => i.due_date === sl.start).sort((a, b) => Number(b.amount_php) - Number(a.amount_php))[0];
      if (!last || inv.some(i => i.due_date > sl.start! && i.id !== last.id && /pack|champion|essential|unlimited|class/i.test(i.description))) continue;
      const out1 = sl.included != null && sl.used >= sl.included, ending = sl.end <= addDays(today, 3);
      if (!out1 && !ending) continue;
      out.push({ s, last, name: sl.name ?? '', used: sl.used, included: sl.included, end: sl.end, why: out1 ? `All ${sl.included} sessions used` : sl.end <= today ? `Ended ${sl.end}` : `Ends ${sl.end}` });
    }
    return out.sort((a, b) => a.end.localeCompare(b.end));
  });
  async function draft(x: { s: Row; last: Row }) {
    const { data: c, error } = await supabase.from('student_charges').insert({ student_id: x.s.id, description: x.last.description, amount_php: x.last.amount_php, discount_pct: x.last.discount_pct ?? 0, due_date: today, notes: x.last.notes ?? null }).select('*').single();
    if (error) return alert(error.message);
    const { data: b } = await supabase.from('charge_balances').select('*').eq('id', c.id).single();
    setSend((b ?? c) as Row);
  }
  if (!data) return <Loading error={error} />;
  return <>
    <div className="small">Students whose package ran out or ends within 3 days, with no new package invoice yet. Draft renewal copies their last package invoice (due today) and shows it before you send.</div>
    <div className="card flush">{!data.length ? <div className="empty">No renewals due. Everyone's package is still running.</div> :
      <div className="list">{data.map(x => <div className="item" key={x.s.id} style={{ flexWrap: 'wrap', rowGap: 6 }}>
        <div className="grow" style={{ minWidth: 200 }}><div className="title"><StudentLink id={x.s.id} name={x.s.name} /></div>
          <div className="sub" style={{ whiteSpace: 'normal' }}>{x.name} · {x.why}{x.included != null ? ` · ${x.used} of ${x.included} used` : ''} · last {peso(x.last.amount_php)}</div></div>
        <button className="btn sm" onClick={() => draft(x)}>Draft renewal</button></div>)}</div>}</div>
    {send && <SendInvoice c={send as any} onClose={() => { setSend(null); refresh(); }} onSent={refresh} />}
  </>;
}

// Bulk: email each family their invoice (or a reminder if the invoice was already sent), to the first email on file.
async function sendMany(rs: Row[]) {
  const inv = rs.filter(r => !r.invoice_sent_at).length, rem = rs.length - inv;
  if (!confirm(`Email ${[inv && `${inv} invoice${inv === 1 ? '' : 's'}`, rem && `${rem} reminder${rem === 1 ? '' : 's'}`].filter(Boolean).join(' and ')} to each family's email on file?`)) return;
  const { data: st } = await supabase.from('students').select('id,name,guardian_emails,student_emails').in('id', [...new Set(rs.map(r => r.student_id))]);
  const sent: string[] = [], failed: string[] = [];
  for (const r of rs) {
    const s = (st ?? []).find(x => x.id === r.student_id);
    const to = [...(s?.guardian_emails ?? []), ...(s?.student_emails ?? [])].map((e: string) => e.toLowerCase()).find((e: string) => /@/.test(e) && !e.endsWith('.local'));
    if (!to) { failed.push(`${s?.name ?? r.student_id} (no email)`); continue; }
    const x = await notify({ kind: 'invoice', id: r.id, to, reminder: !!r.invoice_sent_at }) as { ok?: boolean; reason?: string };
    (x.ok ? sent : failed).push(s?.name ?? r.student_id);
  }
  alert(`Sent ${sent.length}.${failed.length ? `\nNot sent: ${failed.join(', ')}` : ''}`);
}

// Bulk: record full payment for several invoices at once (same date and method).
function BulkPaid({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(manilaToday()); const [method, setMethod] = useState('Cash'); const [mail, setMail] = useState(true); const [busy, setBusy] = useState(false);
  const total = rows.reduce((n, r) => n + Number(r.balance_php), 0);
  async function save() {
    setBusy(true);
    for (const r of rows) {
      const { error } = await supabase.from('finance_ledger').insert({ type: 'Student payment', charge_id: r.id, date, category: 'Tuition', description: r.description ?? 'Student payment', amount_php: Number(r.balance_php), reference: method });
      if (error) { setBusy(false); return alert(error.message); }
      if (mail) await notify({ kind: 'paid-receipt', id: r.id, amount: Number(r.balance_php), method, date }).catch(() => null);
    }
    onDone();
  }
  return <Dialog title={`Mark ${rows.length} invoice${rows.length === 1 ? '' : 's'} as paid`} onClose={onClose}
    footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : `Mark paid · ${peso(total)}`}</button></>}>
    <div className="small">Each invoice is recorded as fully paid ({peso(total)} in total). For a part payment, use Mark as paid on that invoice instead.</div>
    <div className="form">
      <div className="field"><label htmlFor="bp-d">Date paid</label><input id="bp-d" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="field"><label htmlFor="bp-m">Method</label><select id="bp-m" value={method} onChange={e => setMethod(e.target.value)}>{['Cash', 'GCash', 'Bank transfer', 'Card', 'Other'].map(m => <option key={m}>{m}</option>)}</select></div>
    </div>
    <label className="row" style={{ gap: 8, marginTop: 10 }}><input type="checkbox" checked={mail} onChange={e => setMail(e.target.checked)} /> Email each family a payment receipt</label>
  </Dialog>;
}

function Plans() {
  const [m, setM] = useState(thisMonth());
  const [through, setThrough] = useState('');
  const [msg, setMsg] = useState('');
  const [k, setK] = useState(0);
  async function generate() {
    const d = await monthData(m);
    const rows = d.unbilled.filter(p => !through || p.due <= through);
    if (!rows.length) return setMsg('Nothing to generate: every active plan is already billed for this month.');
    if (!confirm(`Create ${rows.length} charges for ${monthLabel(m)}?`)) return;
    const { error } = await supabase.from('student_charges').insert(rows.map(p => ({ legacy_id: p.key, student_id: p.student_id, billing_plan_id: p.id,
      description: `${p.description} · ${m}`, due_date: p.due, amount_php: p.amount_php })));
    setMsg(error ? error.message : `Created ${rows.length} charges for ${monthLabel(m)}.`); setK(k + 1);
  }
  return <>
    <Head eyebrow="Finance" title="Billing plans" />
    <div className="card"><b>Generate monthly charges</b>
      <div className="toolbar"><MonthPick m={m} set={setM} />
        <input type="date" className="search" value={through} min={m + '-01'} max={monthEnd(m)} onChange={e => setThrough(e.target.value)} aria-label="Through date (optional)" />
        <button className="btn sm" onClick={generate}>Generate</button></div>
      <div className="small">Leave the date empty to bill the whole month, or pick a date to bill only plans due up to then.</div>
      {msg && <div className="small" role="status">{msg}</div>}</div>
    <Records key={k} table="billing_plans" title="Monthly plans" addLabel="Billing plan" cacheKey="fin-plans"
      defaults={{ active: true, first_due: manilaToday() }} order={[{ col: 'active', asc: false }]}
      search={(r, L) => studentName(L, r.student_id) + r.description}
      beforeSave={async r => { if (r.last_due && r.last_due < r.first_due) throw new Error('The last due date must be on or after the first due date.'); return { ...r, renewal_day: r.renewal_day || Number(String(r.first_due).slice(8)) }; }}
      fields={[
        { key: 'student_id', label: 'Student', type: 'student', required: true, full: true },
        { key: 'description', label: 'Description', required: true, full: true },
        { key: 'package_id', label: 'Package', type: 'package' },
        { key: 'amount_php', label: 'Amount (₱)', type: 'number', required: true },
        { key: 'first_due', label: 'First due date', type: 'date', required: true },
        { key: 'renewal_day', label: 'Renewal day (1–31)', type: 'number' },
        { key: 'last_due', label: 'Last due date (optional)', type: 'date' },
        { key: 'invoice_email', label: 'Preferred invoice email', type: 'email' },
        { key: 'auto_invoice', label: 'Create and email the invoice automatically on each due date', type: 'bool', full: true },
        { key: 'active', label: 'Active', type: 'bool' },
      ]}
      columns={[
        { label: 'Student', render: (r, L) => <StudentLink id={r.student_id} name={studentName(L, r.student_id)} /> },
        { label: 'Plan', render: r => r.description },
        { label: 'Amount', render: r => peso(r.amount_php), className: 'num' },
        { label: 'From', render: r => r.first_due, className: 'nowrap' },
        { label: 'Renews', render: r => <>{r.renewal_day ? `Day ${r.renewal_day}` : ''}{r.auto_invoice && <div className="muted">Auto-invoiced</div>}</> },
        { label: 'Until', render: r => r.last_due ?? 'Ongoing', className: 'nowrap' },
        { label: 'Active', render: r => r.active ? <Status s="Yes" /> : <Status s="No" /> },
      ]} />
    <Records table="family_package_requests" title="Family package requests" noAdd cacheKey="fin-pkgreq"
      fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Pending', 'Approved', 'Declined'] }]}
      order={[{ col: 'requested_at', asc: false }]} empty="No package requests."
      actions={(r, reload) => r.status === 'Pending' ? <>
        <button className="btn sm" onClick={async () => { await supabase.from('family_package_requests').update({ status: 'Approved' }).eq('id', r.id); reload(); }}>Approve</button>
        <button className="btn ghost sm" onClick={async () => { await supabase.from('family_package_requests').update({ status: 'Declined' }).eq('id', r.id); reload(); }}>Decline</button></> : null}
      columns={[
        { label: 'Student', render: (r, L) => studentName(L, r.student_id) },
        { label: 'Package', render: (r, L) => L.packages.find(p => p.id === r.package_id)?.name ?? r.package_id },
        { label: 'Starts', render: r => r.effective_date ?? '', className: 'nowrap' },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />
  </>;
}

const openProof = (path?: string | null) => viewProof(path);

// A family's payment screenshot: approving records the payment on the invoice and emails the family.
async function approveProof(r: Row, c?: Row) {
  if (c && Number(r.amount_php) > Number(c.balance_php)) { alert(`The amount is more than the remaining balance (${peso(c.balance_php)}).`); return false; }
  const { error } = await supabase.from('finance_ledger').insert({ type: 'Student payment', charge_id: r.charge_id, date: r.payment_date || manilaToday(),
    category: 'Tuition', description: c?.description ?? 'Student payment', amount_php: r.amount_php, reference: r.reference });
  if (error) { alert(error.message); return false; }
  await supabase.from('payment_proofs').update({ status: 'Approved' }).eq('id', r.id); notify({ kind: 'proof-approved', id: r.id });
  return true;
}
const declineProof = async (r: Row) => { await supabase.from('payment_proofs').update({ status: 'Declined' }).eq('id', r.id); };
const pendingProofs = async () => ((await supabase.from('payment_proofs').select('*').eq('status', 'Pending')).data ?? []) as Row[];

function Proofs() {
  const { data: charges } = useLoad('fin-proof-charges', async () => (await supabase.from('charge_balances').select('id,student_id,description,balance_php')).data ?? []);
  const ch = (id: string) => charges?.find(c => c.id === id);
  const [v, setV] = useView(PROOF_VIEWS);
  const pending = useLoad('fin-pending-proofs', pendingProofs);
  return <>
    <Head eyebrow="Finance" title="Payment proofs" />
    <Views views={PROOF_VIEWS} cur={v} set={setV} counts={{ 'To approve': pending.data?.length ?? 0 }} />
    {v === 'All screenshots' ? <Screenshots /> : <>
    <Records table="payment_proofs" title="Invoice screenshots to approve" noAdd order={[{ col: 'submitted_at', asc: true }]} cacheKey="fin-proofs-pending"
      filter={q => q.eq('status', 'Pending')}
      fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Pending', 'Approved', 'Declined'] }, { key: 'reference', label: 'Reference' }]}
      empty="Nothing to approve. Approved and declined screenshots are in All screenshots."
      actions={(r, reload) => <>
        <button className="btn ghost sm" onClick={() => openProof(r.file_path)}>View</button>
        {r.status === 'Pending' && <>
          <button className="btn sm" onClick={() => approveProof(r, ch(r.charge_id)).then(ok => { if (ok) { reload(); pending.refresh(); } })}>Approve</button>
          <button className="btn ghost sm" onClick={() => declineProof(r).then(() => { reload(); pending.refresh(); })}>Decline</button></>}</>}
      columns={[
        { label: 'Sent', render: r => String(r.submitted_at).slice(0, 10), className: 'nowrap' },
        { label: 'Invoice', render: (r, L) => <><b>{studentName(L, ch(r.charge_id)?.student_id)}</b><div className="muted">{ch(r.charge_id)?.description}</div></> },
        { label: 'From', render: r => <span className="muted">{r.submitted_by}</span> },
        { label: 'Paid on', render: r => r.payment_date, className: 'nowrap' },
        { label: 'Amount', render: r => peso(r.amount_php), className: 'num' },
        { label: 'Reference', render: r => r.reference },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />
    <div className="small">Approving records the payment in Transactions and lowers the invoice balance.</div></>}
  </>;
}
const PROOF_VIEWS = ['To approve', 'All screenshots'];

function Ledger() {
  const today = manilaToday();
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const [add, setAdd] = useState(false);
  const [k, setK] = useState(0);
  const { data: who } = useLoad('fin-charge-student', async () => Object.fromEntries(((await supabase.from('student_charges').select('id,student_id').order('due_date', { ascending: false }).range(0, 4999)).data ?? []).map(c => [c.id, c.student_id])) as Record<string, string>);
  return <>
    <Head eyebrow="Finance" title="Transactions">
      <input type="date" className="search" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" />
      <input type="date" className="search" value={to} onChange={e => setTo(e.target.value)} aria-label="To" />
      <button className="btn sm" onClick={() => setAdd(true)}><Icon name="plus" size={16} />Record</button>
    </Head>
    <Records key={k} table="finance_ledger" title="Ledger" noAdd cacheKey={`fin-ledger:${from}:${to}`}
      filter={q => q.gte('date', from).lte('date', to)} order={[{ col: 'date', asc: false }]}
      search={(r, L) => [who?.[r.charge_id] ? studentName(L, who[r.charge_id]) : '', r.description, r.reference, r.category, r.type].join(' ')}
      fields={[{ key: 'date', label: 'Date', type: 'date', required: true }, { key: 'category', label: 'Category' },
        { key: 'description', label: 'Description', full: true }, { key: 'amount_php', label: 'Amount (₱)', type: 'number', required: true }, { key: 'reference', label: 'Reference' }]}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'Member', render: (r, L) => { const sid = who?.[r.charge_id]; return sid ? <StudentLink id={sid} name={studentName(L, sid)} /> : <span className="muted">—</span>; } },
        { label: 'Type', render: r => <Status s={r.type === 'Expense' ? 'Expense' : r.type} /> },
        { label: 'Category', render: r => r.category },
        { label: 'Description', render: r => r.description },
        { label: 'Amount', render: r => <b style={r.type === 'Expense' ? { color: 'var(--bad)' } : undefined}>{r.type === 'Expense' ? '−' : ''}{peso(r.amount_php)}</b>, className: 'num' },
        { label: 'Reference', render: r => <span className="muted">{r.reference}</span> },
      ]} />
    {add && <RecordEntry onClose={() => setAdd(false)} onSaved={() => { setAdd(false); setK(k + 1); }} />}
  </>;
}

// Record a student payment (up to the invoice's remaining balance), other income, or an expense.
function RecordEntry({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const L = useLookups();
  const { data: open } = useLoad('fin-open', async () => (await supabase.from('charge_balances').select('*').gt('balance_php', 0).order('due_date')).data ?? []);
  const [v, setV] = useState<Row>({ type: 'Student payment', date: manilaToday(), amount_php: '', charge_id: '', category: '', description: '', reference: '' });
  const [msg, setMsg] = useState('');
  const set = (k: string, x: any) => setV(o => ({ ...o, [k]: x }));
  const charge = open?.find(c => c.id === v.charge_id);
  async function save() {
    const amt = Number(v.amount_php);
    if (!(amt > 0)) return setMsg('Enter an amount.');
    if (v.type === 'Student payment') {
      if (!charge) return setMsg('Pick the invoice being paid.');
      if (amt > Number(charge.balance_php)) return setMsg(`That's more than the remaining balance of ${peso(charge.balance_php)}.`);
    }
    const { error } = await supabase.from('finance_ledger').insert({ type: v.type, charge_id: v.type === 'Student payment' ? v.charge_id : null, date: v.date,
      category: v.category || (v.type === 'Student payment' ? 'Tuition' : null), description: v.description || charge?.description || null, amount_php: amt, reference: v.reference || null });
    if (error) return setMsg(error.message);
    onSaved();
  }
  return <Dialog title="Record a transaction" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save}>Save</button></>}>
    <div className="form">
      <div className="field"><label htmlFor="t-type">Type</label><select id="t-type" value={v.type} onChange={e => set('type', e.target.value)}><option>Student payment</option><option>Other income</option><option>Expense</option></select></div>
      <div className="field"><label htmlFor="t-date">Date</label><input id="t-date" type="date" value={v.date} onChange={e => set('date', e.target.value)} /></div>
      {v.type === 'Student payment' && <div className="field full"><label htmlFor="t-ch">Invoice</label>
        <select id="t-ch" value={v.charge_id} onChange={e => set('charge_id', e.target.value)}><option value="">Choose an open invoice…</option>
          {(open ?? []).map(c => <option key={c.id} value={c.id}>{L.data ? studentName(L.data, c.student_id) : ''} · {c.description} · balance {peso(c.balance_php)}</option>)}</select></div>}
      {v.type !== 'Student payment' && <div className="field"><label htmlFor="t-cat">Category</label><input id="t-cat" value={v.category} onChange={e => set('category', e.target.value)} placeholder={v.type === 'Expense' ? 'e.g. Rent, Utilities' : 'e.g. Merchandise, Rental'} /></div>}
      <div className="field"><label htmlFor="t-amt">Amount (₱)</label><input id="t-amt" type="number" inputMode="decimal" value={v.amount_php} onChange={e => set('amount_php', e.target.value)} /></div>
      <div className="field full"><label htmlFor="t-desc">Description</label><input id="t-desc" value={v.description} onChange={e => set('description', e.target.value)} /></div>
      <div className="field"><label htmlFor="t-ref">Reference</label><input id="t-ref" value={v.reference} onChange={e => set('reference', e.target.value)} /></div>
    </div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

const MORE = ['Billing plans', 'Change history', 'Merchandise', 'Studio rentals', 'Private classes', 'Payroll'];
function More() {
  const [t, setT] = useSubTab(MORE);
  return <>
    {t !== 'Billing plans' && <Head eyebrow="Finance" title={t} />}
    <SubTabs tabs={MORE} cur={t} set={setT} />
    {t === 'Billing plans' && <Plans />}
    {t === 'Change history' && <ChangeHistory />}
    {t === 'Merchandise' && <MerchFinance />}
    {t === 'Studio rentals' && <Rentals />}
    {t === 'Private classes' && <Privates />}
    {t === 'Payroll' && <><Payroll readOnly />
      <Records table="payroll_runs" title="Saved payroll runs" noAdd cacheKey="fin-payruns" fields={[]} order={[{ col: 'period_start', asc: false }]}
        empty="No saved payroll yet. Admin saves payroll under Coaches → Payroll."
        columns={[
          { label: 'Covers', render: r => `${r.period_start} – ${r.period_end}`, className: 'nowrap' },
          { label: 'Coach', render: (r, L) => L.coaches.find(c => c.id === r.coach_id)?.name ?? '' },
          { label: 'Classes', render: r => r.regular_sessions, className: 'num' },
          { label: 'Private', render: r => r.private_sessions, className: 'num' },
          { label: 'Extra', render: r => r.extra_sessions, className: 'num' },
          { label: 'Amount', render: r => <b>{peso(r.total_php)}</b>, className: 'num' },
          { label: 'Status', render: r => <Status s={r.status} /> },
        ]} /></>}
  </>;
}

// Shop money only: payments to check, and what was sold in a date range (order handling stays in Admin → Merch).
function MerchFinance() {
  const [sp] = useSearchParams();
  const [v, setV] = useState(['To check', 'Bank check'].includes(sp.get('v') ?? '') ? sp.get('v')! : 'Sales');
  const { session } = useAuth();
  const me = session?.user.email ?? '';
  const [unchecked, setUnchecked] = useState(true);
  const r = useRange();
  const items = (o: Row) => (o.items ?? []).map((i: Row) => `${i.qty}× ${i.name ?? i.sku}`).join(', ');
  const { data: tot } = useLoad(`fin-merch-tot:${r.from}:${r.to}`, async () => {
    const { data } = await supabase.from('merch_orders').select('total_php,ledger_status').in('status', ['Paid', 'Ready for pickup', 'Shipped', 'Completed']).gte('payment_date', r.from).lte('payment_date', r.to);
    return { sum: (data ?? []).reduce((n, o) => n + Number(o.total_php), 0), n: data?.length ?? 0, missing: (data ?? []).filter(o => Number(o.total_php) > 0 && !['Posted', 'No charge'].includes(o.ledger_status)).length };
  });
  const cols = [
    { label: 'Paid on', render: (o: Row) => o.payment_date ?? String(o.created_at).slice(0, 10), className: 'nowrap' },
    { label: 'Customer', render: (o: Row) => <><b>{o.name}</b><div className="muted">{/\.local$/.test(o.email ?? '') ? 'Walk-in' : o.email}</div></> },
    { label: 'Items', render: (o: Row) => <div style={{ minWidth: 160 }}>{items(o)}</div> },
    { label: 'Total', render: (o: Row) => <b>{peso(o.total_php)}</b>, className: 'num' },
    { label: 'Paid by', render: (o: Row) => o.payment_reference },
  ];
  return <>
    <div className="seg" role="tablist">{['Sales', 'To check', 'Bank check'].map(x => <button key={x} role="tab" aria-selected={x === v} className={x === v ? 'on' : ''} onClick={() => setV(x)}>{x}</button>)}</div>
    {v === 'To check' ? <Records key="chk" table="merch_orders" title="Shop payments to check" noAdd noEdit fields={[]} cacheKey="fin-merch-chk"
      filter={q => q.in('status', ['For verification', 'Payment processing'])} order={[{ col: 'created_at' }]} empty="No shop payments waiting for checking."
      actions={(o, reload) => <>
        {o.status === 'Payment processing' && <span className="pill warn">Waiting for "Successful" screenshot</span>}
        <button className="btn ghost sm" onClick={() => openShopProof(o.proof_path)}>Screenshot</button>
        <button className="btn sm" onClick={async () => { await postMerch(o, 'Paid'); reload(); }}>Confirm paid</button>
        {o.status === 'For verification' && <button className="btn ghost sm" title="The screenshot says Processing, not Successful" onClick={async () => { await stillProcessing(o); reload(); }}>Still processing</button>}
        <button className="btn ghost sm" onClick={async () => { await supabase.from('merch_orders').update({ status: 'Awaiting payment' }).eq('id', o.id); reload(); }}>Reject</button></>}
      columns={cols} />
    : v === 'Bank check' ? <>{r.ui}
      <div className="small">For whoever holds SHERO's GCash and bank: open the account's history and tick each payment you can see there (same amount and reference number).</div>
      <label className="check small"><input type="checkbox" checked={unchecked} onChange={e => setUnchecked(e.target.checked)} />Only payments not ticked yet</label>
      <Records key={'b' + r.from + r.to + unchecked} table="merch_orders" title="Shop payments to match with the bank" noAdd noEdit fields={[]} cacheKey={`fin-merch-bank:${r.from}:${r.to}:${unchecked}`}
        filter={q => { const x = q.not('payment_reference', 'is', null).in('status', ['For verification', 'Payment processing', 'Paid', 'Ready for pickup', 'Shipped', 'Completed']).gte('payment_date', r.from).lte('payment_date', r.to); return unchecked ? x.is('bank_checked_at', null) : x; }}
        order={[{ col: 'payment_date' }]} empty="Nothing to match in these dates." search={o => [o.name, o.payment_reference, o.total_php].join(' ')}
        actions={(o, reload) => o.bank_checked_at
          ? <><span className="pill ok">Seen in bank</span><button className="btn ghost sm" onClick={async () => { await bankCheck(o, me, false); reload(); }}>Undo</button></>
          : <><button className="btn ghost sm" onClick={() => openShopProof(o.proof_path)}>Screenshot</button><button className="btn sm" onClick={async () => { await bankCheck(o, me, true); reload(); }}>✓ Seen in bank</button></>}
        columns={[
          { label: 'Paid on', render: (o: Row) => o.payment_date, className: 'nowrap' },
          { label: 'Amount', render: (o: Row) => <b>{peso(o.total_php)}</b>, className: 'num' },
          { label: 'Reference no.', render: (o: Row) => <code>{o.payment_reference}</code> },
          { label: 'Customer', render: (o: Row) => o.name },
          { label: 'Order', render: (o: Row) => <Status s={o.status} /> },
        ]} /></>
    : <>{r.ui}
      {tot && <div className="small">{tot.n} paid order{tot.n === 1 ? '' : 's'} · <b>{peso(tot.sum)}</b>{tot.missing ? ` · ${tot.missing} not in the ledger yet` : ''}</div>}
      <Records key={'s' + r.from + r.to} table="merch_orders" title="Shop sales" noAdd noEdit fields={[]} cacheKey={`fin-merch:${r.from}:${r.to}`}
        filter={q => q.in('status', ['Paid', 'Ready for pickup', 'Shipped', 'Completed']).gte('payment_date', r.from).lte('payment_date', r.to)} order={[{ col: 'payment_date', asc: false }]}
        empty="No shop sales in these dates." search={o => [o.name, o.email, o.payment_reference].join(' ')}
        actions={(o, reload) => Number(o.total_php) > 0 && !['Posted', 'No charge'].includes(o.ledger_status) ? <button className="btn ghost sm" onClick={async () => { await postMerch(o, o.status); reload(); }}>Add to ledger</button> : null}
        columns={[...cols, { label: 'Ledger', render: (o: Row) => <Status s={o.ledger_status === 'No charge' ? 'Free' : o.ledger_status === 'Posted' ? 'Posted' : 'Not posted'} /> }]} /></>}
  </>;
}

function useRange() {
  const today = manilaToday();
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(monthEnd(today.slice(0, 7)));
  const ui = <div className="toolbar"><input type="date" className="search" value={from} onChange={e => setFrom(e.target.value)} aria-label="From" />
    <input type="date" className="search" value={to} onChange={e => setTo(e.target.value)} aria-label="To" /></div>;
  return { from, to, ui };
}
function Rentals() {
  return <RentalClients />;
}
function Privates() {
  const r = useRange();
  return <>{r.ui}<Records table="private_classes" title="Private and extra class fees" noAdd cacheKey={`fin-priv:${r.from}:${r.to}`}
    filter={q => q.gte('date', r.from).lte('date', r.to)} order={[{ col: 'date' }]} fields={[]} noEdit
    actions={(x, reload) => <PrivateBilling r={x} reload={reload} />}
    columns={[
      { label: 'Date', render: x => x.date, className: 'nowrap' },
      { label: 'Class', render: (x, L) => <><b>{x.class_name}</b><div className="muted">{studentName(L, x.student_id) || x.student_name}</div></> },
      { label: 'Type', render: x => x.session_type },
      { label: 'Status', render: x => <Status s={x.status} /> },
      { label: 'Fee', render: x => x.rate_php != null ? peso(x.rate_php) : '', className: 'num' },
      { label: 'Coach pay', render: x => x.coach_rate_php != null ? peso(x.coach_rate_php) : '', className: 'num' },
    ]} /></>;
}
