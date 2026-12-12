import MemberProfile from '../admin/MemberProfile';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { beltColor, manilaToday, peso, time12 } from '../../lib/format';
import { addDays, loadSchedule } from '../../lib/schedule';
import { DAY } from '../../lib/lookups';
import { notify } from '../../lib/notify';
import Loading from '../../components/Loading';
import Dialog from '../../components/Dialog';
import PayInfo from '../../components/PayInfo';
import SubTabs, { useSubTab } from '../../components/SubTabs';
import { ShopCatalog, OrderPage } from '../../public/Shop';
import { useFamily, type Student } from './family';
import { Link, Route, Routes } from 'react-router-dom';
import { titleCase } from '../admin/ClassList';
import MemberCalendar from './Calendar';
import SlotRequest from './Request';

const fmt = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
const pill = (s: string) => <span className={'pill ' + (/approved|paid|enrolled|confirmed|scheduled/i.test(s) ? 'ok' : /declined|cancel|expired/i.test(s) ? 'bad' : 'warn')}>{s}</span>;
const NoKids = () => <JoinCard />;
// For accounts with no student yet: join classes, or ask SHERO to link an existing student.
export function JoinCard() {
  return <div className="card joincard"><b>Train with SHERO</b>
    <div className="small">Not sure yet? Book a trial class first. Ready to start? Register a student and pick a package, and we'll email the first invoice once SHERO confirms. Already a SHERO student? Ask us to link them under Profiles.</div>
    <div className="btns"><Link className="btn" to="/member/trial">Book a trial class</Link><Link className="btn ghost" to="/member/join">Join SHERO classes</Link></div></div>;
}

// ── Schedule: upcoming classes, sign-ups for events and extra training, class requests ──
const STABS = ['Calendar', 'Extra classes & events', 'Private & rentals', 'Join a class'];
const SALIAS = { Events: ['Extra classes & events'] } as Record<string, [string]>;
export function MemberSchedule() {
  const [t, setT] = useSubTab(STABS, SALIAS);
  const fam = useFamily();
  const newcomer = !!fam.data && fam.data.students.length === 0;
  return <><h2 className="h">Schedule</h2>
    {newcomer && <div className="card"><b>New to SHERO?</b><div className="small">Try a class first, or sign up for regular classes.</div>
      <div className="btns" style={{ marginTop: 10 }}><Link className="btn" to="../join" style={{ textDecoration: 'none' }}>Join SHERO Classes</Link><Link className="btn ghost" to="../trial" style={{ textDecoration: 'none' }}>Book a Trial Class</Link></div></div>}
    <SubTabs tabs={STABS} cur={t} set={setT} />
    {t === 'Calendar' && <MemberCalendar />}{t === 'Extra classes & events' && <SignUps />}{t === 'Private & rentals' && <Book />}{t === 'Join a class' && <ClassRequests />}</>;
}


// Members ask for a private class or a studio rental, picking from the studio's free times.
function Book() {
  const fam = useFamily();
  const today = manilaToday();
  const { data, error, refresh } = useLoad('member-book:' + fam.email, async () => {
    const [r, p] = await Promise.all([
      supabase.from('studio_rentals').select('id,date,start_time,end_time,activity,status').eq('requested_by', fam.email).gte('date', today).order('date'),
      supabase.from('private_classes').select('id,date,start_time,end_time,class_name,status').eq('created_by', fam.email).gte('date', today).order('date'),
    ]);
    return [...(r.data ?? []).map(x => ({ ...x, what: 'Studio rental' + (x.activity ? ': ' + x.activity : '') })), ...(p.data ?? []).map(x => ({ ...x, what: x.class_name }))]
      .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time));
  });
  if (!fam.data || !data) return <Loading error={fam.error || error} />;
  return <>
    <div className="card"><b>Book a private class or the studio</b>
      <div className="small">Only free times are shown. For extra classes and events, see Extra classes & events.</div>
      <SlotRequest kind={fam.data.students.length ? 'Private class' : 'Studio rental'} onDone={() => refresh()} />
    </div>
    {data.length > 0 && <><h3 className="sec">Your bookings</h3><div className="card flush"><div className="list">{data.map(b => <div className="item" key={b.id}>
      <div className="grow"><div className="title">{b.what}</div><div className="sub">{fmt(b.date)} · {time12(b.start_time)}–{time12(b.end_time)}{b.status === 'Awaiting payment' ? <> · <Link to="../payments">Pay now to confirm</Link></> : ''}</div></div>{pill(STEP[b.status ?? ''] ?? b.status ?? 'Pending')}</div>)}</div></div></>}
  </>;
}


