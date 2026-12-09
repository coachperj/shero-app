import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday, time12 } from '../lib/format';
import type { SlotL } from '../lib/lookups';
import Loading from './Loading';
import NotesDialog from './StudentNotes';

type Row = { student_id: string; name: string; belt: string | null; status: string | null; recent: boolean };
type Hit = { student_id: string; name: string; belt: string | null; member_status: string | null };
const MARKS = ['Present', 'Late', 'Absent', 'Excused'];

// Class attendance for admins and coaches: every class that day is its own section.
// Tap Search in a class to find any student by name and mark them present.
// Students who came to that class in the last 6 weeks are already listed for one-tap marking.
export default function Attendance() {
  const [date, setDate] = useState(manilaToday());
  const wd = new Date(date + 'T00:00:00Z').getUTCDay();
  const slots = useLoad('att-slots', async () => ((await supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,head_coach_id,assistant_coach_ids,active').eq('active', true).order('start_time')).data ?? []) as SlotL[]);
  if (!slots.data) return <Loading error={slots.error} />;
  const today = slots.data.filter(s => s.day_of_week === wd);
  return <>
    <div className="toolbar"><input type="date" className="search" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" /></div>
    {today.length === 0 ? <div className="card"><div className="empty">No classes on this day.</div></div> :
      today.map(s => <ClassSection key={s.id + date} slot={s} date={date} />)}
  </>;
}

function ClassSection({ slot, date }: { slot: SlotL; date: string }) {
  const [notes, setNotes] = useState<{ id: string; name: string } | null>(null);
  const list = useLoad(`att:${date}:${slot.id}`, async () => {
    const { data, error } = await supabase.rpc('att_list', { p_slot: slot.id, p_date: date });
    if (error) throw new Error(error.message);
    return (data ?? []) as Row[];
  });
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[]>([]);
  useEffect(() => {
    const t = q.trim(); if (t.length < 2) { setHits([]); return; }
    const h = setTimeout(async () => { const { data } = await supabase.rpc('att_search', { p_q: t }); setHits(data ?? []); }, 250);
    return () => clearTimeout(h);
  }, [q]);
  async function mark(student: string, status: string | null) {
    const { error } = await supabase.rpc('att_mark', { p_student: student, p_slot: slot.id, p_date: date, p_status: status });
    if (error) return alert(error.message);
    list.refresh();
  }
  const rows = list.data ?? [];
  const present = rows.filter(r => r.status === 'Present' || r.status === 'Late').length;
  return <section className="card flush attclass">
    <div className="attclass-h">
      <div className="grow"><b>{slot.class_name}</b><div className="muted small">{time12(slot.start_time)} to {time12(slot.end_time)} · {present} present</div></div>
      <button className={'btn sm' + (open ? ' ghost' : '')} onClick={() => { setOpen(o => !o); setQ(''); }}>{open ? 'Done' : 'Search'}</button>
    </div>
    {open && <div className="attclass-s">
      <input className="search att-q" type="search" placeholder="Type a student's name…" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" autoFocus aria-label={`Search a student for ${slot.class_name}`} />
      {hits.length > 0 && <div className="list">{hits.map(h => {
        const on = rows.find(r => r.student_id === h.student_id)?.status;
        return <div className="item" key={h.student_id}>
          <div className="grow"><div className="title">{h.name}</div><div className="muted small">{[h.belt, h.member_status && h.member_status !== 'Member' ? h.member_status : ''].filter(Boolean).join(' · ')}</div></div>
          {on ? <span className="muted small">{on}</span> : <button className="btn sm" onClick={() => { mark(h.student_id, 'Present'); setQ(''); }}>Present</button>}
        </div>;
      })}</div>}
      {q.trim().length >= 2 && hits.length === 0 && <div className="muted small">No student found.</div>}
    </div>}
    {!list.data ? <Loading error={list.error} /> : rows.length === 0 ? <div className="empty small">No one marked yet. Tap Search to add students.</div> :
      <div className="list">{rows.map(r => <div className="item" key={r.student_id} style={{ flexWrap: 'wrap' }}>
        <div className="grow"><button className="linkbtn title" style={{ textAlign: 'left' }} onClick={() => setNotes({ id: r.student_id, name: r.name })}>{r.name}</button>{r.belt && <div className="muted small">{r.belt}</div>}</div>
        <div className="chips">{MARKS.map(s => <button key={s} className="chip" aria-pressed={r.status === s} onClick={() => mark(r.student_id, r.status === s ? null : s)}>{s}</button>)}</div>
      </div>)}</div>}
    {notes && <NotesDialog studentId={notes.id} name={notes.name} onClose={() => setNotes(null)} />}
  </section>;
}
