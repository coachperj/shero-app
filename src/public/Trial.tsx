import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { BELTS, manilaToday, peso, time12 } from '../lib/format';
import { notify } from '../lib/notify';
import Loading from '../components/Loading';
import PayInfo from '../components/PayInfo';
import AccountOffer from './AccountOffer';
import ImmersivePage from './Immersive';
import { PublicFrame } from './Register';
import { useAuth } from '../lib/auth';

type Opt = { slot_id: string; class_date: string; label: string; start_time: string; end_time: string; min_age: number | null; max_age: number | null; belts: string; price: number };
const ageOn = (birth: string, on: string) => { const b = new Date(birth), d = new Date(on); let a = d.getFullYear() - b.getFullYear(); if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a--; return a; };
const fits = (o: Opt, birth?: string) => !birth || ((o.min_age == null || ageOn(birth, o.class_date) >= o.min_age) && (o.max_age == null || ageOn(birth, o.class_date) <= o.max_age));
const ages = (o: Opt) => o.max_age != null ? `${o.max_age} years old and below` : o.min_age != null ? `${o.min_age} years old and up` : '';
const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' });

export default function Trial() {
  const price = useLoad('trial-price', async () => (await supabase.from('app_settings').select('value').eq('key', 'trial_price').maybeSingle()).data?.value ?? '700').data;
  return <ImmersivePage tab="Trial class" kicker="Taekwondo" title={<>Book a <em>trial</em></>}
    lead={`One class for ${price ? peso(Number(price)) : '₱700'}, paid ahead by QR. Bring water and a towel.`}>
    <TrialForm bare />
  </ImmersivePage>;
}

// Book one beginner trial class: pick a date that fits the student's age, pay by QR, upload the screenshot.
export function TrialForm({ inApp = false, bare = false }: { inApp?: boolean; bare?: boolean }) {
  const { session } = useAuth();
  const { data, error } = useLoad('trial-options', async () => {
    const [o, w] = await Promise.all([supabase.rpc('trial_slots'), supabase.from('app_settings').select('value').eq('key', 'waiver_text').maybeSingle()]);
    if (o.error) throw o.error;
    return { opts: (o.data ?? []) as Opt[], waiver: (w.data?.value ?? '') as string };
  });
  const [v, setV] = useState<Record<string, string>>({ belt: 'White belt', relationship: 'Parent', email: inApp ? session?.user.email ?? '' : '' });
  // The public schedule links here with a class already picked.
  const [asked] = useState(() => { const q = new URLSearchParams(location.search); return (q.get('slot') ?? '') + (q.get('date') ?? ''); });
  const [pick, setPick] = useState(asked);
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
  const wanted = asked ? data?.opts.find(o => o.slot_id + o.class_date === asked) : undefined;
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
    <p>We sent the details to {v.email}, with a link to change the date if you need to. SHERO will check your payment and email you the confirmation, usually within a day.</p>
    <p>Want to join regular classes? <Link to={inApp ? '/member/join' : '/register'}>Register here</Link>.</p>
    {!inApp && !session && <AccountOffer email={v.email} />}</div>;

  return <>
    {!bare && <><div><div className="eyebrow">SHERO Taekwondo</div><h2 className="h">Book a Trial Class</h2></div>
    <div className="small">One class for {peso(price)}, paid ahead by QR. Wear comfortable clothes and bring water and a towel. Adult classes are not open for trials.</div></>}
    {!data ? <Loading error={error} /> : <form className="card" onSubmit={submit} noValidate>
      {wanted && <div className={'notice' + (v.birth_date && !opts.includes(wanted) ? ' change' : '')}><b>{day(wanted.class_date)}, {time12(wanted.start_time)}–{time12(wanted.end_time)}</b>
        <p>{wanted.label}. {wanted.belts === 'colored' ? "This class is for coloured belts, so choose the student's current belt below." : ages(wanted) ? `For beginners ${ages(wanted)}.` : 'For beginners.'}
          {v.birth_date && !opts.includes(wanted) ? " It doesn't fit this student's age or belt. Please pick another class below." : ''}</p></div>}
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

// The family's own trial booking (link from their emails): see it, and move it to another open date.
type Mine = { student_name: string; belt: string | null; birth_date: string | null; slot_id: string; class_date: string; class_label: string; start_time: string; end_time: string; status: string; needs_new_date: boolean };
export function TrialManage({ id }: { id: string }) {
  const { data, error, refresh } = useLoad('trial-mine:' + id, async () => {
    const [m, o] = await Promise.all([supabase.rpc('trial_lookup', { p_id: id }), supabase.rpc('trial_slots')]);
    if (m.error) throw m.error;
    return { t: (m.data ?? [])[0] as Mine | undefined, opts: (o.data ?? []) as Opt[] };
  });
  const [pick, setPick] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [moved, setMoved] = useState(false);
  const t = data?.t;
  const white = /^white/i.test(t?.belt ?? 'White');
  const opts = (data?.opts ?? []).filter(o => (o.belts === 'white') === white && (!white || fits(o, t?.birth_date ?? undefined)) && !(o.slot_id === t?.slot_id && o.class_date === t?.class_date));
  const open = t && ['For verification', 'Confirmed'].includes(t.status) && t.class_date >= manilaToday();
  async function move() {
    const o = opts.find(x => x.slot_id + x.class_date === pick);
    if (!o) return setMsg('Please pick a new date.');
    setBusy(true); setMsg('');
    const { error } = await supabase.rpc('reschedule_trial', { p_id: id, p_slot: o.slot_id, p_date: o.class_date });
    if (error) { setBusy(false); return setMsg(error.message); }
    await notify({ kind: 'trial-rescheduled', id });
    setBusy(false); setPick(''); setMoved(true); refresh();
  }
  return <PublicFrame title="Trial class">
    {!data ? <Loading error={error} /> : !t ? <div className="empty">We couldn't find this trial booking. Check the link in your email.</div> : <>
      <div className="card">
        <div className="row"><b className="grow">{t.student_name}</b><span className={'pill ' + (t.needs_new_date ? 'bad' : t.status === 'Confirmed' ? 'ok' : 'warn')}>{t.needs_new_date ? 'Needs a new date' : t.status === 'For verification' ? 'Checking payment' : t.status}</span></div>
        <div>{t.class_label}</div>
        <div className="small">{day(t.class_date)}, {time12(t.start_time)} to {time12(t.end_time)}</div>
        {t.needs_new_date && <div className="notice change"><p>This class was cancelled. Please pick a new date below. Your payment stays with the booking.</p></div>}
      </div>
      {moved && <div className="notice"><b>Done!</b><p>Your trial class is moved. We emailed you the new details.</p></div>}
      {open && <div className="card">
        <b>{t.needs_new_date ? 'Pick a new date' : 'Change the date'}</b>
        {!opts.length ? <div className="small">No other open dates in the next 4 weeks. Message us at info@shero.com.ph.</div>
          : <div className="pickgrid">{opts.map(o => { const k = o.slot_id + o.class_date; return <label key={k} className={'pick' + (pick === k ? ' on' : '')}>
            <input type="radio" name="move" checked={pick === k} onChange={() => setPick(k)} />
            <b>{day(o.class_date)}</b><span>{time12(o.start_time)}–{time12(o.end_time)} · {o.label}</span></label>; })}</div>}
        {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
        {!!opts.length && <button className="btn" disabled={busy || !pick} onClick={move}>{busy ? 'Saving…' : 'Move my trial class'}</button>}
      </div>}
      <div className="small">Questions? Email info@shero.com.ph. Keep this page's link to check your booking later.</div>
    </>}
  </PublicFrame>;
}
