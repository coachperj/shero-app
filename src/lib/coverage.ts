import { eventCoaches } from './schedule';
import { notify } from './notify';
import { supabase } from './supabase';
import { addDays, loadSchedule, weekday, type ClassItem } from './schedule';

// Port of the old "Check substitute conflicts": find classes where an assigned coach is on leave, marked unavailable,
// tied up in an event, or double-booked (another class or a private), then suggest coaches free to cover.
export type Problem = { coachId: string; reasons: string[]; candidates: Candidate[] };
export type Candidate = { id: string; name: string; qualified: boolean; load: number };
export type Alert = { cls: ClassItem; problems: Problem[] };
export type Resolved = { cls: ClassItem; coachId: string; reasons: string[]; note: string | null };

type Span = { start: string; end: string };
const hm = (t?: string | null) => (t ?? '').slice(0, 5);
const clash = (a: Span, b: { start?: string | null; end?: string | null }) =>
  !b.start || !b.end ? true : hm(a.start) < hm(b.end) && hm(b.start) < hm(a.end);

export async function findCoverage(from: string, to: string) {
  const [sched, coaches, slots, leave, rules, priv, events, done] = await Promise.all([
    loadSchedule(from, to),
    supabase.from('coaches').select('id,name,active,qualifications'),
    supabase.from('class_slots').select('id,required_qualification'),
    supabase.from('leave_requests').select('coach_id,start_date,end_date').eq('status', 'Approved').lte('start_date', to).gte('end_date', from),
    supabase.from('availability_rules').select('coach_id,start_date,end_date,days_of_week,start_time,end_time,status,approval_status,active')
      .eq('active', true).eq('status', 'Unavailable').lte('start_date', to).gte('end_date', from),
    supabase.from('private_classes').select('date,start_time,end_time,class_name,head_coach_id,assistant_coach_ids,status').gte('date', from).lte('date', to).in('status', ['Scheduled', 'Completed']),
    supabase.from('special_events').select('title,start_date,end_date,start_time,end_time,participating_coach_ids,day_coaches,status').neq('status', 'Cancelled').lte('start_date', to),
    supabase.from('coverage_resolved').select('date,slot_id,coach_id,note').gte('date', from).lte('date', to),
  ]);
  const marked = new Map((done.data ?? []).map(r => [`${r.date}|${r.slot_id}|${r.coach_id}`, r.note as string | null]));
  const resolved: Resolved[] = [];
  const C = (coaches.data ?? []) as { id: string; name: string; active: boolean; qualifications: string[] }[];
  const qual = new Map((slots.data ?? []).map(s => [s.id, String(s.required_qualification ?? '').toLowerCase()]));
  const rulesOk = (rules.data ?? []).filter(r => !r.approval_status || r.approval_status === 'Approved');
  const evs = (events.data ?? []).filter(e => (e.end_date || e.start_date) >= from);
  const name = (id: string) => C.find(c => c.id === id)?.name ?? id;
  const people = (c: { head?: string | null; assistants?: string[] }) => [c.head, ...(c.assistants ?? [])].filter(Boolean) as string[];

  // Everything a coach is busy with on a date, to test both the assigned coach and possible subs.
  function reasonsFor(coachId: string, date: string, span: Span, slotId?: string) {
    const out: string[] = [];
    const c = C.find(x => x.id === coachId);
    if (!c || !c.active) out.push('inactive');
    if ((leave.data ?? []).some(l => l.coach_id === coachId && l.start_date <= date && l.end_date >= date)) out.push('approved leave');
    if (rulesOk.some(r => r.coach_id === coachId && r.start_date <= date && r.end_date >= date && (r.days_of_week ?? []).includes(weekday(date))
      && clash(span, { start: r.start_time, end: r.end_time }))) out.push('unavailable');
    for (const e of evs) if (e.start_date <= date && (e.end_date || e.start_date) >= date && eventCoaches(e, date).includes(coachId)
      && clash(span, { start: e.start_time, end: e.end_time })) out.push('event · ' + e.title);
    for (const k of sched.days[date] ?? []) if (!k.cancelled && k.slotId !== slotId && people(k).includes(coachId) && clash(span, k)) out.push('another class · ' + k.name);
    for (const p of priv.data ?? []) if (p.date === date && people({ head: p.head_coach_id, assistants: p.assistant_coach_ids }).includes(coachId)
      && clash(span, { start: p.start_time, end: p.end_time })) out.push('private/extra · ' + p.class_name);
    return [...new Set(out)];
  }
  // How many classes each coach already has in the range, so suggestions spread the load.
  const load = new Map<string, number>();
  for (const list of Object.values(sched.days)) for (const k of list) if (!k.cancelled) for (const id of people(k)) load.set(id, (load.get(id) ?? 0) + 1);

  const alerts: Alert[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) for (const k of sched.days[d] ?? []) {
    if (k.cancelled) continue;
    const problems: Problem[] = [];
    for (const id of people(k)) {
      const reasons = reasonsFor(id, d, k, k.slotId);
      if (!reasons.length) continue;
      const key = `${d}|${k.slotId}|${id}`;
      if (marked.has(key)) { resolved.push({ cls: k, coachId: id, reasons, note: marked.get(key) ?? null }); continue; }
      const need = qual.get(k.slotId) ?? '';
      const candidates = C.filter(c => c.active && !people(k).includes(c.id) && reasonsFor(c.id, d, k, k.slotId).length === 0)
        .map(c => ({ id: c.id, name: c.name, qualified: !need || (c.qualifications ?? []).some(q => q.toLowerCase().startsWith(need.slice(0, 5))), load: load.get(c.id) ?? 0 }))
        .sort((a, b) => Number(b.qualified) - Number(a.qualified) || a.load - b.load);
      problems.push({ coachId: id, reasons, candidates });
    }
    if (problems.length) alerts.push({ cls: k, problems });
  }
  return { alerts, resolved, names: Object.fromEntries(C.map(c => [c.id, c.name])) as Record<string, string> }; // plain data: cached as JSON
}

// Admin confirms a suggestion: the sub replaces the conflicted coach on that date only.
export async function assignSub(cls: ClassItem, outId: string, inId: string, reason: string) {
  const head = cls.head === outId ? inId : cls.head;
  const assistants = (cls.head === outId ? cls.assistants : cls.assistants.map(a => a === outId ? inId : a)).filter(a => a !== head);
  const res = await supabase.from('schedule_overrides').upsert({ date: cls.date, slot_id: cls.slotId, status: 'Scheduled', team_override: true,
    head_coach_id: head, assistant_coach_ids: assistants, reason, updated_at: new Date().toISOString() }, { onConflict: 'date,slot_id' });
  if (!res.error) {
    // Tell the covering coach on their phone.
    const { data: c } = await supabase.from('coaches').select('email').eq('id', inId).maybeSingle();
    if (c?.email) notify({ kind: 'push', emails: [c.email], title: 'You are covering a class', body: `${cls.name} · ${cls.date} ${cls.start.slice(0, 5)}`, url: '/coach/calendar' });
  }
  return res;
}
