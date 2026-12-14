import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { manilaToday, peso, time12 } from '../../../lib/format';
import { eventCoaches, addDays, loadSchedule, weekday, type ClassItem } from '../../../lib/schedule';
import { useLookups, DAY, slotLabel, type Lookups } from '../../../lib/lookups';
import Records, { EditRecord, FieldInput, coachName, coachNames, studentName, Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab, useView, Views, type Alias } from '../../../components/SubTabs';
import { notify } from '../../../lib/notify';
import Dialog from '../../../components/Dialog';
import Loading from '../../../components/Loading';
import Icon from '../../../components/Icon';
import SessionNotes from '../../../components/SessionNotes';
import { F } from '../fields';
import { titleCase } from '../ClassList';
import { Roster } from './Members';
import SendInvoice from '../../../components/SendInvoice';
import PrivateBilling from '../../../components/PrivateBilling';

const fmtDay = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: d.slice(0, 4) === manilaToday().slice(0, 4) ? undefined : 'numeric' });
const TABS = ['Calendar', 'Classes', 'Bookings', 'Training'];
const CV = ['Regular', 'Special', 'Class roster'], BV = ['Private classes', 'Studio rentals', 'Class bookings'], TV = ['Lesson plans', 'Programs'];
const ALIAS: Alias = { 'Special classes': ['Classes', 'Special'], 'Privates & extra training': ['Bookings', 'Private classes'], 'Studio rentals': ['Bookings', 'Studio rentals'],
  Lessons: ['Training', 'Lesson plans'], Events: ['Calendar'], Roster: ['Classes', 'Class roster'] };