// Where a private class request is, in the family's words.
const STEP: Record<string, string> = { Pending: 'Waiting for SHERO', 'Awaiting coach': 'Confirming coach', 'Declined by coach': 'Finding a coach', 'Awaiting payment': 'Pay to confirm', Scheduled: 'Confirmed', Expired: 'Expired, not paid', Declined: 'Declined' };
type Act = { id: string; kind: 'event' | 'extra'; title: string; date: string; start: string | null; end: string | null; venue: string | null };
function SignUps() {
  const fam = useFamily();
  const today = manilaToday();
  const { data, error, refresh } = useLoad('member-signups:' + fam.email, async () => {
    const [ev, ex, en] = await Promise.all([
      supabase.from('special_events').select('id,title,start_date,start_time,end_time,venue,family_enrollment').eq('family_visible', true).gte('start_date', today).order('start_date'),
      supabase.from('private_classes').select('id,class_name,date,start_time,end_time,session_type').eq('family_visible', true).gte('date', today).order('date'),
      supabase.from('family_activity_enrollments').select('id,student_id,activity_id'),
    ]);
    const acts: Act[] = [
      ...(ev.data ?? []).map(e => ({ id: e.id, kind: 'event' as const, title: e.title, date: e.start_date, start: e.start_time, end: e.end_time, venue: e.venue, open: e.family_enrollment })),
      ...(ex.data ?? []).map(x => ({ id: x.id, kind: 'extra' as const, title: x.class_name, date: x.date, start: x.start_time, end: x.end_time, venue: null, open: true })),
    ].filter(a => a.open).sort((a, b) => a.date.localeCompare(b.date));
    return { acts, enrolled: en.data ?? [] };
  });
  if (!fam.data || !data) return <Loading error={fam.error || error} />;
  if (!fam.data.students.length) return <NoKids />;
  if (!data.acts.length) return <div className="empty">No events or extra training open for sign-up right now.</div>;
  async function toggle(a: Act, s: Student) {
    const e = data!.enrolled.find(x => x.activity_id === a.id && x.student_id === s.id);
    const r = e ? await supabase.from('family_activity_enrollments').delete().eq('id', e.id)
      : await supabase.from('family_activity_enrollments').insert({ student_id: s.id, activity_id: a.id, kind: a.kind, date: a.date, title: a.title });
    if (r.error) alert(r.error.message);
    if (!e) notify({ kind: 'alert', type: 'family-request' });
    refresh();
  }
  return <div className="card flush"><div className="list">{data.acts.map(a => <div className="item" key={a.id} style={{ flexWrap: 'wrap' }}>
    <div className="grow"><div className="title">{a.title}</div><div className="sub">{fmt(a.date)}{a.start ? ` · ${time12(a.start)}${a.end ? '–' + time12(a.end) : ''}` : ''}{a.venue ? ' · ' + a.venue : ''}{a.kind === 'extra' ? ' · Extra training' : ''}</div></div>
    <div className="btns">{fam.data!.students.map(s => { const on = data.enrolled.some(x => x.activity_id === a.id && x.student_id === s.id);
      return <button key={s.id} className={'btn sm' + (on ? '' : ' ghost')} aria-pressed={on} onClick={() => toggle(a, s)}>{on ? '✓ ' : ''}{s.name.split(' ')[0]}</button>; })}</div>
  </div>)}</div></div>;
}

