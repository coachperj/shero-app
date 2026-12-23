// Sends what admins scheduled for later: emails, Feed posts and shop announcements (table scheduled_sends).
// Runs from pg_cron ('shero-scheduler') with the cron key, only when something is due. Emails arrive here already
// designed: the app stores the finished SHERO email (from notify's preview) when it is scheduled.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import nodemailer from 'npm:nodemailer@6.9.16';
import webpush from 'npm:web-push@3.6.7';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const GMAIL_USER = Deno.env.get('GMAIL_USER');
const GMAIL_PASS = Deno.env.get('GMAIL_APP_PASSWORD');
const FROM = Deno.env.get('EMAIL_FROM') ?? `SHERO <${GMAIL_USER ?? 'no-reply@shero.com.ph'}>`;
const REPLY_TO = Deno.env.get('EMAIL_REPLY_TO') ?? 'info@shero.com.ph';
const ARCHIVE = (Deno.env.get('EMAIL_ARCHIVE') ?? 'info@shero.com.ph').toLowerCase();
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1$2');
const real = (e: unknown) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e ?? '')) && !/\.local$/i.test(String(e));
const lower = (l: unknown[]) => [...new Set(l.map(e => String(e ?? '').trim().toLowerCase()).filter(real))];

type Email = { subject: string; heading?: string; text: string; html: string; to?: string[]; photo?: string; cta_label?: string; cta_url?: string; student_ids?: string[] };
// deno-lint-ignore no-explicit-any
type Job = { id: string; kind: string; title: string; ref_id: string | null; created_by: string | null; payload: any };

// Groups of 49 in BCC, like every other SHERO email, plus the studio's own copy.
async function send(to: string[], e: Email) {
  if (!GMAIL_USER || !GMAIL_PASS) throw new Error('The email sender is not set up.');
  if (!to.length) throw new Error('No email addresses to send to.');
  const gmail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } });
  const base = { from: FROM, replyTo: REPLY_TO, text: plain(e.text), html: e.html };
  let sent = 0;
  for (let i = 0; i < to.length; i += 49) {
    const part = to.slice(i, i + 49);
    try { await gmail.sendMail({ ...base, subject: e.subject, ...(to.length > 1 ? { to: GMAIL_USER, bcc: part } : { to: part }) }); }
    catch (x) { throw new Error(`${sent ? `Only ${sent} of ${to.length} people got it. ` : ''}${x instanceof Error ? x.message : x}`); }
    sent += part.length;
  }
  if (!to.includes(ARCHIVE)) try { await gmail.sendMail({ ...base, subject: `${e.subject} · ${to.length > 1 ? to.length + ' recipients' : to[0]}`, to: [ARCHIVE] }); } catch { /* the email itself went out */ }
  return sent;
}

async function roleEmails(roles: string[]) {
  const { data } = await db.from('portal_access').select('email').in('role', roles).eq('active', true);
  return lower((data ?? []).map(r => r.email));
}
// The bell in the app, and phones that turned notifications on.
async function push(to: string[], title: string, body: string, url: string) {
  if (!to.length) return;
  for (let i = 0; i < to.length; i += 500) await db.from('notifications').insert(to.slice(i, i + 500).map(email => ({ email, title, body, url })));
  const { data: k } = await db.from('server_secrets').select('value').eq('key', 'vapid').maybeSingle();
  if (!k) return;
  const v = JSON.parse(k.value);
  webpush.setVapidDetails('mailto:' + (FROM.match(/<(.+)>/)?.[1] ?? 'no-reply@shero.com.ph'), v.publicKey, v.privateKey);
  const { data: subs } = await db.from('push_subscriptions').select('*').in('email', to);
  await Promise.allSettled((subs ?? []).map(s => webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url }))));
}

