import { useAuth } from '../../lib/auth';
import MarkPaid from '../../components/MarkPaid';
import SendInvoice from '../../components/SendInvoice';
import { useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { beltColor, manilaToday, peso } from '../../lib/format';
import Dialog from '../../components/Dialog';
import Loading from '../../components/Loading';
import type { Row } from '../../components/Records';
import { StudentNotes } from '../../components/StudentNotes';
import { notify } from '../../lib/notify';
import { BELTS } from '../../lib/format';

type Att = { id: string; date: string; status: string; class_label: string | null; slot_id: string | null };
type Inv = { id: string; description: string; due_date: string; amount_php: number; paid_php: number; balance_php: number; legacy_id: string | null; invoice_sent_at?: string | null; discount_pct?: number; net_php?: number };
type Pkg = { id: string; name: string; sessions_included: number | null };

const fmt = (d: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', o);
const monthKey = (d: string) => d.slice(0, 7);
const monthName = (k: string) => new Date(k + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
const addMonth = (d: string) => { const x = new Date(d + 'T00:00:00'); x.setMonth(x.getMonth() + 1); return x.toISOString().slice(0, 10); };

// Works out the package a member is on from their latest package invoice, and how many classes
// they used since it started (one month from the invoice date).
function sessionsLeft(inv: Inv[], att: Att[], pkgs: Pkg[], gymdesk?: string | null, today = manilaToday()) {
  const match = (t: string) => {
    const s = t.toLowerCase();
    if (/unlimited/.test(s)) return { name: 'Monthly Unlimited', included: null as number | null };
    const id = /champion/.test(s) ? 'champion' : /essential/.test(s) ? 'essential' : /4 class pack|4-pack|4 sessions/.test(s) ? 'adult-four' : '';
    const p = pkgs.find(k => k.id === id);
    return p ? { name: p.name, included: p.sessions_included } : null;
  };
  const last = [...inv].filter(i => i.due_date <= today).sort((a, b) => b.due_date.localeCompare(a.due_date)).map(i => ({ i, m: match(i.description) })).find(x => x.m);
  if (!last) return { name: gymdesk || null, start: null, end: null, included: null, used: 0 };
  const start = last.i.due_date, end = addMonth(start);
  const used = att.filter(a => a.date >= start && a.date < end && (a.status === 'Present' || a.status === 'Late')).length;
  return { name: last.m!.name, start, end, included: last.m!.included, used, paid: Number(last.i.balance_php) <= 0 };
}

const TABS = ['Overview', 'Attendance', 'Invoices', 'Belts', 'Notes', 'Orders'] as const;
export default function MemberProfile({ s, onClose, onOpen, member }: { s: Row; onClose: () => void; onOpen?: (r: Row) => void; member?: boolean }) {
  const [tab, setTab] = useState<typeof TABS[number]>('Overview');
  const { roles } = useAuth();
  const [invF, setInvF] = useState<'All' | 'Unpaid' | 'Paid'>('All');
  const go = (t: typeof TABS[number], f?: 'All' | 'Unpaid' | 'Paid') => { if (f) setInvF(f); setTab(t); };
  const { data, error, refresh } = useLoad('profile:' + s.id, async () => {
    const [a, c, p] = await Promise.all([
      supabase.from('student_attendance').select('id,date,status,class_label,slot_id').eq('student_id', s.id).neq('status', 'Removed').order('date', { ascending: false }).limit(2000),
      supabase.from('charge_balances').select('id,description,due_date,amount_php,paid_php,balance_php,legacy_id,invoice_sent_at,discount_pct,net_php').eq('student_id', s.id).order('due_date', { ascending: false }),
      supabase.from('packages').select('id,name,sessions_included'),
    ]);
    if (a.error) throw a.error; if (c.error) throw c.error;
    return { att: (a.data ?? []) as Att[], inv: (c.data ?? []) as Inv[], pkgs: (p.data ?? []) as Pkg[] };
  });
  const slots = useLoad('slots-names', async () => Object.fromEntries(((await supabase.from('class_slots').select('id,class_name')).data ?? []).map(x => [x.id, x.class_name])) as Record<string, string>);
  const today = manilaToday();
  const emails = [...(s.guardian_emails ?? []), ...(s.student_emails ?? [])];

  return <Dialog title={s.name} onClose={onClose} footer={<><span className="grow" /><button className="btn" onClick={onClose}>Done</button></>}>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <span className={'mbadge ' + String(s.member_status ?? 'Member').toLowerCase()}>{s.member_status ?? 'Member'}</span>
      {s.belt && <span className={'belt ' + beltColor(s.belt)}>{s.belt}</span>}
      {s.birth_date && <span className="small muted">Born {fmt(s.birth_date)}</span>}
    </div>
    <div className="mtabs" role="tablist">{TABS.filter(k => !(member && k === 'Notes')).map(k =>
      <button key={k} role="tab" aria-selected={tab === k} className={'mtab' + (tab === k ? ' on' : '')} onClick={() => go(k, k === 'Invoices' ? 'All' : undefined)}>{k}</button>)}</div>
    {tab === 'Notes' ? <StudentNotes studentId={s.id} /> : tab === 'Belts' ? <BeltsTab s={s} member={member || !roles.includes('admin')} /> : tab === 'Orders' ? <OrdersTab s={s} emails={emails} /> :
      !data ? <Loading error={error} /> : tab === 'Overview' ? <><Overview s={s} d={data} today={today} emails={emails} member={member} go={go} /><Family s={s} emails={emails} onOpen={member ? undefined : onOpen} /></> :
      tab === 'Attendance' ? <AttendanceTab studentId={s.id} att={data.att} slots={slots.data ?? {}} edit={!member && roles.includes('admin')} onChange={refresh} /> : <InvoicesTab key={invF} initial={invF} studentId={s.id} inv={data.inv} emails={emails} onSent={refresh} member={member} />}
  </Dialog>;
}

function Overview({ s, d, today, emails, member, go }: { s: Row; d: { att: Att[]; inv: Inv[]; pkgs: Pkg[] }; today: string; emails: string[]; member?: boolean; go: (t: typeof TABS[number], f?: 'All' | 'Unpaid' | 'Paid') => void }) {
  const sl = sessionsLeft(d.inv, d.att, d.pkgs, s.gymdesk_package, today);
  const lastVisit = s.last_visit ?? d.att.find(a => a.status === 'Present' || a.status === 'Late')?.date;
  const thisMonth = d.att.filter(a => monthKey(a.date) === today.slice(0, 7)).length;
  const due = d.inv.reduce((n, i) => n + Math.max(Number(i.balance_php), 0), 0);
  const unpaid = d.inv.filter(i => Number(i.balance_php) > 0).length;
  const paidTotal = d.inv.reduce((n, i) => n + Number(i.paid_php), 0);
  const first = d.att.length ? d.att[d.att.length - 1].date : null;
  const left = sl.included != null ? Math.max(sl.included - sl.used, 0) : null;
  return <>
    <div className="card statbtn" role="button" tabIndex={0} onClick={() => go('Attendance')} onKeyDown={e => { if (e.key === 'Enter') go('Attendance'); }} style={{ margin: 0 }}>
      <div className="small muted">Sessions left</div>
      {sl.start ? <>
        <div style={{ fontSize: '1.9rem', fontWeight: 800, lineHeight: 1.1 }}>{left == null ? 'Unlimited' : left}{sl.included != null && <span className="small muted" style={{ fontWeight: 500 }}> of {sl.included}</span>}</div>
        <div className="small">{sl.name} · {fmt(sl.start, { month: 'short', day: 'numeric' })} to {fmt(sl.end!, { month: 'short', day: 'numeric' })} · {sl.used} class{sl.used === 1 ? '' : 'es'} used{sl.end! <= today ? ' · period ended, renewal due' : ''}</div>
        {sl.included != null && <div className="mbar-track" style={{ height: 8, borderRadius: 4, background: 'var(--line)', marginTop: 8 }}><div style={{ height: '100%', width: Math.min(100, (sl.used / sl.included) * 100) + '%', background: 'var(--plum)', borderRadius: 4 }} /></div>}
      </> : <div className="small">{sl.name ? `${sl.name} (no package invoice on record)` : 'No package on record'}</div>}
    </div>
    <div className="stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 8 }}>
      <Stat k="Classes this month" v={String(thisMonth)} onClick={() => go('Attendance')} />
      <Stat k="Last visit" v={lastVisit ? fmt(lastVisit) : '—'} onClick={() => go('Attendance')} />
      <Stat k="Balance due" v={due > 0 ? peso(due) : 'All paid'} warn={due > 0} sub={unpaid ? `${unpaid} unpaid invoice${unpaid > 1 ? 's' : ''} · ${member ? 'pay' : 'view / mark paid'} ›` : undefined} onClick={() => go('Invoices', due > 0 ? 'Unpaid' : 'All')} />
      <Stat k="Total paid" v={peso(paidTotal)} sub={first ? `Training since ${fmt(first, { month: 'short', year: 'numeric' })}` : undefined} onClick={() => go('Invoices', 'Paid')} />
    </div>
    <div className="card" style={{ margin: 0 }}>
      <div className="small muted">Contact</div>
      <div className="small">{s.contact_name ? <b>{s.contact_name} </b> : null}{s.contact_mobile ?? ''}</div>
      {emails.map(e => <div key={e} className="small"><a href={'mailto:' + e}>{e}</a></div>)}
      {s.emergency_name && <div className="small muted">Emergency: {s.emergency_name}{s.emergency_relation ? ` (${s.emergency_relation})` : ''} {s.emergency_mobile ?? ''}</div>}
      {member && s.next_grading && <div className="small">Next grading: <b>{fmt(s.next_grading)}</b></div>}
      <div className="small muted">Waiver: {s.waiver_name ? `signed by ${s.waiver_name}` : (s.docs ?? []).length ? 'on file (Gymdesk)' : 'not on file'}</div>
    </div>
  </>;
}

const Stat = ({ k, v, sub, warn, onClick }: { k: string; v: string; sub?: string; warn?: boolean; onClick?: () => void }) =>
  <div className={'card' + (onClick ? ' statbtn' : '')} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick}
    onKeyDown={e => { if (onClick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); } }} style={{ margin: 0, padding: '10px 12px' }}><div className="small muted">{k}</div><b style={{ fontSize: '1.05rem', color: warn ? 'var(--danger, #b3261e)' : undefined }}>{v}</b>{sub && <div className="small muted">{sub}</div>}</div>;

const STATUSES = ['Present', 'Late', 'Absent', 'Excused'];
function AttendanceTab({ studentId, att, slots, edit, onChange }: { studentId: string; att: Att[]; slots: Record<string, string>; edit?: boolean; onChange?: () => void }) {
  const [adding, setAdding] = useState(false);
  async function change(a: Att, v: string) {
    if (v === 'Removed' && !confirm(`Remove ${fmt(a.date)} from this member's attendance?`)) return;
    const { error } = await supabase.from('student_attendance').update({ status: v }).eq('id', a.id);
    if (error) return alert(error.message);
    onChange?.();
  }
  const months = useMemo(() => [...new Set(att.map(a => monthKey(a.date)))], [att]);
  const [m, setM] = useState(months[0] ?? '');
  const addBtn = edit && <button className="btn sm addbtn" onClick={() => setAdding(true)} aria-label="Add attendance"><span aria-hidden>+</span> Attendance</button>;
  const addDlg = adding && <AddAttendance studentId={studentId} onClose={() => setAdding(false)} onDone={() => { setAdding(false); onChange?.(); }} />;
  if (!att.length) return <><div className="empty">No attendance yet.</div>{addBtn}{addDlg}</>;
  const list = att.filter(a => monthKey(a.date) === m);
  const present = list.filter(a => a.status === 'Present' || a.status === 'Late').length;
  return <>
    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
      <select className="pselect" value={m} onChange={e => setM(e.target.value)} aria-label="Month">{months.map(k => <option key={k} value={k}>{monthName(k)}</option>)}</select>
      <span className="small grow"><b>{present}</b> class{present === 1 ? '' : 'es'} attended</span>{addBtn}
    </div>{addDlg}
    <div className="list">{list.map((a, i) => <div className="item" key={a.date + i}>
      <div className="grow"><div className="title">{a.class_label || (a.slot_id && slots[a.slot_id]) || 'Class'}</div><div className="sub">{fmt(a.date, { weekday: 'short', month: 'short', day: 'numeric' })}</div></div>
      {edit ? <select className={'pselect attsel ' + a.status.toLowerCase()} value={a.status} aria-label={'Attendance on ' + a.date} onChange={e => change(a, e.target.value)}>
        {STATUSES.map(k => <option key={k}>{k}</option>)}<option value="Removed">Remove (wrong tap)</option></select>
        : <span className={'pill ' + (a.status === 'Absent' ? 'bad' : a.status === 'Present' ? 'ok' : '')}>{a.status}</span>}</div>)}</div>
  </>;
}

function InvoicesTab({ inv, emails, onSent, member, initial = 'All', studentId }: { studentId: string; inv: Inv[]; emails: string[]; onSent: () => void; member?: boolean; initial?: 'All' | 'Unpaid' | 'Paid' }) {
  const [f, setF] = useState<'All' | 'Unpaid' | 'Paid'>(initial);
  const [busy, setBusy] = useState('');
  const [pay, setPay] = useState<Inv | null>(null);
  const [send, setSend] = useState<Inv | null>(null);
  const remind = (i: Inv) => setSend(i);
  const [adding, setAdding] = useState(false);
  const addBtn = !member && <button className="btn sm addbtn" onClick={() => setAdding(true)} aria-label="New invoice"><span aria-hidden>+</span> Invoice</button>;
  const addDlg = adding && <NewInvoice studentId={studentId} onClose={() => setAdding(false)} onDone={() => { setAdding(false); onSent(); }} />;
  if (!inv.length) return <><div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>{addBtn}</div><div className="empty">No invoices yet.</div>{addDlg}</>;
  const list = inv.filter(i => f === 'All' || (f === 'Paid' ? Number(i.balance_php) <= 0 : Number(i.balance_php) > 0));
  return <>
    {addDlg}
    <div className="mtabs" role="tablist" style={{ alignItems: 'center' }}>{(['All', 'Unpaid', 'Paid'] as const).map(k => <button key={k} role="tab" aria-selected={f === k} className={'mtab' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{k} <span className="mcount">{inv.filter(i => k === 'All' || (k === 'Paid' ? Number(i.balance_php) <= 0 : Number(i.balance_php) > 0)).length}</span></button>)}<span className="grow" />{addBtn}</div>
    <div className="list">{list.map(i => { const paid = Number(i.balance_php) <= 0; return <div className="item" key={i.id}>
      <div className="grow"><div className="title wrap">{i.description}</div><div className="sub">{fmt(i.due_date)}{i.legacy_id?.startsWith('gd-inv-') ? ' · Gymdesk #' + i.legacy_id.slice(7) : ''}{!paid && Number(i.paid_php) > 0 ? ` · ${peso(i.balance_php)} left` : ''}</div></div>
      <div style={{ textAlign: 'right' }}><b>{Number(i.discount_pct) > 0 ? <><s className="muted" style={{ fontWeight: 400 }}>{peso(i.amount_php)}</s> {peso(i.net_php ?? 0)}</> : peso(i.amount_php)}</b><div><span className={'pill ' + (paid ? 'ok' : 'bad')}>{paid ? 'Paid' : 'Unpaid'}</span></div>
        {!paid && member && <a className="btn sm" style={{ marginTop: 4 }} href="/member/payments">Pay</a>}
        {!paid && !member && <div className="btns" style={{ marginTop: 4, justifyContent: 'flex-end' }}><button className="btn sm" onClick={() => setPay(i)}>Mark as paid</button><button className="btn ghost sm" disabled={busy === i.id} onClick={() => remind(i)}>{busy === i.id ? 'Sending…' : i.invoice_sent_at ? 'Send reminder' : 'Send invoice'}</button></div>}</div></div>; })}</div>
    {pay && <MarkPaid c={pay} onClose={() => setPay(null)} onDone={onSent} />}
    {send && <SendInvoice c={{ ...send, student_id: studentId }} reminder={!!send.invoice_sent_at} onClose={() => setSend(null)} onSent={onSent} />}
  </>;
}

// Add a class this member attended (a missed tick, or a make-up class).
function AddAttendance({ studentId, onClose, onDone }: { studentId: string; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(manilaToday());
  const [slot, setSlot] = useState('');
  const [status, setStatus] = useState('Present');
  const [msg, setMsg] = useState('');
  const dow = new Date(date + 'T00:00:00').getDay();
  const { data: slots } = useLoad('att-add-slots', async () => (await supabase.from('class_slots').select('id,day_of_week,class_name,start_time').eq('active', true).order('start_time')).data ?? []);
  const day = (slots ?? []).filter(x => x.day_of_week === dow);
  const t12 = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  async function save() {
    if (!slot) return setMsg('Pick the class.');
    setMsg('Saving…');
    const { error } = await supabase.rpc('att_mark', { p_student: studentId, p_slot: slot, p_date: date, p_status: status });
    if (error) return setMsg(error.message);
    onDone();
  }
  return <Dialog title="Add attendance" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save}>Add</button></>}>
    <div className="form">
      <div className="field"><label htmlFor="aa-d">Date</label><input id="aa-d" type="date" value={date} onChange={e => { setDate(e.target.value); setSlot(''); }} /></div>
      <div className="field"><label htmlFor="aa-s">Status</label><select id="aa-s" value={status} onChange={e => setStatus(e.target.value)}>{STATUSES.map(k => <option key={k}>{k}</option>)}</select></div>
      <div className="field full"><label htmlFor="aa-c">Class</label><select id="aa-c" value={slot} onChange={e => setSlot(e.target.value)}>
        <option value="">{day.length ? 'Pick a class' : 'No classes on this day'}</option>{day.map(x => <option key={x.id} value={x.id}>{t12(x.start_time)} · {x.class_name}</option>)}</select></div>
    </div>
    {msg && <div className="small" role="status">{msg}</div>}
  </Dialog>;
}

// Bill this member for something: a package, a private class, a fee.
function NewInvoice({ studentId, onClose, onDone }: { studentId: string; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState({ description: '', amount: '', discount: '0', due: manilaToday(), issued: '', notes: '' });
  const [msg, setMsg] = useState('');
  const set = (k: keyof typeof v, x: string) => setV({ ...v, [k]: x });
  const { data: pkgs } = useLoad('inv-add-pkgs', async () => (await supabase.from('packages').select('id,name,price_php').eq('active', true).order('name')).data ?? []);
  const amt = Number(v.amount), pct = Math.min(100, Math.max(0, Number(v.discount) || 0));
  async function save() {
    if (!v.description.trim()) return setMsg('Add a description.');
    if (!(amt > 0)) return setMsg('Enter the amount.');
    setMsg('Saving…');
    const { error } = await supabase.from('student_charges').insert({ student_id: studentId, description: v.description.trim(), amount_php: amt, discount_pct: pct,
      due_date: v.due, issued_on: v.issued || null, notes: v.notes.trim() || null });
    if (error) return setMsg(error.message);
    onDone();
  }
  return <Dialog title="New invoice" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save}>Create invoice</button></>}>
    {!!pkgs?.length && <div className="field"><label htmlFor="ni-p">Package (optional)</label><select id="ni-p" value="" onChange={e => { const k = pkgs.find(x => x.id === e.target.value); if (k) setV({ ...v, description: k.name, amount: String(k.price_php ?? '') }); }}>
      <option value="">Fill in from a package…</option>{pkgs.map(k => <option key={k.id} value={k.id}>{k.name} · {peso(k.price_php)}</option>)}</select></div>}
    <div className="form">
      <div className="field full"><label htmlFor="ni-d">Description *</label><input id="ni-d" value={v.description} onChange={e => set('description', e.target.value)} /></div>
      <div className="field"><label htmlFor="ni-a">Full price (₱) *</label><input id="ni-a" type="number" inputMode="decimal" value={v.amount} onChange={e => set('amount', e.target.value)} /></div>
      <div className="field"><label htmlFor="ni-x">Discount (%)</label><input id="ni-x" type="number" inputMode="decimal" value={v.discount} onChange={e => set('discount', e.target.value)} /></div>
      <div className="field"><label htmlFor="ni-i">Invoice date</label><input id="ni-i" type="date" value={v.issued} onChange={e => set('issued', e.target.value)} /></div>
      <div className="field"><label htmlFor="ni-u">Due date *</label><input id="ni-u" type="date" value={v.due} onChange={e => set('due', e.target.value)} /></div>
      <div className="field full"><label htmlFor="ni-n">Note on the invoice (optional)</label><textarea id="ni-n" value={v.notes} onChange={e => set('notes', e.target.value)} /></div>
    </div>
    {amt > 0 && pct > 0 && <div className="small">Family pays <b>{peso(Math.round(amt * (1 - pct / 100) * 100) / 100)}</b> ({pct}% off {peso(amt)}).</div>}
    <div className="small muted">The invoice is saved, not emailed. Use Send invoice to preview and email it.</div>
    {msg && <div className="small" role="status">{msg}</div>}
  </Dialog>;
}