function ClassRequests() {
  const fam = useFamily();
  const { data, error, refresh } = useLoad('member-creq:' + fam.email, async () => {
    const [sl, rq] = await Promise.all([
      supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,registration_label').eq('active', true).eq('family_enrollment', true).order('day_of_week').order('start_time'),
      supabase.from('family_class_requests').select('*').eq('email', fam.email).order('requested_at', { ascending: false }),
    ]);
    return { slots: sl.data ?? [], reqs: rq.data ?? [] };
  });
  const [v, setV] = useState({ student_id: '', slot_id: '', date: '' }); const [msg, setMsg] = useState('');
  if (!fam.data || !data) return <Loading error={fam.error || error} />;
  if (!fam.data.students.length) return <NoKids />;
  const label = (s: { day_of_week: number; class_name: string; start_time: string; registration_label: string | null }) => `${DAY[s.day_of_week]} ${time12(s.start_time)} · ${s.registration_label || titleCase(s.class_name)}`;
  async function send() {
    const sid = v.student_id || fam.data!.students[0].id; const slot = data!.slots.find(s => s.id === v.slot_id);
    if (!slot) return setMsg('Choose a class.');
    const { error } = await supabase.from('family_class_requests').insert({ email: fam.email, student_id: sid, slot_id: slot.id, date: v.date || null, class_name: label(slot), status: 'Pending' });
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'family-request' }); setMsg('Request sent. SHERO will confirm it.'); refresh();
  }
  return <>
    <div className="card"><b>Join a class</b>
      <div className="form">
        {fam.data.students.length > 1 && <div className="field"><label htmlFor="cr-s">Student</label><select id="cr-s" value={v.student_id} onChange={e => setV({ ...v, student_id: e.target.value })}>{fam.data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
        <div className="field"><label htmlFor="cr-c">Class</label><select id="cr-c" value={v.slot_id} onChange={e => setV({ ...v, slot_id: e.target.value })}><option value="">Choose…</option>{data.slots.map(s => <option key={s.id} value={s.id}>{label(s)}</option>)}</select></div>
        <div className="field"><label htmlFor="cr-d">Starting (optional)</label><input id="cr-d" type="date" min={manilaToday()} value={v.date} onChange={e => setV({ ...v, date: e.target.value })} /></div>
      </div>
      <div className="btns"><button className="btn" onClick={send}>Send request</button>{msg && <span className="small" role="status">{msg}</span>}</div></div>
    {data.reqs.length > 0 && <><h3 className="sec">Your requests</h3><div className="card flush"><div className="list">{data.reqs.map(r => <div className="item" key={r.id}>
      <div className="grow"><div className="title">{r.class_name}</div><div className="sub">{fam.data!.students.find(s => s.id === r.student_id)?.name}{r.date ? ' · from ' + fmt(r.date) : ''}</div></div>{pill(r.status)}</div>)}</div></div></>}
  </>;
}

// ── Payments: invoices per student and payment screenshot upload ──
export function MemberPayments() {
  const fam = useFamily(); const { session } = useAuth();
  const { data: raw, error, refresh } = useLoad('member-pay:' + fam.email, async () => {
    const [c, p] = await Promise.all([supabase.from('charge_balances').select('*').order('due_date', { ascending: false }), supabase.from('payment_proofs').select('*').order('submitted_at', { ascending: false })]);
    if (c.error) throw c.error;
    return { charges: c.data ?? [], proofs: p.data ?? [] };
  });
  const [pay, setPay] = useState<Record<string, any> | null>(null);
  const [inv, setInv] = useState<Record<string, any> | null>(null);
  if (!fam.data || !raw) return <Loading error={fam.error || error} />;
  if (!fam.data.students.length) return <><h2 className="h">Payments</h2><RentalPayments uid={session!.user.id} email={fam.email} /><NoKids /></>;
  const today = manilaToday();
  const ids = new Set(fam.data.students.map(s => s.id));
  const charges = raw.charges.filter(c => ids.has(c.student_id));
  const data = { charges, proofs: raw.proofs.filter(p => charges.some(c => c.id === p.charge_id)) };
  const open = data.charges.filter(c => c.balance_php > 0).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const paid = data.charges.filter(c => c.balance_php <= 0).slice(0, 12);
  const who = (id: string) => fam.data!.students.find(s => s.id === id)?.name ?? '';
  const pending = (id: string) => data.proofs.find(p => p.charge_id === id && p.status === 'Pending');
  return <>
    <h2 className="h">Payments</h2>
    <RentalPayments uid={session!.user.id} email={fam.email} />
    <h3 className="sec">To pay</h3>
    <div className="card flush">{open.length === 0 ? <div className="empty" style={{ padding: '20px 0' }}>You're all paid up. Thank you!</div> :
      <div className="list">{open.map(c => <div className="item" key={c.id}>
        <div className="grow"><div className="title wrap">{c.description}</div><div className="sub wrap">{who(c.student_id)} · due {fmt(c.due_date)}</div></div>
        <div className="amt" style={c.due_date < today ? { color: 'var(--bad)' } : undefined}>{peso(c.balance_php)}<small>{c.due_date < today ? 'Overdue' : Number(c.paid_php) > 0 ? 'Balance' : 'Due'}</small></div>
        <div className="btns paybtns"><button className="btn ghost sm" onClick={() => setInv(c)}>Invoice</button>
        {pending(c.id) ? <span className="pill warn">Checking</span> : <button className="btn sm" onClick={() => setPay(c)}>Pay</button>}</div>
      </div>)}</div>}</div>
    {data.proofs.length > 0 && <><h3 className="sec">Screenshots sent</h3><div className="card flush"><div className="list">{data.proofs.slice(0, 10).map(p => <div className="item" key={p.id}>
      <div className="grow"><div className="title">{peso(p.amount_php)}{p.reference ? ' · ' + p.reference : ''}</div><div className="sub">{data.charges.find(c => c.id === p.charge_id)?.description} · sent {String(p.submitted_at).slice(0, 10)}</div></div>{pill(p.status)}</div>)}</div></div></>}
    {paid.length > 0 && <><h3 className="sec">Paid</h3><div className="card flush"><div className="list">{paid.map(c => <div className="item" key={c.id}>
      <div className="grow"><div className="title wrap">{c.description}</div><div className="sub wrap">{who(c.student_id)} · {fmt(c.due_date)}</div></div><div className="amt">{peso(c.net_php ?? c.amount_php)}<small>Paid</small></div><button className="btn ghost sm" onClick={() => setInv(c)}>Invoice</button></div>)}</div></div></>}
    {inv && <InvoiceDialog c={inv} onClose={() => setInv(null)} onPay={!pending(inv.id) && inv.balance_php > 0 ? () => { setPay(inv); setInv(null); } : undefined} />}
    {pay && <PayDialog c={pay} uid={session!.user.id} email={fam.email} onClose={() => setPay(null)} onDone={() => { setPay(null); refresh(); }} />}
  </>;
}

function InvoiceDialog({ c, onClose, onPay }: { c: Record<string, any>; onClose: () => void; onPay?: () => void }) {
  const [html, setHtml] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { notify({ kind: 'invoice-view', id: c.id }).then((r: any) => r?.html ? setHtml(r.html) : setErr('Could not load the invoice. Please try again.')); }, [c.id]);
  const print = () => { const w = window.open('', '_blank'); if (!w) return; w.document.write(html); w.document.close(); w.focus(); w.print(); };
  return <Dialog title="Invoice" onClose={onClose} footer={<><button className="btn ghost" disabled={!html} onClick={print}>Print or save PDF</button><span className="grow" />
    {onPay ? <button className="btn" onClick={onPay}>Pay this invoice</button> : <button className="btn ghost" onClick={onClose}>Close</button>}</>}>
    {err ? <div className="notice change" role="alert"><p>{err}</p></div> : !html ? <Loading /> : <iframe className="emailframe" title="Invoice" srcDoc={html} sandbox="" />}
  </Dialog>;
}

