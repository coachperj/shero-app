import { supabase } from './supabase';

export type Coach = { id: string; name: string; color: string | null };
export type ClassItem = {
  slotId: string; date: string; overridden: boolean; location: string | null; name: string; start: string; end: string;
  head: string | null; assistants: string[]; cancelled: boolean; reason: string | null; changed: boolean;
  special: boolean; headRate: number | null; assistantRate: number | null;
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return ymd(d);
}
export const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();

// Weekly classes plus that day's changes (subs, cancellations), like the old Master Calendar.
export async function loadSchedule(from: string, to: string) {
  const [slots, overrides, coaches] = await Promise.all([
    supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,head_coach_id,assistant_coach_ids,location_type,is_special,head_rate_php,assistant_rate_php').eq('active', true),
    supabase.from('schedule_overrides').select('date,slot_id,status,head_coach_id,assistant_coach_ids,team_override,reason,edit_name,edit_start,edit_end,edit_location')
      .gte('date', from).lte('date', to),
    supabase.from('coach_names').select('id,name,color').eq('active', true),
  ]);
  const err = slots.error || overrides.error || coaches.error;
  if (err) throw new Error(err.message);
  const byKey = new Map((overrides.data ?? []).map(o => [o.date + '|' + o.slot_id, o]));
  const days: Record<string, ClassItem[]> = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const wd = weekday(d);
    days[d] = (slots.data ?? []).filter(s => s.day_of_week === wd).map(s => {
      const o = byKey.get(d + '|' + s.id);
      if (o?.status === 'Deleted') return null;
      return {
        slotId: s.id, date: d,
        name: o?.edit_name || s.class_name,
        start: o?.edit_start || s.start_time, end: o?.edit_end || s.end_time,
        head: o?.team_override ? o.head_coach_id : s.head_coach_id,
        assistants: o?.team_override ? (o.assistant_coach_ids ?? []) : (s.assistant_coach_ids ?? []),
        cancelled: o?.status === 'Cancelled', reason: o?.reason ?? null, changed: !!o?.team_override,
        overridden: !!o, location: o?.edit_location || s.location_type || null,
        special: !!s.is_special, headRate: s.head_rate_php ?? null, assistantRate: s.assistant_rate_php ?? null,
      } as ClassItem;
    }).filter((c): c is ClassItem => !!c).sort((a, b) => a.start.localeCompare(b.start));
  }
  return { days, coaches: (coaches.data ?? []) as Coach[] };
}

// Coaches at an event on one day: that day's own list if set, otherwise the event's main list.
export function eventCoaches(e: { participating_coach_ids?: string[] | null; day_coaches?: Record<string, string[]> | null }, date: string): string[] {
  const d = e.day_coaches?.[date];
  return d && d.length ? d : (e.participating_coach_ids ?? []);
}
