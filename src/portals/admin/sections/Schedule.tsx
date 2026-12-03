import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { manilaToday, peso, time12 } from '../../../lib/format';
import { addDays, loadSchedule, weekday, type ClassItem } from '../../../lib/schedule';
import { useLookups, DAY, slotLabel, type Lookups } from '../../../lib/lookups';
import Records, { EditRecord, FieldInput, coachName, coachNames, Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab } from '../../../components/SubTabs';
import Dialog from '../../../components/Dialog';
import Loading from '../../../components/Loading';
import Icon from '../../../components/Icon';
import { F } from '../fields';
import { titleCase } from '../ClassList';

const TABS = ['Calendar', 'Classes', 'Special classes', 'Privates & extra training', 'Studio rentals', 'Events', 'Lessons', 'Training'];

export default function Schedule() {
  const [t, setT] = useSubTab(TABS);
  return <>
    <div><div className="eyebrow">Schedule</div><h2 className="h">{t === 'Calendar' ? 'Master calendar' : t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} />
    {t === 'Calendar' && <MasterCalendar />}
    {t === 'Special classes' && <Records table="class_slots" title="Special classes" fields={F.class_slots} addLabel="Special class" cacheKey="rec:special"
      filter={q => q.eq('is_special', true)} empty="No special classes yet."
      defaults={{ active: true, is_special: true, family_enrollment: false, location_type: 'Outside', assistant_coach_ids: [], head_rate_php: 1800, assistant_rate_php: 1200 }}
      order={[{ col: 'day_of_week' }, { col: 'start_time' }]}
      search={(r, L) => r.class_name + coachName(L, r.head_coach_id)}
      columns={[
        { label: 'Day', render: r => DAY[r.day_of_week], className: 'nowrap' },
        { label: 'Time', render: r => `${time12(r.start_time)}–${time12(r.end_time)}`, className: 'nowrap' },
        { label: 'Class', render: r => <>{titleCase(r.class_name)}{r.external_venue ? <div className="muted">{r.external_venue}</div> : null}</> },
        { label: 'Head', render: (r, L) => coachName(L, r.head_coach_id) },
        { label: 'Assistants', render: (r, L) => coachNames(L, r.assistant_coach_ids) },
        { label: 'Coach pay', render: r => `Head ${peso(r.head_rate_php ?? 0)} · Asst ${peso(r.assistant_rate_php ?? 0)}` },
        { label: 'Status', render: r => r.active ? <Status s="Active" /> : <Status s="Inactive" /> },
      ]} />}
    {t === 'Classes' && <Records table="class_slots" title="Weekly classes" fields={F.class_slots} addLabel="Recurring class" filter={q => q.eq('is_special', false)}
      defaults={{ active: true, location_type: 'Inside', assistant_coach_ids: [] }} order={[{ col: 'day_of_week' }, { col: 'start_time' }]}
      search={(r, L) => r.class_name + coachName(L, r.head_coach_id)}
      columns={[
        { label: 'Day', render: r => DAY[r.day_of_week], className: 'nowrap' },
        { label: 'Time', render: r => `${time12(r.start_time)}–${time12(r.end_time)}`, className: 'nowrap' },
        { label: 'Class', render: r => titleCase(r.class_name) },
        { label: 'Head', render: (r, L) => coachName(L, r.head_coach_id) },
        { label: 'Assistants', render: (r, L) => coachNames(L, r.assistant_coach_ids) },
        { label: 'Status', render: r => r.active ? <Status s="Active" /> : <Status s="Inactive" /> },
      ]} />}
    {t === 'Privates & extra training' && <Records table="private_classes" title="Private and extra training" fields={F.private_classes} addLabel="Private class"
      defaults={{ session_type: 'Private', status: 'Scheduled', location_type: 'Inside', assistant_coach_ids: [], date: manilaToday() }}
      order={[{ col: 'date', asc: false }, { col: 'start_time' }]}
      search={(r, L) => r.class_name + r.student_name + coachName(L, r.head_coach_id) + r.status}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'Time', render: r => `${time12(r.start_time)}–${time12(r.end_time)}`, className: 'nowrap' },
        { label: 'Title', render: r => r.class_name },
        { label: 'Type', render: r => r.session_type },
        { label: 'Coach', render: (r, L) => coachName(L, r.head_coach_id) },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Studio rentals' && <Records table="studio_rentals" title="Studio rentals" fields={F.studio_rentals} addLabel="Rental"
      defaults={{ status: 'Confirmed', date: manilaToday() }} order={[{ col: 'date', asc: false }]}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'Time', render: r => `${time12(r.start_time)}–${time12(r.end_time)}`, className: 'nowrap' },
        { label: 'Client', render: r => r.client_name },
        { label: 'Activity', render: r => r.activity },
        { label: 'Total', render: r => r.total_php != null ? `₱${Number(r.total_php).toLocaleString()}` : '', className: 'num' },
        { label: 'Paid', render: r => `₱${Number(r.paid_php ?? 0).toLocaleString()}`, className: 'num' },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Events' && <Records table="special_events" title="Events and blackouts" fields={F.special_events} addLabel="Event"
      defaults={{ status: 'Scheduled', start_date: manilaToday(), participating_coach_ids: [] }} order={[{ col: 'start_date', asc: false }]}
      columns={[
        { label: 'Date', render: r => r.end_date && r.end_date !== r.start_date ? `${r.start_date} – ${r.end_date}` : r.start_date, className: 'nowrap' },
        { label: 'Title', render: r => r.title },
        { label: 'Type', render: r => r.event_type },
        { label: 'Coaches', render: (r, L) => coachNames(L, r.participating_coach_ids) },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Lessons' && <Records table="class_lessons" title="Lesson plans" fields={F.class_lessons} addLabel="Lesson plan"
      defaults={{ cadence: 'Weekly', period_start: manilaToday() }} order={[{ col: 'period_start', asc: false }]}
      columns={[
        { label: 'Starting', render: r => r.period_start, className: 'nowrap' },
        { label: 'Class', render: (r, L) => slotLabel(L.slots.find(s => s.id === r.slot_id)) },
        { label: 'Title', render: r => r.title },
        { label: 'Cadence', render: r => r.cadence },
      ]} />}
    {t === 'Training' && <Records table="training_programs" title="Training programs" fields={F.training_programs} addLabel="Program"
      defaults={{ status: 'Active', month: manilaToday().slice(0, 7) }} order={[{ col: 'month', asc: false }]}
      columns={[
        { label: 'Month', render: r => r.month },
        { label: 'Program', render: r => r.program_name },
        { label: 'Objectives', render: r => <span className="muted">{r.objectives}</span> },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
  </>;
}

// ---------- Master calendar: week or month, every class, private, rental and event ----------
type Item = { key: string; kind: 'class' | 'private' | 'rental' | 'event'; date: string; start: string; end: string; title: string; who: string;
  off: boolean; color?: string | null; cls?: ClassItem; row?: Row };

function MasterCalendar() {
  const today = manilaToday();
  const [mode, setMode] = useState<'Week' | 'Month'>(() => matchMedia('(max-width:760px)').matches ? 'Week' : 'Month');
  const [anchor, setAnchor] = useState(today);
  const L = useLookups();
  const range = mode === 'Week'
    ? { from: addDays(anchor, -weekday(anchor)), to: addDays(anchor, 6 - weekday(anchor)) }
    : (() => { const first = anchor.slice(0, 8) + '01'; const from = addDays(first, -weekday(first));
      const next = new Date(first + 'T00:00:00Z'); next.setUTCMonth(next.getUTCMonth() + 1);
      const last = addDays(next.toISOString().slice(0, 10), -1); return { from, to: addDays(last, 6 - weekday(last)) }; })();
  const { data, error, refresh } = useLoad(`mcal:${range.from}:${range.to}`, async () => {
    const [sched, priv, rent, ev] = await Promise.all([
      loadSchedule(range.from, range.to),
      supabase.from('private_classes').select('*').gte('date', range.from).lte('date', range.to),
      supabase.from('studio_rentals').select('*').gte('date', range.from).lte('date', range.to),
      supabase.from('special_events').select('*').lte('start_date', range.to).or(`end_date.gte.${range.from},start_date.gte.${range.from}`),
    ]);
    return { sched, priv: priv.data ?? [], rent: rent.data ?? [], ev: ev.data ?? [] };
  });
  const [open, setOpen] = useState<Item | null>(null);
  const [add, setAdd] = useState<{ table: string; title: string; row: Row } | null>(null);

  const shift = (n: number) => {
    if (mode === 'Week') return setAnchor(addDays(anchor, 7 * n));
    const d = new Date(anchor.slice(0, 8) + '01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); setAnchor(d.toISOString().slice(0, 10));
  };
  const label = mode === 'Month' ? new Date(anchor + 'T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })
    : `${fmt(range.from)} – ${fmt(range.to)}`;
  const reload = () => { refresh(); setOpen(null); setAdd(null); };

  const byDay: Record<string, Item[]> = {};
  if (data && L.data) {
    const Ld = L.data;
    const color = (id?: string | null) => Ld.coaches.find(c => c.id === id)?.color;
    for (const [d, list] of Object.entries(data.sched.days)) for (const c of list)
      (byDay[d] ??= []).push({ key: 'c' + c.slotId + d, kind: 'class', date: d, start: c.start, end: c.end, title: titleCase(c.name),
        who: [coachName(Ld, c.head), coachNames(Ld, c.assistants)].filter(Boolean).join(' · '), off: c.cancelled, color: color(c.head), cls: c });
    for (const r of data.priv) (byDay[r.date] ??= []).push({ key: 'p' + r.id, kind: 'private', date: r.date, start: r.start_time, end: r.end_time,
      title: r.class_name, who: coachName(Ld, r.head_coach_id), off: r.status === 'Cancelled', color: color(r.head_coach_id), row: r });
    for (const r of data.rent) (byDay[r.date] ??= []).push({ key: 'r' + r.id, kind: 'rental', date: r.date, start: r.start_time, end: r.end_time,
      title: 'Rental · ' + r.client_name, who: r.activity ?? '', off: r.status === 'Cancelled', row: r });
    for (const r of data.ev) for (let d = r.start_date; d <= (r.end_date || r.start_date); d = addDays(d, 1))
      (byDay[d] ??= []).push({ key: 'e' + r.id + d, kind: 'event', date: d, start: r.start_time ?? '00:00', end: r.end_time ?? '', title: r.title,
        who: r.event_type ?? 'Event', off: r.status === 'Cancelled', row: r });
    for (const k in byDay) byDay[k].sort((a, b) => a.start.localeCompare(b.start));
  }
  const days: string[] = []; for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push(d);
  const month = anchor.slice(0, 7);

  return <>
    <div className="toolbar">
      <div className="chips">{(['Week', 'Month'] as const).map(m => <button key={m} className="chip" aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>)}</div>
      <button className="btn ghost sm icon" aria-label="Previous" onClick={() => shift(-1)}><Icon name="left" size={16} /></button>
      <button className="btn ghost sm" onClick={() => setAnchor(today)}>Today</button>
      <button className="btn ghost sm icon" aria-label="Next" onClick={() => shift(1)}><Icon name="chevron" size={16} /></button>
      <b className="grow">{label}</b>
      <button className="btn ghost sm" onClick={() => setAdd({ table: 'class_slots', title: 'Recurring class', row: { active: true, location_type: 'Inside', assistant_coach_ids: [] } })}><Icon name="plus" size={14} />Recurring class</button>
      <button className="btn ghost sm" onClick={() => setAdd({ table: 'private_classes', title: 'Private class', row: { session_type: 'Private', status: 'Scheduled', date: today, assistant_coach_ids: [], location_type: 'Inside' } })}><Icon name="plus" size={14} />Private</button>
      <button className="btn ghost sm" onClick={() => setAdd({ table: 'private_classes', title: 'Extra training', row: { session_type: 'Extra Training', status: 'Scheduled', date: today, assistant_coach_ids: [], location_type: 'Inside', family_visible: true } })}><Icon name="plus" size={14} />Extra training</button>
      <button className="btn ghost sm" onClick={() => setAdd({ table: 'studio_rentals', title: 'Rental', row: { status: 'Confirmed', date: today } })}><Icon name="plus" size={14} />Rental</button>
      <button className="btn ghost sm" onClick={() => setAdd({ table: 'special_events', title: 'Event', row: { status: 'Scheduled', start_date: today, participating_coach_ids: [] } })}><Icon name="plus" size={14} />Event</button>
    </div>
    <div className="legend"><span><i className="dot" style={{ background: 'var(--plum-tint)' }} />Class</span><span><i className="dot" style={{ background: 'var(--gold-tint)' }} />Private / extra</span>
      <span><i className="dot" style={{ background: 'var(--ok-bg)' }} />Rental</span><span><i className="dot" style={{ background: 'var(--warn-bg)' }} />Event</span>
      <span>Left stripe = head coach colour. Tap anything to edit, sub or cancel.</span></div>
    {!data || !L.data ? <Loading error={error} /> :
      <div className="cal">
        {DAY.map(d => <div key={d} className="dh">{d}</div>)}
        {days.map(d => {
          const items = byDay[d] ?? [];
          return <div key={d} className={'dc' + (mode === 'Month' && d.slice(0, 7) !== month ? ' out' : '') + (d === today ? ' today' : '') + (items.length ? '' : ' empty-day')}>
            <span className="dn" data-wd={new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'short' })}>{Number(d.slice(8))}</span>
            {items.map(i => <button key={i.key} className={'ev k-' + i.kind + (i.off ? ' off' : '')} style={i.color ? { ['--c' as any]: i.color } : undefined} onClick={() => setOpen(i)}>
              <small>{i.kind !== 'event' || i.end ? `${time12(i.start)}${i.end ? '–' + time12(i.end) : ''}` : 'All day'}</small><b>{i.title}</b><span>{i.off ? (i.cls?.reason ? titleCase(i.cls.reason) : 'Cancelled') : i.who}</span></button>)}
          </div>;
        })}
      </div>}
    {open?.kind === 'class' && open.cls && L.data && <ClassDialog c={open.cls} L={L.data} onClose={() => setOpen(null)} onSaved={reload} />}
    {open && open.kind !== 'class' && <EditRecord table={{ private: 'private_classes', rental: 'studio_rentals', event: 'special_events' }[open.kind]!}
      title={open.kind === 'private' ? 'Private class' : open.kind === 'rental' ? 'Rental' : 'Event'}
      fields={F[{ private: 'private_classes', rental: 'studio_rentals', event: 'special_events' }[open.kind]!]} row={open.row!} onClose={() => setOpen(null)} onSaved={reload} />}
    {add && <EditRecord table={add.table} title={add.title} fields={F[add.table]} row={add.row} onClose={() => setAdd(null)} onSaved={() => { L.refresh(); reload(); }} />}
  </>;
}

const fmt = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });

// One class on one date: sub coaches, change the time or name, cancel, restore, or remove it from that day.
function ClassDialog({ c, L, onClose, onSaved }: { c: ClassItem; L: Lookups; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Row>({ head: c.head ?? '', assistants: c.assistants, name: c.name, start: c.start.slice(0, 5), end: c.end.slice(0, 5), reason: c.reason ?? '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, x: any) => setV(o => ({ ...o, [k]: x }));
  const slot = L.slots.find(s => s.id === c.slotId);

  async function upsert(row: Row) {
    setBusy(true); setMsg('');
    const { error } = await supabase.from('schedule_overrides').upsert({ date: c.date, slot_id: c.slotId, updated_at: new Date().toISOString(), ...row }, { onConflict: 'date,slot_id' });
    setBusy(false);
    if (error) return setMsg(error.message);
    onSaved();
  }
  const clash = (id: string) => {
    // Old Admin warned about coach conflicts; flag a coach on leave-free basis by checking same-day duplicates is server-side later.
    return id && id === v.head && v.assistants.includes(id);
  };
  const save = () => upsert({ status: 'Scheduled', team_override: true, head_coach_id: v.head || null, assistant_coach_ids: v.assistants.filter((a: string) => a !== v.head),
    edit_name: v.name !== slot?.class_name ? v.name : null, edit_start: v.start !== slot?.start_time.slice(0, 5) ? v.start : null,
    edit_end: v.end !== slot?.end_time.slice(0, 5) ? v.end : null, reason: null });
  const cancel = () => { if (!v.reason) return setMsg('Add a reason so families and coaches know why.'); upsert({ status: 'Cancelled', reason: v.reason }); };
  const removeDay = () => confirm('Remove this class from this date only?') && upsert({ status: 'Deleted', reason: v.reason || null });
  async function restore() {
    setBusy(true);
    const { error } = await supabase.from('schedule_overrides').delete().eq('date', c.date).eq('slot_id', c.slotId);
    setBusy(false); if (error) return setMsg(error.message); onSaved();
  }
  return <Dialog title={`${titleCase(c.name)} · ${new Date(c.date + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })}`} onClose={onClose}
    footer={<>{c.overridden && <button className="btn ghost sm" onClick={restore} disabled={busy}>Restore regular</button>}
      <button className="btn ghost sm" onClick={removeDay} disabled={busy}>Remove this day</button>
      <span className="grow" /><button className="btn ghost sm" onClick={cancel} disabled={busy} style={{ color: 'var(--bad)' }}>Cancel class</button>
      <button className="btn" onClick={save} disabled={busy}>Save</button></>}>
    <div className="small">Regular: {slotLabel(slot)} with {coachName(L, slot?.head_coach_id)}{slot?.assistant_coach_ids.length ? ', ' + coachNames(L, slot.assistant_coach_ids) : ''}. Changes here apply to this date only.</div>
    <div className="form">
      <FieldInput f={{ key: 'name', label: 'Class name', full: true }} v={v} set={set} L={L} />
      <FieldInput f={{ key: 'start', label: 'Start', type: 'time' }} v={v} set={set} L={L} />
      <FieldInput f={{ key: 'end', label: 'End', type: 'time' }} v={v} set={set} L={L} />
      <FieldInput f={{ key: 'head', label: 'Head coach (sub)', type: 'coach', full: true }} v={v} set={set} L={L} />
      <FieldInput f={{ key: 'assistants', label: 'Assistant coaches', type: 'coaches' }} v={v} set={set} L={L} />
      <FieldInput f={{ key: 'reason', label: 'Reason (needed to cancel)', full: true }} v={v} set={set} L={L} />
    </div>
    {clash(v.head) && <div className="small">The head coach is also ticked as an assistant; they'll be saved as head only.</div>}
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}
