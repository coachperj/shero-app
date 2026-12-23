import { useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { changeSend, checkWhen, toIso, toLocal, whenText, type Sched } from '../lib/scheduledSends';
import Loading from './Loading';
import Dialog from './Dialog';
import { Status } from './Records';

// "Schedule for later" next to a Send or Post button: pick a date and time, then confirm.
export function ScheduleLater({ disabled, what, onPick }: { disabled?: boolean; what: string; onPick: (iso: string) => Promise<void> }) {
  const [open, setOpen] = useState(false); const [at, setAt] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  if (!open) return <button type="button" className="btn ghost" disabled={disabled} onClick={() => { setAt(''); setMsg(''); setOpen(true); }}>Schedule for later</button>;
  // On top of the page, because the button can itself be inside a dialog.
  return createPortal(<Dialog title="Schedule for later" onClose={() => !busy && setOpen(false)}
    footer={<><button className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>Back</button><button className="btn" disabled={busy || !at} onClick={async () => {
      const bad = checkWhen(at); if (bad) return setMsg(bad);
      setBusy(true); setMsg('');
      try { await onPick(toIso(at)); setOpen(false); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
      setBusy(false); }}>{busy ? 'Saving…' : 'Schedule it'}</button></>}>
    <div className="form"><div className="small full">{what}</div>
      <WhenInput at={at} set={x => { setAt(x); setMsg(''); }} />
      {msg && <div className="notice change full" role="alert"><p>{msg}</p></div>}</div>
  </Dialog>, document.body);
}
function WhenInput({ at, set }: { at: string; set: (v: string) => void }) {
  return <div className="field full"><label htmlFor="sch-at">Date and time (Manila)</label><input id="sch-at" type="datetime-local" min={toLocal(Date.now())} value={at} onChange={e => set(e.target.value)} /></div>;
}

const KIND = { email: 'Email', post: 'Feed post', shop: 'Shop pop-up' };
const about = (s: Sched) => !s.payload ? KIND[s.kind] : s.kind === 'email' ? `Email to ${s.payload.email?.to?.length ?? 0}${s.payload.post ? ' + Feed post' : ''}` : s.kind === 'post' && s.payload.email ? 'Feed post + email' : KIND[s.kind];

// Everything waiting to go out, then what already went out. `kind` narrows it (the shop page shows only its own).
export default function ScheduledList({ kind, onChange }: { kind?: Sched['kind']; onChange?: () => void }) {
  const { data, error, refresh } = useLoad('scheduled:' + (kind ?? 'all'), async () => {
    // The finished email can be big, so it is only loaded for the ones still waiting.
    const base = (cols: string) => { const q = supabase.from('scheduled_sends').select(cols); return kind ? q.eq('kind', kind) : q; };
    const [a, b] = await Promise.all([base('*').in('status', ['Scheduled', 'Sending']).order('send_at').limit(200), base('id,kind,title,send_at,status,result').in('status', ['Sent', 'Failed', 'Cancelled']).order('send_at', { ascending: false }).limit(50)]);
    if (a.error || b.error) throw new Error((a.error ?? b.error)!.message);
    return { next: a.data as unknown as Sched[], past: b.data as unknown as Sched[] };
  });
  const [move, setMove] = useState<Sched | null>(null); const [at, setAt] = useState(''); const [msg, setMsg] = useState('');
  const [view, setView] = useState<Sched | null>(null);
  if (!data) return kind ? null : <Loading error={error} />;
  if (kind && !data.next.length) return null;
  const after = () => { refresh(); onChange?.(); };
  const cancel = async (s: Sched) => {
    if (!confirm(`Cancel "${s.title}"? It won't be sent.${s.kind === 'post' ? ' The post stays hidden in Manage posts.' : ''}`)) return;
    try { await changeSend(s.id, { status: 'Cancelled' }); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
    after();
  };
  const row = (s: Sched) => <div className="item schitem" key={s.id}>
    <div className="grow"><div className="title wrap">{s.title}</div>
      <div className="sub">{whenText(s.send_at)} · {about(s)}</div>{s.result && <div className="sub wrap">{s.result}</div>}</div>
    {s.status === 'Scheduled' ? <span className="schbtns">
      {s.payload.email?.html && <button className="btn ghost sm" onClick={() => setView(s)}>View</button>}
      <button className="btn ghost sm" onClick={() => { setMove(s); setAt(toLocal(s.send_at)); setMsg(''); }}>Change time</button>
      <button className="btn ghost sm" onClick={() => cancel(s)}>Cancel</button></span> : <Status s={s.status} />}
  </div>;
  return <>
    <div className="card flush"><div className="schh"><b>{kind ? 'Scheduled' : 'Waiting to go out'}</b></div>
      {data.next.length ? <div className="list">{data.next.map(row)}</div> : <div className="empty">Nothing scheduled. Use "Schedule for later" when you write a post, email or announcement.</div>}</div>
    {!kind && data.past.length > 0 && <div className="card flush"><div className="schh"><b>Done</b></div><div className="list">{data.past.map(row)}</div></div>}
    {move && <Dialog title="Change the time" onClose={() => setMove(null)} footer={<><button className="btn ghost" onClick={() => setMove(null)}>Back</button><button className="btn" onClick={async () => {
      const bad = checkWhen(at); if (bad) return setMsg(bad);
      try { await changeSend(move.id, { send_at: toIso(at) }); setMove(null); after(); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } }}>Save</button></>}>
      <div className="form"><div className="small full">{move.title}</div><WhenInput at={at} set={setAt} />{msg && <div className="notice change full" role="alert"><p>{msg}</p></div>}</div></Dialog>}
    {view && <Dialog title={view.title} onClose={() => setView(null)} footer={<button className="btn" onClick={() => setView(null)}>Done</button>}>
      <iframe className="emailframe" title="Email preview" srcDoc={view.payload.email.html} sandbox="" />
      {view.payload.email.to?.length > 0 && <details><summary className="small">Recipients ({view.payload.email.to.length})</summary><div className="small muted" style={{ wordBreak: 'break-word' }}>{view.payload.email.to.join(', ')}</div></details>}</Dialog>}
  </>;
}
