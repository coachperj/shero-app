import { supabase } from './supabase';
import { notify } from './notify';

// "Schedule for later": rows in scheduled_sends, sent by the edge function "scheduler" within about a minute of their time.
// Times are always Manila time, whatever the computer is set to.
export type Sched = { id: string; kind: 'email' | 'post' | 'shop'; title: string; send_at: string; payload: Record<string, any>; ref_id: string | null; status: string; result: string | null; created_by: string | null; sent_at: string | null };
export const toIso = (local: string) => new Date(local.slice(0, 16) + ':00+08:00').toISOString();
export const toLocal = (iso: string | number) => new Date(new Date(iso).getTime() + 8 * 36e5).toISOString().slice(0, 16);
export const whenText = (iso: string) => new Date(iso).toLocaleString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
export const checkWhen = (local: string) => !local ? 'Pick a date and time.' : Date.parse(toIso(local)) < Date.now() + 60e3 ? 'Pick a time that is still ahead.' : '';

type Mail = { subject: string; heading?: string; text: string; photo?: string; ctaLabel?: string; ctaUrl?: string; to?: string[]; student_ids?: string[] };
// The finished SHERO email, exactly as the preview shows it, so it goes out the same way later.
export async function mailPayload(m: Mail) {
  const { to, student_ids, ...e } = m;
  const r = await notify({ kind: 'preview', ...e, heading: e.heading || e.subject }) as { html?: string; reason?: string };
  if (!r.html) throw new Error('Could not prepare the email: ' + (r.reason ?? 'try again.'));
  return { subject: m.subject, heading: m.heading || m.subject, text: m.text, html: r.html, photo: m.photo || undefined, cta_label: m.ctaLabel, cta_url: m.ctaUrl, to, student_ids };
}
export async function scheduleSend(x: { kind: Sched['kind']; title: string; send_at: string; payload: Record<string, unknown>; ref_id?: string }) {
  const { error } = await supabase.from('scheduled_sends').insert(x);
  if (error) throw new Error(error.message);
}
// Only while it is still waiting: once it starts sending, it can't be changed.
export async function changeSend(id: string, x: Record<string, unknown>) {
  const { data, error } = await supabase.from('scheduled_sends').update(x).eq('id', id).eq('status', 'Scheduled').select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Too late to change: it has already been sent or cancelled.');
}
