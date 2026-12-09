import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import Dialog from './Dialog';
import Loading from './Loading';

type Note = { id: string; date: string; note: string; author: string | null; created_at: string | null };

// Coach and admin notes on one student, newest first, with a box to add one.
export function StudentNotes({ studentId }: { studentId: string }) {
  const { data, error, refresh } = useLoad('notes:' + studentId, async () => {
    const { data, error } = await supabase.from('student_notes').select('id,date,note,author,created_at').eq('target_type', 'student').eq('target_id', studentId)
      .order('date', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error; return (data ?? []) as Note[];
  });
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false);
  async function add() {
    if (!text.trim()) return; setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from('student_notes').insert({ target_type: 'student', target_id: studentId, note: text.trim(), author: u.user?.email ?? null });
    setBusy(false); if (error) return alert(error.message);
    setText(''); refresh();
  }
  return <>
    <div className="field"><label htmlFor={'n-' + studentId}>Add a note</label>
      <textarea id={'n-' + studentId} rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Progress, things to work on, injuries, behaviour…" maxLength={2000} /></div>
    <button className="btn sm" style={{ justifySelf: 'start', alignSelf: 'flex-start' }} disabled={busy || !text.trim()} onClick={add}>{busy ? 'Saving…' : 'Save note'}</button>
    {!data ? <Loading error={error} /> : data.length === 0 ? <div className="empty small">No notes yet.</div> :
      <div className="list">{data.map(n => <div className="item" key={n.id}><div className="grow">
        <div className="title wrap" style={{ whiteSpace: 'pre-wrap', fontWeight: 400 }}>{n.note}</div>
        <div className="sub">{new Date(n.date + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}{n.author ? ' · ' + n.author : ''}</div></div></div>)}</div>}
  </>;
}

export default function NotesDialog({ studentId, name, onClose }: { studentId: string; name: string; onClose: () => void }) {
  return <Dialog title={'Notes · ' + name} onClose={onClose}><StudentNotes studentId={studentId} /></Dialog>;
}
