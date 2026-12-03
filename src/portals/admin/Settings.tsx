import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { notify } from '../../lib/notify';

// Studio settings shown to families: how to pay (on shop orders and invoices), plus links to share.
export default function Settings() {
  const [pay, setPay] = useState(''); const [msg, setMsg] = useState('');
  useEffect(() => { supabase.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle().then(r => setPay(r.data?.value ?? '')); }, []);
  async function save() {
    const { error } = await supabase.from('app_settings').upsert({ key: 'payment_instructions', value: pay });
    setMsg(error ? error.message : 'Saved.');
  }
  return <div className="card">
    <b>How families pay</b>
    <div className="field"><label htmlFor="pay">Payment instructions (GCash and bank details)</label>
      <textarea id="pay" rows={4} value={pay} onChange={e => setPay(e.target.value)} placeholder={'GCash: 0917 000 0000 (SHERO)\nBPI: 0000-0000-00 (SHERO Studio)'} /></div>
    <div className="btns"><button className="btn sm" onClick={save}>Save</button>{msg && <span className="small" role="status">{msg}</span>}</div>
    <div className="btns"><button className="btn ghost sm" onClick={async () => {
      setMsg('Sending a test email to you…');
      const r = await notify({ kind: 'test' });
      setMsg(r.ok ? 'Test email sent. Check your inbox.' : r.reason === 'no-email-sender' ? 'The email sender is not set up yet.' : 'Email failed: ' + r.reason);
    }}>Send me a test email</button></div>
    <div className="small">Shown on shop orders. Links to share: registration form <b>{location.origin}/register</b> · shop <b>{location.origin}/shop</b></div>
  </div>;
}
