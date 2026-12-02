import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { manilaToday } from '../../lib/format';

type Log = { id: string; time_in: string | null; time_out: string | null };

export default function CoachToday() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const { data, refresh } = useLoad('coach-today:' + email, async () => {
    const { data: coach } = await supabase.from('coaches').select('id,name').ilike('email', email).eq('active', true).maybeSingle();
    if (!coach) return { coach: null, open: null as Log | null };
    const { data: logs } = await supabase.from('coach_time_logs').select('id,time_in,time_out')
      .eq('coach_id', coach.id).eq('date', manilaToday()).is('time_out', null).limit(1);
    return { coach, open: (logs?.[0] ?? null) as Log | null };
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

  if (!data) return <div className="empty">Loading…</div>;
  if (!data.coach) return <div className="empty">This email isn't linked to a coach yet. Ask SHERO admin.</div>;
  const inSince = data.open?.time_in ? new Date(data.open.time_in).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }) : '';
  return <>
    <h2 className="h">Today</h2>
    <div className="clock">
      <div className="small" style={{ color: 'inherit', opacity: .8 }}>{data.open ? `Clocked in since ${inSince}` : 'You are clocked out'}</div>
      <div className="t">{data.open ? 'On the floor' : 'Not started'}</div>
      <button className={'btn ' + (data.open ? 'out' : '')} disabled={busy} onClick={clock}>{data.open ? 'GPS time out' : 'GPS time in'}</button>
      {msg && <div className="gps" role="status">{msg}</div>}
    </div>
  </>;
}
