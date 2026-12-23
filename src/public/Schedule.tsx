import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { useAuth } from '../lib/auth';
import { manilaToday, peso, time12 } from '../lib/format';
import { addDays, weekday } from '../lib/schedule';
import { titleCase } from '../portals/admin/ClassList';
import Loading from '../components/Loading';
import Dialog from '../components/Dialog';
import ImmersivePage from './Immersive';

type Row = { slot_id: string; class_date: string; label: string; start_time: string; end_time: string; cancelled: boolean; trial: boolean; trial_belts: string; min_age: number | null; max_age: number | null };
const WEEKS = 4; // trials open 4 weeks ahead
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { ...o, timeZone: 'UTC' });
const long = (d: string) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
const nowTime = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const who = (c: Row) => !c.trial ? '' : c.trial_belts === 'colored' ? 'Coloured belts'
  : c.max_age != null ? `Beginners, ${c.max_age} and below` : c.min_age != null ? `Beginners, ${c.min_age} and up` : 'Beginners';

// The studio's real schedule for anyone, linked from shero.com.ph. Tap Book, then go on as a new student or as a member.
export default function PublicSchedule() {
  const today = manilaToday();
  const first = addDays(today, -((weekday(today) + 6) % 7)); // Monday of this week
  const { data, error } = useLoad('public-schedule:' + first, async () => {
    const [s, p] = await Promise.all([supabase.rpc('public_schedule', { p_from: today, p_to: addDays(first, WEEKS * 7 - 1) }),
      supabase.from('app_settings').select('value').eq('key', 'trial_price').maybeSingle()]);
    if (s.error) throw new Error(s.error.message);
    return { rows: (s.data ?? []) as Row[], price: Number(p.data?.value ?? 700) };
  });
  const [picked, setPicked] = useState<number | null>(null);
  const [book, setBook] = useState<Row | null>(null);
  const { session } = useAuth(); const nav = useNavigate();
  const now = nowTime();
  const open = (c: Row) => !c.cancelled && (c.class_date > today || c.start_time.slice(0, 5) > now);
  const rows = data?.rows ?? [];
  const inWeek = (c: Row, w: number) => c.class_date >= addDays(first, w * 7) && c.class_date <= addDays(first, w * 7 + 6);
  // Start on the first week that still has a class to book, so a studio break doesn't look like an empty schedule.
  const auto = Math.max(0, Array.from({ length: WEEKS }, (_, w) => rows.some(c => inWeek(c, w) && open(c))).indexOf(true));
  const week = picked ?? auto;
  const list = rows.filter(c => inWeek(c, week));
  const days = [...new Set(list.map(c => c.class_date))];
  const from = addDays(first, week * 7);
  const member = (c: Row) => '/member/schedule?date=' + c.class_date;

  return <ImmersivePage tab="Schedule" kicker="Taekwondo" title={<>Class <em>schedule</em></>}
    lead="Pick a class and book it. New to SHERO? Start with a trial class.">
    {!data ? <Loading error={error} /> : <>
      <div className="row weeknav">
        <button className="btn ghost sm icon" aria-label="Previous week" disabled={week === 0} onClick={() => setPicked(week - 1)}>‹</button>
        <b className="grow" aria-live="polite">{fmt(from, { month: 'short', day: 'numeric' })} – {fmt(addDays(from, 6), { month: 'short', day: 'numeric' })}</b>
        <button className="btn ghost sm icon" aria-label="Next week" disabled={week === WEEKS - 1} onClick={() => setPicked(week + 1)}>›</button>
      </div>
      {picked === null && auto > 0 && <div className="notice"><p>No classes are open before this week, so we skipped ahead for you.</p></div>}
      {days.length === 0 && <div className="empty">No more classes this week.</div>}
      {days.map(d => { const cs = list.filter(c => c.class_date === d); const off = cs.every(c => c.cancelled);
        return <section className="card flush pubday" key={d}><h2>{long(d)}</h2>
          {off ? <p className="small">No classes on this day.</p> : <div className="list">{cs.map(c => <div className={'item' + (c.cancelled ? ' off' : '')} key={c.slot_id}>
            <div className="grow"><div className="title wrap">{titleCase(c.label)}</div>
              <div className="sub wrap">{time12(c.start_time)}–{time12(c.end_time)}{who(c) && ' · ' + who(c)}</div></div>
            {c.cancelled ? <span className="pill bad">Cancelled</span> : open(c) ? <button className="btn sm" aria-label={`Book ${titleCase(c.label)}, ${long(d)}`}
              onClick={() => session ? nav(member(c)) : setBook(c)}>Book</button> : null}
          </div>)}</div>}
        </section>; })}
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
