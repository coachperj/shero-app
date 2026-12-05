import { eventCoaches } from '../../lib/schedule';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { manilaToday, time12 } from '../../lib/format';
import { addDays, loadSchedule, weekday } from '../../lib/schedule';
import { notify } from '../../lib/notify';
import Loading from '../../components/Loading';
import Icon from '../../components/Icon';
import SessionNotes from '../../components/SessionNotes';
import SubTabs, { useSubTab } from '../../components/SubTabs';
import { titleCase } from '../admin/ClassList';

const fmt = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
const pill = (s: string) => <span className={'pill ' + (/approved|scheduled|completed/i.test(s) ? 'ok' : /declined|cancel/i.test(s) ? 'bad' : 'warn')}>{s === 'Scheduled' ? 'Approved' : s}</span>;

function useMe() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const q = useLoad('coach-me:' + email, async () => (await supabase.from('coaches').select('id,name').ilike('email', email).eq('active', true).maybeSingle()).data ?? { id: '', name: '' });
  // me is null while loading; me.id is empty when this email isn't a coach.
  return { email, me: q.data };
}

// Week by week: your classes (with subs and cancellations), privates, events and lesson plans.
export function CoachCalendar() {
  const { email, me } = useMe();
  const today = manilaToday();
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const [from, setFrom] = useState(monday);
  const to = addDays(from, 6);
  const { data, error } = useLoad(`coach-cal:${me?.id}:${from}`, async () => {
    if (!me?.id) return null;
    const [sched, pv, ev, ls] = await Promise.all([
      loadSchedule(from, to),
      supabase.from('private_classes').select('id,date,start_time,end_time,class_name,session_type,status,student_name,head_coach_id,assistant_coach_ids').gte('date', from).lte('date', to).in('status', ['Scheduled', 'Completed', 'Awaiting coach', 'Awaiting payment']),
      supabase.from('special_events').select('id,title,start_date,end_date,start_time,end_time,venue,participating_coach_ids,day_coaches,status').lte('start_date', to).neq('status', 'Cancelled'),
      supabase.from('class_lessons').select('slot_id,period_start,cadence,title,plan').order('period_start', { ascending: false }),
    ]);
    return { sched, privates: pv.data ?? [], events: (ev.data ?? []).filter(e => (e.end_date ?? e.start_date) >= from), lessons: ls.data ?? [] };
  });
  const [open, setOpen] = useState('');
  if (!me) return <Loading />;
  if (!me.id) return <div className="empty">This email isn't linked to a coach yet. Ask SHERO admin.</div>;
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  // Latest lesson plan for a class on a date.
  const plan = (slot: string, d: string) => data?.lessons.find(l => l.slot_id === slot && (!l.period_start || l.period_start <= d));
  return <>
    <div className="section-h"><div className="grow"><div className="eyebrow">Your calendar</div><h2 className="h">{fmt(from)} – {fmt(to)}</h2></div>
      <button className="iconbtn plain" aria-label="Previous week" onClick={() => setFrom(addDays(from, -7))}><Icon name="left" size={18} /></button>
      <button className="btn ghost sm" onClick={() => setFrom(monday)}>This week</button>
      <button className="iconbtn plain" aria-label="Next week" onClick={() => setFrom(addDays(from, 7))}><Icon name="chevron" size={18} /></button></div>
    {!data ? <Loading error={error} /> : days.map(d => {
      const classes = (data.sched.days[d] ?? []).filter(c => c.head === me.id || c.assistants.includes(me.id));
      const pv = data.privates.filter(p => p.date === d && (p.head_coach_id === me.id || (p.assistant_coach_ids ?? []).includes(me.id)));
      const ev = data.events.filter(e => e.start_date <= d && (e.end_date ?? e.start_date) >= d);
      if (!classes.length && !pv.length && !ev.length) return null;
      return <div key={d}><h3 className="sec" style={d === today ? { color: 'var(--plum-2)' } : undefined}>{d === today ? 'Today · ' : ''}{fmt(d)}</h3>
        <div className="card flush"><div className="list">
          {ev.map(e => <div className="item" key={e.id}><div className="time">{e.start_time ? time12(e.start_time) : 'All day'}</div><div className="grow"><div className="title">{e.title}</div><div className="sub">Event{e.venue ? ' · ' + e.venue : ''}{eventCoaches(e, d).includes(me.id) ? ' · You are involved' : ''}</div></div><span className="pill n">Event</span></div>)}
          {classes.map(c => { const key = c.slotId + d; const p = plan(c.slotId, d);
            return <div key={key}><button className={'item' + (c.cancelled ? ' off' : '')} style={{ width: '100%', display: 'flex', gap: 12, alignItems: 'center', background: 'none', border: 0, textAlign: 'left', padding: '13px 0', color: 'inherit', font: 'inherit', cursor: 'pointer' }} onClick={() => setOpen(open === key ? '' : key)} aria-expanded={open === key}>
              <div className="time">{time12(c.start)}<small>{time12(c.end)}</small></div>
              <div className="grow"><div className="title">{titleCase(c.name)}</div><div className="sub">{c.cancelled ? (c.reason ? titleCase(c.reason) : 'Cancelled') : (c.head === me.id ? 'Head coach' : 'Assistant') + (p ? ' · Lesson plan' : '') + ' · Notes'}</div></div>
              {c.cancelled ? <span className="pill bad">Cancelled</span> : c.changed ? <span className="pill warn">Changed</span> : null}</button>
              {open === key && p && <div className="notice" style={{ margin: '0 0 12px' }}><b>{p.title || 'Lesson plan'}</b><p style={{ whiteSpace: 'pre-line' }}>{p.plan}</p></div>}
              {open === key && <SessionNotes date={d} slotId={c.slotId} name={me.name} />}</div>; })}
          {pv.map(p => <div key={p.id}><button className="item rowbtn" onClick={() => setOpen(open === p.id ? '' : p.id)} aria-expanded={open === p.id}><div className="time">{time12(p.start_time)}<small>{time12(p.end_time)}</small></div><div className="grow"><div className="title">{p.class_name}</div><div className="sub">{p.session_type}{p.student_name ? ' · ' + p.student_name : ''} · Notes</div></div>{pill(p.status)}</button>
            {open === p.id && <SessionNotes date={p.date} privateId={p.id} name={me.name} />}</div>)}
        </div></div></div>;
    })}
    {data && days.every(d => !(data.sched.days[d] ?? []).some(c => c.head === me.id || c.assistants.includes(me.id))) && <div className="empty">No classes for you this week.</div>}
  </>;
}