async function run(j: Job): Promise<string> {
  const p = j.payload ?? {};
  if (j.kind === 'shop') {
    const { error } = await db.from('app_settings').upsert({ key: 'shop_announcement', value: JSON.stringify({ ...p.announcement, id: String(Date.now()) }) });
    if (error) throw new Error(error.message);
    return 'Posted on the shop.';
  }
  if (j.kind === 'email') {
    const e = p.email as Email, to = lower(e.to ?? []);
    const n = await send(to, e);
    await db.from('email_blasts').insert({ subject: e.subject, heading: e.heading ?? null, body: e.text, photo: e.photo ?? null, cta_label: e.cta_label ?? null, cta_url: e.cta_url ?? null, recipients: to, student_ids: e.student_ids ?? [], sent_by: j.created_by });
    if (!p.post) return `Emailed to ${n}.`;
    const { error } = await db.from('family_announcements').insert({ ...p.post, start_date: manila(), created_by: j.created_by ?? 'SHERO' });
    return `Emailed to ${n}. ` + (error ? `Not posted in the Feed: ${error.message}` : 'Also posted in the Feed.');
  }
  // A Feed post was saved hidden: show it now, tell everyone it is for, and email it if asked.
  const { data: r, error } = await db.from('family_announcements').update({ active: true, start_date: manila() }).eq('id', j.ref_id).select().maybeSingle();
  if (error) throw new Error(error.message);
  if (!r) throw new Error('The post was deleted before its time.');
  const fam = r.audience !== 'Coaches', coach = r.audience !== 'Members';
  try { await push(await roleEmails([...(fam ? ['member'] : []), ...(coach ? ['coach'] : [])]), r.title, String(r.message).slice(0, 140), fam ? '/member/feed' : '/coach/feed'); } catch { /* the post is up */ }
  if (!p.email) return 'Posted in the Feed.';
  const to: unknown[] = [];
  if (fam) {
    const { data } = await db.from('students').select('guardian_emails,student_emails').eq('active', true);
    for (const s of data ?? []) to.push(...(s.guardian_emails ?? []), ...(s.student_emails ?? []));
    to.push(...await roleEmails(['member']));
  }
  if (coach) {
    const { data } = await db.from('coaches').select('email').eq('active', true);
    to.push(...(data ?? []).map(c => c.email), ...await roleEmails(['coach']));
  }
  try { return `Posted in the Feed and emailed to ${await send(lower(to), p.email)}.`; }
  catch (x) { throw new Error(`Posted in the Feed, but the email failed. ${x instanceof Error ? x.message : x}`); }
}

const tell = (j: Job, why: string) => j.created_by ? push([j.created_by.toLowerCase()], 'A scheduled send had a problem', `${j.title}: ${why}`.slice(0, 200), '/admin/feed?t=Scheduled') : undefined;

Deno.serve(async req => {
  const { data: k } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
  if (!k || req.headers.get('x-cron-key') !== k.value) return json({ ok: false }, 403);
  const now = new Date().toISOString();
  // A send that stopped partway is never repeated by itself: some people may already have it.
  const why = 'It stopped partway, so some people may not have it. Check Sent emails before sending it again.';
  const { data: stuck } = await db.from('scheduled_sends').update({ status: 'Failed', result: why }).eq('status', 'Sending').lt('started_at', new Date(Date.now() - 15 * 60e3).toISOString()).select();
  for (const j of (stuck ?? []) as Job[]) await tell(j, why);
  const { data: due } = await db.from('scheduled_sends').select('id').eq('status', 'Scheduled').lte('send_at', now).order('send_at').limit(5);
  let done = 0;
  for (const d of due ?? []) {
    // Claim it first. If another run or a Cancel got there before us, nothing comes back and we skip it.
    const { data: j } = await db.from('scheduled_sends').update({ status: 'Sending', started_at: new Date().toISOString() }).eq('id', d.id).eq('status', 'Scheduled').lte('send_at', now).select().maybeSingle();
    if (!j) continue;
    let status = 'Sent', result = '';
    try { result = await run(j as Job); } catch (x) { status = 'Failed'; result = x instanceof Error ? x.message : String(x); }
    await db.from('scheduled_sends').update({ status, result, sent_at: new Date().toISOString() }).eq('id', d.id);
    if (status === 'Failed') await tell(j as Job, result);
    done++;
  }
  return json({ ok: true, done });
});