// Brothers, sisters and parents who train too: other members sharing an email with this one.
function Family({ s, emails, onOpen }: { s: Row; emails: string[]; onOpen?: (r: Row) => void }) {
  const { data } = useLoad('family:' + s.id, async () => {
    if (!emails.length) return [] as Row[];
    const [a, b] = await Promise.all([
      supabase.from('students').select('*').overlaps('guardian_emails', emails).is('merged_into', null),
      supabase.from('students').select('*').overlaps('student_emails', emails).is('merged_into', null),
    ]);
    const m = new Map<string, Row>(); for (const r of [...(a.data ?? []), ...(b.data ?? [])]) if (r.id !== s.id) m.set(r.id, r);
    return [...m.values()];
  });
  if (!data?.length) return null;
  return <div className="card" style={{ margin: 0 }}>
    <div className="small muted">Family</div>
    {data.map(r => <div key={r.id} className="row" style={{ gap: 8, alignItems: 'center', marginTop: 4 }}>
      {onOpen ? <button className="linkbtn" style={{ fontWeight: 700 }} onClick={() => onOpen(r)}>{r.name}</button> : <b>{r.name}</b>}
      <span className={'mbadge ' + String(r.member_status ?? 'Member').toLowerCase()}>{r.member_status ?? 'Member'}</span>
      {r.belt && <span className="small muted">{r.belt}</span>}</div>)}
  </div>;
}

