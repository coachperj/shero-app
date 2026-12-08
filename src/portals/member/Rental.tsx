import AccountOffer from '../../public/AccountOffer';
import { useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { Link } from 'react-router-dom';
import { manilaToday, peso, time12 } from '../../lib/format';
import { addDays } from '../../lib/schedule';
import { notify } from '../../lib/notify';
import { useFamily } from './family';
import { endTimes, freeRange, freeRangePublic, isFree, startTimes } from './slots';
import PayInfo from '../../components/PayInfo';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const wday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const nice = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

// Studio rental request, laid out like the admin form: who, what, people, first day, start and end, and an optional weekly repeat.
// Only free times can be picked, and repeat dates that clash with a class or booking can't be ticked.
export default function RentalRequest({ onDone, pub = false }: { onDone?: (msg: string) => void; pub?: boolean }) {
  const fam = useFamily(); const today = manilaToday();
  const [v, setV] = useState({ client: '', activity: '', names: '', notes: '', email: '', mobile: '', ref: '' });
  const [file, setFile] = useState<File | null>(null); const [paid, setPaid] = useState(today);
  const [date, setDate] = useState(''); const [start, setStart] = useState(''); const [end, setEnd] = useState('');
  const [repeat, setRepeat] = useState(false); const [days, setDays] = useState<number[]>([]); const [until, setUntil] = useState('');
  const [skip, setSkip] = useState<string[]>([]);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [sent, setSent] = useState('');
  const maxUntil = date ? addDays(date, 91) : '';
  const last = repeat && until && until > date ? (until > maxUntil ? maxUntil : until) : date;
  const rate = useLoad('rental-rate2', async () => Number(((await supabase.rpc('rental_info')).data as { rate?: number } | null)?.rate ?? 1500)).data ?? 1500;
  const { data: free } = useLoad(`rent-free:${date}:${last}`, async () => date ? await (pub ? freeRangePublic : freeRange)(date, last, today) : null);
  const f0 = free?.[date];
  // Every date in the request: the first day plus the ticked weekdays up to the last date.
  const dates = useMemo(() => {
    if (!date) return [] as string[];
    if (!repeat || !days.length || last === date) return [date];
    const out = [date];
    for (let d = addDays(date, 1); d <= last; d = addDays(d, 1)) if (days.includes(wday(d))) out.push(d);
    return out;
  }, [date, repeat, days, last]);
  const ok = (d: string) => !!free && !!start && !!end && isFree(free[d], start, end);
  const chosen = dates.filter(d => ok(d) && !skip.includes(d));
  const hours = start && end ? (Number(end.slice(0, 2)) * 60 + Number(end.slice(3)) - Number(start.slice(0, 2)) * 60 - Number(start.slice(3))) / 60 : 0;
  const total = rate * hours * chosen.length;
  const set = (k: keyof typeof v, x: string) => setV(o => ({ ...o, [k]: x }));
  async function send() {
    setMsg('');
    const names = v.names.split(/\n|,/).map(s => s.trim()).filter(Boolean);
    if (!v.activity.trim()) return setMsg('Say what the rental is for.');
    if (!names.length) return setMsg('Add the names of the people coming.');
    if (!start || !end) return setMsg('Pick a start and an end time.');
    if (!chosen.length) return setMsg('None of the dates are free at that time. Try another time.');
    if (pub) {
      if (!v.client.trim() || !/@/.test(v.email) || !v.mobile.trim()) return setMsg('Please enter your name, email and Viber number.');
      if (!file) return setMsg('Please upload your payment screenshot.');
      setBusy(true);
      const id = crypto.randomUUID();
      const path = `rental/${id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      const up = await supabase.storage.from('proofs').upload(path, file);
      if (up.error) { setBusy(false); return setMsg(up.error.message); }
      const { data, error } = await supabase.rpc('request_rental_public', { p_id: id, p_dates: chosen, p_start: start, p_end: end, p_name: v.client.trim(), p_email: v.email.trim(),
        p_mobile: v.mobile.trim(), p_activity: v.activity.trim(), p_people: names.join('\n'), p_notes: v.notes || '', p_proof: path, p_ref: v.ref, p_paid: paid });
      if (error) { setBusy(false); return setMsg(error.message); }
      await notify({ kind: 'rental-public', id });
      setBusy(false);
      return setSent(`✓ Thank you! We got your payment of ${peso((data as { total: number }).total)} for ${chosen.length === 1 ? nice(chosen[0]) : chosen.length + ' dates'}. SHERO will check it and email ${v.email.trim()} the confirmation, usually within a day.`);
    }
    setBusy(true);
    const client = v.client.trim() || fam.data?.students[0]?.contact_name || fam.email;
    const { data, error } = await supabase.rpc('request_rental', { p_dates: chosen, p_start: start, p_end: end, p_client: client, p_activity: v.activity.trim(), p_people: names.join('\n'), p_notes: v.notes || '' });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'alert', type: 'booking', receipt: { kind: 'rental', date: chosen[0], start, end, who: v.activity.trim(), people: names.length } });
    const done = `✓ Your ${chosen.length === 1 ? nice(chosen[0]) : chosen.length + '-date'} rental is on hold. Pay ${peso((data as { total: number }).total)} within 24 hours under Payments to confirm it.`;
    setSent(done); onDone?.(done);
  }
  if (!pub && !fam.data) return null;
  if (sent && pub) return <><div className="notice ok" role="status"><p><b>{sent}</b></p></div><AccountOffer email={v.email} /></>;
  if (sent) return <div className="notice ok" role="status"><p><b>{sent}</b></p><Link className="btn sm" to="/member/payments">Pay now</Link> <button className="btn ghost sm" onClick={() => { setSent(''); setStart(''); setEnd(''); setSkip([]); }}>Make another request</button></div>;
  return <div className="form">
    <div className="field"><label htmlFor="rt-c">Your name or group</label><input id="rt-c" value={v.client} onChange={e => set('client', e.target.value)} placeholder={fam.data?.students[0]?.contact_name ?? 'Name'} /></div>
    {pub && <><div className="field"><label htmlFor="rt-e">Email</label><input id="rt-e" type="email" autoComplete="email" value={v.email} onChange={e => set('email', e.target.value)} /></div>
      <div className="field"><label htmlFor="rt-m">Viber number</label><input id="rt-m" type="tel" autoComplete="tel" placeholder="09XX XXX XXXX" value={v.mobile} onChange={e => set('mobile', e.target.value)} /></div></>}
    <div className="field"><label htmlFor="rt-a">What is it for?</label><input id="rt-a" value={v.activity} onChange={e => set('activity', e.target.value)} placeholder="e.g. Muay Thai, birthday party, dance practice" /></div>
    <div className="field full"><label htmlFor="rt-n">People coming (one per line)</label><textarea id="rt-n" rows={3} value={v.names} onChange={e => set('names', e.target.value)} placeholder={'They don\'t need to be SHERO students.'} /></div>
    <div className="field"><label htmlFor="rt-d">Date (first day)</label><input id="rt-d" type="date" min={today} value={date} onChange={e => { setDate(e.target.value); setStart(''); setEnd(''); setSkip([]); }} /></div>
    {date && <div className="field full"><span className="lbl">Start</span>
      {!f0 ? <div className="small">Checking the studio…</div> : !startTimes(f0, 60).length ? <div className="small">The studio is fully booked that day. Try another date.</div> :
        <div className="slotgrid">{startTimes(f0, 60).map(t => <button key={t} type="button" className={'chip' + (start === t ? ' on' : '')} aria-pressed={start === t} onClick={() => { setStart(t); setEnd(''); setSkip([]); }}>{time12(t)}</button>)}</div>}</div>}
    {start && <div className="field full"><span className="lbl">End</span>
      <div className="slotgrid">{endTimes(f0, start).map(t => <button key={t} type="button" className={'chip' + (end === t ? ' on' : '')} aria-pressed={end === t} onClick={() => { setEnd(t); setSkip([]); }}>{time12(t)}</button>)}</div></div>}
    {end && <div className="field full">
      <label className="check"><input type="checkbox" checked={repeat} onChange={e => { setRepeat(e.target.checked); setDays(e.target.checked ? [wday(date)] : []); }} />Repeat every week</label>
      {repeat && <>
        <div className="chips" role="group" aria-label="Weekdays">{WD.map((w, i) => <button key={w} type="button" className={'chip' + (days.includes(i) ? ' on' : '')} aria-pressed={days.includes(i)}
          onClick={() => setDays(days.includes(i) ? days.filter(x => x !== i) : [...days, i].sort())}>{w}</button>)}</div>
        <div className="field"><label htmlFor="rt-u">Until (up to 3 months)</label><input id="rt-u" type="date" min={date} max={maxUntil} value={until} onChange={e => setUntil(e.target.value)} /></div>
      </>}
    </div>}
    {end && dates.length > 1 && <div className="field full"><span className="lbl">Dates ({chosen.length} of {dates.length} free at {time12(start)}–{time12(end)})</span>
      {!free ? <div className="small">Checking the studio…</div> : <div className="rentdates">{dates.map(d => { const free_ = ok(d);
        return <label key={d} className={'check' + (free_ ? '' : ' taken')}><input type="checkbox" disabled={!free_} checked={free_ && !skip.includes(d)}
          onChange={e => setSkip(e.target.checked ? skip.filter(x => x !== d) : [...skip, d])} />{nice(d)}{free_ ? '' : ' · not available'}</label>; })}</div>}</div>}
    {end && chosen.length > 0 && <div className="notice"><b>{peso(total)}</b><p>{peso(rate)} an hour × {hours} hour{hours === 1 ? '' : 's'}{chosen.length > 1 ? ` × ${chosen.length} dates` : ''}.{pub ? ' Pay now by QR and upload the screenshot below to book.' : ' Pay within 24 hours of sending to confirm. Unpaid requests are released.'}</p></div>}
    {pub && end && chosen.length > 0 && <div className="field full"><PayInfo />
      <div className="form">
        <div className="field full"><label htmlFor="rt-f">Payment screenshot</label><input id="rt-f" type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="field"><label htmlFor="rt-r">Reference number (optional)</label><input id="rt-r" value={v.ref} onChange={e => set('ref', e.target.value)} /></div>
        <div className="field"><label htmlFor="rt-pd">Date paid</label><input id="rt-pd" type="date" value={paid} onChange={e => setPaid(e.target.value)} /></div>
      </div></div>}
    <div className="field full"><label htmlFor="rt-x">Notes (optional)</label><input id="rt-x" value={v.notes} onChange={e => set('notes', e.target.value)} placeholder="Equipment, anything we should know" /></div>
    <div className="btns"><button className="btn" disabled={busy || !end || !chosen.length} onClick={send}>{busy ? 'Sending…' : !end ? 'Pick a time' : pub ? `Book and send payment · ${peso(total)}` : `Hold ${chosen.length > 1 ? chosen.length + ' dates' : time12(start) + '–' + time12(end)} · pay ${peso(total)}`}</button>{msg && <span className="small" role="status">{msg}</span>}</div>
  </div>;
}
