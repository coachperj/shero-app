import { notify } from '../../../lib/notify';
import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { manilaToday, peso, time12 } from '../../../lib/format';
import { addDays, loadSchedule } from '../../../lib/schedule';
import { useLookups, type CoachL } from '../../../lib/lookups';
import Records, { coachName, coachNames, Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab, useView, Views, type Alias } from '../../../components/SubTabs';
import { PrivateApprove } from './Schedule';
import Loading from '../../../components/Loading';
import Dialog from '../../../components/Dialog';
import { F } from '../fields';
import { titleCase } from '../ClassList';
import SubConflicts from '../SubConflicts';

const TABS = ['Coaches', 'Requests', 'Attendance & payroll'];
const AV = ['Attendance', 'Payroll'], RV = ['Leave & availability', 'Substitutes', 'To-dos'];
const ALIAS: Alias = { 'Coach attendance': ['Attendance & payroll', 'Attendance'], Payroll: ['Attendance & payroll', 'Payroll'], Substitutes: ['Requests', 'Substitutes'], 'To-dos': ['Requests', 'To-dos'] };

export default function Coaches() {
  const [t, setT] = useSubTab(TABS, ALIAS);
  const [av, setAv] = useView(AV, ALIAS);
  const [rv, setRv] = useView(RV, ALIAS);
  return <>
    <div><div className="eyebrow">Coaches</div><h2 className="h">{t === 'Coaches' ? 'Coaches & scheduling' : t === 'Attendance & payroll' ? av : t === 'Requests' ? rv : t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} />
    {t === 'Attendance & payroll' && <Views views={AV} cur={av} set={setAv} />}
    {t === 'Requests' && <Views views={RV} cur={rv} set={setRv} />}
    {t === 'Coaches' && <Records table="coaches" title="Coach profiles" fields={F.coaches} addLabel="Coach" cacheKey="rec:coaches"
      defaults={{ active: true, pay_basis: 'per_session', qualifications: ['Sparring', 'Beginners', 'Poomsae'] }} order={[{ col: 'name' }]}
      columns={[
        { label: 'Coach', render: r => <b><i className="dot" style={{ background: r.color ?? '#ccc' }} />{r.name}</b> },
        { label: 'Pay', render: r => payText(r as CoachL) },
        { label: 'Email', render: r => <span className="muted">{r.email ?? 'No sign-in yet'}</span> },
        { label: 'Qualifications', render: r => <span className="muted">{(r.qualifications ?? []).join(', ')}</span> },
        { label: 'Active', render: r => r.active ? <Status s="Yes" /> : <Status s="No" /> },
      ]} />}
    {t === 'Requests' && rv === 'Leave & availability' && <CoachRequests />}
    {t === 'Requests' && rv === 'Substitutes' && <SubConflicts />}
    {t === 'Requests' && rv === 'Substitutes' && <Records table="schedule_overrides" title="Subs and one-day changes" noAdd cacheKey="rec:subs"
      fields={[{ key: 'reason', label: 'Reason', full: true }]}
      filter={q => q.gte('date', addDays(manilaToday(), -30))} order={[{ col: 'date' }]}
      search={(r, L) => coachName(L, r.head_coach_id) + r.status + r.reason}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'Class', render: (r, L) => titleCase(r.edit_name || L.slots.find(s => s.id === r.slot_id)?.class_name || '') },
        { label: 'Regular coach', render: (r, L) => coachName(L, L.slots.find(s => s.id === r.slot_id)?.head_coach_id) },
        { label: 'Now', render: (r, L) => r.status === 'Cancelled' ? '—' : [coachName(L, r.head_coach_id), coachNames(L, r.assistant_coach_ids)].filter(Boolean).join(' · ') },
        { label: 'Status', render: r => <Status s={r.status} /> },
        { label: 'Reason', render: r => <span className="muted">{r.reason}</span> },
      ]} />}
    {t === 'Requests' && rv === 'To-dos' && <Records table="coach_todos" title="Coach to-dos" addLabel="To-do" cacheKey="rec:todos" order={[{ col: 'created_at', asc: false }]} filter={q => q.neq('coach_ids', '{}')}
      fields={[
        { key: 'title', label: 'To-do', required: true, full: true },
        { key: 'notes', label: 'Details', type: 'textarea' },
        { key: 'due_date', label: 'Due date', type: 'date' },
        { key: 'coach_ids', label: 'For these coaches (each ticks it off for themselves)', type: 'coaches', required: true },
      ]}
      defaults={{ coach_ids: [], done_by: [] }}
      beforeSave={async (r, isNew) => isNew ? { ...r, created_by: (await supabase.auth.getUser()).data.user?.email } : r}
      search={(r, L) => r.title + coachNames(L, r.coach_ids)}
      empty="No to-dos yet. Add one and pick the coaches it's for. Coaches can add their own too."
      columns={[
        { label: 'To-do', render: r => <><b>{r.title}</b>{r.notes ? <div className="muted">{String(r.notes).slice(0, 80)}</div> : null}</> },
        { label: 'Due', render: r => r.due_date ?? '', className: 'nowrap' },
        { label: 'For', render: (r, L) => coachNames(L, r.coach_ids) },
        { label: 'Done', render: (r, L) => { const d = (r.coach_ids ?? []).filter((c: string) => (r.done_by ?? []).includes(c));
          return <span title={coachNames(L, d)}><Status s={d.length === (r.coach_ids ?? []).length ? 'Completed' : `${d.length} of ${(r.coach_ids ?? []).length}`} /></span>; } },
        { label: 'Added by', render: r => <span className="muted">{r.created_by}</span> },
      ]} />}
    {t === 'Attendance & payroll' && av === 'Attendance' && <CoachAttendance />}
    {t === 'Attendance & payroll' && av === 'Payroll' && <Payroll />}
  </>;
}