type Belt = { id: string; belt: string; awarded_on: string; note: string | null };
function BeltsTab({ s, member }: { s: Row; member?: boolean }) {
  const { data, error, refresh } = useLoad('belts:' + s.id, async () => {
    const { data, error } = await supabase.from('belt_history').select('id,belt,awarded_on,note').eq('student_id', s.id).order('awarded_on', { ascending: false });
    if (error) throw error; return (data ?? []) as Belt[];
  });
  const [v, setV] = useState({ belt: '', date: manilaToday(), note: '' });
  const [next, setNext] = useState<string>(s.next_grading ?? '');
  const [busy, setBusy] = useState(false);
  async function promote() {
    if (!v.belt) return alert('Pick the new belt.');
    setBusy(true);
    const { error } = await supabase.from('belt_history').insert({ student_id: s.id, belt: v.belt, awarded_on: v.date, note: v.note || null });
    if (!error) await supabase.from('students').update({ belt: v.belt }).eq('id', s.id);
    setBusy(false); if (error) return alert(error.message);
    s.belt = v.belt; setV({ belt: '', date: manilaToday(), note: '' }); refresh();
  }
  async function saveNext() {
    const { error } = await supabase.from('students').update({ next_grading: next || null }).eq('id', s.id);
    if (error) return alert(error.message); s.next_grading = next || null; alert('Next grading date saved.');
  }
  return <>
    <div className="card" style={{ margin: 0 }}>
      <div className="small muted">Current belt</div>
      <div>{s.belt ? <span className={'belt ' + beltColor(s.belt)}>{s.belt}</span> : <span className="muted small">No ranking</span>}</div>
      {member ? (s.next_grading ? <div className="small" style={{ marginTop: 8 }}>Next grading: <b>{fmt(s.next_grading)}</b></div> : null) : <div className="row" style={{ gap: 8, alignItems: 'end', marginTop: 10, flexWrap: 'wrap' }}>
        <div className="field" style={{ margin: 0 }}><label htmlFor="ng">Next grading</label><input id="ng" type="date" value={next} onChange={e => setNext(e.target.value)} /></div>
        <button className="btn ghost sm" onClick={saveNext}>Save date</button>
      </div>}
    </div>
    {!member && <div className="card" style={{ margin: 0 }}>
      <div className="small muted">Record a promotion</div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
        <div className="field" style={{ margin: 0 }}><label htmlFor="nb">New belt</label><select id="nb" value={v.belt} onChange={e => setV({ ...v, belt: e.target.value })}><option value="">Choose…</option>{BELTS.map(b => <option key={b} value={b}>{b}</option>)}</select></div>
        <div className="field" style={{ margin: 0 }}><label htmlFor="nd">Date</label><input id="nd" type="date" value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></div>
        <div className="field" style={{ margin: 0, flex: 1, minWidth: 140 }}><label htmlFor="nn">Note</label><input id="nn" value={v.note} onChange={e => setV({ ...v, note: e.target.value })} placeholder="Optional" /></div>
        <button className="btn sm" disabled={busy} onClick={promote}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>}
    {!data ? <Loading error={error} /> : data.length === 0 ? <div className="empty small">No belt history yet.</div> :
      <div className="list">{data.map(b => <div className="item" key={b.id}><div className="grow"><span className={'belt ' + beltColor(b.belt)}>{b.belt}</span>{b.note && <div className="sub">{b.note}</div>}</div><span className="small">{fmt(b.awarded_on)}</span></div>)}</div>}
  </>;
}

