import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLoad } from '../lib/useQuery';

type Note = { id: string; note: string; author_email: string; author_name: string | null; created_at: string };

// Notes for one session: a class on a date, or one private class. Coaches and admin can add; admin can remove.
export default function SessionNotes({ date, slotId, privateId, name }: { date: string; slotId?: string; privateId?: string; name?: string }) {
  const { session, roles } = useAuth();
  const admin = roles.includes('admin');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const key = `snotes:${privateId ?? slotId}:${date}`;
  const { data, refresh } = useLoad(key, async () => {
    let q = supabase.from('session_notes').select('id,note,author_email,author_name,created_at').order('created_at');
    q = privateId ? q.eq('private_id', privateId) : q.eq('slot_id', slotId!).eq('date', date);
    const { data, error } = await q; if (error) throw error;
    return (data ?? []) as Note[];
  });
  async function add() {
    if (!text.trim()) return;
    setBusy(true); setMsg('');
    const { error } = await supabase.from('session_notes').insert({ date, slot_id: slotId ?? null, private_id: privateId ?? null, note: text.trim(),
      author_email: session?.user.email?.toLowerCase(), author_name: name ?? null });
    setBusy(false);
    if (error) return setMsg(error.message);
    setText(''); refresh();
  }
  async function remove(n: Note) {
    if (!confirm('Remove this note?')) return;
    const { error } = await supabase.from('session_notes').delete().eq('id', n.id);
    if (error) return setMsg(error.message); refresh();
  }
  const when = (t: string) => new Date(t).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <div className="snotes">
    <div className="snotes-h">Session notes</div>
    {(data ?? []).map(n => <div className="snote" key={n.id}>
      <p>{n.note}</p>
      <div className="small">{n.author_name || n.author_email.split('@')[0]} · {when(n.created_at)}
        {admin && <button className="linkbtn" onClick={() => remove(n)}>Remove</button>}</div>
    </div>)}
    {data && !data.length && <div className="small">No notes yet.</div>}
    <div className="snote-add">
      <textarea rows={2} placeholder="Add a note for this session" value={text} onChange={e => setText(e.target.value)} aria-label="New session note" />
      <button className="btn sm" onClick={add} disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Add note'}</button>
    </div>
    {msg && <div className="small" role="alert" style={{ color: 'var(--bad)' }}>{msg}</div>}
  </div>;
}
