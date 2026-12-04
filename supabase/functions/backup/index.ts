// Nightly backup: copies every main table into one spreadsheet (one tab per table).
// Each night's file is kept in the private "backups" storage folder for 30 days,
// and on Sundays it is also emailed to the studio inbox, so a copy lives outside the app too.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import nodemailer from 'npm:nodemailer@6.9.16';
import * as XLSX from 'npm:xlsx@0.18.5';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const GMAIL_USER = Deno.env.get('GMAIL_USER');
const GMAIL_PASS = Deno.env.get('GMAIL_APP_PASSWORD');
const FROM = Deno.env.get('EMAIL_FROM') ?? `SHERO <${GMAIL_USER ?? 'no-reply@shero.com.ph'}>`;
const SKIP = new Set(['server_secrets', 'push_subscriptions', 'notifications', 'notification_log']);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

async function rows(table: string) {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select('*').range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}
const cell = (v: unknown) => v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v;

Deno.serve(async req => {
  const b = await req.json().catch(() => ({}));
  const { data: k } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
  if (!k || req.headers.get('x-cron-key') !== k.value) return json({ ok: false }, 403);
  try {
    const { data: list } = await db.rpc('backup_tables');
    const tables = ((list ?? []) as string[]).filter(t => !SKIP.has(t));
    const wb = XLSX.utils.book_new(); const counts: Record<string, number> = {};
    for (const t of tables) {
      const r = await rows(t); counts[t] = r.length;
      const ws = r.length ? XLSX.utils.json_to_sheet(r.map(x => Object.fromEntries(Object.entries(x).map(([c, v]) => [c, cell(v)])))) : XLSX.utils.aoa_to_sheet([['(empty)']]);
      XLSX.utils.book_append_sheet(wb, ws, t.slice(0, 31));
    }
    const file: Uint8Array = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const today = manila(), name = `shero-backup-${today}.xlsx`;
    const up = await db.storage.from('backups').upload(name, file, { upsert: true, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (up.error) throw new Error('storage: ' + up.error.message);
    // Keep 30 days.
    const { data: files } = await db.storage.from('backups').list('', { limit: 1000 });
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const old = (files ?? []).map(f => f.name).filter(n => (n.match(/(\d{4}-\d{2}-\d{2})/)?.[1] ?? '9') < cutoff);
    if (old.length) await db.storage.from('backups').remove(old);
    // Sundays (or when asked): email it.
    let emailed = '';
    const sunday = new Date(today + 'T00:00:00Z').getUTCDay() === 0;
    if ((sunday || b.email) && GMAIL_USER && GMAIL_PASS) {
      const { data: s } = await db.from('app_settings').select('value').eq('key', 'backup_email').maybeSingle();
      const to = s?.value || 'info@shero.com.ph';
      const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } });
      const total = Object.values(counts).reduce((a, n) => a + n, 0);
      await mail.sendMail({ from: FROM, to, subject: `SHERO app backup · ${today}`,
        text: `Attached is this week's backup of the SHERO app: ${tables.length} tables, ${total} rows.\n\nOpen it in Google Sheets or Excel. Keep this email; it is your copy of the data outside the app.\n\nA backup is also saved every night inside the app for 30 days.`,
        attachments: [{ filename: name, content: file }] });
      emailed = to;
    }
    return json({ ok: true, file: name, tables: tables.length, rows: counts, emailed });
  } catch (e) {
    return json({ ok: false, reason: String(e) }, 500);
  }
});
