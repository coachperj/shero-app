import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { BELTS, peso, time12 } from '../lib/format';
import { DAY } from '../lib/lookups';
import { notify } from '../lib/notify';
import { useAuth } from '../lib/auth';
import Loading from '../components/Loading';

// Simple branded page for people who aren't signed in (registration form, shop).
export function PublicFrame({ title, children }: { title: string; children: ReactNode }) {
  return <div className="screen public">
    <header className="appbar"><Link to="/"><img src="/logo-white.png" alt="SHERO" /></Link><span className="switch" style={{ backgroundImage: 'none', paddingRight: 11 }}>{title}</span>
      <span className="grow" /><Link className="btn ghost sm onplum" to="/">Sign in</Link></header>
    <main className="view">{children}</main>
  </div>;
}

type Pkg = { id: string; name: string; price_php: number; cadence: string; details: string | null };
type Slot = { id: string; day_of_week: number; class_name: string; start_time: string; end_time: string; registration_label: string | null };

export default function Register() {
  return <PublicFrame title="Register"><RegisterForm /></PublicFrame>;
}

// The class registration form. In the app (inApp) the signed-in email is used, so families don't type it again.
export function RegisterForm({ inApp = false }: { inApp?: boolean }) {
  const { session } = useAuth();
  const account = inApp ? session?.user.email?.toLowerCase() ?? '' : '';
  const { data, error } = useLoad('register', async () => {
    const [p, s] = await Promise.all([
      supabase.from('packages').select('id,name,price_php,cadence,details').eq('active', true).order('price_php'),
      supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,registration_label').eq('active', true).eq('family_enrollment', true).order('day_of_week').order('start_time'),
    ]);
    return { pkgs: (p.data ?? []) as Pkg[], slots: (s.data ?? []) as Slot[] };
  });
  const [v, setV] = useState<Record<string, string>>({ belt: 'White belt', relationship: 'Parent', email: account });
  const [classes, setClasses] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [sign, setSign] = useState('');
  const waiver = useLoad('waiver-text', async () => (await supabase.from('app_settings').select('value').eq('key', 'waiver_text').maybeSingle()).data?.value ?? '').data ?? '' as string;
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setV(o => ({ ...o, [k]: e.target.value }));
  const F = (k: string, label: string, type = 'text', extra: Record<string, unknown> = {}) =>
    <div className="field"><label htmlFor={'r-' + k}>{label}</label><input id={'r-' + k} type={type} value={v[k] ?? ''} onChange={set(k)} {...extra} /></div>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const need: [string, string][] = [['first_name', 'first name'], ['last_name', 'last name'], ['birth_date', 'birthday'], ['email', 'email'], ['mobile', 'mobile number'], ['emergency_name', 'emergency contact'], ['emergency_mobile', 'emergency mobile']];
    const miss = need.find(([k]) => !v[k]?.trim());
    if (miss) return setMsg(`Please enter the ${miss[1]}.`);
    if (!v.package_id) return setMsg('Please choose a package.');
    if (sign.trim().split(/\s+/).length < 2) return setMsg('Sign the agreement by typing your full name (first and last name).');
    if (!consent) return setMsg('Please tick the box to agree to the SHERO agreement and waiver.');
    const pkg = data!.pkgs.find(p => p.id === v.package_id)!;
    const sl = data!.slots.filter(s => classes.includes(s.id));
    setBusy(true); setMsg('');
    const id = crypto.randomUUID();
    const { error } = await supabase.from('registration_requests').insert({
      id, email: v.email.trim().toLowerCase(), first_name: v.first_name, middle_name: v.middle_name || null, last_name: v.last_name,
      athlete: [v.first_name, v.last_name].join(' '), birth_date: v.birth_date, belt: v.belt, contact: v.contact || null, mobile: v.mobile,
      relationship: v.relationship, emergency_name: v.emergency_name, emergency_mobile: v.emergency_mobile, emergency_relation: v.emergency_relation || null,
      package_id: pkg.id, package: pkg.name, price_php: pkg.price_php, preferred_start: v.preferred_start || null,
      preferred_class_ids: sl.map(s => s.id), preferred_class_labels: sl.map(s => s.registration_label || `${DAY[s.day_of_week]} ${time12(s.start_time)} ${s.class_name}`),
      notes: v.notes || null, consent_at: new Date().toISOString(), status: 'Pending',
      waiver_name: sign.trim(), waiver_signed_at: new Date().toISOString(), waiver_text: waiver || null,
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'registration', id });
    setDone(true); scrollTo(0, 0);
  }

  if (done) return <div className="notice"><b>Registration sent. Thank you!</b><p>SHERO will confirm the enrolment and email the first invoice to {v.email}.{inApp ? ' The student will then show on your Home and Profiles.' : ' Sign in to the SHERO app with that email to see classes and payments.'}</p>
    {inApp && <p><Link to="/member/home">Back to Home</Link> · <button type="button" className="linkbtn" onClick={() => { setDone(false); setV(o => ({ belt: 'White belt', relationship: o.relationship, email: o.email, contact: o.contact ?? '', mobile: o.mobile ?? '', emergency_name: o.emergency_name ?? '', emergency_mobile: o.emergency_mobile ?? '', emergency_relation: o.emergency_relation ?? '' })); setClasses([]); setConsent(false); }}>Register another student</button></p>}</div>;
  return <>
    <div><div className="eyebrow">SHERO Taekwondo</div><h2 className="h">{inApp ? 'Join SHERO Classes' : 'Registration'}</h2></div>
    {!inApp && <div className="small">Already have a SHERO app account? <Link to="/">Sign in</Link> and tap "Join SHERO classes" so your details are filled in.</div>}
    {!data ? <Loading error={error} /> : <form className="card" onSubmit={submit} noValidate>
      <b>Student</b>
      <div className="form">
        {F('first_name', 'First name', 'text', { autoComplete: 'given-name' })}{F('middle_name', 'Middle name (optional)')}{F('last_name', 'Last name', 'text', { autoComplete: 'family-name' })}
        {F('birth_date', 'Birthday', 'date')}
        <div className="field"><label htmlFor="r-belt">Current belt</label><select id="r-belt" value={v.belt} onChange={set('belt')}>{BELTS.map(b => <option key={b}>{b}</option>)}</select></div>
      </div>
      <b>Parent or guardian (adult students: your own details)</b>
      <div className="form">
        {F('contact', 'Name')}
        <div className="field"><label htmlFor="r-rel">Relationship to student</label><select id="r-rel" value={v.relationship} onChange={set('relationship')}><option>Parent</option><option>Guardian</option><option>Self (adult student)</option></select></div>
        {inApp ? <div className="field"><label>Email</label><input value={account} readOnly aria-readonly="true" /></div> : F('email', 'Email (used to sign in to the app)', 'email', { autoComplete: 'email' })}{F('mobile', 'Mobile', 'tel', { autoComplete: 'tel' })}
      </div>
      <b>Emergency contact</b>
      <div className="form">{F('emergency_name', 'Name')}{F('emergency_mobile', 'Mobile', 'tel')}{F('emergency_relation', 'Relationship')}</div>
      <b>Package</b>
      <div className="pickgrid">{data.pkgs.map(p => <label key={p.id} className={'pick' + (v.package_id === p.id ? ' on' : '')}>
        <input type="radio" name="pkg" value={p.id} checked={v.package_id === p.id} onChange={set('package_id')} />
        <b>{p.name}</b><span>{peso(p.price_php)} · {p.cadence}</span>{p.details && <small>{p.details}</small>}</label>)}</div>
      {data.slots.length > 0 && <><b>Preferred classes</b>
        <div className="pickgrid">{data.slots.map(s => <label key={s.id} className={'pick' + (classes.includes(s.id) ? ' on' : '')}>
          <input type="checkbox" checked={classes.includes(s.id)} onChange={e => setClasses(c => e.target.checked ? [...c, s.id] : c.filter(x => x !== s.id))} />
          <b>{s.registration_label || s.class_name}</b><span>{DAY[s.day_of_week]} · {time12(s.start_time)}–{time12(s.end_time)}</span></label>)}</div></>}
      <div className="form">{F('preferred_start', 'Preferred start date', 'date')}
        <div className="field full"><label htmlFor="r-notes">Anything we should know? (optional)</label><textarea id="r-notes" rows={3} value={v.notes ?? ''} onChange={set('notes')} /></div></div>
      <b>SHERO agreement and waiver</b>
      <div className="waiverbox" tabIndex={0} aria-label="SHERO agreement and waiver">{waiver ? String(waiver).split('\n').map((l: string, i: number) => /^[A-Z][A-Z &,]+$/.test(l.trim()) ? <h4 key={i}>{l}</h4> : l.trim() ? <p key={i}>{l}</p> : null) : <Loading />}</div>
      <div className="form">
        <div className="field"><label htmlFor="r-sign">Signature: type your full name{v.relationship !== 'Self (adult student)' ? ' (parent or guardian)' : ''}</label>
          <input id="r-sign" className="signature" value={sign} onChange={e => setSign(e.target.value)} autoComplete="name" placeholder="Full name" /></div>
        <div className="field"><label>Date</label><input value={new Date().toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila' })} readOnly /></div>
      </div>
      <label className="check"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />I have read the SHERO agreement and waiver, I confirm the details above are correct, and I agree{v.relationship !== 'Self (adult student)' ? ' on behalf of the student' : ''}. Typing my name above is my signature.</label>
      {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Sign and send registration'}</button>
    </form>}
  </>;
}