function PayDialog({ c, uid, email, onClose, onDone }: { c: Record<string, any>; uid: string; email: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null); const [amt, setAmt] = useState(String(c.balance_php));
  const [ref, setRef] = useState(''); const [date, setDate] = useState(manilaToday()); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function send() {
    if (!file) return setMsg('Attach your payment screenshot.');
    const a = Number(amt); if (!(a > 0) || a > Number(c.balance_php)) return setMsg(`Enter an amount up to ${peso(c.balance_php)}.`);
    setBusy(true); setMsg('');
    const path = `${uid}/${c.id}-${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const up = await supabase.storage.from('proofs').upload(path, file);
    if (up.error) { setBusy(false); return setMsg(up.error.message); }
    const { error } = await supabase.from('payment_proofs').insert({ charge_id: c.id, submitted_by: email, amount_php: a, payment_date: date, reference: ref || null, file_path: path, file_name: file.name, status: 'Pending' });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'proof' }); onDone();
  }
  return <Dialog title="Pay invoice" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send screenshot'}</button></>}>
    <div className="small">{c.description} · balance {peso(c.balance_php)}</div>
    <PayInfo />
    <div className="form">
      <div className="field full"><label htmlFor="p-f">Payment screenshot</label><input id="p-f" type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
      <div className="field"><label htmlFor="p-a">Amount paid (₱)</label><input id="p-a" type="number" inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} /></div>
      <div className="field"><label htmlFor="p-d">Date paid</label><input id="p-d" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="field full"><label htmlFor="p-r">Reference number</label><input id="p-r" value={ref} onChange={e => setRef(e.target.value)} /></div>
    </div>
    <div className="small">SHERO checks your screenshot and updates the balance.</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

// Studio rentals the signed-in person asked for: pay to confirm (a weekly series is paid in one go).
type Rent = { id: string; series_id: string | null; date: string; start_time: string; end_time: string; activity: string | null; status: string; total_php: number | null; expires_at: string | null };
export function RentalPayments({ uid, email }: { uid: string; email: string }) {
  const { data, refresh } = useLoad('my-rentals:' + email, async () => ((await supabase.from('studio_rentals').select('id,series_id,date,start_time,end_time,activity,status,total_php,expires_at')
    .ilike('requested_by', email).gte('date', addDays(manilaToday(), -60)).order('date')).data ?? []) as Rent[]);
  const [pay, setPay] = useState<Rent[] | null>(null);
  if (!data?.length) return null;
  const live = (r: Rent) => r.status !== 'Awaiting payment' || !r.expires_at || Date.parse(r.expires_at) > Date.now();
  const groups = Object.values(data.filter(r => r.status !== 'Cancelled' && live(r)).reduce((m, r) => { (m[r.series_id ?? r.id] ??= []).push(r); return m; }, {} as Record<string, Rent[]>))
    .filter(g => g.some(r => r.date >= manilaToday() || r.status !== 'Confirmed'));
  if (!groups.length) return null;
  const sum = (g: Rent[]) => g.reduce((n, r) => n + Number(r.total_php ?? 0), 0);
  const when = (g: Rent[]) => g.length === 1 ? fmt(g[0].date) : `${g.length} dates, ${fmt(g[0].date)} to ${fmt(g[g.length - 1].date)}`;
  return <><h3 className="sec">Studio rentals</h3>
    <div className="card flush"><div className="list">{groups.map(g => { const r = g[0]; const due = g.filter(x => x.status === 'Awaiting payment');
      return <div className="item" key={r.series_id ?? r.id}>
        <div className="grow"><div className="title wrap">{r.activity || 'Studio rental'}</div>
          <div className="sub wrap">{when(g)} · {time12(r.start_time)}–{time12(r.end_time)}{due.length && r.expires_at ? ' · pay by ' + new Date(r.expires_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}</div></div>
        <div className="amt">{peso(sum(g))}<small>{due.length ? 'To pay' : r.status === 'For verification' ? 'Checking' : r.status}</small></div>
        {due.length ? <button className="btn sm" onClick={() => setPay(due)}>Pay</button> : pill(r.status === 'For verification' ? 'Checking payment' : r.status)}
      </div>; })}</div></div>
    {pay && <RentalPayDialog rs={pay} total={sum(pay)} uid={uid} onClose={() => setPay(null)} onDone={() => { setPay(null); refresh(); }} />}
  </>;
}
function RentalPayDialog({ rs, total, uid, onClose, onDone }: { rs: Rent[]; total: number; uid: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null); const [ref, setRef] = useState(''); const [date, setDate] = useState(manilaToday());
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function send() {
    if (!file) return setMsg('Attach your payment screenshot.');
    setBusy(true); setMsg('');
    const path = `${uid}/rental-${rs[0].id}-${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const up = await supabase.storage.from('proofs').upload(path, file);
    if (up.error) { setBusy(false); return setMsg(up.error.message); }
    const { error } = await supabase.rpc('rental_proof', { p_ids: rs.map(r => r.id), p_path: path, p_ref: ref, p_date: date });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'booking' }); onDone();
  }
  return <Dialog title="Pay for the studio rental" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send screenshot'}</button></>}>
    <div className="small">{rs.length === 1 ? fmt(rs[0].date) : `${rs.length} dates`} · {time12(rs[0].start_time)}–{time12(rs[0].end_time)} · total <b>{peso(total)}</b></div>
    <PayInfo />
    <div className="form">
      <div className="field full"><label htmlFor="rp-f">Payment screenshot</label><input id="rp-f" type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
      <div className="field"><label htmlFor="rp-d">Date paid</label><input id="rp-d" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="field"><label htmlFor="rp-r">Reference number</label><input id="rp-r" value={ref} onChange={e => setRef(e.target.value)} /></div>
    </div>
    <div className="small">SHERO checks your screenshot, then confirms the rental by email.</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

