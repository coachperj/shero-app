import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday, time12 } from '../lib/format';
import type { SlotL } from '../lib/lookups';
import Loading from './Loading';
import NotesDialog from './StudentNotes';

type Mark = { student_id: string; name: string; belt: string | null; status: string | null; recent: boolean };
type Stu = { student_id: string; name: string; belt: string | null; member_status: string | null; active: boolean };
const attended = (s: string | null | undefined) => s === 'Present' || s === 'Late';

// Class attendance for admins and coaches. No class rosters: pick a class on the left,
// then tick every student who came on the right. Untick to undo a wrong tap.
export default function Attendance() {
  const [date, setDate] = useState(manilaToday());
  const wd = new Date(date + 'T00:00:00Z').getUTCDay();
  const slots = useLoad('att-slots', async () => ((await supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,head_coach_id,assistant_coach_ids,active').eq('active', true).order('start_time')).data ?? []) as SlotL[]);
  const roster = useLoad('att-roster', async () => {
    const { data, error } = await supabase.rpc('att_roster');
    if (error) throw new Error(error.message); return (data ?? []) as Stu[];
  });
  // Classes cancelled or removed for this date (Schedule changes) are not shown.
  const off = useLoad(`att-off:${date}`, async () => ((await supabase.from('schedule_overrides').select('slot_id,status').eq('date', date)).data ?? [])
    .filter(o => /cancel|delete/i.test(String(o.status ?? ''))).map(o => o.slot_id as string));
  const day = useMemo(() => (slots.data ?? []).filter(s => s.day_of_week === wd && !(off.data ?? []).includes(s.id)), [slots.data, wd, off.data]);
  const [cur, setCur] = useState('');
  useEffect(() => { if (!day.some(s => s.id === cur)) setCur(day[0]?.id ?? ''); }, [day, cur]);
  // Every class's marks for the day, so the left list shows how many came.
  const marks = useLoad(`att-day:${date}:${day.map(s => s.id).join(',')}`, async () => {
    const out: Record<string, Mark[]> = {};
    await Promise.all(day.map(async s => {
      const { data, error } = await supabase.rpc('att_list', { p_slot: s.id, p_date: date });
      if (error) throw new Error(error.message); out[s.id] = (data ?? []) as Mark[];
    }));
    return out;
  });
  if (!slots.data || !roster.data) return <Loading error={slots.error || roster.error} />;
  const slot = day.find(s => s.id === cur);
  return <>
    <div className="toolbar"><input type="date" className="search" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" /></div>
    {day.length === 0 ? <div className="card"><div className="empty">{off.data?.length ? 'All classes on this day are cancelled.' : 'No classes on this day.'}</div></div> :
      <div className="att2">
        <div className="att2-classes" role="tablist" aria-label="Classes">
          {day.map(s => { const n = (marks.data?.[s.id] ?? []).filter(m => attended(m.status)).length;
            return <button key={s.id} role="tab" aria-selected={s.id === cur} className={'att2-class' + (s.id === cur ? ' on' : '')} onClick={() => setCur(s.id)}>
              <b>{s.class_name}</b><span className="small">{time12(s.start_time)}–{time12(s.end_time)}</span><span className="att2-n">{marks.data ? n : '·'}</span></button>; })}
        </div>
        {slot && <ClassPanel key={slot.id + date} slot={slot} date={date} roster={roster.data} marks={marks.data?.[slot.id]} onChange={marks.refresh} />}
      </div>}
  </>;
}

function ClassPanel({ slot, date, roster, marks, onChange }: { slot: SlotL; date: string; roster: Stu[]; marks?: Mark[]; onChange: () => void }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState(false);
  const [local, setLocal] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => setLocal({}), [marks]);
  const status = (id: string) => id in local ? local[id] : marks?.find(m => m.student_id === id)?.status ?? null;
  const recent = new Set((marks ?? []).filter(m => m.recent).map(m => m.student_id));
  async function set(id: string, s: string | null) {
    setLocal(l => ({ ...l, [id]: s })); setBusy(b => ({ ...b, [id]: true }));
    const { error } = await supabase.rpc('att_mark', { p_student: id, p_slot: slot.id, p_date: date, p_status: s });
    setBusy(b => ({ ...b, [id]: false }));
    if (error) { setLocal(l => { const n = { ...l }; delete n[id]; return n; }); return alert(error.message); }
    onChange();
  }
  const t = q.trim().toLowerCase();
  const list = roster.filter(s => (!t || s.name.toLowerCase().includes(t)) && (!only || attended(status(s.student_id))) && (s.active || attended(status(s.student_id)) || t))
    .sort((a, b) => Number(attended(status(b.student_id))) - Number(attended(status(a.student_id))) || Number(recent.has(b.student_id)) - Number(recent.has(a.student_id)) || a.name.localeCompare(b.name));
  const count = roster.filter(s => attended(status(s.student_id))).length;
  return <section className="card flush att2-panel">
    <div className="attclass-h"><div className="grow"><b>{slot.class_name}</b><div className="muted small">{time12(slot.start_time)} to {time12(slot.end_time)} · <b>{count}</b> attended</div></div>
      <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} /> Ticked only</label></div>
    <div className="attclass-s"><input className="search" type="search" placeholder="Search a student's name…" value={q} onChange={e => setQ(e.target.value)} autoComplete="off" aria-label={`Search students for ${slot.class_name}`} />
      <div className="small muted">Tick everyone who came. Tap again to untick if you made a mistake. Students who came to this class lately are listed first.</div></div>
    {!marks ? <Loading /> : list.length === 0 ? <div className="empty small">{only ? 'No one ticked yet.' : 'No student found.'}</div> :
      <div className="list att2-list">{list.slice(0, t || only ? 400 : 150).map(s => { const st = status(s.student_id); const on = attended(st);
        return <div className={'item att2-row' + (on ? ' on' : '')} key={s.student_id}>
          <label className="grow row" style={{ gap: 12, cursor: 'pointer', minWidth: 0 }}>
            <input type="checkbox" className="att2-check" checked={on} disabled={busy[s.student_id]} onChange={e => set(s.student_id, e.target.checked ? 'Present' : null)} />
            <span style={{ minWidth: 0 }}><span className="title" style={{ display: 'block' }}>{s.name}</span>
              <span className="muted small">{[s.belt, recent.has(s.student_id) && !on ? 'usually here' : '', !s.active ? 'inactive' : ''].filter(Boolean).join(' · ')}</span></span></label>
          {on && <button type="button" className="chip" aria-pressed={st === 'Late'} title="Mark as late" onClick={() => set(s.student_id, st === 'Late' ? 'Present' : 'Late')}>Late</button>}
          <button type="button" className="btn ghost sm" onClick={() => setNotes({ id: s.student_id, name: s.name })}>Notes</button>
        </div>; })}</div>}
    {notes && <NotesDialog studentId={notes.id} name={notes.name} onClose={() => setNotes(null)} />}
  </section>;
}