const payText = (c: CoachL) => (c.pay_basis === 'unpaid' ? 'Not paid' : c.pay_basis === 'monthly_fixed' ? `${peso(c.monthly_rate_php)} / month, fixed` : c.pay_basis === 'monthly' ? `${peso(c.monthly_rate_php)} / month`
  : c.pay_basis === 'hourly_tiered' ? `${peso(c.first_hour_rate_php)} first hour, ${peso(c.next_hour_rate_php)} each next` : `${peso(c.rate_per_session_php)} / session`) + (c.private_rate_php != null && c.pay_basis !== 'unpaid' ? ` · private ${peso(c.private_rate_php)}` : '');

function CoachRequests() {
  const decide = (table: string, id: string, status: string, col = 'status') => async (reload: () => void) => {
    const patch: Row = { [col]: status }; if (table === 'leave_requests') patch.reviewed_at = new Date().toISOString();
    const { error } = await supabase.from(table).update(patch).eq('id', id); if (error) alert(error.message); reload();
    if (!error) { // let the coach know on their phone
      const { data: r } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
      const { data: c } = r?.coach_id || r?.head_coach_id ? await supabase.from('coaches').select('email').eq('id', r.coach_id ?? r.head_coach_id).maybeSingle() : { data: null };
      const to = [c?.email, r?.created_by].filter(Boolean) as string[];
      const what = table === 'leave_requests' ? 'leave' : table === 'availability_rules' ? 'schedule preference' : 'private class';
      if (to.length) notify({ kind: 'push', emails: [...new Set(to)], title: `Your ${what} request`, body: `${status === 'Scheduled' ? 'Approved' : status}`, url: '/coach/requests' });
    }
  };
  return <>
    <Records table="leave_requests" title="Leave" fields={F.leave_requests} addLabel="Leave" defaults={{ status: 'Approved', start_date: manilaToday(), end_date: manilaToday() }}
      order={[{ col: 'start_date', asc: false }]} empty="No leave requests."
      actions={(r, reload) => r.status === 'Pending' ? <><button className="btn sm" onClick={() => decide('leave_requests', r.id, 'Approved')(reload)}>Approve</button>
        <button className="btn ghost sm" onClick={() => decide('leave_requests', r.id, 'Declined')(reload)}>Decline</button></> : null}
      columns={[
        { label: 'Coach', render: (r, L) => <b>{coachName(L, r.coach_id)}</b> },
        { label: 'Dates', render: r => `${r.start_date} – ${r.end_date}`, className: 'nowrap' },
        { label: 'Reason', render: r => r.reason },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />
    <Records table="availability_rules" title="Schedule preferences" fields={F.availability_rules} addLabel="Preference" cacheKey="rec:avail"
      defaults={{ approval_status: 'Approved', status: 'Unavailable', active: true, days_of_week: [] }} order={[{ col: 'start_date', asc: false }]} empty="No schedule preferences."
      actions={(r, reload) => r.approval_status === 'Pending' ? <><button className="btn sm" onClick={() => decide('availability_rules', r.id, 'Approved', 'approval_status')(reload)}>Approve</button>
        <button className="btn ghost sm" onClick={() => decide('availability_rules', r.id, 'Declined', 'approval_status')(reload)}>Decline</button></> : null}
      columns={[
        { label: 'Coach', render: (r, L) => <b>{coachName(L, r.coach_id)}</b> },
        { label: 'Is', render: r => r.status },
        { label: 'Days', render: r => (r.days_of_week ?? []).map((d: number) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ') },
        { label: 'Dates', render: r => `${r.start_date} – ${r.end_date}`, className: 'nowrap' },
        { label: 'Approval', render: r => <Status s={r.approval_status} /> },
      ]} />
    <Records table="private_classes" title="Private class requests" noAdd fields={F.private_classes} cacheKey="rec:privreq"
      filter={q => q.in('status', ['Pending', 'Declined by coach'])} order={[{ col: 'date' }]} empty="No private class requests waiting for you."
      actions={(r, reload) => <PrivateApprove r={r} done={reload} />}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'Time', render: r => `${time12(r.start_time)}–${time12(r.end_time)}`, className: 'nowrap' },
        { label: 'Title', render: r => r.class_name },
        { label: 'Coach', render: (r, L) => coachName(L, r.head_coach_id) },
      ]} />
  </>;
}

// Mark which coaches worked each class, private class and extra training (feeds payroll), and see GPS time logs for the day.
type Sess = { key: string; slotId: string | null; privateId: string | null; name: string; start: string; end: string; head: string | null; assistants: string[]; kind: string; status?: string };
function CoachAttendance() {
  const L = useLookups();
  const [date, setDate] = useState(manilaToday());
  const { data, refresh } = useLoad('catt:' + date, async () => {
    const [sched, priv, att, logs] = await Promise.all([
      loadSchedule(date, date),
      supabase.from('private_classes').select('id,class_name,session_type,start_time,end_time,head_coach_id,assistant_coach_ids,status,student_name').eq('date', date).in('status', ['Scheduled', 'Completed', 'Confirmed']),
      supabase.from('coach_attendance').select('id,slot_id,private_id,coach_id,status').eq('date', date),
      supabase.from('coach_time_logs').select('coach_id,time_in,time_out').eq('date', date),
    ]);
    const classes: Sess[] = (sched.days[date] ?? []).filter(c => !c.cancelled).map(c => ({ key: 's' + c.slotId, slotId: c.slotId, privateId: null, name: titleCase(c.name), start: c.start, end: c.end, head: c.head, assistants: c.assistants, kind: c.special ? 'Special class' : 'Class' }));
    for (const p of priv.data ?? []) classes.push({ key: 'p' + p.id, slotId: null, privateId: p.id, name: p.class_name || (p.student_name ? 'Private · ' + p.student_name : 'Private class'), start: p.start_time, end: p.end_time,
      head: p.head_coach_id, assistants: p.assistant_coach_ids ?? [], kind: String(p.session_type ?? '').toLowerCase().startsWith('extra') ? 'Extra training' : 'Private class', status: p.status });
    classes.sort((x, y) => String(x.start).localeCompare(String(y.start)));
    return { classes, att: att.data ?? [], logs: logs.data ?? [] };
  });
  if (!L.data) return <Loading />;
  const find = (c: Sess, id: string) => data?.att.find(a => a.coach_id === id && (c.privateId ? a.private_id === c.privateId : a.slot_id === c.slotId && !a.private_id));
  async function mark(c: Sess, coach_id: string, status: string) {
    const old = find(c, coach_id);
    const { error } = old ? await supabase.from('coach_attendance').update({ status }).eq('id', old.id)
      : await supabase.from('coach_attendance').insert({ date, slot_id: c.slotId, private_id: c.privateId, coach_id, status });
    if (error) return alert(error.message);
    // A private class or extra training the coach worked counts as done, so it shows in payroll.
    if (c.privateId && c.status === 'Scheduled' && ['Present', 'Late', 'Substitute'].includes(status)) await supabase.from('private_classes').update({ status: 'Completed' }).eq('id', c.privateId);
    refresh();
  }
  const t = (x?: string | null) => x ? new Date(x).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }) : '—';
  return <>
    <div className="toolbar"><input type="date" className="search" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" />
      <button className="btn ghost sm" disabled={!data} onClick={async () => {
        for (const c of data!.classes) for (const id of [c.head, ...c.assistants].filter(Boolean) as string[])
          if (!find(c, id)) await supabase.from('coach_attendance').insert({ date, slot_id: c.slotId, private_id: c.privateId, coach_id: id, status: 'Present' });
        const done = data!.classes.filter(c => c.privateId && c.status === 'Scheduled').map(c => c.privateId!);
        if (done.length) await supabase.from('private_classes').update({ status: 'Completed' }).in('id', done);
        refresh();
      }}>Mark everyone present</button></div>
    <div className="grid2">
      <div className="card flush">{!data ? <Loading /> : data.classes.length === 0 ? <div className="empty">No classes this day.</div> :
        <div className="list">{data.classes.flatMap(c => [c.head, ...c.assistants].filter(Boolean).map(id => {
          const cur = find(c, id!)?.status;
          return <div className="item" key={c.key + id} style={{ flexWrap: 'wrap', rowGap: 8 }}>
            <div className="grow" style={{ flex: '1 1 100%' }}><div className="title">{coachName(L.data!, id)}</div><div className="sub" style={{ whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip' }}>{time12(c.start)}–{time12(c.end)} · {c.name}{c.kind !== 'Class' ? ' · ' + c.kind : ''}{id === c.head ? ' · head' : ' · assistant'}</div></div>
            <div className="chips" style={{ flex: '1 1 100%' }}>{['Present', 'Late', 'Absent', 'Substitute'].map(s => <button key={s} className="chip" aria-pressed={cur === s} onClick={() => mark(c, id!, s)}>{s}</button>)}</div>
          </div>;
        }))}</div>}</div>
      <div className="card"><b>GPS time logs</b>{!data ? null : data.logs.length === 0 ? <div className="small">No time-ins recorded this day.</div> :
        <div className="list">{data.logs.map((g, i) => <div className="item" key={i}><div className="grow title">{coachName(L.data!, g.coach_id)}</div>
          <div className="amt">{t(g.time_in)}<small>to {t(g.time_out)}</small></div></div>)}</div>}</div>
    </div>
  </>;
}

type Line = { date: string; name: string; start: string; end: string; hours: number; type: string; role: string; amount: number | null };
const fmtD = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const h = (n: number) => (Math.round(n * 100) / 100).toString();

// One coach's payroll, class by class.
// Manual payroll adjustments (bonus, allowance, deduction): saved on payroll_runs.adjustments and included in total_php.
type Adj = { label: string; amount: number };
const signed = (n: number) => (n < 0 ? '−' : '+') + peso(Math.abs(n));

function PayDetail({ r, start, end, onClose, onAdjust }: { r: { c: { name: string; pay_basis?: string | null; monthly_rate_php?: number | null }; total: number | null; lines: Line[]; adj: Adj[]; saved?: Row }; start: string; end: string; onClose: () => void; onAdjust?: (list: Adj[]) => Promise<void> }) {
  const [label, setLabel] = useState(''); const [amt, setAmt] = useState(''); const [kind, setKind] = useState<'add' | 'deduct'>('add'); const [busy, setBusy] = useState(false);
  const locked = r.saved?.status === 'Paid';
  async function change(list: Adj[]) { if (!onAdjust) return; setBusy(true); await onAdjust(list); setBusy(false); }
  const hours = r.lines.reduce((n, l) => n + l.hours, 0);
  const monthly = r.c.pay_basis === 'monthly' || r.c.pay_basis === 'monthly_fixed';
  function csv() {
    const rows = [['Date', 'Class', 'Time', 'Hours', 'Type', 'Role', 'Amount (PHP)'], ...r.lines.map(l => [l.date, titleCase(l.name), `${time12(l.start)}-${time12(l.end)}`, h(l.hours), l.type, l.role, l.amount == null ? 'Monthly' : String(l.amount)]),
      ...(monthly ? [['', 'Monthly rate', '', '', '', '', String(r.c.monthly_rate_php ?? '')]] : []), ...r.adj.map(a => ['', 'Adjustment: ' + a.label, '', '', '', '', String(a.amount)]), ['', 'Total', '', h(hours), '', '', r.total == null ? '' : String(r.total)]];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map(x => x.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = `payroll-${r.c.name.replace(/\s+/g, '-')}-${start}-to-${end}.csv`; a.click();
  }
  return <Dialog title={`${r.c.name} · ${fmtD(start)} to ${fmtD(end)}`} onClose={onClose}
    footer={<><button className="btn ghost" onClick={csv}>Download for Excel</button><button className="btn" onClick={onClose}>Done</button></>}>
    {r.lines.length === 0 && !r.adj.length ? <div className="empty">No paid classes in this period yet.</div> :
      <div className="tblwrap"><table className="tbl"><thead><tr><th>Date</th><th>Class</th><th>Time</th><th className="num">Hours</th><th>Type</th><th className="num">Amount</th></tr></thead>
        <tbody>{r.lines.map((l, i) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{fmtD(l.date)}</td><td>{titleCase(l.name)}{l.role === 'Assistant' ? <span className="muted"> · assistant</span> : ''}</td>
          <td style={{ whiteSpace: 'nowrap' }}>{time12(l.start)}–{time12(l.end)}</td><td className="num">{h(l.hours)}</td><td className="muted">{l.type}</td>
          <td className="num">{l.amount == null ? <span className="muted">Monthly</span> : peso(l.amount)}</td></tr>)}
          {monthly && <tr><td /><td><b>Monthly rate</b></td><td /><td /><td /><td className="num">{r.total == null ? 'Full month only' : peso(Number(r.c.monthly_rate_php ?? 0))}</td></tr>}
          {r.adj.map((a, i) => <tr key={'a' + i}><td /><td>Adjustment: {a.label}</td><td /><td /><td className="muted">Manual</td><td className="num">{signed(a.amount)}</td></tr>)}
          <tr><td /><td><b>Total · {r.lines.length} {r.lines.length === 1 ? 'class' : 'classes'}</b></td><td /><td className="num"><b>{h(hours)}</b></td><td /><td className="num"><b>{r.total == null ? '—' : peso(r.total)}</b></td></tr></tbody></table></div>}
    {onAdjust && <div className="card" style={{ marginTop: 12 }}>
      <b>Manual adjustments</b>
      {r.adj.length > 0 && <div className="list">{r.adj.map((a, i) => <div className="item" key={i}><div className="grow">{a.label}</div><b className="num">{signed(a.amount)}</b>
        {!locked && <button className="btn ghost sm" disabled={busy} aria-label={'Remove ' + a.label} onClick={() => change(r.adj.filter((_, j) => j !== i))}>Remove</button>}</div>)}</div>}
      {locked ? <div className="small muted">This payroll is already paid, so adjustments are locked.</div> : r.total == null ? <div className="small muted">Monthly coaches can be adjusted when the dates cover the full month.</div> : <>
        <div className="form">
          <div className="field"><label htmlFor="adj-k">Type</label><select id="adj-k" value={kind} onChange={e => setKind(e.target.value as 'add' | 'deduct')}><option value="add">Add (bonus, allowance)</option><option value="deduct">Deduct (cash advance, etc.)</option></select></div>
          <div className="field"><label htmlFor="adj-a">Amount (₱)</label><input id="adj-a" type="number" inputMode="decimal" min="0" step="0.01" value={amt} onChange={e => setAmt(e.target.value)} /></div>
          <div className="field full"><label htmlFor="adj-l">Reason (shows on the payslip)</label><input id="adj-l" value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Christmas bonus, transport allowance, cash advance" /></div>
        </div>
        <div className="row"><span className="grow small muted">Saves this coach's payroll as a draft if it isn't saved yet.</span>
          <button className="btn sm" disabled={busy || !label.trim() || !(Number(amt) > 0)} onClick={async () => {
            await change([...r.adj, { label: label.trim().slice(0, 80), amount: (kind === 'deduct' ? -1 : 1) * Math.round(Number(amt) * 100) / 100 }]); setLabel(''); setAmt(''); }}>{busy ? 'Saving…' : 'Add adjustment'}</button></div></>}
    </div>}
  </Dialog>;
}

// Same rules as the old payroll: regular classes count when the coach was marked Present/Late/Substitute (or timed in by GPS that day);
// privates and extra training count when Completed, paid at their coach rate; fixed monthly coaches are paid for full months.
export function Payroll({ readOnly }: { readOnly?: boolean }) {
  const L = useLookups();
  const today = manilaToday();
  const [detail, setDetail] = useState('');
  const [start, setStart] = useState(today.slice(0, 8) + '01');
  const [end, setEnd] = useState(() => { const d = new Date(today.slice(0, 8) + '01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return addDays(d.toISOString().slice(0, 10), -1); });
  const { data, refresh } = useLoad(`pay:${start}:${end}`, async () => {
    const [sched, att, logs, priv, runs] = await Promise.all([
      loadSchedule(start, end),
      supabase.from('coach_attendance').select('date,slot_id,private_id,coach_id,status').gte('date', start).lte('date', end),
      supabase.from('coach_time_logs').select('date,coach_id').gte('date', start).lte('date', end).not('time_in', 'is', null),
      supabase.from('private_classes').select('*').gte('date', start).lte('date', end).eq('status', 'Completed'),
      supabase.from('payroll_runs').select('*').eq('period_start', start).eq('period_end', end),
    ]);
    return { sched, att: att.data ?? [], logs: logs.data ?? [], priv: priv.data ?? [], runs: runs.data ?? [] };
  });
  if (!L.data || !data) return <Loading />;
  const fullMonth = start.endsWith('-01') && start.slice(0, 7) === end.slice(0, 7) && addDays(end, 1).endsWith('-01');
  const worked = new Set(data.att.filter(a => !a.private_id && ['Present', 'Late', 'Substitute'].includes(a.status)).map(a => a.date + a.slot_id + a.coach_id));
  const pvMarked = new Set(data.att.filter(a => a.private_id).map(a => a.private_id));
  const pvWorked = new Set(data.att.filter(a => a.private_id && ['Present', 'Late', 'Substitute'].includes(a.status)).map(a => a.private_id + a.coach_id));
  const timedIn = new Set(data.logs.map(l => l.date + l.coach_id));
  const mins = (a: string, b: string) => { const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); return h2 * 60 + m2 - h1 * 60 - m1; };
  const rows = L.data.coaches.filter(c => c.active && c.pay_basis !== 'unpaid').map(c => {
    let regular = 0, pay = 0, priv = 0, extra = 0, act = 0, special = 0, specialPay = 0;
    const dayMins: Record<string, number> = {};
    const fixed = c.pay_basis === 'monthly_fixed', monthlyPay = fixed || c.pay_basis === 'monthly';
    const tier = (m: number) => m <= 0 ? 0 : Number(c.first_hour_rate_php ?? 0) + Math.max(0, Math.ceil((m - 60) / 60)) * Number(c.next_hour_rate_php ?? 0);
    const lines: Line[] = [];
    const hrs = (a: string, b: string) => mins(a.slice(0, 5), b.slice(0, 5)) / 60;
    for (const [d, list] of Object.entries(data.sched.days)) for (const k of list) {
      if (k.cancelled || !(k.head === c.id || k.assistants.includes(c.id))) continue;
      if (!worked.has(d + k.slotId + c.id) && !timedIn.has(d + c.id)) continue;
      const role = k.head === c.id ? 'Head' : 'Assistant';
      // Monthly fixed: classes are listed but nothing is added on top of the monthly amount.
      if (k.special) { const amt = fixed ? null : Number((k.head === c.id ? k.headRate : k.assistantRate) ?? 0); special++; specialPay += amt ?? 0;
        lines.push({ date: d, name: k.name, start: k.start, end: k.end, hours: hrs(k.start, k.end), type: 'Special class', role, amount: amt }); continue; }
      regular++;
      let amt: number | null = null;
      // Hourly: the first hour of the DAY is the first-hour rate, every hour after it that day (same or next class) is the next-hour rate.
      if (c.pay_basis === 'hourly_tiered') { const before = dayMins[d] ?? 0, m = mins(k.start, k.end); dayMins[d] = before + m; amt = tier(before + m) - tier(before); }
      else if (!monthlyPay) amt = Number(c.rate_per_session_php ?? 0);
      pay += amt ?? 0;
      lines.push({ date: d, name: k.name, start: k.start, end: k.end, hours: hrs(k.start, k.end), type: 'Class', role, amount: amt });
    }
    for (const p of data.priv) if ((p.head_coach_id === c.id || (p.assistant_coach_ids ?? []).includes(c.id)) && (!pvMarked.has(p.id) || pvWorked.has(p.id + c.id))) {
      const isExtra = String(p.session_type).toLowerCase().startsWith('extra');
      const head = p.head_coach_id === c.id;
      // Private classes: the coach's own fixed private rate (head or assistant). Extra training, or a coach with no private rate set: the session's own rates.
      const amt = fixed ? null : !isExtra && c.private_rate_php != null ? Number(c.private_rate_php) : Number((head ? p.coach_rate_php : p.assistant_rate_php ?? p.coach_rate_php) ?? 0);
      if (isExtra) extra++; else priv++; act += amt ?? 0;
      lines.push({ date: p.date, name: p.class_name ?? 'Private class', start: p.start_time, end: p.end_time, hours: p.start_time && p.end_time ? hrs(p.start_time, p.end_time) : 0,
        type: isExtra ? 'Extra training' : 'Private class', role: head ? 'Head' : 'Assistant', amount: amt });
    }
    lines.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
    const saved = data.runs.find(r => r.coach_id === c.id);
    const adj = (Array.isArray(saved?.adjustments) ? saved.adjustments : []) as Adj[];
    const adjSum = adj.reduce((n, a) => n + Number(a.amount || 0), 0);
    const base = monthlyPay ? (fullMonth ? Number(c.monthly_rate_php ?? 0) + act + specialPay : null) : pay + act + specialPay;
    const total = base == null ? null : base + adjSum;
    return { c, regular, special, specialPay, priv, extra, total, base, adj, adjSum, lines, saved, start, end };
  });
  type R = typeof rows[number];
  const runRow = (r: R) => ({ period_start: start, period_end: end, coach_id: r.c.id, regular_sessions: r.regular, private_sessions: r.priv, extra_sessions: r.extra, special_sessions: r.special, special_php: r.specialPay,
    pay_basis: r.c.pay_basis, rate_php: r.c.pay_basis === 'monthly' || r.c.pay_basis === 'monthly_fixed' ? r.c.monthly_rate_php : r.c.rate_per_session_php ?? r.c.first_hour_rate_php, total_php: r.total, status: 'Draft' });
  // Add or remove a manual adjustment for one coach; the total follows.
  async function adjust(r: R, list: Adj[]) {
    if (r.base == null) return;
    const total_php = r.base + list.reduce((n, a) => n + Number(a.amount || 0), 0);
    const { error } = r.saved ? await supabase.from('payroll_runs').update({ adjustments: list, total_php }).eq('id', r.saved.id)
      : await supabase.from('payroll_runs').insert({ ...runRow(r), adjustments: list, total_php });
    if (error) alert(error.message);
    refresh();
  }
  async function save() {
    const pay = rows.filter(r => r.total != null);
    if (pay.some(r => r.saved?.status === 'Approved' || r.saved?.status === 'Paid')) return alert('Some coaches already have approved or paid payroll for this period.');
    for (const r of pay) {
      const row = { period_start: start, period_end: end, coach_id: r.c.id, regular_sessions: r.regular, private_sessions: r.priv, extra_sessions: r.extra, special_sessions: r.special, special_php: r.specialPay,
        pay_basis: r.c.pay_basis, rate_php: r.c.pay_basis === 'monthly' || r.c.pay_basis === 'monthly_fixed' ? r.c.monthly_rate_php : r.c.rate_per_session_php ?? r.c.first_hour_rate_php, total_php: r.total, status: 'Draft' };
      const { error } = r.saved ? await supabase.from('payroll_runs').update(row).eq('id', r.saved.id) : await supabase.from('payroll_runs').insert(row);
      if (error) return alert(error.message);
    }
    refresh();
  }
  async function approve() { await supabase.from('payroll_runs').update({ status: 'Approved' }).eq('period_start', start).eq('period_end', end).eq('status', 'Draft'); refresh(); }
  const sum = rows.reduce((n, r) => n + (r.total ?? 0), 0);
  const open = rows.find(r => r.c.id === detail);
  const [paying, setPaying] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [one, setOne] = useState('');
  const oneRow = rows.find(r => r.c.id === one);
  // One coach: save their figures (unless already approved/paid), then mark paid and email the payslip.
  async function sendOne(r: R, paidOn: string, method: string) {
    let id = r.saved?.id as string | undefined;
    if (!id) {
      const ins = await supabase.from('payroll_runs').insert({ ...runRow(r), adjustments: r.adj }).select('id').single();
      if (ins.error) throw ins.error; id = ins.data.id;
    } else if (r.saved?.status === 'Draft') {
      const up = await supabase.from('payroll_runs').update({ ...runRow(r), adjustments: r.adj }).eq('id', id);
      if (up.error) throw up.error;
    }
    const { error } = await supabase.from('payroll_runs').update({ status: 'Paid', paid_on: paidOn, paid_method: method }).eq('id', id);
    if (error) throw error;
    return await payslip(id!, payLines(r)) as { ok?: boolean; reason?: string } | null;
  }
  const approved = rows.filter(r => r.saved?.status === 'Approved' || r.saved?.status === 'Paid');
  return <>
    <div className="toolbar">
      <input type="date" className="search" value={start} onChange={e => setStart(e.target.value)} aria-label="From" />
      <input type="date" className="search" value={end} onChange={e => setEnd(e.target.value)} aria-label="To" />
      <span className="grow" /><b className="num">{peso(sum)}</b>
      <button className="btn ghost sm" onClick={() => setPreviewing(true)}>Preview payslips</button>
      {!readOnly && <><button className="btn ghost sm" onClick={save}>Save as draft</button>
      <button className="btn sm" disabled={!data.runs.length} onClick={approve}>Approve</button>
      <button className="btn sm" disabled={!approved.length} title="Approve payroll first" onClick={() => setPaying(true)}>Mark paid and send payslips</button></>}
    </div>
    <div className="card flush tblwrap"><table className="tbl"><thead><tr><th>Coach</th><th>Basis</th><th>Classes</th><th>Special classes</th><th>Special pay</th><th>Private</th><th>Extra</th><th>Adjustments</th><th>Total</th><th>Saved</th>{!readOnly && <th>Payslip</th>}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.c.id}><td><button className="linkbtn" onClick={() => setDetail(r.c.id)} title="See the details"><b><i className="dot" style={{ background: r.c.color ?? '#ccc' }} />{r.c.name}</b></button></td><td className="muted">{payText(r.c)}</td>
        <td className="num">{r.regular}</td><td className="num">{r.special}</td><td className="num">{r.specialPay ? peso(r.specialPay) : ''}</td><td className="num">{r.priv}</td><td className="num">{r.extra}</td><td className="num">{r.adj.length ? signed(r.adjSum) : ''}</td>
        <td className="num"><b>{r.total == null ? 'Full month only' : peso(r.total)}</b></td><td><Status s={r.saved?.status} />{r.saved?.payslip_sent_at && <div className="muted small">Payslip sent</div>}</td>
        {!readOnly && <td>{r.total != null && <button className="btn ghost sm" onClick={() => setOne(r.c.id)}>{r.saved?.payslip_sent_at ? 'Send again' : 'Preview & send'}</button>}</td>}</tr>)}</tbody></table></div>
    {open && <PayDetail r={open} start={start} end={end} onClose={() => setDetail('')} onAdjust={readOnly ? undefined : list => adjust(open, list)} />}
    {previewing && <PayslipPreview rows={rows.filter(r => r.total != null)} onClose={() => setPreviewing(false)} />}
    {oneRow && <OneSlip r={oneRow} onClose={() => setOne('')} send={(d, m) => sendOne(oneRow, d, m)} onDone={() => { setOne(''); refresh(); }} />}
    {paying && <Payslips rows={approved} onClose={() => setPaying(false)} onDone={() => { setPaying(false); refresh(); }} />}
    <div className="small">Tap a coach to see each class, the hours and the pay, and to add a manual adjustment (bonus, allowance or deduction). Classes count when the coach is marked Present, Late or Substitute in Coach attendance, or timed in by GPS that day. Privates and extra training count when marked Completed. Special classes (like Pebble Brook) are paid at their own head and assistant rates, on top of a monthly coach's pay.</div>
  </>;
}

// The payslip email ("Payroll for December 2026") comes from its own small function.
async function payslip(run_id: string, lines: { label: string; amount: string }[]) {
  const { data, error } = await supabase.functions.invoke('payslip', { body: { run_id, lines } });
  return error ? { ok: false, reason: error.message } : data;
}

// Mark approved payroll as paid and email each coach a payslip with their class-by-class breakdown.
type PayRow = { c: { id: string; name: string; email?: string | null; pay_basis?: string | null; monthly_rate_php?: number | null }; total: number | null; lines: Line[]; adj: Adj[]; saved?: Row; start: string; end: string };
// "December 2026" for a whole month, otherwise "Dec 1, 2026 to Dec 15, 2026" (same wording as the email).
const payLabel = (ps: string, pe: string) => {
  const last = new Date(Date.UTC(+pe.slice(0, 4), +pe.slice(5, 7), 0)).getUTCDate();
  const d = (x: string) => new Date(x + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return ps.slice(0, 7) === pe.slice(0, 7) && ps.endsWith('-01') && +pe.slice(8, 10) === last
    ? new Date(ps + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : `${d(ps)} to ${d(pe)}`;
};
const payLines = (r: PayRow) => {
  const out = r.lines.map(l => ({ label: `${fmtD(l.date)} · ${titleCase(l.name)}${l.role === 'Assistant' ? ' (assistant)' : ''} · ${time12(l.start)}–${time12(l.end)}`, amount: l.amount == null ? 'Monthly' : peso(l.amount) }));
  if (r.c.pay_basis === 'monthly' || r.c.pay_basis === 'monthly_fixed') out.unshift({ label: 'Monthly rate', amount: peso(Number(r.c.monthly_rate_php ?? 0)) });
  for (const a of r.adj) out.push({ label: 'Adjustment: ' + a.label, amount: signed(Number(a.amount)) });
  return out;
};
// The payslip each coach will get by email, shown in the app.
function PayslipCards({ rows, paid }: { rows: PayRow[]; paid?: string }) {
  return <>{rows.map(r => <div className="card full" key={r.c.id}>
    <div className="small muted">To: {r.c.email || 'no email on file (will not be sent)'}</div>
    <div className="eyebrow">Payslip</div><b style={{ fontSize: '1.1rem' }}>Payroll for {payLabel(String(r.saved?.period_start ?? r.start).slice(0, 10), String(r.saved?.period_end ?? r.end).slice(0, 10))}</b>
    <div className="small">Hi Coach {r.c.name.replace(/^Coach\s+/i, '')}, your pay for this period has been sent.{paid ? ' ' + paid : ''}</div>
    <div className="list">{payLines(r).map((l, i) => <div className="item" key={i}><div className="grow small">{l.label}</div><span className="num small">{l.amount}</span></div>)}
      <div className="item"><div className="grow"><b>Total paid</b></div><b className="num">{r.total == null ? '—' : peso(r.total)}</b></div></div>
  </div>)}</>;
}
// Before approving: look at every payslip (nothing is saved or sent).
function PayslipPreview({ rows, onClose }: { rows: PayRow[]; onClose: () => void }) {
  return <Dialog title="Preview payslips" onClose={onClose} footer={<button className="btn sm" onClick={onClose}>Done</button>}>
    <div className="form"><div className="small full">This is what each coach will get by email when you mark payroll paid. Nothing is saved or sent from here. To change an amount, tap the coach's name and add a manual adjustment.</div>
      {rows.length ? <PayslipCards rows={rows} /> : <div className="empty full">No coaches with pay in this period.</div>}</div>
  </Dialog>;
}

// Preview one coach's payslip, then mark that coach paid and email it.
function OneSlip({ r, onClose, send, onDone }: { r: PayRow; onClose: () => void; send: (paidOn: string, method: string) => Promise<{ ok?: boolean; reason?: string } | null>; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(manilaToday()); const [method, setMethod] = useState('GCash');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  async function go() {
    setBusy(true); setMsg('');
    try {
      const res = await send(paidOn, method);
      alert(res?.ok ? `${r.c.name} marked paid and payslip emailed.` : `${r.c.name} marked paid, but the payslip was not sent${res?.reason === 'no-email' ? ': no email on file. Add it under Coaches, then send again.' : '.'}`);
      onDone();
    } catch (e: any) { setMsg(e.message ?? String(e)); setBusy(false); }
  }
  return <Dialog title={'Payslip · ' + r.c.name} onClose={onClose}
    footer={<><button className="btn ghost sm" disabled={busy} onClick={onClose}>Cancel</button><button className="btn sm" disabled={busy || r.total == null} onClick={go}>{busy ? 'Sending…' : r.saved?.payslip_sent_at ? 'Mark paid and email again' : 'Looks good: mark paid and email'}</button></>}>
    <div className="form">
      <div className="field"><label htmlFor="os-d">Paid on</label><input id="os-d" type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} /></div>
      <div className="field"><label htmlFor="os-m">Paid by</label><select id="os-m" value={method} onChange={e => setMethod(e.target.value)}>{['GCash', 'Bank transfer', 'Cash'].map(m => <option key={m}>{m}</option>)}</select></div>
      <div className="small full">This is the email {r.c.name} will get. Nothing is sent or marked paid until you press the button. Only this coach is affected.</div>
      <PayslipCards rows={[r]} paid={`Paid on ${fmtD(paidOn)} by ${method}.`} />
      {msg && <div className="notice change full" role="alert"><p>{msg}</p></div>}
    </div>
  </Dialog>;
}

function Payslips({ rows, onClose, onDone }: { rows: PayRow[]; onClose: () => void; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(manilaToday()); const [method, setMethod] = useState('GCash');
  const [pick, setPick] = useState<string[]>(() => rows.filter(r => !r.saved?.payslip_sent_at).map(r => r.c.id));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const lineItems = payLines;
  const [preview, setPreview] = useState(false);
  const chosen = rows.filter(x => pick.includes(x.c.id));
  async function go() {
    setBusy(true); setMsg('');
    const sent: string[] = [], skipped: string[] = [];
    for (const r of chosen) {
      const { error } = await supabase.from('payroll_runs').update({ status: 'Paid', paid_on: paidOn, paid_method: method }).eq('id', r.saved!.id);
      if (error) { setBusy(false); return setMsg(error.message); }
      const res = await payslip(r.saved!.id, lineItems(r)) as { ok?: boolean; reason?: string } | null;
      (res?.ok ? sent : skipped).push(r.c.name + (res?.reason === 'no-email' ? ' (no email on file)' : ''));
    }
    setBusy(false);
    alert(`Marked paid. Payslips sent: ${sent.length ? sent.join(', ') : 'none'}.${skipped.length ? `\nNot sent: ${skipped.join(', ')}. Add their email under Coaches, then send again.` : ''}`);
    onDone();
  }
  return <Dialog title="Mark paid and send payslips" onClose={onClose}
    footer={preview ? <><button className="btn ghost sm" disabled={busy} onClick={() => setPreview(false)}>Back</button><button className="btn sm" disabled={busy || !pick.length} onClick={go}>{busy ? 'Sending…' : `Looks good: mark paid and email ${pick.length}`}</button></>
      : <><button className="btn ghost sm" onClick={onClose}>Cancel</button><button className="btn sm" disabled={!pick.length} onClick={() => setPreview(true)}>Preview {pick.length} payslip{pick.length === 1 ? '' : 's'}</button></>}>
    {preview ? <div className="form">
      <div className="small full">This is what each coach will get by email. Nothing is sent or marked paid until you press the button below.</div>
      <PayslipCards rows={chosen} paid={`Paid on ${fmtD(paidOn)} by ${method}.`} />
      {msg && <div className="notice change full" role="alert"><p>{msg}</p></div>}
    </div> : <div className="form">
      <div className="field"><label htmlFor="ps-d">Paid on</label><input id="ps-d" type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} /></div>
      <div className="field"><label htmlFor="ps-m">Paid by</label><select id="ps-m" value={method} onChange={e => setMethod(e.target.value)}>{['GCash', 'Bank transfer', 'Cash'].map(m => <option key={m}>{m}</option>)}</select></div>
      <div className="field full"><span className="lbl">Coaches</span>
        {rows.map(r => <label key={r.c.id} className="check"><input type="checkbox" checked={pick.includes(r.c.id)} onChange={e => setPick(e.target.checked ? [...pick, r.c.id] : pick.filter(x => x !== r.c.id))} />
          <b>{r.c.name}</b>&nbsp;· {r.total == null ? '—' : peso(r.total)}{!r.c.email ? <span className="muted"> · no email on file</span> : r.saved?.payslip_sent_at ? <span className="muted"> · payslip already sent</span> : ''}</label>)}</div>
      <div className="small full">Each coach gets an email: "Payroll for (the period)", with every class, private and special class, the amount for each, and the total. A copy goes to info@shero.com.ph.</div>
      {msg && <div className="notice change full" role="alert"><p>{msg}</p></div>}
    </div>}
  </Dialog>;
}
