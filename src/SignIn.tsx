import { useState, type FormEvent } from 'react';
import { supabase } from './lib/supabase';

export default function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (error) setMsg('That email and password don\'t match. Check them, or reset your password.');
  }
  async function google() {
    await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
  }
  async function link() {
    if (!email) return setMsg('Enter your email first.');
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: location.origin, shouldCreateUser: true } });
    setBusy(false);
    setMsg(error ? error.message : 'Check your email for a sign-in link. It works once.');
  }
  async function reset() {
    if (!email) return setMsg('Enter your email first, then tap Forgot password.');
    await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: location.origin });
    setMsg('If that email has an account, a reset link is on its way.');
  }

  return (
    <div className="signin">
      <img src="/logo-white.png" alt="SHERO" />
      <p className="sub">Taekwondo studio portal</p>
      <form className="panel" onSubmit={submit}>
        <h1>Sign in</h1>
        <button type="button" className="gbtn" onClick={google}>Continue with Google</button>
        <div className="or">or use email</div>
        <div className="field"><label htmlFor="em">Email address</label>
          <input id="em" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>
        <div className="field"><label htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></div>
        <button className="btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="btn ghost" onClick={link} disabled={busy}>Email me a sign-in link</button>
        <button type="button" className="linkbtn" onClick={reset}>Forgot password?</button>
        {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
      </form>
    </div>
  );
}