// ── Shop ──
export function MemberShop() {
  const fam = useFamily();
  const { data: orders } = useLoad('member-orders:' + fam.email, async () => (await supabase.from('merch_orders').select('id,created_at,status,total_php,items,fulfillment').eq('email', fam.email).order('created_at', { ascending: false }).limit(20)).data ?? []);
  return <Routes>
    <Route path="order/:id" element={<><h2 className="h">Your order</h2><OrderPage framed={false} /></>} />
    <Route path="*" element={<>
      <ShopCatalog name={fam.data?.students[0]?.contact_name ?? ''} email={fam.email} base="/member/shop" />
      {!!orders?.length && <><h3 className="sec" id="orders">My orders</h3><div className="card flush"><div className="list">{orders.map(o =>
        <a className="item" key={o.id} href={`/member/shop/order/${o.id}`}><div className="grow"><div className="title wrap">{(o.items ?? []).filter((i: { sku: string }) => i.sku !== 'DELIVERY').map((i: { qty: number; name: string }) => `${i.qty}× ${i.name}`).join(', ')}</div><div className="sub">{new Date(o.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })} · {peso(o.total_php)} · {String(o.fulfillment ?? '').startsWith('Delivery') ? 'Delivery' : 'Pickup'}</div></div>{pill(o.status)}</a>)}</div></div></>}</>} />
  </Routes>;
}

