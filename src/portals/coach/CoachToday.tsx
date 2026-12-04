import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { manilaToday } from '../../lib/format';
import Loading from '../../components/Loading';
import { loadSchedule } from '../../lib/schedule';
import ClassList, { titleCase } from '../admin/ClassList';
import { notify } from '../../lib/notify';
import { addDays } from '../../lib/schedule';
import { time12 } from '../../lib/format';

type Log = { id: string; time_in: string | null; time_out: string | null };

export default function CoachToday() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const { data, refresh } = useLoad('coach-today:' + email, async () => {
    const { data: coach } = await supabase.from('coaches').select('id,name').ilike('email', email).eq('active', true).maybeSingle();
    if (!coach) return { coach: null, open: null as Log | null, sched: null };
    const sched = await loadSchedule(manilaToday(), manilaToday());
    const { data: logs } = await supabase.from('coach_time_logs').select('id,time_in,time_out')
      .eq('coach_id', coach.id).eq('date', manilaToday()).is('time_out', null).limit(1);
    return { coach, open: (logs?.[0] ?? null) as Log | null, sched };
  });
  const coachId = data?.coach?.id ?? '';

  async function clock() {
    if (!data?.coach) return;
    if (!navigator.geolocation) return setMsg('Location is unavailable on this phone.');
    setBusy(true); setMsg('Checking your location…');
    navigator.geolocation.getCurrentPosition(async pos => {
      const { latitude, longitude, accuracy } = pos.coords;
      // The server function checks the distance to the studio before saving.
      const { error } = await supabase.rpc('coach_clock', {
        mode: data.open ? 'out' : 'in', lat: latitude, lng: longitude, accuracy_m: accuracy });
      setBusy(false);
      setMsg(error ? error.message : data.open ? 'Timed out.' : 'Timed in.');
      refresh();
    }, () => { setBusy(false); setMsg('Allow location access to time in.'); },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }

  if (!data) return <Loading />;
  if (!data.coach) return <div className="empty">This email isn't linked to a coach yet. Ask SHERO admin.</div>;
  const inSince = data.open?.time_in ? new Date(data.open.time_in).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }) : '';
  return <>
    <div><div className="eyebrow">Hi, {data.coach.name.replace(/^Coach /, '')}</div><h2 className="h">Today</h2></div>
    <div className="clock">
      <div className="s">{data.open ? `Timed in at ${inSince}` : 'You are timed out'}</div>
      <div className="t">{data.open ? 'On the floor' : 'Ready when you are'}</div>
      <button className={'btn ' + (data.open ? 'out' : '')} disabled={busy} onClick={clock}>{busy ? 'Checking location…' : data.open ? 'Time out' : 'Time in'}</button>
      <div className="gps" role="status">{msg || 'Uses your location. You need to be within 100 m of the studio.'}</div>
    </div>
    {coachId && <NeedsAction coachId={coachId} />}
    {data.sched && (() => {
      const mine = (data.sched.days[manilaToday()] ?? []).filter(c => c.head === data.coach!.id || c.assistants.includes(data.coach!.id));
      return <><h3 className="sec">Your classes today</h3>
        <div className="card flush">{mine.length ? <ClassList items={mine} coaches={data.sched.coaches} /> :
          <div className="empty" style={{ padding: '20px 0' }}>No classes for you today.</div>}</div></>;
    })()}
  </>;
}

type Todo = { id: string; title: string; notes: string | null; due_date: string | null; coach_ids: string[]; done_by: string[]; created_by: string | null };
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });


