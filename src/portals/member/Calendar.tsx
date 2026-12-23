import { Link, useSearchParams } from 'react-router-dom';
import { useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { manilaToday, peso, time12 } from '../../lib/format';
import { addDays, loadSchedule, type ClassItem } from '../../lib/schedule';
import { notify } from '../../lib/notify';
import Loading from '../../components/Loading';
import Dialog from '../../components/Dialog';
import { useFamily, type Student } from './family';
import { titleCase } from '../admin/ClassList';
import SlotRequest from './Request';

// Families can book a single class only for these: adult and teen classes. Kids' extra classes are under Extra classes & events.
const bookable = (name: string) => /adult|teen/i.test(name);

type Booking = { id: string; student_id: string; slot_id: string; date: string; status: string; covered_by: string | null; charge_id: string | null };
const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const monthStart = (d: string) => d.slice(0, 8) + '01';
const nextMonth = (m: string, n: number) => { const d = new Date(m + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const lastDay = (m: string) => addDays(nextMonth(m, 1), -1);
const nowTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());

// The studio's classes as a month calendar. Tap a day, then book a class for a student.
export default function MemberCalendar() {
  const fam = useFamily();
  const today = manilaToday();
  // The public schedule links here with the day of the class they tapped.
  const asked = useSearchParams()[0].get('date') ?? '';
  const start = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked > today && asked <= addDays(today, 60) ? asked : today;
  const [month, setMonth] = useState(monthStart(start));
  const [day, setDay] = useState(start);
  const [book, setBook] = useState<ClassItem | null>(null);
  const [note, setNote] = useState(''); const [priv, setPriv] = useState(false);
  const { data, error, refresh } = useLoad('member-cal:' + fam.email + month, async () => {
    const [s, b] = await Promise.all([
      loadSchedule(month, lastDay(month)),
      supabase.from('class_bookings').select('id,student_id,slot_id,date,status,covered_by,charge_id').gte('date', month).lte('date', lastDay(month)),
    ]);
    return { days: s.days, coaches: s.coaches, bookings: (b.data ?? []) as Booking[] };
  });
  const kids = fam.data?.students ?? [];
  const mine = (c: ClassItem) => ({
    regular: kids.filter(k => fam.data!.roster.some(r => r.student_id === k.id && r.slot_id === c.slotId && r.start_date <= c.date && (!r.end_date || r.end_date >= c.date))),
    booked: (data?.bookings ?? []).filter(b => b.slot_id === c.slotId && b.date === c.date && b.status === 'Booked' && kids.some(k => k.id === b.student_id)),
  });
  const cells = useMemo(() => {
    const first = new Date(month + 'T00:00:00Z').getUTCDay();
    const n = Number(lastDay(month).slice(8));
    return [...Array(first).fill(null), ...Array.from({ length: n }, (_, i) => month.slice(0, 8) + String(i + 1).padStart(2, '0'))];
  }, [month]);
  if (!fam.data || !data) return <Loading error={fam.error || error} />;
  const classes = (d: string) => (data.days[d] ?? []).filter(c => !c.special).sort((a, b) => a.start.localeCompare(b.start));
  const list = classes(day);
  const started = (c: ClassItem) => c.date < today || (c.date === today && c.start.slice(0, 5) <= nowTime());
  async function cancel(b: Booking) {
    if (!confirm('Cancel this booking?')) return;
    const { error } = await supabase.rpc('cancel_booking', { p_id: b.id });
    setNote(error ? error.message : 'Booking cancelled.'); refresh();
  }
  const label = new Date(month + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return <div className="mcalwrap"><div>
    <div className="card mcal">
      <div className="row"><button className="btn ghost sm icon" aria-label="Previous month" disabled={month <= monthStart(today)} onClick={() => setMonth(nextMonth(month, -1))}>‹</button>
        <b className="grow" style={{ textAlign: 'center' }}>{label}</b>
        <button className="btn ghost sm icon" aria-label="Next month" onClick={() => setMonth(nextMonth(month, 1))}>›</button></div>
      <div className="calgrid" role="grid">
        {WD.map((w, i) => <div key={i} className="calwd" aria-hidden="true">{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const cs = classes(d).filter(c => !c.cancelled);
          const ours = classes(d).some(c => { const m = mine(c); return m.regular.length || m.booked.length; });
          return <button key={d} className={'calday' + (d === day ? ' on' : '') + (d === today ? ' today' : '') + (d < today ? ' past' : '')}
            aria-pressed={d === day} aria-label={`${d}, ${cs.length} classes${ours ? ', you have a class' : ''}`} onClick={() => { setDay(d); setNote(''); }}>
            <span>{Number(d.slice(8))}</span>
            <span className="calev" aria-hidden="true">{classes(d).slice(0, 3).map(c => { const m = mine(c);
              return <em key={c.slotId} className={(c.cancelled ? 'off' : '') + (m.regular.length || m.booked.length ? ' mine' : '')}>{time12(c.start).replace(':00', '').replace(' ', '').toLowerCase()} {titleCase(c.name)}</em>; })}
              {classes(d).length > 3 && <em className="more">+{classes(d).length - 3} more</em>}</span>
            <i className="dots">{cs.length > 0 && <b className={ours ? 'mine' : ''} />}{cs.length > 3 && <b />}</i>
          </button>;
        })}
      </div>
      <div className="small calkey"><span><b className="dot" /> Classes</span><span><b className="dot mine" /> Your class</span></div>
    </div></div><div>
    <div className="dayact"><h3 className="sec">{new Date(day + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })}</h3>
      {day >= today && kids.length > 0 && <button className="btn sm" onClick={() => setPriv(true)}>Request a private class</button>}</div>
    {note && <div className="small" role="status">{note}</div>}
    {list.length === 0 ? <div className="empty">No classes on this day.</div> :
      <div className="card flush"><div className="list">{list.map(c => {
        const m = mine(c); const coach = data.coaches.find(x => x.id === c.head)?.name;
        return <div className={'item' + (c.cancelled ? ' off' : '')} key={c.slotId} style={{ flexWrap: 'wrap' }}>
          <div className="grow"><div className="title">{titleCase(c.name)}</div>
            <div className="sub">{time12(c.start)}–{time12(c.end)}{coach ? ' · ' + coach : ''}</div>
            {m.regular.length > 0 && <div className="sub">Regular class: {m.regular.map(k => k.name.split(' ')[0]).join(', ')}</div>}
            {m.booked.map(b => <div className="sub" key={b.id}>✓ Booked: {kids.find(k => k.id === b.student_id)?.name.split(' ')[0]}{b.charge_id ? ' · invoice sent' : ' · on package'}
              {!started(c) && <> · <button className="linkbtn" onClick={() => cancel(b)}>Cancel</button></>}</div>)}
          </div>
          {c.cancelled ? <span className="pill bad" title={c.reason ?? ''}>Cancelled</span>
            : started(c) ? null
            : kids.every(k => m.regular.some(x => x.id === k.id) || m.booked.some(b => b.student_id === k.id)) ? null
            : !bookable(c.name) ? null
            : <button className="btn sm" onClick={() => setBook(c)}>Book</button>}
          {c.cancelled && c.reason && <div className="small" style={{ flexBasis: '100%' }}>{titleCase(c.reason)}</div>}
        </div>;
      })}</div></div>}
    {kids.length === 0 && <div className="small">To book a class, first <Link to="/member/join">register a student</Link>.</div>}
    {priv && <Dialog title={'Private class · ' + new Date(day + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })} onClose={() => setPriv(false)}>
      <SlotRequest date={day} onDone={m => { setPriv(false); setNote(m); }} /></Dialog>}
    {book && <BookDialog c={book} kids={kids} taken={[...mine(book).booked.map(b => b.student_id), ...mine(book).regular.map(k => k.id)]} onClose={() => setBook(null)}
      onDone={msg => { setBook(null); setNote(msg); refresh(); }} />}
  </div></div>;
}

function BookDialog({ c, kids, taken, onClose, onDone }: { c: ClassItem; kids: Student[]; taken: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const free = kids.filter(k => !taken.includes(k.id));
  const [sid, setSid] = useState(free[0]?.id ?? '');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const { data: q } = useLoad('quote:' + sid + c.date, async () => sid ? (await supabase.rpc('booking_quote', { p_student: sid, p_date: c.date })).data as { plan: string | null; left: number | null; covered: boolean; price: number } : null);
  async function go() {
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('book_class', { p_student: sid, p_slot: c.slotId, p_date: c.date });
    if (error) { setBusy(false); return setMsg(error.message); }
    const r = data as { covered: boolean; plan?: string; left?: number; charge_id?: string; amount?: number };
    const who = kids.find(k => k.id === sid)?.name.split(' ')[0];
    if (r.covered) { notify({ kind: 'alert', type: 'class-booking' }); setBusy(false); return onDone(`${who} is booked. It's included in ${r.plan} (${r.left} left this period).`); }
    const n = await notify({ kind: 'booking-invoice', id: r.charge_id });
    setBusy(false);
    onDone(`${who} is booked. ${n.ok ? `We emailed an invoice for ${peso(r.amount ?? 0)}.` : `An invoice for ${peso(r.amount ?? 0)} was added.`} Pay it under Payments.`);
  }
  return <Dialog title="Book a class" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Back</button><button className="btn" disabled={busy || !sid} onClick={go}>{busy ? 'Booking…' : q && !q.covered ? `Book and get invoice (${peso(q.price)})` : 'Book'}</button></>}>
    <div><b>{titleCase(c.name)}</b><div className="small">{new Date(c.date + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })} · {time12(c.start)}–{time12(c.end)}</div></div>
    {free.length === 0 ? <div className="small">Everyone on this account is already in this class.</div> : <>
      {free.length > 1 && <div className="field"><label htmlFor="bk-kid">Who is joining?</label>
        <select id="bk-kid" value={sid} onChange={e => setSid(e.target.value)}>{free.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}</select></div>}
      {!q ? <Loading /> : q.covered
        ? <div className="notice"><b>Included in your package</b><p>{q.plan}: {q.left} session{q.left === 1 ? '' : 's'} left this period. Booking uses 1.</p></div>
        : <div className="notice change"><b>Not included in a package</b><p>{q.plan ? `${q.plan} has no sessions left this period.` : 'There is no active package for this student.'} Booking adds a {peso(q.price)} invoice, which we'll email to you. Pay it under Payments.</p></div>}
    </>}
    <div className="small">You can cancel until the class starts. A cancelled booking's unpaid invoice is removed.</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}