// ── Profiles: student details, package change, link another student ──
export function MemberProfiles() {
  const fam = useFamily();
  const [view, setView] = useState<Student | null>(null);
  const { data, refresh } = useLoad('member-prof:' + fam.email, async () => {
    const [pl, pk, sl, rq, lk] = await Promise.all([
      supabase.from('billing_plans').select('student_id,description,amount_php,active,package_id').eq('active', true),
      supabase.from('packages').select('id,name,price_php,cadence').eq('active', true).order('price_php'),
      supabase.from('class_slots').select('id,day_of_week,class_name,start_time').eq('active', true),
      supabase.from('family_package_requests').select('*').order('requested_at', { ascending: false }),
      supabase.from('family_link_requests').select('*').eq('email', fam.email).order('submitted_at', { ascending: false }),
    ]);
    return { plans: pl.data ?? [], pkgs: pk.data ?? [], slots: sl.data ?? [], pkgReqs: rq.data ?? [], links: lk.data ?? [] };
  });
  const [pkgFor, setPkgFor] = useState<Student | null>(null);
  const [link, setLink] = useState(false);
  if (!fam.data || !data) return <Loading error={fam.error} />;
  const today = manilaToday();
  return <>
    <h2 className="h">Profiles</h2>
    {fam.data.students.length === 0 && <NoKids />}
    {fam.data.students.map(s => {
      const cls = fam.data!.roster.filter(r => r.student_id === s.id && (!r.end_date || r.end_date >= today)).map(r => data.slots.find(x => x.id === r.slot_id)).filter(Boolean);
      const plan = data.plans.filter(p => p.student_id === s.id);
      const req = data.pkgReqs.find(r => r.student_id === s.id && r.status === 'Pending');
      return <div className="card" key={s.id}>
        <div className="row"><div className="grow"><b style={{ fontSize: '1.05rem' }}>{s.name}</b><div><span className={'belt ' + beltColor(s.belt)}>{s.belt ?? 'Belt not recorded'}</span></div></div></div>
        <div className="small">{s.birth_date ? 'Birthday ' + fmt(s.birth_date) + ' · ' : ''}Emergency: {s.emergency_name ?? 'not recorded'}{s.emergency_mobile ? ' · ' + s.emergency_mobile : ''}</div>
        <div><div className="eyebrow">Classes</div>{cls.length ? cls.map(c => <div key={c!.id} className="small" style={{ color: 'var(--ink-2)' }}>{DAY[c!.day_of_week]} {time12(c!.start_time)} · {titleCase(c!.class_name)}</div>) : <div className="small">Not on a class list yet.</div>}</div>
        <div><div className="eyebrow">Package</div>{plan.length ? plan.map((p, i) => <div key={i} className="small" style={{ color: 'var(--ink-2)' }}>{p.description} · {peso(p.amount_php)}</div>) : <div className="small">No active package.</div>}</div>
        <div className="btns"><button className="btn sm" onClick={() => setView(s)}>View profile</button>{req ? <span className="pill warn">Package change requested</span> : <button className="btn ghost sm" onClick={() => setPkgFor(s)}>Change package</button>}</div>
      </div>;
    })}
    <div className="card"><b>Another student to add?</b><div className="small">Register a new student for classes, or ask SHERO to link a student who already trains with us.</div>
      <div className="btns"><Link className="btn sm" to="/member/join">Register a new student</Link><button className="btn ghost sm" onClick={() => setLink(true)}>Ask to link a student</button></div>
      {data.links.map(l => <div key={l.id} className="row"><span className="grow small">{l.student_name}</span>{pill(l.status)}</div>)}</div>
    <div className="small">To update details like contacts or emergency info, message SHERO.</div>
    {pkgFor && <PackageDialog s={pkgFor} pkgs={data.pkgs} email={fam.email} onClose={() => setPkgFor(null)} onDone={() => { setPkgFor(null); refresh(); }} />}
    {view && <MemberProfile member s={view as any} onClose={() => setView(null)} />}
    {link && <LinkDialog email={fam.email} onClose={() => setLink(false)} onDone={() => { setLink(false); refresh(); }} />}
  </>;
}

