import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import Loading from '../components/Loading';
import SignIn from '../SignIn';

// /oauth/authorize: Claude sends Perj here to connect it to SHERO (read-only). Opened on its own, it shows the connection and a Disconnect button.
// The server (edge function "connector") decides who may allow it; this page only asks.
const CONNECT_KEY = 'shero-connect'; // lets App.tsx come back here after a sign-in that returns to the home page
const FIELDS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'resource'];

async function ask(token: string, body: Record<string, string>) {
  const res = await fetch('/oauth/consent', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description ?? 'Something went wrong. Please try again.');
  return data as { connected?: boolean; redirect?: string };
}

export default function ConnectClaude() {
  const { session, loading } = useAuth();
  const [query] = useState(() => new URLSearchParams(location.search));
  const asking = query.has('client_id');
  const [connected, setConnected] = useState<boolean>();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [closed, setClosed] = useState(false);
  const token = session?.access_token;
  const email = session?.user.email;
  useEffect(() => {
    if (loading) return;
    if (!email) { if (asking) sessionStorage.setItem(CONNECT_KEY, JSON.stringify({ at: Date.now(), search: location.search })); return; }
    sessionStorage.removeItem(CONNECT_KEY);
    setErr(''); setConnected(undefined);
    ask(token!, { action: 'status' }).then(r => setConnected(!!r.connected), e => setErr(e.message));
  }, [loading, email]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loading) return <div className="view"><Loading /></div>;
  if (!session) return <SignIn />;

  async function run(body: Record<string, string>) {
    setBusy(true); setErr('');
    try {
      const r = await ask(token!, body);
      if (r.redirect) return location.assign(r.redirect); // back to Claude
      setConnected(!!r.connected);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  const allow = () => run({ action: 'allow', ...Object.fromEntries(FIELDS.flatMap(k => query.get(k) ? [[k, query.get(k)!]] : [])) });
  const host = (() => { try { return new URL(query.get('redirect_uri') ?? '').hostname; } catch { return 'an unknown address'; } })();
  return (
    <div className="signin">
      <div className="brand" role="img" aria-label="SHERO" />
      <div className="panel">
        <h1>{asking ? 'Connect Claude to SHERO?' : 'Claude connection'}</h1>
        <p className="lead">Signed in as {email}</p>
        {closed ? <p style={{ margin: 0 }}>Nothing was connected. You can close this page.</p>
          : connected === undefined ? (err ? <p role="alert" style={{ margin: 0 }}>{err}</p> : <Loading />)
          : asking ? <>
            <p style={{ margin: 0 }}>Claude will be able to <b>see</b>:</p>
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>the class schedule and studio rentals</li>
              <li>new bookings, registrations and payments</li>
              <li>what is waiting for approval</li>
              <li>shop orders, sales, overdue invoices and students low on sessions</li>
            </ul>
            <p style={{ margin: 0 }}>It can't add, change or delete anything.</p>
            <p className="small" style={{ margin: 0 }}>You will be sent back to <b>{host}</b>. Only tap Allow if you just started this yourself in your own Claude account.</p>
            <button className="btn" disabled={busy} onClick={allow}>{busy ? 'Connecting…' : 'Allow'}</button>
            <button className="btn ghost" disabled={busy} onClick={() => setClosed(true)}>Cancel</button>
          </> : connected ? <>
            <p style={{ margin: 0 }}>Claude is connected and can read SHERO's schedule, bookings, payments and shop summary.</p>
            <button className="btn" disabled={busy} onClick={() => run({ action: 'disconnect' })}>{busy ? 'Disconnecting…' : 'Disconnect Claude'}</button>
          </> : <p style={{ margin: 0 }}>Claude is not connected.</p>}
        {err && connected !== undefined && <p role="alert" style={{ margin: 0 }}>{err}</p>}
        {connected === undefined && err && <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Sign in with another account</button>}
        <a className="linkbtn" href="/" style={{ textAlign: 'center' }}>Open the SHERO app</a>
      </div>
    </div>
  );
}
