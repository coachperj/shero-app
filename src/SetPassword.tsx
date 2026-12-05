import { useState, type FormEvent } from 'react';
import { supabase } from './lib/supabase';

// Shown after signing in from an emailed link, so next time they can sign in without waiting for an email.
export default function SetPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return setMsg('Use at least 8 characters.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg(error.message);
    onDone();
  }
  return <div className="signin">
    <div className="brand" role="img" aria-label="SHERO" />
    <p className="sub">You're signed in</p>
    <form className="panel" onSubmit={save}>
      <h1>Welcome! Set your password</h1>
      <p className="small" style={{ margin: 0 }}>Next time you can sign in right away, without waiting for an email.</p>
      <div className="field"><label htmlFor="np">New password</label>
        <input id="np" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></div>
      <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      <button type="button" className="linkbtn" onClick={onDone}>Skip for now</button>
      {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
    </form>
  </div>;
}
