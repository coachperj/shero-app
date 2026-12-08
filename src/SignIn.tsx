import InstallBanner from './components/Install';
import { useState, type FormEvent } from 'react';
import { supabase } from './lib/supabase';

const GOOGLE = import.meta.env.VITE_GOOGLE_SIGNIN === 'on';

export default function SignIn() {
  const [email, setEmail] = useState(() => new URLSearchParams(location.search).get('email') ?? '');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'in' | 'up'>(() => new URLSearchParams(location.search).get('new') ? 'up' : 'in');

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    if (mode === 'up') {
      if (password.length < 8) { setBusy(false); return setMsg('Use at least 8 characters for your password.'); }
      const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { emailRedirectTo: location.origin } });
      setBusy(false);
      if (error) return setMsg(/registered|exists/i.test(error.message) ? 'That email already has an account. Sign in instead, or tap Forgot password.' : friendly(error.message));
      if (!data.session) setMsg('Almost done: open the email we just sent to confirm your account, then you are in.');
      return;
    }
    if (!password) { setBusy(false); return setMsg('Type your password. First time in the app? Tap "Email me a link to set my password".'); }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (error) setMsg('That email and password don\'t match. If you have never set a password, use "Email me a link to set my password".');
  }
  async function google() {
    await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } });
  }
  // Supabase's free email service sends only a few emails an hour.
  const friendly = (m: string) => /rate limit|only request this after/i.test(m)
    ? 'Too many emails were sent in the last hour. Use the newest link already in your inbox, or try again in an hour.' : m;
  async function link() {
    if (!email) return setMsg('Enter your email first.');
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: location.origin, shouldCreateUser: true } });
    setBusy(false);
    setMsg(error ? friendly(error.message) : 'Check your email and tap the link. You will set your password next. Use the newest email; each link works once.');
  }
  async function reset() {
    if (!email) return setMsg('Enter your email first, then tap Forgot password.');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: location.origin });
    setMsg(error ? friendly(error.message) : 'If that email has an account, a reset link is on its way.');
  }

  return (
    <div className="signin">
      <div className="brand" role="img" aria-label="SHERO" />
      <form className="panel" onSubmit={submit}>
        <h1>{mode === 'up' ? 'Create your account' : 'Sign in'}</h1>
        <p className="lead">{mode === 'up' ? 'Shop SHERO merch, read the Feed, and register for taekwondo classes.' : 'Use the email you gave SHERO.'}</p>
        {mode === 'in' && <div className="notice"><b>Already a SHERO member? First time in the app?</b><p>Type the email you gave SHERO and tap <b>Email me a link to set my password</b>. Your students, classes and payments are already here.</p></div>}
        {GOOGLE && <><button type="button" className="gbtn" onClick={google}>Continue with Google</button>
        <div className="or">or use email</div></>}
        <div className="field"><label htmlFor="em">Email address</label>
          <input id="em" type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></div>
        <div className="field"><label htmlFor="pw">Password</label>
          <input id="pw" type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} required={mode === 'up'} /></div>
        {mode === 'up' ? <>
          <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
          <button type="button" className="linkbtn" onClick={() => { setMode('in'); setMsg(''); }}>I already have an account</button>
        </> : <>
          <button className="btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <button type="button" className="btn ghost" onClick={link} disabled={busy}>Email me a link to set my password</button>
          <button type="button" className="linkbtn" onClick={reset}>Forgot password?</button>
        </>}
        {msg && <p className="small" role="status" style={{ margin: 0 }}>{msg}</p>}
      </form>
      {mode === 'in' && <p className="small" style={{ textAlign: 'center' }}>New to SHERO? <button type="button" className="linkbtn" onClick={() => { setMode('up'); setMsg(''); }}>Create an account</button> · <a href="/shop">Visit the shop</a></p>}
      <p className="small" style={{ textAlign: 'center' }}><a className="btn ghost sm" href="/trial">Book a trial class</a> <a className="btn ghost sm" href="/rent">Rent the studio</a> <a className="btn ghost sm" href="/contact">Contact us</a></p>
      <InstallBanner dismissible={false} />
      <p className="foot">SHERO Taekwondo</p>
    </div>
  );
}
