import { supabase } from './supabase';

type Result = { ok?: boolean; reason?: string; sent?: number; pushed?: number };

// Calls the server's notify function (emails and push notifications).
export async function notify(body: Record<string, unknown>): Promise<Result> {
  const { data, error } = await supabase.functions.invoke('notify', { body });
  if (error) return { ok: false, reason: error.message };
  return data as Result;
}

// Sends an email from SHERO. Until the email sender is set up, it opens the email in your own app instead.
export async function sendEmail(to: string[], subject: string, text: string, extra: { heading?: string; ctaLabel?: string; ctaUrl?: string; photo?: string } = {}): Promise<'sent' | 'opened' | string> {
  const r = await notify({ kind: 'email', to, subject, text, ...extra });
  if (r.ok) return 'sent';
  if (r.reason === 'no-email-sender' || /fetch|network|Failed to send/i.test(r.reason ?? '')) {
    const one = to.length === 1;
    location.href = `mailto:${one ? encodeURIComponent(to[0]) : ''}?${one ? '' : 'bcc=' + encodeURIComponent(to.join(',')) + '&'}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1'))}`;
    return 'opened';
  }
  return r.reason ?? 'Could not send.';
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const b64 = (s: string) => { const p = '='.repeat((4 - s.length % 4) % 4); const raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, c => c.charCodeAt(0)); };

// Turns on notifications on this phone or computer for the signed-in email.
export async function enablePush(email: string) {
  if (!pushSupported()) throw new Error('This browser does not support notifications. On iPhone, add SHERO to your Home Screen first, then open it from there.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in your browser settings.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await notify({ kind: 'push-key' }) as Result & { publicKey: string };
  if (!publicKey) throw new Error('Notifications are not available right now.');
  const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
  const j = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({ endpoint: j.endpoint, email: email.toLowerCase(), keys: j.keys });
  if (error) throw new Error(error.message);
}
export async function pushIsOn() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}
