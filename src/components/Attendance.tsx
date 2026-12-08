import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday } from '../lib/format';
import { slotLabel, type SlotL } from '../lib/lookups';
import Loading from './Loading';

type Row = { student_id: string; name: string; belt: string | null; status: string | null; recent: boolean };
const MARKS = ['Present', 'Late', 'Absent', 'Excused'];

// Class attendance for admins and coaches: pick the class, search any student by name and tap Present.
// Students who came to this class in the last 6 weeks are listed for one-tap marking.
export default function Attendance() {
  const [date, setDate] = useState(manilaToday());
  const wd = new Date(date + 'T00:00:00Z').getUTCDay();
  const slots = useLoad('att-slots', async () => ((await supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,head_coach_id,assistant_coach_ids,active').eq('active', true).order('start_time')).data ?? []) as SlotL[]);
  const today = (slots.data ?? []).filter(s => s.day_of_week === wd);
  const [slot, setSlot] = useState('');
  const sid = today.some(s => s.id === slot) ? slot : today[0]?.id ?? '';
  const list = useLoad(`att:${date}:${sid}`, async () => {
    if (!sid) return [] as Row[];
    const { data, error } = await supabase.rpc('att_list', { p_slot: sid, p_date: date });
    if (error) throw new Error(error.message);
    return (data ?? []) as Row[];
  });
  const [q, setQ] = useState(''); const [hits, setHits] = useState<{ student_id: string; name: string; belt: string | null; member_status: string | null }[]>([]);
  useEffect(() => {
    const t = q.trim(); if (t.length < 2) { setHits([]); return; }
    const h = setTimeout(async () => { const { data } = await supabase.rpc('att_search', { p_q: t }); setHits(data ?? []); }, 250);
    return () => clearTimeout(h);
  }, [q]);
  async function mark(student: string, status: string | null) {
    const { error } = await supabase.rpc('att_mark', { p_student: student, p_slot: sid, p_date: date, p_status: status });
    if (error) return alert(error.message);
    list.refresh();
  }
  if (!slots.data) return <Loading error={slots.error} />;
  const rows = list.data ?? [];
  const present = rows.filter(r => r.status === 'Present' || r.status === 'Late').length;
  return <>
    <div className="toolbar">
      <input type="date" className="search" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" />
      <select className="search" value={sid} onChange={e => setSlot(e.target.value)} aria-label="Class">
        {today.length ? today.map(s => <option key={s.id} value={s.id}>{slotLabel(s)}</option>) : <option>No classes this day</option>}</select>
    </div>
    {sid && <div className="card">
      <label htmlFor="att-q"><b>Add a student</b> <span className="muted small">type at least 2 letters of their name</span></label>
      <input id="att-q" className="search" style={{ width: '100%' }} type="search" placeholder="Search name…" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" />
      {hits.length > 0 && <div className="list">{hits.map(h => {
        const on = rows.find(r => r.student_id === h.student_id)?.status;
        return <div className="item" key={h.student_id}>
          <div className="grow"><div className="title">{h.name}</div><div className="muted small">{[h.belt, h.member_status && h.member_status !== 'Member' ? h.member_status : ''].filter(Boolean).join(' · ')}</div></div>
          {on ? <span className="muted small">{on}</span> : <button className="btn sm" onClick={() => { mark(h.student_id, 'Present'); setQ(''); }}>Present</button>}
        </div>;
      })}</div>}
    </div>}
    {sid && <div className="card flush">{!list.data ? <Loading error={list.error} /> :
      <>
        <div className="item"><div className="grow title">{present} present</div><span className="muted small">{rows.filter(r => r.recent).length ? 'Regulars from the last 6 weeks are listed below' : ''}</span></div>
        {rows.length === 0 ? <div className="empty">No one marked yet. Search a name above to mark them present.</div> :
        <div className="list">{rows.map(r => <div className="item" key={r.student_id} style={{ flexWrap: 'wrap' }}>
          <div className="grow"><div className="title">{r.name}</div>{r.belt && <div className="muted small">{r.belt}</div>}</div>
          <div className="chips">{MARKS.map(s => <button key={s} className="chip" aria-pressed={r.status === s} onClick={() => mark(r.student_id, r.status === s ? null : s)}>{s}</button>)}</div>
        </div>)}</div>}
      </>}</div>}
  </>;
}