// Full details of a private class waiting for the coach, so nothing is cut off.
function PrivDetails({ p }: { p: Record<string, any> }) {
  const peso = (n: number) => '₱' + Number(n).toLocaleString('en-PH');
  const rows: [string, string][] = [
    ['Student', p.student_name || String(p.class_name).replace(/^Private class · /, '') || '—'],
    ['When', `${day(p.date)} · ${time12(p.start_time)}–${time12(p.end_time)}`],
    ...(p.rate_php != null ? [['Price', Number(p.rate_php) ? peso(p.rate_php) : 'Free'] as [string, string]] : []),
    ...(p.session_type ? [['Type', p.session_type] as [string, string]] : []),
    ...(p.notes ? [['Notes', p.notes] as [string, string]] : []),
    ...(p.created_by ? [['Requested by', p.created_by] as [string, string]] : []),
  ];
  return <dl className="privdl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

// What needs this coach: private classes to confirm, classes they are covering, and to-dos due.
function NeedsAction({ coachId }: { coachId: string }) {
  const today = manilaToday();
  const { data, refresh } = useLoad('coach-needs:' + coachId, async () => {
    const [pv, cover, td] = await Promise.all([
      supabase.from('private_classes').select('id,class_name,student_name,session_type,date,start_time,end_time,notes,rate_php,created_by').eq('head_coach_id', coachId).eq('status', 'Awaiting coach').order('date'),
      supabase.from('schedule_overrides').select('date,slot_id,reason,edit_name,head_coach_id,assistant_coach_ids').eq('status', 'Scheduled').gte('date', today).lte('date', addDays(today, 14)).like('reason', 'Sub for%'),
      supabase.from('coach_todos').select('id,title,due_date,done_by').contains('coach_ids', [coachId]).lte('due_date', addDays(today, 2)),
    ]);
    const { data: slots } = await supabase.from('class_slots').select('id,class_name,start_time');
    const covering = (cover.data ?? []).filter(o => o.head_coach_id === coachId || (o.assistant_coach_ids ?? []).includes(coachId))
      .map(o => ({ ...o, slot: (slots ?? []).find(s => s.id === o.slot_id) }));
    return { priv: pv.data ?? [], covering, due: (td.data ?? []).filter(t => t.due_date && !(t.done_by ?? []).includes(coachId)) };
  });
  const [busy, setBusy] = useState('');
  if (!data) return null;
  async function respond(id: string, accept: boolean) {
    if (!accept && !confirm('Decline this private class? Admin will pick another coach.')) return;
    setBusy(id);
    const { data: r, error } = await supabase.rpc('private_respond', { p_id: id, p_accept: accept });
    if (error) { setBusy(''); return alert(error.message); }
    if (accept && r?.charge_id) await notify({ kind: 'private-invoice', id: r.charge_id });
    else if (accept) await notify({ kind: 'private-booked', id });
    if (!accept) notify({ kind: 'alert', type: 'private-declined' });
    setBusy(''); refresh();
  }
  const n = data.priv.length + data.covering.length + data.due.length;
  return <>
    <h3 className="sec">Needs action {n ? <span className="pill warn">{n}</span> : null}</h3>
    <div className="card flush">{n === 0 ? <div className="empty" style={{ padding: '20px 0' }}>All clear. Nothing needs you right now.</div> : <div className="list">
      {data.priv.map(p => <div className="item" key={p.id} style={{ flexWrap: 'wrap' }}>
        <div className="grow"><div className="title wrap">Private class to confirm</div><PrivDetails p={p} /></div>
        <div className="btns"><button className="btn sm" disabled={busy === p.id} onClick={() => respond(p.id, true)}>Accept</button>
          <button className="btn ghost sm" disabled={busy === p.id} onClick={() => respond(p.id, false)}>Decline</button></div></div>)}
      {data.covering.map(o => <div className="item" key={o.date + o.slot_id}>
        <div className="grow"><div className="title">You are covering · {titleCase(o.edit_name || o.slot?.class_name || 'Class')}</div>
          <div className="sub">{day(o.date)}{o.slot ? ' · ' + time12(o.slot.start_time) : ''}{o.reason ? ' · ' + o.reason : ''}</div></div><span className="pill n">Sub</span></div>)}
      {data.due.map(t => <div className="item" key={t.id}>
        <div className="grow"><div className="title">{t.title}</div><div className="sub">{t.due_date! < today ? 'Overdue · was due ' : 'Due '}{day(t.due_date!)}</div></div>
        <span className={'pill ' + (t.due_date! < today ? 'bad' : 'warn')}>To-do</span></div>)}
    </div>}</div>
  </>;
}

// To-dos from admin plus the coach's own. Each coach ticks off their own copy.
export function CoachTodos() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const { data } = useLoad('coach-me-todo:' + email, async () => (await supabase.from('coaches').select('id').ilike('email', email).eq('active', true).maybeSingle()).data ?? { id: '' });
  if (!data) return <Loading />;
  if (!data.id) return <div className="empty">This email isn't linked to a coach yet. Ask SHERO admin.</div>;
  return <><h2 className="h">To-do</h2><PrivateToConfirm coachId={data.id} /><Todos coachId={data.id} email={email} /></>;
}

