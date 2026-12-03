import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { notify } from '../../lib/notify';
import { qrUrl, type Qr } from '../../components/PayInfo';

// Studio settings shown to families: how to pay (QR codes and details), plus links to share.
export default function Settings() {
  const [pay, setPay] = useState(''); const [qr, setQr] = useState<Qr[]>([]); const [msg, setMsg] = useState('');
  const [label, setLabel] = useState('GCash');
  useEffect(() => { supabase.from('app_settings').select('key,value').in('key', ['payment_instructions', 'payment_qr']).then(r => {
    for (const x of r.data ?? []) x.key === 'payment_qr' ? setQr(JSON.parse(x.value)) : setPay(x.value);
  }); }, []);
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
    <div className="btns"><button className="btn sm" onClick={() => save()}>Save</button>
      <button className="btn ghost sm" onClick={async () => {
        setMsg('Sending a test email to you…');
        const r = await notify({ kind: 'test' });
        setMsg(r.ok ? 'Test email sent. Check your inbox.' : r.reason === 'no-email-sender' ? 'The email sender is not set up yet.' : 'Email failed: ' + r.reason);
      }}>Send me a test email</button>{msg && <span className="small" role="status">{msg}</span>}</div>
    <div className="small">Links to share: registration form <b>{location.origin}/register</b> · shop <b>{location.origin}/shop</b></div>
  </div>;
}
