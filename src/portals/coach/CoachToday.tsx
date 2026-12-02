import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { manilaToday } from '../../lib/format';
import Loading from '../../components/Loading';
import { loadSchedule } from '../../lib/schedule';
import ClassList from '../admin/ClassList';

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
    {data.sched && (() => {
      const mine = (data.sched.days[manilaToday()] ?? []).filter(c => c.head === data.coach!.id || c.assistants.includes(data.coach!.id));
      return <><h3 className="sec">Your classes today</h3>
        <div className="card flush">{mine.length ? <ClassList items={mine} coaches={data.sched.coaches} /> :
          <div className="empty" style={{ padding: '20px 0' }}>No classes for you today.</div>}</div></>;
    })()}
  </>;
}
