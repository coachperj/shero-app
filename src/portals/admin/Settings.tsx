import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { notify } from '../../lib/notify';
import { qrUrl, type Qr } from '../../components/PayInfo';

// Studio settings shown to families: how to pay (QR codes and details), plus links to share.
export const SETTINGS = ['Team access', 'Payments', 'Emails', 'Prices & hours', 'Waiver', 'About'];
export default function Settings({ section }: { section: string }) {
  const [pay, setPay] = useState(''); const [qr, setQr] = useState<Qr[]>([]); const [msg, setMsg] = useState('');
  const [label, setLabel] = useState('GCash');
  const [auto, setAuto] = useState('off'); const [drop, setDrop] = useState('700'); const [hours, setHours] = useState(['07:00', '21:00']);
  const [fees, setFees] = useState<[string, string][]>([]);
  const [rent, setRent] = useState('1500'); const [addr, setAddr] = useState(''); const [waiver, setWaiver] = useState('');
  useEffect(() => { supabase.from('app_settings').select('key,value').in('key', ['payment_instructions', 'payment_qr', 'auto_emails', 'dropin_price', 'studio_hours', 'delivery_fees', 'rental_rate', 'waiver_text', 'studio_address']).then(r => {
    for (const x of r.data ?? []) {
      if (x.key === 'waiver_text') setWaiver(x.value);
      else if (x.key === 'studio_address') setAddr(x.value);
      else if (x.key === 'rental_rate') setRent(x.value);
      else if (x.key === 'delivery_fees') setFees(Object.entries(JSON.parse(x.value || '{}')).map(([k, n]) => [k.replace(/^Delivery · /, ''), String(n)]));
      else if (x.key === 'payment_qr') setQr(JSON.parse(x.value)); else if (x.key === 'auto_emails') setAuto(x.value);
      else if (x.key === 'dropin_price') setDrop(x.value); else if (x.key === 'studio_hours') setHours(x.value.split('-')); else setPay(x.value);
    }
  }); }, []);
  async function setOne(key: string, value: string) {
    const { error } = await supabase.from('app_settings').upsert({ key, value });
    setMsg(error ? error.message : 'Saved.');
  }
  async function save(nextQr = qr) {
    const { error } = await supabase.from('app_settings').upsert([{ key: 'payment_instructions', value: pay }, { key: 'payment_qr', value: JSON.stringify(nextQr) }]);
    setMsg(error ? error.message : 'Saved.');
  }
  async function upload(f: File) {
    setMsg('Uploading…');
    const path = `settings/qr-${Date.now()}-${f.name.replace(/[^\w.-]/g, '_')}`;
    const { error } = await supabase.storage.from('merch').upload(path, f);
    if (error) return setMsg(error.message);
    const next = [...qr, { label: label || 'QR', path }]; setQr(next); save(next);
  }
  const note = msg && <div className="small" role="status">{msg}</div>;
  if (section === 'Emails') return <div className="card">
    <b>Automatic messages to families</b>
    <div className="small">Every day at 8 AM: birthday emails and a birthday card in the Feed, SHERO anniversaries, 3, 1 and 0 sessions left, and payment reminders 3 days before and on the due date. "Test only" sends them just for the test students, so you can try them before families use the app.</div>
    <div className="btns" role="group">{['off', 'test', 'on'].map(v => <button key={v} className={'btn sm' + (auto === v ? '' : ' ghost')} aria-pressed={auto === v}
      onClick={() => { setAuto(v); setOne('auto_emails', v); }}>{v === 'on' ? 'On for everyone' : v === 'test' ? 'Test only' : 'Off'}</button>)}</div>
    <div className="btns"><button className="btn ghost sm" onClick={async () => {
        setMsg('Sending a test email to you…');
        const r = await notify({ kind: 'test' });
        setMsg(r.ok ? 'Test email sent. Check your inbox.' : r.reason === 'no-email-sender' ? 'The email sender is not set up yet.' : 'Email failed: ' + r.reason);
      }}>Send me a test email</button></div>
    <b style={{ marginTop: 14 }}>Daily summary to info@</b>
    <div className="small">Every day at 8 AM the studio gets one dashboard email: what needs checking, packing and approving, today's classes, shop sales and who is low on sessions.</div>
    <div className="btns"><button className="btn ghost sm" onClick={async () => {
        setMsg('Sending today\'s summary to info@…');
        const { data, error } = await supabase.functions.invoke('digest', { body: { now: true } });
        setMsg(!error && data?.ok ? 'Summary sent to info@. Check the inbox.' : 'Could not send: ' + (error?.message ?? data?.reason ?? 'unknown error'));
      }}>Send today's summary now</button></div>{note}
  </div>;
  if (section === 'Prices & hours') return <><div className="card">
    <b>Prices and studio hours</b>
    <div className="field"><label htmlFor="sa">Studio address (shown for shop pickup and in order emails)</label>
      <div className="btns"><input id="sa" value={addr} onChange={e => setAddr(e.target.value)} placeholder="Unit, building, street, BGC, Taguig" />
        <button className="btn ghost sm" onClick={() => setOne('studio_address', addr.trim())}>Save address</button></div></div>
    <div className="field"><label htmlFor="drop">Price of one class booked outside a package (₱)</label>
      <div className="btns"><input id="drop" type="number" min={0} value={drop} onChange={e => setDrop(e.target.value)} style={{ maxWidth: 140 }} />
        <button className="btn ghost sm" onClick={() => setOne('dropin_price', String(Number(drop) || 0))}>Save price</button></div></div>
    <div className="field"><label htmlFor="rr">Studio rental rate per hour (₱), charged when someone books the studio in the app</label>
      <div className="btns"><input id="rr" type="number" min={0} value={rent} onChange={e => setRent(e.target.value)} style={{ maxWidth: 140 }} />
        <button className="btn ghost sm" onClick={() => setOne('rental_rate', String(Number(rent) || 0))}>Save rate</button></div></div>
    <div className="field"><label htmlFor="oh">Studio hours (families can request private classes and rentals only inside these hours)</label>
      <div className="btns"><input id="oh" type="time" step={1800} value={hours[0]} onChange={e => setHours([e.target.value, hours[1]])} style={{ maxWidth: 130 }} aria-label="Opens" />
        <span className="small">to</span><input type="time" step={1800} value={hours[1]} onChange={e => setHours([hours[0], e.target.value])} style={{ maxWidth: 130 }} aria-label="Closes" />
        <button className="btn ghost sm" onClick={() => hours[1] > hours[0] ? setOne('studio_hours', hours.join('-')) : setMsg('Closing time must be after opening time.')}>Save hours</button></div></div>
    {note}
  </div>
  <FeesCard fees={fees} setFees={setFees} setOne={setOne} note={note} /></>;
  if (section === 'Waiver') return <div className="card">
    <b>Agreement and waiver</b>
    <div className="small">Families read and sign this (typed name and date) when they register a student. Each signed copy is saved with the registration and emailed to the family. Lines in CAPITALS show as headings.</div>
    <textarea rows={10} value={waiver} onChange={e => setWaiver(e.target.value)} aria-label="Agreement and waiver text" />
    <div className="btns"><button className="btn sm" onClick={() => setOne('waiver_text', waiver)}>Save waiver</button></div>{note}
  </div>;
  if (section === 'About') return <div className="card">
    <b>About the app</b>
    <div className="small">Links to share: registration form <b>{location.origin}/register</b> · trial class <b>{location.origin}/trial</b> · studio rental <b>{location.origin}/rent</b> · shop <b>{location.origin}/shop</b> · contact <b>{location.origin}/contact</b></div>
    <div className="small">App version <b>{__APP_VERSION__ || '—'}</b>. Ask Claude to "go back to version N" to undo changes.</div>
  </div>;
  return <div className="card">
    <b>How families pay</b>
    <div className="small">Your QR codes show on every Pay screen, invoice and shop order.</div>
    <div className="qrgrid">{qr.map((q, i) => <figure key={q.path} className="qr">
      <img src={qrUrl(q.path)} alt={q.label + ' QR code'} />
      <figcaption>{q.label}</figcaption>
      <button className="btn ghost sm" onClick={() => { const next = qr.filter((_, j) => j !== i); setQr(next); save(next); }}>Remove</button>
    </figure>)}</div>
    <div className="toolbar">
      <select className="search" value={label} onChange={e => setLabel(e.target.value)} aria-label="QR type"><option>GCash</option><option>Maya</option><option>BPI</option><option>BDO</option><option>InstaPay</option><option>Bank</option></select>
      <label className="btn sm" style={{ cursor: 'pointer' }}>Upload QR image<input type="file" accept="image/*" hidden onChange={e => e.target.files?.[0] && upload(e.target.files[0])} /></label>
    </div>
    <div className="field"><label htmlFor="pay">Account details (optional, shown under the QR codes)</label>
      <textarea id="pay" rows={3} value={pay} onChange={e => setPay(e.target.value)} placeholder={'GCash: 0917 000 0000 (SHERO)\nBPI: 0000-0000-00 (SHERO Studio)'} /></div>
    <div className="btns"><button className="btn sm" onClick={() => save()}>Save</button></div>{note}
  </div>;
}