// Private classes the admin assigned to this coach: accept (the family then gets the invoice) or decline (back to admin).
function PrivateToConfirm({ coachId }: { coachId: string }) {
  const { data, refresh } = useLoad('coach-priv:' + coachId, async () =>
    (await supabase.from('private_classes').select('id,class_name,student_name,session_type,date,start_time,end_time,notes,rate_php,created_by').eq('head_coach_id', coachId).eq('status', 'Awaiting coach').order('date')).data ?? []);
  const [busy, setBusy] = useState('');
  if (!data?.length) return null;
  async function respond(id: string, accept: boolean) {
    if (!accept && !confirm('Decline this private class? Admin will pick another coach.')) return;
    setBusy(id);
    const { data: r, error } = await supabase.rpc('private_respond', { p_id: id, p_accept: accept });
    if (error) { setBusy(''); return alert(error.message); }
    if (accept && r?.charge_id) await notify({ kind: 'private-invoice', id: r.charge_id });
    else if (accept) await notify({ kind: 'private-booked', id });
    if (!accept) notify({ kind: 'alert', type: 'private-declined' });
    setBusy(''); refresh();
    alert(accept ? (r?.charge_id ? 'Accepted. The family has been sent the invoice.' : 'Accepted. The class is booked.') : 'Declined. Admin will pick another coach.');
  }
  return <div className="card">
    <b>Private classes to approve <span className="pill warn">{data.length}</span></b>
    <div className="list">{data.map(p => <div className="item" key={p.id} style={{ flexWrap: 'wrap' }}>
      <div className="grow"><PrivDetails p={p} /></div>
      <div className="btns"><button className="btn sm" disabled={busy === p.id} onClick={() => respond(p.id, true)}>Approve</button>
        <button className="btn ghost sm" disabled={busy === p.id} onClick={() => respond(p.id, false)}>Decline</button></div></div>)}</div>
  </div>;
}
function Todos({ coachId, email }: { coachId: string; email: string }) {
  const { data, refresh } = useLoad('coach-todos:' + coachId, async () =>
    ((await supabase.from('coach_todos').select('*').contains('coach_ids', [coachId]).order('due_date', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false })).data ?? []) as Todo[]);
  const [title, setTitle] = useState(''); const [due, setDue] = useState('');
  const [showDone, setShowDone] = useState(false);
  if (!data) return null;
  const done = (t: Todo) => t.done_by.includes(coachId);
  async function add() {
    if (!title.trim()) return;
    const { error } = await supabase.from('coach_todos').insert({ title: title.trim(), due_date: due || null, coach_ids: [coachId], created_by: email });
    if (error) return alert(error.message);
    setTitle(''); setDue(''); refresh();
  }
  async function toggle(t: Todo) { const { error } = await supabase.rpc('todo_toggle', { p_id: t.id }); if (error) alert(error.message); refresh(); }
  async function remove(t: Todo) { if (!confirm('Remove this to-do?')) return; const { error } = await supabase.rpc('todo_remove', { p_id: t.id }); if (error) alert(error.message); refresh(); }
  const open = data.filter(t => !done(t)), closed = data.filter(done);
  return <>
    <div className="card">
      <div className="todoadd">
        <input placeholder="Add a to-do" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} aria-label="New to-do" />
        <div className="row"><label className="small" htmlFor="td-due">Due</label><input id="td-due" type="date" value={due} onChange={e => setDue(e.target.value)} />
          <span className="grow" /><button className="btn sm" onClick={add} disabled={!title.trim()}>Add</button></div></div>
      {open.length === 0 && <div className="small">Nothing on your list.</div>}
      {[...open, ...(showDone ? closed : [])].map(t => <div key={t.id} className={'todo' + (done(t) ? ' done' : '')}>
        <input type="checkbox" checked={done(t)} onChange={() => toggle(t)} aria-label={'Done: ' + t.title} />
        <div className="grow"><div className="title">{t.title}</div>
          <div className="sub small">{[t.due_date ? 'Due ' + day(t.due_date) : '', t.created_by?.toLowerCase() === email ? 'Your own' : 'From admin', t.notes ?? ''].filter(Boolean).join(' · ')}</div></div>
        {t.created_by?.toLowerCase() === email && t.coach_ids.length === 1 && <button className="btn ghost sm" onClick={() => remove(t)} aria-label={'Remove ' + t.title}>Remove</button>}
      </div>)}
      {closed.length > 0 && <button className="linkbtn" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide done' : `Show ${closed.length} done`}</button>}
    </div>
  </>;
}