export default function Schedule() {
  const [t, setT] = useSubTab(TABS, ALIAS);
  const [cv, setCv] = useView(CV, ALIAS); const [bv, setBv] = useView(BV, ALIAS); const [tv, setTv] = useView(TV, ALIAS);
  const pend = useLoad('sched-pending', async () => {
    const c = (tb: string, col: string, v: string[]) => supabase.from(tb).select('*', { count: 'exact', head: true }).in(col, v).then(r => r.count ?? 0);
    const [a, b] = await Promise.all([c('private_classes', 'status', ['Pending']), c('studio_rentals', 'status', ['Pending', 'For verification'])]);
    return { 'Private classes': a, 'Studio rentals': b };
  });
  return <>
    <div><div className="eyebrow">Schedule</div><h2 className="h">{t === 'Calendar' ? 'Master calendar' : t === 'Classes' ? cv + ' classes' : t === 'Bookings' ? bv : t === 'Training' ? tv : t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} />
    {t === 'Classes' && <Views views={CV} cur={cv} set={setCv} />}
    {t === 'Classes' && cv === 'Class roster' && <Roster />}
    {t === 'Bookings' && <Views views={BV} cur={bv} set={setBv} counts={pend.data ?? undefined} />}
    {t === 'Training' && <Views views={TV} cur={tv} set={setTv} />}
    {t === 'Calendar' && <MasterCalendar />}
    {t === 'Classes' && cv === 'Special' && <Records table="class_slots" title="Special classes" fields={F.class_slots} addLabel="Special class" cacheKey="rec:special"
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
    {t === 'Classes' && cv === 'Regular' && <Records table="class_slots" title="Weekly classes" fields={F.class_slots} addLabel="Recurring class" filter={q => q.eq('is_special', false)}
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
    {t === 'Bookings' && bv === 'Private classes' && <Records table="private_classes" title="Private classes and extra training" fields={F.private_classes} addLabel="Private class" cacheKey="rec:privates"
      defaults={{ session_type: 'Private', status: 'Scheduled', location_type: 'Inside', assistant_coach_ids: [], date: manilaToday() }}
      order={[{ col: 'date', asc: false }, { col: 'start_time' }]}
      search={(r, L) => r.class_name + r.student_name + coachName(L, r.head_coach_id) + r.status}
      actions={(r, reload) => r.status === 'Pending' || r.status === 'Declined by coach' ? <PrivateApprove r={r} done={() => { reload(); pend.refresh(); }} />
        : r.status === 'Awaiting coach' ? <span className="small">Waiting for the coach</span>
        : <PrivateBilling r={r} reload={reload} />}
      columns={[
        { label: 'When', render: r => <>{fmtDay(r.date)}<div className="muted">{time12(r.start_time)}–{time12(r.end_time)}</div></>, className: 'nowrap' },
        { label: 'Title', render: (r, L) => <><b>{r.class_name}</b><div className="muted">{[studentName(L, r.student_id) || r.student_name, r.created_by ? 'asked by ' + r.created_by : ''].filter(Boolean).join(' · ')}</div></>, className: 'wide' },
        { label: 'Coaches', render: (r, L) => <>{coachName(L, r.head_coach_id)}{r.assistant_coach_ids?.length ? <div className="muted">+ {coachNames(L, r.assistant_coach_ids)}</div> : null}</> },
        { label: 'Price', render: r => r.rate_php != null ? peso(r.rate_php) : '', className: 'num' },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Bookings' && bv === 'Studio rentals' && <RentalClients onChange={pend.refresh} />}
    {t === 'Bookings' && bv === 'Class bookings' && <Records table="class_bookings" title="Class bookings" noAdd cacheKey="rec:bookings" order={[{ col: 'date', asc: false }]}
      fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Booked', 'Cancelled', 'No-show'] }]}
      empty="No class bookings yet. Families book from the calendar in the Member portal."
      search={r => [r.student_id, r.status, r.date].join(' ')}
      columns={[
        { label: 'Class date', render: r => r.date, className: 'nowrap' },
        { label: 'Student', render: (r, L) => studentName(L, r.student_id) },
        { label: 'Class', render: (r, L) => slotLabel(L.slots.find(s => s.id === r.slot_id)) },
        { label: 'Paid by', render: r => r.covered_by ? 'Package' : r.charge_id ? 'Invoice' : '' },
        { label: 'Booked by', render: r => <span className="muted">{r.booked_by}</span> },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Training' && tv === 'Lesson plans' && <Records table="class_lessons" title="Lesson plans" fields={F.class_lessons} addLabel="Lesson plan"
      defaults={{ cadence: 'Weekly', period_start: manilaToday() }} order={[{ col: 'period_start', asc: false }]}
      columns={[
        { label: 'Starting', render: r => r.period_start, className: 'nowrap' },
        { label: 'Class', render: (r, L) => slotLabel(L.slots.find(s => s.id === r.slot_id)) },
        { label: 'Title', render: r => r.title },
        { label: 'Cadence', render: r => r.cadence },
      ]} />}
    {t === 'Training' && tv === 'Programs' && <Records table="training_programs" title="Training programs" fields={F.training_programs} addLabel="Program"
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
type Item = { key: string; tone?: string; kind: 'class' | 'private' | 'rental' | 'event'; date: string; start: string; end: string; title: string; who: string;
  off: boolean; color?: string | null; cls?: ClassItem; row?: Row };

const LEGEND: [string, string][] = [['class', 'Class'], ['special', 'Special class'], ['private', 'Private'], ['extra', 'Extra training'], ['rental', 'Rental'],
  ['ev-event', 'Event'], ['ev-competition', 'Competition'], ['ev-seminar', 'Seminar'], ['ev-promotion-test', 'Promotion test'], ['ev-holiday', 'Holiday']];

// Items that start at the same time sit side by side.
function groupByStart<T extends { start: string }>(items: T[]) {
  const out: T[][] = [];
  for (const i of items) { const last = out[out.length - 1]; if (last && last[0].start.slice(0, 5) === i.start.slice(0, 5)) last.push(i); else out.push([i]); }
  return out;
}

function MasterCalendar() {
  const today = manilaToday();
  const [mode, setMode] = useState<'Week' | 'Month'>(() => matchMedia('(max-width:760px)').matches ? 'Week' : 'Month');
  const ADDS: { table: string; title: string; row: Row }[] = [
    { table: 'class_slots', title: 'Recurring class', row: { active: true, location_type: 'Inside', assistant_coach_ids: [] } },
    { table: 'private_classes', title: 'Private class', row: { session_type: 'Private', status: 'Scheduled', date: today, assistant_coach_ids: [], location_type: 'Inside' } },
    { table: 'private_classes', title: 'Extra training', row: { session_type: 'Extra Training', status: 'Scheduled', date: today, assistant_coach_ids: [], location_type: 'Inside', family_visible: true } },
    { table: 'studio_rentals', title: 'Rental', row: { status: 'Confirmed', date: today } },
    { table: 'special_events', title: 'Event', row: { status: 'Scheduled', start_date: today, participating_coach_ids: [], all_day: true } },
  ];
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
      supabase.from('private_classes').select('*').gte('date', range.from).lte('date', range.to).not('status', 'in', '(Declined,"Declined by coach",Expired)'),
      supabase.from('studio_rentals').select('*').gte('date', range.from).lte('date', range.to),
      supabase.from('special_events').select('*').lte('start_date', range.to).or(`end_date.gte.${range.from},start_date.gte.${range.from}`),
    ]);
    return { sched, priv: priv.data ?? [], rent: rent.data ?? [], ev: ev.data ?? [] };
  });
  const [open, setOpen] = useState<Item | null>(null);
  const [show, setShow] = useState<'General' | 'Sessions' | 'Events'>('General');
  const [add, setAdd] = useState<{ table: string; title: string; row: Row } | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);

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
      (byDay[d] ??= []).push({ key: 'c' + c.slotId + d, kind: 'class', tone: c.special ? 'special' : 'class', date: d, start: c.start, end: c.end, title: titleCase(c.name),
        who: [coachName(Ld, c.head), coachNames(Ld, c.assistants)].filter(Boolean).join(' · '), off: c.cancelled, color: color(c.head), cls: c });
    for (const r of data.priv) (byDay[r.date] ??= []).push({ key: 'p' + r.id, kind: 'private', tone: String(r.session_type).toLowerCase().startsWith('extra') ? 'extra' : 'private', date: r.date, start: r.start_time, end: r.end_time,
      title: r.class_name, who: [coachName(Ld, r.head_coach_id), coachNames(Ld, r.assistant_coach_ids ?? [])].filter(Boolean).join(' · '), off: r.status === 'Cancelled', color: color(r.head_coach_id), row: r });
    for (const r of data.rent) (byDay[r.date] ??= []).push({ key: 'r' + r.id, kind: 'rental', tone: 'rental', date: r.date, start: r.start_time, end: r.end_time,
      title: 'Rental · ' + r.client_name, who: r.activity ?? '', off: r.status === 'Cancelled', row: r });
    for (const r of data.ev) for (let d = r.start_date; d <= (r.end_date || r.start_date); d = addDays(d, 1))
      (byDay[d] ??= []).push({ key: 'e' + r.id + d, kind: 'event', tone: 'ev-' + String(r.event_type ?? 'Event').toLowerCase().replace(/\s+/g, '-'), date: d, start: r.start_time ?? '00:00', end: r.end_time ?? '', title: r.title,
        who: [r.event_type ?? 'Event', coachNames(Ld, eventCoaches(r, d))].filter(Boolean).join(' · '), off: r.status === 'Cancelled', row: r });
    for (const k in byDay) byDay[k].sort((a, b) => a.start.localeCompare(b.start));
  }
  const days: string[] = []; for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.push(d);
  const month = anchor.slice(0, 7);

  return <>
    <div className="toolbar">
      <div className="seg" role="group" aria-label="Show">{(['General', 'Sessions', 'Events'] as const).map(m => <button key={m} className={show === m ? 'on' : ''} aria-pressed={show === m} title={m === 'General' ? 'Everything' : m === 'Sessions' ? 'Classes, privates, extra training and rentals' : 'Events, competitions, seminars, promotion tests, holidays'} onClick={() => setShow(m)}>{m === 'General' ? 'All' : m}</button>)}</div>
      <span className="grow" />
      <div className="seg" role="group" aria-label="View">{(['Week', 'Month'] as const).map(m => <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>{m}</button>)}</div>
    </div>
    <div className="toolbar">
      <button className="btn ghost sm icon" aria-label="Previous" onClick={() => shift(-1)}><Icon name="left" size={16} /></button>
      <button className="btn ghost sm" onClick={() => setAnchor(today)}>Today</button>
      <button className="btn ghost sm icon" aria-label="Next" onClick={() => shift(1)}><Icon name="chevron" size={16} /></button>
      <b className="grow callabel">{label}</b>
      <button className="btn ghost sm" onClick={() => setCancelOpen(true)}>Cancel classes</button>
      <select className="btn sm addpick" value="" aria-label="Add to schedule" onChange={e => { const a = ADDS.find(x => x.title === e.target.value); if (a) setAdd(a); }}>
        <option value="">+ Add</option>{ADDS.map(a => <option key={a.title} value={a.title}>{a.title}</option>)}</select>
    </div>
    <details className="legendbox" open={!matchMedia('(max-width:760px)').matches}><summary>Colour key</summary><div className="legend">{LEGEND.map(([t, l]) => <span key={t}><i className={'dot t-' + t} />{l}</span>)}
      <span>Left stripe = head coach colour. Tap anything to edit, sub or cancel.</span></div></details>
    {!data || !L.data ? <Loading error={error} /> :
      <div className="cal">
        {DAY.map(d => <div key={d} className="dh">{d}</div>)}
        {days.map(d => {
          const items = (byDay[d] ?? []).filter(i => show === 'General' || (show === 'Events') === (i.kind === 'event'));
          return <div key={d} className={'dc' + (mode === 'Month' && d.slice(0, 7) !== month ? ' out' : '') + (d === today ? ' today' : '') + (items.length ? '' : ' empty-day')}>
            <span className="dn" data-wd={new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short' }) + ' · ' + new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'long' })}>{Number(d.slice(8))}</span>
            {groupByStart(items).map(g => { const one = (i: Item) => <button key={i.key} className={'ev k-' + i.kind + ' t-' + (i.tone ?? i.kind) + (i.off ? ' off' : '')} style={i.color ? { ['--c' as any]: i.color } : undefined} onClick={() => setOpen(i)}>
              <small>{i.kind !== 'event' || i.end ? `${time12(i.start)}${i.end ? '–' + time12(i.end) : ''}` : 'All day'}</small><b>{i.title}</b><span>{i.off ? (i.cls?.reason ? titleCase(i.cls.reason) : 'Cancelled') : i.who}</span></button>;
              return g.length === 1 ? one(g[0]) : <div key={g[0].key + 'g'} className="evrow" style={{ gridTemplateColumns: `repeat(${g.length}, minmax(0, 1fr))` }}>{g.map(one)}</div>; })}
          </div>;
        })}
      </div>}
    {open?.kind === 'class' && open.cls && L.data && <ClassDialog c={open.cls} L={L.data} onClose={() => setOpen(null)} onSaved={reload} />}
    {open && open.kind !== 'class' && <EditRecord table={{ private: 'private_classes', rental: 'studio_rentals', event: 'special_events' }[open.kind]!}
      title={open.kind === 'private' ? 'Private class' : open.kind === 'rental' ? 'Rental' : 'Event'}
      fields={F[{ private: 'private_classes', rental: 'studio_rentals', event: 'special_events' }[open.kind]!]} row={open.row!} onClose={() => setOpen(null)} onSaved={reload} />}
    {cancelOpen && <CancelClasses from={today} onClose={() => setCancelOpen(false)} onDone={() => { setCancelOpen(false); reload(); }} />}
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
    <SessionNotes date={c.date} slotId={c.slotId} name="Admin" />
    {clash(v.head) && <div className="small">The head coach is also ticked as an assistant; they'll be saved as head only.</div>}
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

// Step 1 of a private class: admin checks the time, picks the coach, student and price. The coach confirms next, then the family pays.
export function PrivateApprove({ r, done }: { r: Row; done: () => void }) {
  const L = useLookups();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState<Row>({ head_coach_id: r.head_coach_id ?? '', student_id: r.student_id ?? '', rate_php: r.rate_php ?? '' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const busyQ = useLoad(open ? `busy:${r.date}` : 'busy:none', async () => open ? (await supabase.rpc('busy_times', { p_from: r.date, p_to: r.date })).data ?? [] : []);
  async function approve() {
    if (!v.head_coach_id) return setMsg('Pick the coach.');
    if (Number(v.rate_php) > 0 && !v.student_id) return setMsg('Pick the student so the invoice goes to the right family.');
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('private_approve', { p_id: r.id, p_coach: v.head_coach_id, p_student: v.student_id || null, p_price: Number(v.rate_php) || 0 });
    if (error) { setBusy(false); return setMsg(error.message); }
    const c = L.data?.coaches.find(x => x.id === v.head_coach_id);
    if (data?.status === 'Awaiting coach' && data.coach_email) notify({ kind: 'push', emails: [data.coach_email], title: 'Private class to confirm', body: `${r.class_name} · ${r.date} ${time12(r.start_time)}`, url: '/coach/today' });
    if (data?.charge_id) notify({ kind: 'invoice', id: data.charge_id, to: famEmail(L.data, v.student_id, r.created_by) });
    setBusy(false); setOpen(false); done();
    alert(data?.status === 'Scheduled' ? 'Approved. It is on the calendar.' : data?.status === 'Awaiting payment' ? 'Approved. The invoice was sent to the family.' : `Approved. ${c?.name ?? 'The coach'} will confirm next, then the invoice goes out.`);
  }
  async function decline() {
    if (!confirm('Decline this request?')) return;
    const { error } = await supabase.from('private_classes').update({ status: 'Declined' }).eq('id', r.id);
    if (error) return alert(error.message); done();
  }
  if (!open) return <><button className="btn sm" onClick={() => setOpen(true)}>Review</button><button className="btn ghost sm" onClick={decline}>Decline</button></>;
  if (!L.data) return null;
  const set = (k: string, x: any) => setV(o => ({ ...o, [k]: x }));
  return <Dialog title="Approve private class" onClose={() => setOpen(false)}
    footer={<><span className="grow" /><button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button><button className="btn" disabled={busy} onClick={approve}>{busy ? 'Saving…' : 'Approve'}</button></>}>
    <div className="notice"><b>{r.class_name}</b><p>{r.date} · {time12(r.start_time)}–{time12(r.end_time)}{r.notes ? ' · ' + r.notes : ''}</p>
      <p className="small">{(busyQ.data ?? []).length ? 'Already booked that day: ' + (busyQ.data as Row[]).map(b => `${time12(b.start_time)}–${time12(b.end_time)} ${b.kind}`).join(', ') : 'Nothing else is booked in the studio that day.'}</p></div>
    <div className="form">
      <FieldInput f={{ key: 'head_coach_id', label: 'Coach', type: 'coach', required: true }} v={v} set={set} L={L.data} />
      <FieldInput f={{ key: 'student_id', label: 'Student (gets the invoice)', type: 'student' }} v={v} set={set} L={L.data} />
      <FieldInput f={{ key: 'rate_php', label: 'Price (₱). Leave 0 for free extra training', type: 'number' }} v={v} set={set} L={L.data} />
    </div>
    <div className="small">Next: the coach accepts, the family gets the invoice, and the class is confirmed once paid. Unpaid classes expire 2 days before the date.</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}
const famEmail = (L: Lookups | null | undefined, sid: string, fallback?: string) => {
  const s = L?.students.find(x => x.id === sid);
  return (s?.guardian_emails?.[0] ?? s?.student_emails?.[0] ?? fallback ?? '') as string;
};

// A renter sent a payment screenshot: view it, then confirm (the whole weekly series at once) or send it back.
// Renter profile: who they are, what they booked and paid, and one tap to invoice what is still unpaid.
function RenterCard({ rows, money, live, onInvoice }: { rows: Row[]; money: (rs: Row[], k: string) => number; live: (r: Row) => boolean; onInvoice: (rs: Row[]) => void }) {
  const email = [...rows].reverse().map(r => r.requested_by).find(Boolean);
  const mobile = [...rows].reverse().map(r => r.contact_mobile).find(Boolean);
  const unpaid = rows.filter(r => live(r) && r.status !== 'For verification' && Number(r.total_php ?? 0) > Number(r.paid_php ?? 0));
  const owed = unpaid.reduce((n, r) => n + Number(r.total_php ?? 0) - Number(r.paid_php ?? 0), 0);
  const sent = rows.map(r => r.invoice_sent_at).filter(Boolean).sort().pop();
  const hours = rows.filter(live).reduce((n, r) => { const t = (x: string) => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return h + (m || 0) / 60; }; return n + Math.max(0, t(r.end_time) - t(r.start_time)); }, 0);
  return <div className="card" style={{ marginBottom: 12 }}>
    <div className="small">{email ? <a href={'mailto:' + email}>{email}</a> : <span className="muted">No email on file (add it with Edit)</span>}{mobile ? ' · Viber ' + mobile : ''}</div>
    <div className="stats" style={{ display: 'flex', gap: 18, flexWrap: 'wrap', margin: '8px 0' }}>
      <div><div className="muted small">Bookings</div><b>{rows.filter(live).length}</b></div>
      <div><div className="muted small">Hours</div><b>{hours}</b></div>
      <div><div className="muted small">Booked</div><b>{peso(money(rows, 'total_php'))}</b></div>
      <div><div className="muted small">Paid</div><b>{peso(money(rows, 'paid_php'))}</b></div>
      <div><div className="muted small">Balance</div><b style={owed > 0 ? { color: 'var(--bad)' } : undefined}>{peso(owed)}</b></div>
    </div>
    <div className="btns">{unpaid.length > 0 && <button className="btn sm" onClick={() => onInvoice(unpaid)}>Send invoice for {unpaid.length} unpaid date{unpaid.length === 1 ? '' : 's'}</button>}
      {sent && <span className="small muted">Last invoice sent {String(sent).slice(0, 10)}</span>}</div>
  </div>;
}
async function markRentalPaid(r: Row) {
  if (!confirm(`Mark ${r.client_name}'s rental on ${r.date} as paid (${peso(Number(r.total_php ?? 0))})?`)) return;
  const { error } = await supabase.from('studio_rentals').update({ paid_php: r.total_php ?? 0, status: ['Pending', 'Awaiting payment'].includes(r.status) ? 'Confirmed' : r.status, payment_date: manilaToday() }).eq('id', r.id);
  if (error) alert(error.message);
}

function RentalCheck({ r, done }: { r: Row; done: () => void }) {
  const [busy, setBusy] = useState(false);
  async function view() {
    const { data, error } = await supabase.storage.from('proofs').createSignedUrl(r.proof_path, 300);
    if (error) return alert(error.message); window.open(data.signedUrl, '_blank', 'noopener');
  }
  async function decide(ok: boolean) {
    if (!ok && !confirm('Send this back to the renter? They will need to pay and upload again.')) return;
    setBusy(true);
    const q = supabase.from('studio_rentals').select('id,date,total_php').eq('status', 'For verification').eq('proof_path', r.proof_path);
    const { data: rows } = await q;
    for (const x of rows ?? []) await supabase.from('studio_rentals').update(ok ? { status: 'Confirmed', paid_php: x.total_php ?? 0 } : { status: 'Awaiting payment', proof_path: null, expires_at: new Date(Date.now() + 86400000).toISOString() }).eq('id', x.id);
    const dates = (rows ?? []).map(x => x.date).sort();
    const total = (rows ?? []).reduce((n, x) => n + Number(x.total_php ?? 0), 0);
    if (r.requested_by) notify({ kind: 'email', to: [r.requested_by], subject: ok ? 'Your SHERO studio rental is confirmed' : 'Please check your studio rental payment',
      heading: ok ? 'Your studio rental is confirmed!' : 'We could not match your payment',
      text: ok ? `Thank you! We received your payment of ${peso(total)}.\n\n${r.activity || 'Studio rental'}\n${dates.length === 1 ? dates[0] : dates.length + ' dates: ' + dates.join(', ')}\n${time12(r.start_time)} to ${time12(r.end_time)}\n\nSee you at the studio!`
        : r.contact_mobile ? `We could not confirm the payment screenshot for your studio rental (${dates.join(', ')}). Please reply to this email with your payment screenshot or reference number within 24 hours so we can keep your booking.` : `We could not confirm the payment screenshot for your studio rental (${dates.join(', ')}). Please check the amount and upload it again under Payments in the SHERO app within 24 hours.`,
      ...(r.contact_mobile ? {} : { ctaLabel: 'Open the SHERO app', ctaUrl: location.origin + '/member/payments' }) });
    setBusy(false); done();
  }
  return <><button className="btn ghost sm" onClick={view}>Screenshot</button>
    <button className="btn sm" disabled={busy} onClick={() => decide(true)}>Confirm paid</button>
    <button className="btn ghost sm" disabled={busy} onClick={() => decide(false)}>Reject</button></>;
}

// Studio rentals grouped by client: one row per client, tap to see every date they booked.
const RS_ORDER: Record<string, number> = { 'For verification': 0, 'Pending': 1, 'Awaiting payment': 2 };
export function RentalClients({ onChange }: { onChange?: () => void }) {
  const today = manilaToday();
  const { data, error, refresh } = useLoad('rec:rental-clients', async () => {
    const { data, error } = await supabase.from('studio_rentals').select('*').order('date').limit(3000);
    if (error) throw error; return (data ?? []) as Row[];
  });
  const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(null); const [edit, setEdit] = useState<Row | null>(null);
  const [past, setPast] = useState(false);
  const [inv, setInv] = useState<Row[] | null>(null);
  if (!data) return <Loading error={error} />;
  const reload = () => { refresh(); onChange?.(); };
  const keyOf = (r: Row) => String(r.client_name ?? '').trim().toLowerCase() || '(no name)';
  const groups = new Map<string, Row[]>();
  for (const r of data) { const k = keyOf(r); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const live = (r: Row) => r.status !== 'Cancelled' && !(r.status === 'Awaiting payment' && r.expires_at && Date.parse(r.expires_at) < Date.now());
  const money = (rs: Row[], k: string) => rs.filter(live).reduce((n, r) => n + Number(r[k] ?? 0), 0);
  const list = [...groups.entries()].map(([k, rs]) => {
    const up = rs.filter(r => r.date >= today && live(r));
    const todo = rs.filter(r => r.status === 'For verification' || r.status === 'Pending' || (r.status === 'Awaiting payment' && live(r))).length;
    return { k, name: rs[rs.length - 1].client_name || '(no name)', activity: [...new Set(rs.map(r => r.activity).filter(Boolean))].join(', '), rs, up, todo, last: rs[rs.length - 1].date as string };
  }).filter(g => !q.trim() || (g.name + ' ' + g.activity).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.todo ? 1 : 0) - (a.todo ? 1 : 0) || (a.up.length ? 0 : 1) - (b.up.length ? 0 : 1) || (a.up[0]?.date ?? '').localeCompare(b.up[0]?.date ?? '') || b.last.localeCompare(a.last));
  const g = open ? list.find(x => x.k === open) ?? [...groups.entries()].map(([k, rs]) => ({ k, rs })).find(x => x.k === open) : null;
  const rows = (g?.rs ?? []) as Row[];
  const needs = rows.filter(r => RS_ORDER[r.status] != null && live(r)).sort((a, b) => RS_ORDER[a.status] - RS_ORDER[b.status] || a.date.localeCompare(b.date));
  const coming = rows.filter(r => r.date >= today && !needs.includes(r) && r.status !== 'Cancelled');
  const before = rows.filter(r => !needs.includes(r) && !coming.includes(r)).reverse();
  const first = rows[rows.length - 1];
  const line = (r: Row) => <tr key={r.id}>
    <td className="nowrap">{fmtDay(r.date)}<div className="muted">{time12(r.start_time)}–{time12(r.end_time)}</div></td>
    <td>{r.activity}</td>
    <td className="num">{r.total_php != null ? peso(r.total_php) : ''}</td>
    <td className="num">{peso(r.paid_php ?? 0)}</td>
    <td><Status s={r.status} />{r.status === 'Awaiting payment' && r.expires_at && Date.parse(r.expires_at) < Date.now() && <div className="muted">Not paid, released</div>}</td>
    <td className="act">{r.status === 'For verification' && <RentalCheck r={r} done={reload} />}
      {r.status !== 'Cancelled' && r.status !== 'For verification' && Number(r.total_php ?? 0) > Number(r.paid_php ?? 0) && <button className="btn ghost sm" onClick={() => markRentalPaid(r).then(reload)}>Mark paid</button>}
      <button className="btn ghost sm" onClick={() => setInv([r])}>Invoice</button>
      <button className="btn ghost sm" onClick={() => setEdit(r)}>Edit</button></td>
  </tr>;
  const table = (rs: Row[]) => <div className="tblwrap"><table className="tbl"><thead><tr><th>When</th><th>Activity</th><th>Total</th><th>Paid</th><th>Status</th><th aria-label="Actions" /></tr></thead><tbody>{rs.map(line)}</tbody></table></div>;
  return <>
    <div className="toolbar">
      <h3 className="h3 grow">Studio rentals</h3>
      <input className="search" type="search" placeholder="Search clients" value={q} onChange={e => setQ(e.target.value)} aria-label="Search clients" />
      <button className="btn sm" onClick={() => setEdit({ status: 'Confirmed', date: today })}><Icon name="plus" size={16} />Rental</button>
    </div>
    <div className="card flush tblwrap">
      {!list.length ? <div className="empty">No rentals yet.</div> :
        <table className="tbl clickrows"><thead><tr><th>Client</th><th>Next date</th><th>Upcoming</th><th>Booked</th><th>Paid</th><th aria-label="Status" /></tr></thead>
          <tbody>{list.map(c => <tr key={c.k} onClick={() => { setOpen(c.k); setPast(false); }} tabIndex={0} onKeyDown={e => e.key === 'Enter' && setOpen(c.k)} style={{ cursor: 'pointer' }}>
            <td className="wide"><b>{c.name}</b>{c.activity && c.activity.toLowerCase() !== c.name.toLowerCase() && <div className="muted">{c.activity}</div>}</td>
            <td className="nowrap">{c.up[0] ? <>{fmtDay(c.up[0].date)}<div className="muted">{time12(c.up[0].start_time)}–{time12(c.up[0].end_time)}</div></> : <span className="muted">Last: {fmtDay(c.last)}</span>}</td>
            <td className="num">{c.up.length} date{c.up.length === 1 ? '' : 's'}</td>
            <td className="num">{peso(money(c.rs, 'total_php'))}</td>
            <td className="num">{peso(money(c.rs, 'paid_php'))}</td>
            <td>{c.todo ? <span className="pill warn">{c.todo} to check</span> : null}</td>
          </tr>)}</tbody></table>}
    </div>
    <div className="small">{list.length} client{list.length === 1 ? '' : 's'} · tap a client to see all their dates</div>
    {open && first && <Dialog title={first.client_name || 'Rentals'} onClose={() => setOpen(null)}
      footer={<button className="btn sm" onClick={() => setEdit({ status: 'Confirmed', date: today, client_name: first.client_name, activity: first.activity, rate_per_hour_php: first.rate_per_hour_php })}><Icon name="plus" size={16} />Add dates for this client</button>}>
      <RenterCard rows={rows} money={money} live={live} onInvoice={setInv} />
      <div className="small" style={{ marginBottom: 12 }}>{coming.length + needs.length} upcoming or open</div>
      {needs.length > 0 && <><h4>Needs you</h4>{table(needs)}</>}
      <h4>Upcoming</h4>{coming.length ? table(coming) : <div className="small">No upcoming dates.</div>}
      {before.length > 0 && <><h4><button className="linkbtn" onClick={() => setPast(!past)}>{past ? 'Hide' : 'Show'} past and cancelled ({before.length})</button></h4>{past && table(before)}</>}
    </Dialog>}
    {inv && <SendInvoice rental={{ ids: inv.map(x => x.id), name: inv[0].client_name ?? 'Renter', email: [...rows, ...inv].map(x => x.requested_by).find(Boolean), balance: inv.reduce((n, x) => n + Number(x.total_php ?? 0) - Number(x.paid_php ?? 0), 0) }} onClose={() => setInv(null)} onSent={reload} />}
    {edit && <EditRecord table="studio_rentals" title="Rental" fields={F.studio_rentals} row={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
  </>;
}

// Cancel many classes at once: one day or a date range, all classes or only the ones ticked.
function CancelClasses({ from: f0, onClose, onDone }: { from: string; onClose: () => void; onDone: () => void }) {
  const [from, setFrom] = useState(f0); const [to, setTo] = useState(f0);
  const [reason, setReason] = useState(''); const [tell, setTell] = useState(true);
  const [off, setOff] = useState<string[]>([]); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const end = to < from ? from : to;
  const tooLong = addDays(from, 92) < end;
  const { data } = useLoad(`cancel:${from}:${end}`, async () => tooLong ? null : (await loadSchedule(from, end)).days);
  const all = Object.entries(data ?? {}).flatMap(([, cs]) => cs);
  const key = (c: ClassItem) => c.date + '|' + c.slotId;
  const pick = all.filter(c => !c.cancelled && !off.includes(key(c)));
  const day = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
  async function go() {
    if (!reason.trim()) return setMsg('Add a reason, like "Christmas break" or "Typhoon". Members and coaches see it.');
    if (!pick.length) return setMsg('No classes are ticked.');
    if (!confirm(`Cancel ${pick.length} class${pick.length === 1 ? '' : 'es'}?`)) return;
    setBusy(true); setMsg('');
    const now = new Date().toISOString();
    const { error } = await supabase.from('schedule_overrides').upsert(pick.map(c => ({ date: c.date, slot_id: c.slotId, status: 'Cancelled', reason: reason.trim(), updated_at: now })), { onConflict: 'date,slot_id' });
    if (error) { setBusy(false); return setMsg(error.message); }
    // Booked extra classes on those dates are cancelled too, so the session goes back to the package.
    let paid = 0;
    for (const d of [...new Set(pick.map(c => c.date))]) {
      const ids = pick.filter(c => c.date === d).map(c => c.slotId);
      const { data: b } = await supabase.from('class_bookings').update({ status: 'Cancelled' }).eq('date', d).in('slot_id', ids).eq('status', 'Booked').select('charge_id');
      paid += (b ?? []).filter(x => x.charge_id).length;
    }
    if (tell) {
      const dates = [...new Set(pick.map(c => c.date))].sort();
      const when = dates.length === 1 ? day(dates[0]) : `${day(dates[0])} to ${day(dates[dates.length - 1])}`;
      const whole = all.filter(c => !c.cancelled).length === pick.length;
      const list = whole ? `All classes on ${when} are cancelled.` : `These classes are cancelled:\n${pick.slice(0, 40).map(c => `- ${day(c.date)}, ${time12(c.start)}: ${titleCase(c.name)}`).join('\n')}${pick.length > 40 ? `\n- and ${pick.length - 40} more` : ''}`;
      await notify({ kind: 'push', roles: ['member', 'coach'], title: 'Class cancelled', body: `${whole ? 'No classes ' + when : pick.length + ' class' + (pick.length === 1 ? '' : 'es') + ' cancelled, ' + when}. ${reason.trim()}`, url: '/' });
      const [st, co] = await Promise.all([supabase.from('students').select('guardian_emails,student_emails').eq('active', true), supabase.from('coaches').select('email').eq('active', true)]);
      const to = [...new Set([...(st.data ?? []).flatMap(x => [...(x.guardian_emails ?? []), ...(x.student_emails ?? [])]), ...(co.data ?? []).map(x => x.email)].filter(Boolean).map(e => String(e).toLowerCase()))].filter(e => /@/.test(e) && !e.endsWith('.local'));
      if (to.length) await notify({ kind: 'email', to, subject: `Class cancelled: ${when}`, heading: whole ? `No classes ${when}` : 'Class cancelled',
        text: `${list}\n\nReason: ${reason.trim()}\n\nSee the updated schedule in the SHERO app.`, ctaLabel: 'See the schedule', ctaUrl: location.origin + '/member/schedule' });
    }
    setBusy(false);
    if (paid) alert(`${paid} paid class booking${paid === 1 ? ' was' : 's were'} on those dates. Check them under Bookings, then Class bookings, for refunds or credit.`);
    onDone();
  }
  const days = Object.entries(data ?? {}).filter(([, cs]) => cs.length);
  return <Dialog title="Cancel classes" onClose={onClose}
    footer={<><button className="btn ghost sm" onClick={onClose}>Close</button><button className="btn sm" disabled={busy || !pick.length} onClick={go}>{busy ? 'Cancelling…' : `Cancel ${pick.length} class${pick.length === 1 ? '' : 'es'}`}</button></>}>
    <div className="form">
      <div className="field"><label htmlFor="cc-f">From</label><input id="cc-f" type="date" value={from} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); setOff([]); }} /></div>
      <div className="field"><label htmlFor="cc-t">To (same day for one day)</label><input id="cc-t" type="date" min={from} value={end} onChange={e => { setTo(e.target.value); setOff([]); }} /></div>
      <div className="field full"><label htmlFor="cc-r">Reason</label><input id="cc-r" value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Christmas break, typhoon, national team selection" /></div>
      <div className="field full">
        {tooLong ? <div className="small">Pick up to 3 months at a time.</div> : !data ? <Loading /> : !days.length ? <div className="small">No classes in those dates.</div> : <>
          <div className="btns"><span className="lbl grow">Classes ({pick.length} ticked)</span>
            <button type="button" className="linkbtn" onClick={() => setOff([])}>Tick all</button>
            <button type="button" className="linkbtn" onClick={() => setOff(all.map(key))}>Untick all</button></div>
          <div className="cancellist">{days.map(([d, cs]) => <div key={d}>
            <label className="check"><input type="checkbox" checked={cs.filter(c => !c.cancelled).every(c => !off.includes(key(c)))}
              onChange={e => setOff(e.target.checked ? off.filter(k => !k.startsWith(d + '|')) : [...off, ...cs.map(key)])} /><b>{day(d)}</b> · all classes</label>
            {cs.map(c => <label key={key(c)} className="check sub"><input type="checkbox" disabled={c.cancelled} checked={!c.cancelled && !off.includes(key(c))}
              onChange={e => setOff(e.target.checked ? off.filter(k => k !== key(c)) : [...off, key(c)])} />{time12(c.start)} · {titleCase(c.name)}{c.cancelled ? ' · already cancelled' : ''}</label>)}
          </div>)}</div></>}
      </div>
      <label className="check full"><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} />Tell members and coaches (app notification and email)</label>
      {msg && <div className="notice change full" role="alert"><p>{msg}</p></div>}
    </div>
  </Dialog>;
}