function FeesCard({ fees, setFees, setOne, note }: { fees: [string, string][]; setFees: (f: [string, string][]) => void; setOne: (k: string, v: string) => void; note: ReactNode }) {
  return <div className="card">
    <b>Shop delivery fees</b>
    <div className="small">Buyers pick pickup (free) or one of these areas at checkout. The fee is added to the order total.</div>
    {fees.map(([area, fee], i) => <div className="btns" key={i}>
      <input value={area} onChange={e => setFees(fees.map((x, j) => j === i ? [e.target.value, x[1]] : x))} aria-label="Area" placeholder="Area, e.g. Metro Manila" style={{ maxWidth: 240 }} />
      <input type="number" min={0} value={fee} onChange={e => setFees(fees.map((x, j) => j === i ? [x[0], e.target.value] : x))} aria-label="Fee in pesos" style={{ maxWidth: 110 }} />
      <button className="btn ghost sm" onClick={() => setFees(fees.filter((_, j) => j !== i))}>Remove</button></div>)}
    <div className="btns"><button className="btn ghost sm" onClick={() => setFees([...fees, ['', '']])}>+ Area</button>
      <button className="btn sm" onClick={() => setOne('delivery_fees', JSON.stringify(Object.fromEntries(fees.filter(([a]) => a.trim()).map(([a, n]) => ['Delivery · ' + a.trim(), Number(n) || 0]))))}>Save fees</button></div>{note}
  </div>;
}
