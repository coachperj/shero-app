import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { manilaToday, time12 } from '../../lib/format';
import { notify } from '../../lib/notify';
import { useFamily } from './family';
import RentalRequest from './Rental';
import { freeSlots, startTimes, toTime } from './slots';

const LEN: Record<string, number[]> = { 'Private class': [60, 90, 120], 'Studio rental': [60, 120, 180, 240] };
const hrs = (m: number) => (m % 60 ? (m / 60).toFixed(1) : String(m / 60)) + (m === 60 ? ' hour' : ' hours');

// Request a private class or a studio rental: pick a day and length, then tap one of the free times.
export default function SlotRequest({ kind: k0 = 'Private class', date: fixed, onDone }: { kind?: string; date?: string; onDone?: (msg: string) => void }) {
  const fam = useFamily(); const today = manilaToday();
  const [kind, setKind] = useState(k0); const [date, setDate] = useState(fixed ?? '');
  const [len, setLen] = useState(60); const [start, setStart] = useState('');
  const [v, setV] = useState({ student: '', activity: '', names: '', notes: '' }); const [msg, setMsg] = useState(''); const [sent, setSent] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: slots } = useLoad('free2:' + date, async () => date ? await freeSlots(date, today) : null);
  const rental = kind === 'Studio rental';
  const times = startTimes(slots, len);
  async function send() {
    setMsg('');
    if (!date || !start) return setMsg('Choose a day and a time.');
    const end = toTime(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + len);
    const names = v.names.split(/\n|,/).map(s => s.trim()).filter(Boolean);
    if (rental && !v.activity.trim()) return setMsg('Say what the rental is for.');
    if (rental && !names.length) return setMsg('Add the names of the people coming.');
    setBusy(true);
    const who = fam.data!.students.find(s => s.id === v.student) ?? fam.data!.students[0];
    const { error } = rental
      ? await supabase.from('studio_rentals').insert({ date, start_time: start, end_time: end, client_name: fam.data!.students[0]?.contact_name || fam.email, activity: v.activity.trim(), participants: names.join('\n'), notes: v.notes || null, status: 'Pending', requested_by: fam.email })
      : await supabase.from('private_classes').insert({ date, start_time: start, end_time: end, class_name: 'Private class' + (who ? ' · ' + who.name : ''), student_name: who?.name ?? null, student_id: who?.id ?? null, session_type: 'Private', status: 'Pending', family_visible: false, notes: v.notes || null, created_by: fam.email });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'booking', receipt: { kind: rental ? 'rental' : 'private', date, start, end, who: rental ? v.activity.trim() : who?.name ?? '', people: rental ? names.length : 0 } });
    const done = (rental ? '✓ Rental request sent. SHERO will confirm it and send the details.' : '✓ Private class request sent. SHERO assigns a coach, the coach confirms, then you get the invoice. The class is booked once it is paid.') + ' We emailed you a copy.';
    setStart(''); setV({ ...v, activity: '', names: '', notes: '' }); setMsg(''); setSent(done); onDone?.(done);
  }
  if (!fam.data) return null;
  const toggle = !fixed && <div className="btns" role="group">{Object.keys(LEN).map(x => <button key={x} className={'btn sm' + (kind === x ? '' : ' ghost')} aria-pressed={kind === x} onClick={() => { setKind(x); setLen(60); setStart(''); }}>{x}</button>)}</div>;
  if (rental) return <>{toggle}<div style={{ height: 12 }} /><RentalRequest onDone={onDone} /></>;
  if (sent) return <div className="notice ok" role="status"><p><b>{sent}</b></p><button className="btn ghost sm" onClick={() => setSent('')}>Make another request</button></div>;
  return <div className="form">
    {toggle}
    {!rental && fam.data.students.length > 1 && <div className="field"><label htmlFor="rq-s">Student</label><select id="rq-s" value={v.student} onChange={e => setV({ ...v, student: e.target.value })}>{fam.data.students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>}
    {rental && <>
      <div className="field"><label htmlFor="rq-a">What is it for?</label><input id="rq-a" value={v.activity} onChange={e => setV({ ...v, activity: e.target.value })} placeholder="e.g. Muay Thai, birthday party, dance practice" /></div>
      <div className="field"><label htmlFor="rq-n">Names of the people coming</label><textarea id="rq-n" rows={3} value={v.names} onChange={e => setV({ ...v, names: e.target.value })} placeholder={'One name per line. They don\'t need to be SHERO students.'} /></div>
    </>}
    {!fixed && <div className="field"><label htmlFor="rq-d">Day</label><input id="rq-d" type="date" min={today} value={date} onChange={e => { setDate(e.target.value); setStart(''); }} /></div>}
    <div className="field"><span className="lbl">How long</span><div className="chips">{LEN[kind].map(m => <button key={m} type="button" className={'chip' + (len === m ? ' on' : '')} aria-pressed={len === m} onClick={() => { setLen(m); setStart(''); }}>{hrs(m)}</button>)}</div></div>
    {date && <div className="field"><span className="lbl">Available times</span>
      {!slots ? <div className="small">Checking the studio…</div> : times.length === 0 ? <div className="small">No free times that day for {hrs(len)}. Try a shorter time or another day.</div>
        : <div className="slotgrid">{times.map(t => <button key={t} type="button" className={'chip' + (start === t ? ' on' : '')} aria-pressed={start === t} onClick={() => setStart(t)}>{time12(t)}</button>)}</div>}</div>}
    <div className="field"><label htmlFor="rq-x">Notes (optional)</label><input id="rq-x" value={v.notes} onChange={e => setV({ ...v, notes: e.target.value })} placeholder={rental ? 'Equipment, anything we should know' : 'Preferred coach, goals'} /></div>
    <div className="btns"><button className="btn" disabled={busy || !start} onClick={send}>{busy ? 'Sending…' : start ? `Request ${time12(start)}–${time12(toTime(Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + len))}` : 'Pick a time'}</button>{msg && <span className="small" role="status">{msg}</span>}</div>
  </div>;
}