function OrdersTab({ s, emails }: { s: Row; emails: string[] }) {
  const { data, error } = useLoad('orders:' + s.id, async () => {
    const [o, p] = await Promise.all([
      emails.length ? supabase.from('merch_orders').select('id,created_at,items,total_php,status').in('email', emails).order('created_at', { ascending: false }) : Promise.resolve({ data: [] as any[], error: null }),
      supabase.from('private_classes').select('id,date,start_time,end_time,status,rate_php,class_name').eq('student_id', s.id).order('date', { ascending: false }),
    ]);
    return { orders: (o.data ?? []) as { id: string; created_at: string; items: { qty: number; name: string; sku: string }[]; total_php: number; status: string }[],
      privates: (p.data ?? []) as { id: string; date: string; start_time: string; end_time: string; status: string; rate_php: number | null; class_name: string | null }[] };
  });
  if (!data) return <Loading error={error} />;
  return <>
    <div className="small muted">Private classes</div>
    {data.privates.length === 0 ? <div className="empty small">No private classes.</div> :
      <div className="list">{data.privates.map(p => <div className="item" key={p.id}><div className="grow"><div className="title">{p.class_name || 'Private class'}</div>
        <div className="sub">{fmt(p.date)} · {p.start_time?.slice(0, 5)} to {p.end_time?.slice(0, 5)}{p.rate_php ? ' · ' + peso(p.rate_php) : ''}</div></div><span className="pill n">{p.status}</span></div>)}</div>}
    <div className="small muted" style={{ marginTop: 6 }}>Shop orders</div>
    {data.orders.length === 0 ? <div className="empty small">No shop orders.</div> :
      <div className="list">{data.orders.map(o => <div className="item" key={o.id}><div className="grow"><div className="title wrap">{(o.items ?? []).filter(i => i.sku !== 'DELIVERY').map(i => `${i.qty}× ${i.name}`).join(', ')}</div>
        <div className="sub">{new Date(o.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })} · {peso(o.total_php)}</div></div><span className="pill n">{o.status}</span></div>)}</div>}
  </>;
}
