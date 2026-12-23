import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { useAuth } from '../lib/auth';
import { manilaToday, peso, time12 } from '../lib/format';
import { addDays } from '../lib/schedule';
import { titleCase } from '../portals/admin/ClassList';
import Loading from '../components/Loading';
import Dialog from '../components/Dialog';
import ImmersivePage from './Immersive';

type Row = { slot_id: string; class_date: string; label: string; start_time: string; end_time: string; cancelled: boolean; trial: boolean; trial_belts: string; min_age: number | null; max_age: number | null };
const DAYS = 60; // public_schedule() goes 60 days ahead
const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const monthStart = (d: string) => d.slice(0, 8) + '01';
const nextMonth = (m: string, n: number) => { const d = new Date(m + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { ...o, timeZone: 'UTC' });
const long = (d: string) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
const nowTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const who = (c: Row) => !c.trial ? '' : c.trial_belts === 'colored' ? 'Coloured belts'
  : c.max_age != null ? `Beginners, ${c.max_age} and below` : c.min_age != null ? `Beginners, ${c.min_age} and up` : 'Beginners';

// The studio's real schedule for anyone, as a month calendar, linked from shero.com.ph. Tap a day, tap Book, then go on as a new student or as a member.
export default function PublicSchedule() {
  const today = manilaToday();
  const last = addDays(today, DAYS);
  const { data, error } = useLoad('public-schedule-v2:' + today, async () => {
    const [s, p] = await Promise.all([supabase.rpc('public_schedule', { p_from: today, p_to: last }),
      supabase.from('app_settings').select('value').eq('key', 'trial_price').maybeSingle()]);
    if (s.error) throw new Error(s.error.message);
    return { rows: (s.data ?? []) as Row[], price: Number(p.data?.value ?? 700) };
  });
  const [pickedMonth, setMonth] = useState(''); const [pickedDay, setDay] = useState('');
  const [book, setBook] = useState<Row | null>(null);
  const { session } = useAuth(); const nav = useNavigate();
  const now = nowTime();
  const open = (c: Row) => !c.cancelled && (c.class_date > today || c.start_time.slice(0, 5) > now);
  const rows = data?.rows ?? [];
  // Start on the first day that still has a class to book, so a studio break doesn't look like an empty schedule.
  const firstOpen = (m = '') => rows.find(c => c.class_date.startsWith(m) && open(c))?.class_date ?? '';
  const auto = firstOpen() || today;
  const month = pickedMonth || monthStart(auto);
  const day = pickedDay || (pickedMonth ? firstOpen(month.slice(0, 7)) : auto);
  const on = (d: string) => rows.filter(c => c.class_date === d);
  const list = on(day);
  const go = (n: number) => { setMonth(nextMonth(month, n)); setDay(''); };
  const cells = useMemo(() => {
    const n = Number(addDays(nextMonth(month, 1), -1).slice(8));
    return [...Array<null>(new Date(month + 'T00:00:00Z').getUTCDay()).fill(null), ...Array.from({ length: n }, (_, i) => month.slice(0, 8) + String(i + 1).padStart(2, '0'))];
  }, [month]);
  // On a small screen the day's classes sit under the calendar, so bring them into view after a tap.
  const dayBox = useRef<HTMLElement>(null);
  useEffect(() => { if (pickedDay) dayBox.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [pickedDay]);
  const member = (c: Row) => '/member/schedule?date=' + c.class_date;

  return <ImmersivePage tab="Schedule" kicker="Taekwondo" title={<>Class <em>schedule</em></>}
    lead="Tap a day to see its classes, then book. New to SHERO? Start with a trial class.">
    {!data ? <Loading error={error} /> : <>
      {!pickedMonth && !pickedDay && auto > today && <div className="notice"><p>The next open classes are on {long(auto)}.</p></div>}
      <div className="pubcal"><div className="card mcal">
        <div className="row"><button className="btn ghost sm icon" aria-label="Previous month" disabled={month <= monthStart(today)} onClick={() => go(-1)}>‹</button>
          <b className="grow" style={{ textAlign: 'center' }} aria-live="polite">{fmt(month, { month: 'long', year: 'numeric' })}</b>
          <button className="btn ghost sm icon" aria-label="Next month" disabled={nextMonth(month, 1) > last} onClick={() => go(1)}>›</button></div>
        <div className="calgrid">
          {WD.map((w, i) => <div key={i} className="calwd" aria-hidden="true">{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={i} />;
            const all = on(d); const cs = all.filter(c => !c.cancelled);
            return <button key={d} disabled={d < today || d > last} className={'calday' + (d === day ? ' on' : '') + (d === today ? ' today' : '') + (d < today || d > last ? ' past' : '')}
              aria-pressed={d === day} aria-label={`${long(d)}, ${cs.length === 1 ? '1 class' : (cs.length || 'no') + ' classes'}`} onClick={() => { setMonth(month); setDay(d); }}>
              <span>{Number(d.slice(8))}</span>
              <span className="calev" aria-hidden="true">{cs.slice(0, 3).map(c => <em key={c.slot_id}><b>{time12(c.start_time).replace(':00', '').replace(' ', '').toLowerCase()}</b> {titleCase(c.label)}</em>)}
                {cs.length > 3 && <em className="more">+{cs.length - 3} more</em>}
                {all.length > 0 && cs.length === 0 && <em className="more">No class</em>}</span>
              <i className="dots">{cs.length > 0 && <b />}{cs.length > 3 && <b />}</i>
            </button>;
          })}
        </div>
      </div>
      {!day ? <div className="empty">No open classes this month.</div> : <section className="card flush pubday" ref={dayBox}><h2 aria-live="polite">{long(day)}</h2>
        {list.every(c => c.cancelled) ? <p className="small">No classes on this day.</p> : <div className="list">{list.map(c => <div className={'item' + (c.cancelled ? ' off' : '')} key={c.slot_id}>
          <div className="grow"><div className="title wrap">{titleCase(c.label)}</div>
            <div className="sub wrap">{time12(c.start_time)}–{time12(c.end_time)}{who(c) && ' · ' + who(c)}</div></div>
          {c.cancelled ? <span className="pill bad">Cancelled</span> : open(c) ? <button className="btn sm" aria-label={`Book ${titleCase(c.label)}, ${long(day)}`}
            onClick={() => session ? nav(member(c)) : setBook(c)}>Book</button> : null}
        </div>)}</div>}
      </section>}</div>
    </>}
    {book && <Dialog title="Book a class" onClose={() => setBook(null)}>
      <div><b>{titleCase(book.label)}</b><div className="small">{long(book.class_date)} · {time12(book.start_time)}–{time12(book.end_time)}</div></div>
      {book.trial
        ? <Link className="btn" to={`/trial?slot=${encodeURIComponent(book.slot_id)}&date=${book.class_date}`}>I'm new: book a trial · {peso(data?.price ?? 700)}</Link>
        : <Link className="btn" to="/register">I'm new: enroll</Link>}
      <Link className="btn ghost" to={'/?next=' + encodeURIComponent(member(book))}>I'm a member: sign in</Link>
      {!book.trial && <div className="small">Trials are not open for this class on this day. To join, choose a single pass or a class pack when you enroll.</div>}
    </Dialog>}
  </ImmersivePage>;
}