// Leave, schedule preference (when you can or can't coach), and private class requests.
const RTABS = ['Leave', 'Availability', 'Private class'];
export function CoachRequests() {
  const { email, me } = useMe();
  const [t, setT] = useSubTab(RTABS);
  const today = manilaToday();
  const { data, refresh } = useLoad('coach-req:' + me?.id, async () => {
    if (!me?.id) return null;
    const [lv, av, pv] = await Promise.all([
      supabase.from('leave_requests').select('*').eq('coach_id', me.id).order('start_date', { ascending: false }).limit(20),
      supabase.from('availability_rules').select('*').eq('coach_id', me.id).order('start_date', { ascending: false }).limit(20),
      supabase.from('private_classes').select('*').ilike('created_by', email).order('date', { ascending: false }).limit(20),
    ]);
    return { leave: lv.data ?? [], avail: av.data ?? [], priv: pv.data ?? [] };
  });
  const [v, setV] = useState<Record<string, any>>({ start_date: today, end_date: today, date: today, status: 'Unavailable', days: [1, 2, 3, 4, 5, 6, 0], session_type: 'Private' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setV(o => ({ ...o, [k]: e.target.value }));
  if (!me) return <Loading />;
  if (!me.id) return <div className="empty">This email isn't linked to a coach yet. Ask SHERO admin.</div>;
  async function send() {
    setMsg(''); setBusy(true);
    let r;
    if (t === 'Leave') {
      if (v.end_date < v.start_date) { setBusy(false); return setMsg('The end date is before the start date.'); }
      r = await supabase.from('leave_requests').insert({ coach_id: me!.id, start_date: v.start_date, end_date: v.end_date, reason: v.reason || null, status: 'Pending' });
    } else if (t === 'Availability') {
      if (v.end_date < v.start_date) { setBusy(false); return setMsg('The end date is before the start date.'); }
      r = await supabase.from('availability_rules').insert({ coach_id: me!.id, start_date: v.start_date, end_date: v.end_date, days_of_week: v.days, start_time: v.start_time || null, end_time: v.end_time || null, status: v.status, approval_status: 'Pending', notes: v.notes || null });
    } else {
      if (!v.class_name || !v.start_time || !v.end_time) { setBusy(false); return setMsg('Enter the title, start and end time.'); }
      r = await supabase.from('private_classes').insert({ class_name: v.class_name, session_type: v.session_type, date: v.date, start_time: v.start_time, end_time: v.end_time, student_name: v.student_name || null, head_coach_id: me!.id, status: 'Pending', created_by: email, notes: v.notes || null });
    }
    setBusy(false);
    if (r.error) return setMsg(r.error.message);
    notify({ kind: 'alert', type: 'coach-request' });
    setMsg('Sent. Admin will review it.'); refresh();
  }
  const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const list = t === 'Leave' ? data?.leave.map(x => ({ id: x.id, a: `${fmt(x.start_date)} – ${fmt(x.end_date)}`, b: x.reason, s: x.status }))
    : t === 'Availability' ? data?.avail.map(x => ({ id: x.id, a: `${x.status} · ${fmt(x.start_date)} – ${fmt(x.end_date)}`, b: (x.days_of_week ?? []).map((n: number) => D[n]).join(', ') + (x.start_time ? ` · ${time12(x.start_time)}–${time12(x.end_time)}` : ''), s: x.approval_status }))
    : data?.priv.map(x => ({ id: x.id, a: `${x.class_name} · ${fmt(x.date)}`, b: `${time12(x.start_time)}–${time12(x.end_time)}${x.student_name ? ' · ' + x.student_name : ''}`, s: x.status }));
  return <>
    <h2 className="h">Requests</h2>
    <SubTabs tabs={RTABS} cur={t} set={x => { setT(x); setMsg(''); }} />
    <div className="card">
      <div className="form">
        {t !== 'Private class' && <><div className="field"><label htmlFor="q-s">From</label><input id="q-s" type="date" value={v.start_date} onChange={set('start_date')} /></div>
          <div className="field"><label htmlFor="q-e">To</label><input id="q-e" type="date" value={v.end_date} min={v.start_date} onChange={set('end_date')} /></div></>}
        {t === 'Leave' && <div className="field full"><label htmlFor="q-r">Reason</label><textarea id="q-r" rows={2} value={v.reason ?? ''} onChange={set('reason')} /></div>}
        {t === 'Availability' && <>
          <div className="field"><label htmlFor="q-st">I am</label><select id="q-st" value={v.status} onChange={set('status')}><option>Unavailable</option><option>Available</option></select></div>
          <div className="field full"><span className="eyebrow">Days</span><div className="btns">{[1, 2, 3, 4, 5, 6, 0].map(n => { const on = v.days.includes(n);
            return <button key={n} type="button" className={'btn sm' + (on ? '' : ' ghost')} aria-pressed={on} onClick={() => setV(o => ({ ...o, days: on ? o.days.filter((x: number) => x !== n) : [...o.days, n] }))}>{D[n]}</button>; })}</div></div>
          <div className="field"><label htmlFor="q-ft">From time (optional)</label><input id="q-ft" type="time" value={v.start_time ?? ''} onChange={set('start_time')} /></div>
          <div className="field"><label htmlFor="q-tt">To time (optional)</label><input id="q-tt" type="time" value={v.end_time ?? ''} onChange={set('end_time')} /></div>
          <div className="field full"><label htmlFor="q-n">Notes</label><input id="q-n" value={v.notes ?? ''} onChange={set('notes')} /></div></>}
        {t === 'Private class' && <>
          <div className="field full"><label htmlFor="q-c">Title</label><input id="q-c" value={v.class_name ?? ''} onChange={set('class_name')} placeholder="e.g. Private sparring" /></div>
          <div className="field"><label htmlFor="q-ty">Type</label><select id="q-ty" value={v.session_type} onChange={set('session_type')}><option>Private</option><option>Extra Training</option></select></div>
          <div className="field"><label htmlFor="q-d">Date</label><input id="q-d" type="date" value={v.date} onChange={set('date')} /></div>
          <div className="field"><label htmlFor="q-a">Start</label><input id="q-a" type="time" value={v.start_time ?? ''} onChange={set('start_time')} /></div>
          <div className="field"><label htmlFor="q-b">End</label><input id="q-b" type="time" value={v.end_time ?? ''} onChange={set('end_time')} /></div>
          <div className="field full"><label htmlFor="q-w">Student(s)</label><input id="q-w" value={v.student_name ?? ''} onChange={set('student_name')} /></div></>}
      </div>
      <div className="btns"><button className="btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send request'}</button>{msg && <span className="small" role="status">{msg}</span>}</div>
    </div>
    {!!list?.length && <><h3 className="sec">Your {t === 'Private class' ? 'private class' : t.toLowerCase()} requests</h3>
      <div className="card flush"><div className="list">{list.map(x => <div className="item" key={x.id}><div className="grow"><div className="title">{x.a}</div>{x.b && <div className="sub">{x.b}</div>}</div>{pill(x.s)}</div>)}</div></div></>}
  </>;
}
