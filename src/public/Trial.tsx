import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { BELTS, manilaToday, peso, time12 } from '../lib/format';
import { notify } from '../lib/notify';
import Loading from '../components/Loading';
import PayInfo from '../components/PayInfo';
import { PublicFrame } from './Register';

type Opt = { slot_id: string; class_date: string; label: string; start_time: string; end_time: string; min_age: number | null; max_age: number | null; belts: string; price: number };
const ageOn = (birth: string, on: string) => { const b = new Date(birth), d = new Date(on); let a = d.getFullYear() - b.getFullYear(); if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--; return a; };
const fits = (o: Opt, birth?: string) => !birth || ((o.min_age == null || ageOn(birth, o.class_date) >= o.min_age) && (o.max_age == null || ageOn(birth, o.class_date) <= o.max_age));
const ages = (o: Opt) => o.max_age != null ? `${o.max_age} years old and below` : o.min_age != null ? `${o.min_age} years old and up` : '';
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' });

export default function Trial() {
  return <PublicFrame title="Trial class"><TrialForm /></PublicFrame>;
}

// Book one beginner trial class: pick a date that fits the student's age, pay by QR, upload the screenshot.
export function TrialForm() {
  const { data, error } = useLoad('trial-options', async () => {
    const [o, w] = await Promise.all([supabase.rpc('trial_slots'), supabase.from('app_settings').select('value').eq('key', 'waiver_text').maybeSingle()]);
    if (o.error) throw o.error;
    return { opts: (o.data ?? []) as Opt[], waiver: (w.data?.value ?? '') as string };
  });
  const [v, setV] = useState<Record<string, string>>({ belt: 'White belt', relationship: 'Parent' });
  const [pick, setPick] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [paid, setPaid] = useState(manilaToday());
  const [sign, setSign] = useState(''); const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState<Opt | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setV(o => ({ ...o, [k]: e.target.value }));
  const F = (k: string, label: string, type = 'text', extra: Record<string, unknown> = {}) =>
    <div className="field"><label htmlFor={'t-' + k}>{label}</label><input id={'t-' + k} type={type} value={v[k] ?? ''} onChange={set(k)} {...extra} /></div>;
  const white = /^white/i.test(v.belt ?? '');
  const opts = useMemo(() => (data?.opts ?? []).filter(o => (o.belts === 'white') === white && (!white || fits(o, v.birth_date))), [data, v.birth_date, white]);
  const chosen = opts.find(o => o.slot_id + o.class_date === pick);
  const price = data?.opts[0]?.price ?? 700;
  const self = v.relationship === 'Self (adult student)';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const need: [string, string][] = [['student', 'student name'], ['birth_date', 'birthday'], ['email', 'email'], ['mobile', 'Viber number']];
    const miss = need.find(([k]) => !v[k]?.trim());
    if (miss) return setMsg(`Please enter the ${miss[1]}.`);
    if (!chosen) return setMsg('Please pick a trial class.');
    if (!file) return setMsg('Please upload your payment screenshot.');
    if (sign.trim().split(/\s+/).length < 2) return setMsg('Sign the waiver by typing your full name (first and last name).');
    if (!consent) return setMsg('Please tick the box to agree to the SHERO agreement and waiver.');
    setBusy(true); setMsg('');
    const id = crypto.randomUUID();
    const path = `trial/${id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const up = await supabase.storage.from('proofs').upload(path, file);
    if (up.error) { setBusy(false); return setMsg(up.error.message); }
    const { error } = await supabase.rpc('book_trial', { p_id: id, p_slot: chosen.slot_id, p_date: chosen.class_date, p_student: v.student, p_birth: v.birth_date, p_belt: v.belt,
      p_guardian: self ? v.student : v.guardian || null, p_relationship: v.relationship, p_email: v.email, p_mobile: v.mobile, p_notes: v.notes || null,
      p_proof: path, p_reference: v.reference || null, p_paid: paid, p_waiver_name: sign.trim(), p_waiver_text: data?.waiver || null });
    if (error) { setBusy(false); return setMsg(error.message); }
    await notify({ kind: 'trial', id });
    setBusy(false); setDone(chosen);
  }

  if (done) return <div className="notice"><b>Trial class booked. Thank you!</b>
    <p>{v.student} · {done.label}<br />{day(done.class_date)}, {time12(done.start_time)} to {time12(done.end_time)}</p>
    <p>We sent the details to {v.email}. SHERO will check your payment and email you the confirmation, usually within a day.</p>
    <p>Want to join regular classes? <Link to="/register">Register here</Link>.</p></div>;

  return <>
    <div><div className="eyebrow">SHERO Taekwondo</div><h2 className="h">Book a Trial Class</h2></div>
    <div className="small">One class for {peso(price)}, paid ahead by QR. Wear comfortable clothes and bring water and a towel. Adult classes are not open for trials.</div>
    {!data ? <Loading error={error} /> : <form className="card" onSubmit={submit} noValidate>
      <b>Student</b>
      <div className="form">
        {F('student', 'Full name', 'text', { autoComplete: 'off' })}
        {F('birth_date', 'Birthday', 'date')}
        <div className="field"><label htmlFor="t-belt">Current belt</label><select id="t-belt" value={v.belt} onChange={set('belt')}>{BELTS.map(b => <option key={b}>{b}</option>)}</select></div>
      </div>
      <b>Parent or guardian</b>
      <div className="form">
        <div className="field"><label htmlFor="t-rel">Relationship to student</label><select id="t-rel" value={v.relationship} onChange={set('relationship')}><option>Parent</option><option>Guardian</option><option>Self (adult student)</option></select></div>
        {!self && F('guardian', 'Name', 'text', { autoComplete: 'name' })}
        {F('email', 'Email', 'email', { autoComplete: 'email' })}{F('mobile', 'Viber number', 'tel', { autoComplete: 'tel', placeholder: '09XX XXX XXXX', required: true })}
      </div>
      <b>Pick a trial class</b>
      <div className="small">{white ? 'White belts join a beginner class for their age.' : 'Coloured belts can join these classes.'}</div>
      {!v.birth_date ? <div className="small">Enter the birthday first so we show the classes for the student's age.</div>
        : !opts.length ? <div className="small">No trial class fits this age in the next 4 weeks. Message us at info@shero.com.ph and we'll help.</div>
        : <div className="pickgrid">{opts.map(o => { const k = o.slot_id + o.class_date; return <label key={k} className={'pick' + (pick === k ? ' on' : '')}>
          <input type="radio" name="trial" checked={pick === k} onChange={() => setPick(k)} />
          <b>{day(o.class_date)}</b><span>{time12(o.start_time)}–{time12(o.end_time)} · {o.label}</span>{white && ages(o) && <small>{ages(o)}</small>}</label>; })}</div>}
      <b>Pay {peso(price)}</b>
      <PayInfo />
      <div className="form">
        <div className="field full"><label htmlFor="t-f">Payment screenshot</label><input id="t-f" type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
        {F('reference', 'Reference number (optional)')}
        <div className="field"><label htmlFor="t-pd">Date paid</label><input id="t-pd" type="date" value={paid} onChange={e => setPaid(e.target.value)} /></div>
        <div className="field full"><label htmlFor="t-notes">Anything we should know? (optional)</label><textarea id="t-notes" rows={2} value={v.notes ?? ''} onChange={set('notes')} /></div>
      </div>
      <b>SHERO agreement and waiver</b>
      <div className="waiverbox" tabIndex={0} aria-label="SHERO agreement and waiver">{String(data.waiver).split('\n').map((l, i) => /^[A-Z][A-Z &,]+$/.test(l.trim()) ? <h4 key={i}>{l}</h4> : l.trim() ? <p key={i}>{l}</p> : null)}</div>
      <div className="form">
        <div className="field"><label htmlFor="t-sign">Signature: type your full name{!self ? ' (parent or guardian)' : ''}</label>
          <input id="t-sign" className="signature" value={sign} onChange={e => setSign(e.target.value)} autoComplete="name" placeholder="Full name" /></div>
      </div>
      <label className="check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />I have read the SHERO agreement and waiver and I agree{!self ? ' on behalf of the student' : ''}. Typing my name above is my signature.</label>
      {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : `Book trial class · ${peso(price)}`}</button>
    </form>}
  </>;
}
