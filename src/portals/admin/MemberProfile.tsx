import { useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { beltColor, manilaToday, peso } from '../../lib/format';
import Dialog from '../../components/Dialog';
import Loading from '../../components/Loading';
import type { Row } from '../../components/Records';

type Att = { date: string; status: string; class_label: string | null; slot_id: string | null };
type Inv = { id: string; description: string; due_date: string; amount_php: number; paid_php: number; balance_php: number; legacy_id: string | null };
type Pkg = { id: string; name: string; sessions_included: number | null };

const fmt = (d: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', o);
const monthKey = (d: string) => d.slice(0, 7);
const monthName = (k: string) => new Date(k + '-01T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
const addMonth = (d: string) => { const x = new Date(d + 'T00:00:00'); x.setMonth(x.getMonth() + 1); return x.toISOString().slice(0, 10); };

// Works out the package a member is on from their latest package invoice, and how many classes
// they used since it started (one month from the invoice date).
function sessionsLeft(inv: Inv[], att: Att[], pkgs: Pkg[], gymdesk?: string | null) {
  const match = (t: string) => {
    const s = t.toLowerCase();
    if (/unlimited/.test(s)) return { name: 'Monthly Unlimited', included: null as number | null };
    const id = /champion/.test(s) ? 'champion' : /essential/.test(s) ? 'essential' : /4 class pack|4-pack|4 sessions/.test(s) ? 'adult-four' : '';
    const p = pkgs.find(k => k.id === id);
    return p ? { name: p.name, included: p.sessions_included } : null;
  };
  const last = [...inv].sort((a, b) => b.due_date.localeCompare(a.due_date)).map(i => ({ i, m: match(i.description) })).find(x => x.m);
  if (!last) return { name: gymdesk || null, start: null, end: null, included: null, used: 0 };
  const start = last.i.due_date, end = addMonth(start);
  const used = att.filter(a => a.date >= start && a.date < end && (a.status === 'Present' || a.status === 'Late')).length;
  return { name: last.m!.name, start, end, included: last.m!.included, used, paid: Number(last.i.balance_php) <= 0 };
}

export default function MemberProfile({ s, onClose }: { s: Row; onClose: () => void }) {
  const [tab, setTab] = useState<'Overview' | 'Attendance' | 'Invoices'>('Overview');
  const { data, error } = useLoad('profile:' + s.id, async () => {
    const [a, c, p] = await Promise.all([
      supabase.from('student_attendance').select('date,status,class_label,slot_id').eq('student_id', s.id).neq('status', 'Removed').order('date', { ascending: false }).limit(2000),
      supabase.from('charge_balances').select('id,description,due_date,amount_php,paid_php,balance_php,legacy_id').eq('student_id', s.id).order('due_date', { ascending: false }),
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
    <div className="mtabs" role="tablist">{(['Overview', 'Attendance', 'Invoices'] as const).map(k =>
      <button key={k} role="tab" aria-selected={tab === k} className={'mtab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{k}</button>)}</div>
    {!data ? <Loading error={error} /> : tab === 'Overview' ? <Overview s={s} d={data} today={today} emails={emails} /> :
      tab === 'Attendance' ? <AttendanceTab att={data.att} slots={slots.data ?? {}} /> : <InvoicesTab inv={data.inv} />}
  </Dialog>;
}

function Overview({ s, d, today, emails }: { s: Row; d: { att: Att[]; inv: Inv[]; pkgs: Pkg[] }; today: string; emails: string[] }) {
  const sl = sessionsLeft(d.inv, d.att, d.pkgs, s.gymdesk_package);
  const thisMonth = d.att.filter(a => monthKey(a.date) === today.slice(0, 7)).length;
  const due = d.inv.reduce((n, i) => n + Math.max(Number(i.balance_php), 0), 0);
  const unpaid = d.inv.filter(i => Number(i.balance_php) > 0).length;
  const paidTotal = d.inv.reduce((n, i) => n + Number(i.paid_php), 0);
  const first = d.att.length ? d.att[d.att.length - 1].date : null;
  const left = sl.included != null ? Math.max(sl.included - sl.used, 0) : null;
  return <>
    <div className="card" style={{ margin: 0 }}>
      <div className="small muted">Sessions left</div>
      {sl.start ? <>
        <div style={{ fontSize: '1.9rem', fontWeight: 800, lineHeight: 1.1 }}>{left == null ? 'Unlimited' : left}{sl.included != null && <span className="small muted" style={{ fontWeight: 500 }}> of {sl.included}</span>}</div>
        <div className="small">{sl.name} · {fmt(sl.start, { month: 'short', day: 'numeric' })} to {fmt(sl.end!, { month: 'short', day: 'numeric' })} · {sl.used} class{sl.used === 1 ? '' : 'es'} used{sl.end! <= today ? ' · period ended, renewal due' : ''}</div>
        {sl.included != null && <div className="mbar-track" style={{ height: 8, borderRadius: 4, background: 'var(--line)', marginTop: 8 }}><div style={{ height: '100%', width: Math.min(100, (sl.used / sl.included) * 100) + '%', background: 'var(--plum)', borderRadius: 4 }} /></div>}
      </> : <div className="small">{sl.name ? `${sl.name} (no package invoice on record)` : 'No package on record'}</div>}
    </div>
    <div className="stats" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 8 }}>
      <Stat k="Classes this month" v={String(thisMonth)} />
      <Stat k="Last visit" v={s.last_visit ? fmt(s.last_visit) : '—'} />
      <Stat k="Balance due" v={due > 0 ? peso(due) : 'All paid'} warn={due > 0} sub={unpaid ? `${unpaid} unpaid invoice${unpaid > 1 ? 's' : ''}` : undefined} />
      <Stat k="Total paid" v={peso(paidTotal)} sub={first ? `Training since ${fmt(first, { month: 'short', year: 'numeric' })}` : undefined} />
    </div>
    <div className="card" style={{ margin: 0 }}>
      <div className="small muted">Contact</div>
      <div className="small">{s.contact_name ? <b>{s.contact_name} </b> : null}{s.contact_mobile ?? ''}</div>
      {emails.map(e => <div key={e} className="small"><a href={'mailto:' + e}>{e}</a></div>)}
      {s.emergency_name && <div className="small muted">Emergency: {s.emergency_name}{s.emergency_relation ? ` (${s.emergency_relation})` : ''} {s.emergency_mobile ?? ''}</div>}
      <div className="small muted">Waiver: {s.waiver_name ? `signed by ${s.waiver_name}` : (s.docs ?? []).length ? 'on file (Gymdesk)' : 'not on file'}</div>
    </div>
  </>;
}

const Stat = ({ k, v, sub, warn }: { k: string; v: string; sub?: string; warn?: boolean }) =>
  <div className="card" style={{ margin: 0, padding: '10px 12px' }}><div className="small muted">{k}</div><b style={{ fontSize: '1.05rem', color: warn ? 'var(--danger, #b3261e)' : undefined }}>{v}</b>{sub && <div className="small muted">{sub}</div>}</div>;

function AttendanceTab({ att, slots }: { att: Att[]; slots: Record<string, string> }) {
  const months = useMemo(() => [...new Set(att.map(a => monthKey(a.date)))], [att]);
  const [m, setM] = useState(months[0] ?? '');
  if (!att.length) return <div className="empty">No attendance yet.</div>;
  const list = att.filter(a => monthKey(a.date) === m);
  const present = list.filter(a => a.status === 'Present' || a.status === 'Late').length;
  return <>
    <div className="row" style={{ gap: 8, alignItems: 'center' }}>
      <select value={m} onChange={e => setM(e.target.value)} aria-label="Month">{months.map(k => <option key={k} value={k}>{monthName(k)}</option>)}</select>
      <span className="small"><b>{present}</b> class{present === 1 ? '' : 'es'} attended</span>
    </div>
    <div className="list">{list.map((a, i) => <div className="item" key={a.date + i}>
      <div className="grow"><div className="title">{a.class_label || (a.slot_id && slots[a.slot_id]) || 'Class'}</div><div className="sub">{fmt(a.date, { weekday: 'short', month: 'short', day: 'numeric' })}</div></div>
      <span className={'pill ' + (a.status === 'Absent' ? 'bad' : a.status === 'Present' ? 'ok' : '')}>{a.status}</span></div>)}</div>
  </>;
}

function InvoicesTab({ inv }: { inv: Inv[] }) {
  const [f, setF] = useState<'All' | 'Unpaid' | 'Paid'>('All');
  if (!inv.length) return <div className="empty">No invoices yet.</div>;
  const list = inv.filter(i => f === 'All' || (f === 'Paid' ? Number(i.balance_php) <= 0 : Number(i.balance_php) > 0));
  return <>
    <div className="mtabs" role="tablist">{(['All', 'Unpaid', 'Paid'] as const).map(k => <button key={k} role="tab" aria-selected={f === k} className={'mtab' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{k} <span className="mcount">{inv.filter(i => k === 'All' || (k === 'Paid' ? Number(i.balance_php) <= 0 : Number(i.balance_php) > 0)).length}</span></button>)}</div>
    <div className="list">{list.map(i => { const paid = Number(i.balance_php) <= 0; return <div className="item" key={i.id}>
      <div className="grow"><div className="title wrap">{i.description}</div><div className="sub">{fmt(i.due_date)}{i.legacy_id?.startsWith('gd-inv-') ? ' · Gymdesk #' + i.legacy_id.slice(7) : ''}{!paid && Number(i.paid_php) > 0 ? ` · ${peso(i.balance_php)} left` : ''}</div></div>
      <div style={{ textAlign: 'right' }}><b>{peso(i.amount_php)}</b><div><span className={'pill ' + (paid ? 'ok' : 'bad')}>{paid ? 'Paid' : 'Unpaid'}</span></div></div></div>; })}</div>
  </>;
}
