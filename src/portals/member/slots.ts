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