function PackageDialog({ s, pkgs, email, onClose, onDone }: { s: Student; pkgs: { id: string; name: string; price_php: number; cadence: string }[]; email: string; onClose: () => void; onDone: () => void }) {
  const [pkg, setPkg] = useState(''); const [date, setDate] = useState(''); const [msg, setMsg] = useState('');
  async function send() {
    if (!pkg) return setMsg('Choose a package.');
    const { error } = await supabase.from('family_package_requests').insert({ student_id: s.id, email, package_id: pkg, effective_date: date || null, status: 'Pending' });
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'family-request' }); onDone();
  }
  return <Dialog title={'Change package · ' + s.name} onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={send}>Send request</button></>}>
    <div className="pickgrid">{pkgs.map(p => <label key={p.id} className={'pick' + (pkg === p.id ? ' on' : '')}><input type="radio" name="pk" checked={pkg === p.id} onChange={() => setPkg(p.id)} /><b>{p.name}</b><span>{peso(p.price_php)} · {p.cadence}</span></label>)}</div>
    <div className="field"><label htmlFor="pk-d">Start from (optional)</label><input id="pk-d" type="date" min={manilaToday()} value={date} onChange={e => setDate(e.target.value)} /></div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}
function LinkDialog({ email, onClose, onDone }: { email: string; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(''); const [msg, setMsg] = useState('');
  async function send() {
    if (!name.trim()) return setMsg("Enter the student's full name.");
    const { error } = await supabase.from('family_link_requests').insert({ email, student_name: name.trim(), link_type: 'Guardian', status: 'Pending' });
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'family-request' }); onDone();
  }
  return <Dialog title="Link a student" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={send}>Send request</button></>}>
    <div className="field"><label htmlFor="lk-n">Student's full name</label><input id="lk-n" value={name} onChange={e => setName(e.target.value)} /></div>
    <div className="small">New to SHERO? Use the registration form instead: {location.origin}/register</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}
