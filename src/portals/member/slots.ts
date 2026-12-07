import { supabase } from '../../lib/supabase';
import { loadSchedule } from '../../lib/schedule';

// Free studio times on a day: inside studio hours, not during a regular class, rental, private class or event,
// and not already past. Start times every 30 minutes for the chosen length.
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const toTime = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const nowMin = () => toMin(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()));

export async function freeSlots(date: string, today: string) {
  const [s, busy, h] = await Promise.all([
    loadSchedule(date, date),
    supabase.rpc('busy_times', { p_from: date, p_to: date }),
    supabase.from('app_settings').select('value').eq('key', 'studio_hours').maybeSingle(),
  ]);
  const [open, close] = String(h.data?.value ?? '07:00-21:00').split('-').map(toMin);
  const taken = [
    ...(s.days[date] ?? []).filter(c => !c.cancelled && c.location !== 'Outside').map(c => [toMin(c.start), toMin(c.end)]),
    ...((busy.data ?? []) as { start_time: string; end_time: string }[]).map(b => [toMin(b.start_time), toMin(b.end_time)]),
  ];
  const earliest = date === today ? Math.ceil((nowMin() + 60) / 30) * 30 : 0; // at least an hour's notice today
  return { open: Math.max(open, earliest), close, taken }; // plain data: useLoad caches it as JSON
}
export type Free = { open: number; close: number; taken: number[][] };
export function startTimes(f: Free | null | undefined, len: number) {
  const out: string[] = [];
  if (!f || !Array.isArray(f.taken)) return out;
  for (let m = f.open; m + len <= f.close; m += 30)
    if (!f.taken.some(([a, b]) => m < b && m + len > a)) out.push(toTime(m));
  return out;
}

// Free times for every day in a range (for weekly rentals), loaded in one go.
export async function freeRange(from: string, to: string, today: string) {
  const [s, busy, h] = await Promise.all([
    loadSchedule(from, to),
    supabase.rpc('busy_times', { p_from: from, p_to: to }),
    supabase.from('app_settings').select('value').eq('key', 'studio_hours').maybeSingle(),
  ]);
  const [open, close] = String(h.data?.value ?? '07:00-21:00').split('-').map(toMin);
  const out: Record<string, Free> = {};
  const rows = (busy.data ?? []) as { date: string; start_time: string; end_time: string }[];
  for (let d = from; d <= to; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)) {
    const taken = [
      ...(s.days[d] ?? []).filter(c => !c.cancelled && c.location !== 'Outside').map(c => [toMin(c.start), toMin(c.end)]),
      ...rows.filter(b => String(b.date) === d).map(b => [toMin(b.start_time), toMin(b.end_time)]),
    ];
    const earliest = d === today ? Math.ceil((nowMin() + 60) / 30) * 30 : 0;
    out[d] = { open: Math.max(open, earliest), close, taken };
  }
  return out;
}
// Is start–end (HH:MM) free on that day?
export const isFree = (f: Free | undefined, start: string, end: string) => {
  if (!f) return false;
  const a = toMin(start), b = toMin(end);
  return a >= f.open && b <= f.close && !f.taken.some(([x, y]) => a < y && b > x);
};
// Possible end times after a start: every 30 minutes, at least an hour, until the next booking or closing.
export function endTimes(f: Free | null | undefined, start: string) {
  const out: string[] = []; if (!f || !start) return out;
  const a = toMin(start);
  for (let m = a + 60; m <= f.close; m += 30) { if (f.taken.some(([x, y]) => a < y && m > x)) break; out.push(toTime(m)); }
  return out;
}

// Same as freeRange, for people who aren't signed in (the server works out classes and bookings).
export async function freeRangePublic(from: string, to: string, today: string) {
  const [busy, info] = await Promise.all([supabase.rpc('studio_busy', { p_from: from, p_to: to }), supabase.rpc('rental_info')]);
  const [open, close] = String((info.data as { hours?: string } | null)?.hours ?? '07:00-21:00').split('-').map(toMin);
  const rows = (busy.data ?? []) as { date: string; start_time: string; end_time: string }[];
  const out: Record<string, Free> = {};
  for (let d = from; d <= to; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)) {
    const earliest = d === today ? Math.ceil((nowMin() + 60) / 30) * 30 : 0;
    out[d] = { open: Math.max(open, earliest), close, taken: rows.filter(b => String(b.date) === d).map(b => [toMin(b.start_time), toMin(b.end_time)]) };
  }
  return out;
}
