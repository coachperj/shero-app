// Sends SHERO emails (through the no-reply Google Workspace account, or Resend if set up) and push notifications.
// Staff can send any email or push; everyone else can only trigger fixed messages about their own order,
// registration, or a new item for staff to review.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
import nodemailer from 'npm:nodemailer@6.9.16';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const RESEND = Deno.env.get('RESEND_API_KEY');
const GMAIL_USER = Deno.env.get('GMAIL_USER');
const GMAIL_PASS = Deno.env.get('GMAIL_APP_PASSWORD');
const FROM = Deno.env.get('EMAIL_FROM') ?? `SHERO <${GMAIL_USER ?? 'no-reply@shero.com.ph'}>`;
const REPLY_TO = Deno.env.get('EMAIL_REPLY_TO') ?? 'info@shero.com.ph';
const gmail = GMAIL_USER && GMAIL_PASS ? nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } }) : null;
const APP = Deno.env.get('APP_URL') ?? 'https://shero-app.coachperj.workers.dev';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const peso = (n: number) => '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Cta = { label: string; url: string };
// SHERO-branded email: plum header with the logo, white card, optional button, simple footer.
function branded(heading: string, text: string, cta?: Cta, hero?: string) {
  const body = esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#6d3a70">$1</a>').split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;background:#f4f1f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#231c25">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#3f2141;padding:22px 28px"><img src="${APP}/logo-white.png" alt="SHERO" height="30" style="display:block;height:30px"></td></tr>
${hero ? `<tr><td style="background:#3f2141;padding:0 28px 26px;color:#fff;font-size:40px;line-height:1">${hero}</td></tr>` : ''}
<tr><td style="padding:28px 28px 8px"><h1 style="margin:0 0 16px;font-size:22px;line-height:1.25;color:#3f2141">${esc(heading)}</h1>
<div style="font-size:15px;line-height:1.6;color:#3a3140">${body}</div>
${cta ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr><td style="background:#3f2141;border-radius:10px"><a href="${cta.url}" style="display:inline-block;padding:12px 22px;color:#fff;text-decoration:none;font-weight:600;font-size:15px">${esc(cta.label)}</a></td></tr></table>` : ''}
</td></tr>
<tr><td style="padding:18px 28px 26px;border-top:1px solid #eee7ef;font-size:12px;color:#8a7f8d;line-height:1.5">SHERO Taekwondo · BGC, Taguig<br>Questions? Just reply to this email.</td></tr>
</table></td></tr></table></body></html>`;
}

// A formal invoice: number, dates, bill-to, line item, totals, how to pay.
type Inv = { id: string; legacy_id?: string | null; description: string; due_date: string; amount_php: number; paid_php: number; balance_php: number; created_at?: string };
function invoiceHtml(c: Inv, student: string, billTo: string, payText: string) {
  const no = 'SHR-' + String(c.due_date).slice(0, 7).replace('-', '') + '-' + String(c.id).replace(/-/g, '').slice(0, 6).toUpperCase();
  const issued = manila();
  const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const paid = Number(c.paid_php) > 0, due = Number(c.balance_php) > 0;
  const row = (l: string, v: string, b = false) => `<tr><td style="padding:6px 0;color:#6b6170;font-size:14px">${l}</td><td align="right" style="padding:6px 0;font-size:${b ? 17 : 14}px;${b ? 'font-weight:700;color:#3f2141' : 'color:#231c25'}">${v}</td></tr>`;
  const cell = 'padding:12px 0;border-bottom:1px solid #eee7ef;font-size:14px';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#231c25">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#3f2141;padding:22px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><img src="${APP}/logo-white.png" alt="SHERO" height="30" style="display:block;height:30px"></td>
<td align="right" style="color:#fff;font-size:20px;font-weight:700;letter-spacing:3px">INVOICE</td></tr></table></td></tr>
<tr><td style="padding:24px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="font-size:13px;line-height:1.6;color:#6b6170"><b style="color:#231c25;font-size:14px">SHERO Taekwondo</b><br>BGC, Taguig<br>info@shero.com.ph</td>
<td valign="top" align="right" style="font-size:13px;line-height:1.6;color:#6b6170">Invoice no. <b style="color:#231c25">${no}</b><br>Issued ${fmt(issued)}<br>Due <b style="color:#231c25">${fmt(c.due_date)}</b></td></tr></table></td></tr>
<tr><td style="padding:12px 28px 0"><div style="font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">BILL TO</div>
<div style="font-size:15px;font-weight:600;margin-top:4px">${esc(student)}</div><div style="font-size:13px;color:#6b6170">${esc(billTo)}</div></td></tr>
<tr><td style="padding:20px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:8px 0;border-bottom:2px solid #3f2141;font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">DESCRIPTION</td><td align="right" style="padding:8px 0;border-bottom:2px solid #3f2141;font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">AMOUNT</td></tr>
<tr><td style="${cell}">${esc(c.description)}</td><td align="right" style="${cell}">${peso(c.amount_php)}</td></tr></table></td></tr>
<tr><td style="padding:10px 28px 0"><table role="presentation" width="55%" align="right" cellpadding="0" cellspacing="0">
${row('Subtotal', peso(c.amount_php))}${paid ? row('Paid', '− ' + peso(c.paid_php)) : ''}
<tr><td colspan="2" style="border-top:1px solid #eee7ef;height:4px"></td></tr>${row(due ? 'Balance due' : 'Balance', peso(c.balance_php), true)}</table></td></tr>
<tr><td style="padding:20px 28px 0"><div style="background:#f7f2f8;border-radius:12px;padding:16px 18px;font-size:13px;line-height:1.6;color:#3a3140">
<b style="color:#3f2141">${due ? 'How to pay' : 'Paid in full. Thank you!'}</b><br>${due ? esc(payText || 'Open Payments in the SHERO app, scan the QR code, and upload your payment screenshot.').replace(/\n/g, '<br>') + `<br>Please include <b>${no}</b> in your payment reference.` : ''}</div></td></tr>
${due ? `<tr><td style="padding:20px 28px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#3f2141;border-radius:10px"><a href="${APP}/member/payments" style="display:inline-block;padding:12px 22px;color:#fff;text-decoration:none;font-weight:600;font-size:15px">Pay in the app</a></td></tr></table></td></tr>` : ''}
<tr><td style="padding:24px 28px 26px;font-size:12px;color:#8a7f8d;line-height:1.5"><div style="border-top:1px solid #eee7ef;padding-top:16px">Thank you for training with SHERO. Questions about this invoice? Just reply to this email.</div></td></tr>
</table></td></tr></table></body></html>`;
  const text = `SHERO Taekwondo · INVOICE ${no}\nIssued: ${fmt(issued)}\nDue: ${fmt(c.due_date)}\n\nBill to: ${student} (${billTo})\n\n${c.description}: ${peso(c.amount_php)}\n${paid ? `Paid: ${peso(c.paid_php)}\n` : ''}Balance due: ${peso(c.balance_php)}\n\nHow to pay: ${payText || 'Open Payments in the SHERO app, scan the QR code, and upload your payment screenshot.'}\nPlease include ${no} in your payment reference.\n\nPay in the app: ${APP}/member/payments\n\nThank you,\nSHERO`;
  return { no, html, text };
}

async function sendEmail(to: string[], subject: string, text: string, bcc = false, opts: { heading?: string; cta?: Cta; hero?: string; html?: string } = {}) {
  if (!gmail && !RESEND) return { ok: false, reason: 'no-email-sender' };
  const html = opts.html ?? branded(opts.heading ?? subject, text, opts.cta, opts.hero);
  let sent = 0;
  for (let i = 0; i < to.length; i += 49) {
    const chunk = to.slice(i, i + 49);
    if (gmail) {
      try { await gmail.sendMail({ from: FROM, replyTo: REPLY_TO, ...(bcc ? { to: GMAIL_USER, bcc: chunk } : { to: chunk }), subject, text, html }); }
      catch (e) { return { ok: false, reason: String(e), sent }; }
      sent += chunk.length; continue;
    }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(bcc ? { from: FROM, reply_to: REPLY_TO, to: [FROM.match(/<(.+)>/)?.[1] ?? FROM], bcc: chunk, subject, text, html } : { from: FROM, reply_to: REPLY_TO, to: chunk, subject, text, html }),
    });
    if (!r.ok) return { ok: false, reason: await r.text(), sent };
    sent += chunk.length;
  }
  return { ok: true, sent };
}

// Push keys are made once and kept in a table only this function can read.
async function vapid() {
  const { data } = await db.from('server_secrets').select('value').eq('key', 'vapid').maybeSingle();
  if (data) return JSON.parse(data.value) as { publicKey: string; privateKey: string };
  const keys = webpush.generateVAPIDKeys();
  await db.from('server_secrets').insert({ key: 'vapid', value: JSON.stringify(keys) });
  return keys;
}
async function push(emails: string[], title: string, body: string, url = '/') {
  if (!emails.length) return { pushed: 0 };
  // Every push also lands in the in-app inbox (the bell), so it is there even with phone notifications off.
  const inbox = [...new Set(emails.map(e => e.toLowerCase()))].map(email => ({ email, title, body, url }));
  for (let i = 0; i < inbox.length; i += 500) await db.from('notifications').insert(inbox.slice(i, i + 500));
  const k = await vapid();
  webpush.setVapidDetails('mailto:' + (FROM.match(/<(.+)>/)?.[1] ?? 'no-reply@shero.com.ph'), k.publicKey, k.privateKey);
  const { data: subs } = await db.from('push_subscriptions').select('*').in('email', emails.map(e => e.toLowerCase()));
  let pushed = 0;
  for (const s of subs ?? []) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url })); pushed++; }
    catch (e) { if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint); }
  }
  return { pushed };
}
async function roleEmails(roles: string[]) {
  const { data } = await db.from('portal_access').select('email').in('role', roles).eq('active', true);
  return [...new Set((data ?? []).map(r => r.email.toLowerCase()))];
}

// Sends a message once: returns false if this key was already sent.
async function once(key: string) {
  const { error } = await db.from('notification_log').insert({ key });
  return !error;
}
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

// Every morning: birthdays, SHERO anniversaries, and sessions left in a package.
async function daily() {
  // Families only get automatic emails once SHERO switches them on (Admin → Access).
  // off: nothing. test: only the test students (ids starting with test-). on: everyone.
  const { data: flag } = await db.from('app_settings').select('value').eq('key', 'auto_emails').maybeSingle();
  const mode = flag?.value ?? 'off';
  if (mode !== 'on' && mode !== 'test') return { ok: true, skipped: 'automatic messages are off' };
  const today = manila(); const md = today.slice(5); const year = Number(today.slice(0, 4));
  const { data: all } = await db.from('students').select('id,name,birth_date,guardian_emails,student_emails').eq('active', true);
  const students = (all ?? []).filter(s => mode === 'on' || String(s.id).startsWith('test-'));
  const famOf = (s: { guardian_emails?: string[]; student_emails?: string[] }) => [...new Set([...(s.guardian_emails ?? []), ...(s.student_emails ?? [])].map((e: string) => e.toLowerCase()))];
  const everyone = mode === 'on' ? await roleEmails(['member', 'coach', 'admin']) : [...new Set(students.flatMap(famOf))];
  const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const [{ data: roster }, { data: plans }, { data: pkgs }] = await Promise.all([
    db.from('student_roster').select('student_id,start_date'),
    db.from('billing_plans').select('id,student_id,package_id,description,first_due,last_due,active'),
    db.from('packages').select('id,name,sessions_included'),
  ]);
  const out = { birthdays: 0, anniversaries: 0, sessions: 0, due: 0 };
  for (const s of students) {
    const to = [...new Set([...(s.guardian_emails ?? []), ...(s.student_emails ?? [])].map((e: string) => e.toLowerCase()))];
    if (!to.length) continue;
    const first = String(s.name).split(' ')[0];
    if (s.birth_date && String(s.birth_date).slice(5) === md && await once(`bday:${s.id}:${year}`)) {
      await sendEmail(to, `Happy birthday, ${first}! 🎂`, `Everyone at SHERO is wishing ${first} the happiest birthday!\n\nWe're so proud of how hard ${first} trains. Have a wonderful day, and we'll see you on the mat.\n\nWith love,\nThe SHERO coaches`, false, { heading: `Happy birthday, ${first}!`, hero: '🎂🎉' });
      await push(to, `Happy birthday, ${first}! 🎂`, 'From all of us at SHERO.', '/member/feed'); out.birthdays++;
      // A greeting card in the Feed, tagging the birthday student, for a week.
      await db.from('family_announcements').insert({ title: `Happy birthday, ${first}! 🎂`, message: `Today we celebrate ${s.name}! Wishing you a year full of strong kicks, new belts and lots of fun on the mat. Leave a greeting below! 🥋🎉`,
        audience: 'Everyone', card: 'birthday', tagged_student_id: s.id, tagged_name: s.name, start_date: today, end_date: addDays(today, 6), pinned: false, active: true, comments_enabled: true, created_by: 'SHERO' });
      await push(everyone.filter(e => !to.includes(e)), `It's ${first}'s birthday! 🎂`, 'Say happy birthday in the Feed.', '/member/feed');
    }
    const starts = [...(roster ?? []).filter(r => r.student_id === s.id).map(r => r.start_date), ...(plans ?? []).filter(p => p.student_id === s.id).map(p => p.first_due)].filter(Boolean).sort();
    const since = starts[0] as string | undefined;
    if (since && since.slice(5) === md && year > Number(since.slice(0, 4)) && await once(`anniv:${s.id}:${year}`)) {
      const n = year - Number(since.slice(0, 4));
      await sendEmail(to, `Happy ${n}-year SHERO anniversary, ${first}!`, `${n} year${n > 1 ? 's' : ''} ago today, ${first} started training at SHERO.\n\nThank you for being part of our community. Here's to many more kicks, belts and medals together!\n\nThe SHERO team`, false, { heading: `${n} year${n > 1 ? 's' : ''} with SHERO!`, hero: '🥋✨' });
      await push(to, `Happy SHERO anniversary, ${first}!`, `${n} year${n > 1 ? 's' : ''} of training with us.`, '/member/home'); out.anniversaries++;
    }
  }
  // Sessions left in the plan's current period (classes attended plus classes booked on the package).
  for (const p of (plans ?? []).filter(p => p.active && (!p.first_due || p.first_due <= today) && students.some(x => x.id === p.student_id))) {
    if (!(pkgs ?? []).find(k => k.id === p.package_id)?.sessions_included) continue;
    const { data: u } = await db.rpc('plan_usage', { p_plan: p.id, p_date: today });
    const use = (u ?? [])[0] as { period_start: string; included: number; used: number } | undefined;
    if (!use || use.used === 0) continue; // nothing used yet in this period, e.g. an old pass
    const inc = use.included, left = inc - use.used, from = use.period_start;
    if (![3, 1, 0].includes(left) || !await once(`sess:${p.id}:${from}:${left}`)) continue;
    const s = students.find(x => x.id === p.student_id); if (!s) continue;
    const to = [...new Set([...(s.guardian_emails ?? []), ...(s.student_emails ?? [])].map((e: string) => e.toLowerCase()))];
    if (!to.length) continue;
    const first = String(s.name).split(' ')[0];
    const what = left === 0 ? `${first} has used all ${inc} sessions` : `${first} has ${left} session${left > 1 ? 's' : ''} left`;
    await sendEmail(to, `${what} · ${p.description}`, `${what} in ${p.description}.\n\n${left === 0 ? 'Renew now so training continues without a break.' : 'Plan ahead and renew so training continues without a break.'}\n\nSee you on the mat,\nSHERO`, false,
      { heading: left === 0 ? 'Time to renew' : `${left} session${left > 1 ? 's' : ''} left`, cta: { label: 'Renew in the app', url: `${APP}/member/profiles` } });
    await push(to, left === 0 ? 'Package used up' : `${left} session${left > 1 ? 's' : ''} left`, `${what} in ${p.description}.`, '/member/profiles'); out.sessions++;
  }
  // Payment reminders: 3 days before the due date and on the day.
  const { data: open } = await db.from('charge_balances').select('id,student_id,description,due_date,balance_php').gt('balance_php', 0).in('due_date', [today, addDays(today, 3)]);
  for (const c of open ?? []) {
    const s = students.find(x => x.id === c.student_id); if (!s) continue;
    const to = famOf(s); if (!to.length || !await once(`due:${c.id}:${c.due_date}:${c.due_date === today ? 0 : 3}`)) continue;
    await push(to, c.due_date === today ? 'Payment due today' : 'Payment due in 3 days', `${s.name} · ${c.description} · ${peso(c.balance_php)}`, '/member/payments'); out.due++;
  }
  return { ok: true, mode, ...out };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    if (b.kind === 'daily') {
      const { data: k } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
      if (!k || req.headers.get('x-cron-key') !== k.value) return json({ ok: false }, 403);
      return json(await daily());
    }
    if (b.kind === 'push-key') return json({ publicKey: (await vapid()).publicKey });

    const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
    const { data: u } = token.split('.').length === 3 ? await db.auth.getUser(token) : { data: { user: null } };
    const email = u.user?.email?.toLowerCase() ?? '';
    const { data: acc } = email ? await db.from('portal_access').select('role').eq('email', email).eq('active', true) : { data: [] };
    const roles = (acc ?? []).map(r => r.role);
    const staff = roles.includes('admin') || roles.includes('finance');

    switch (b.kind) {
      case 'test': { // staff: check that sending works, to their own email
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        return json(await sendEmail([email], 'SHERO app test email', 'This is a test from the SHERO app. Emails are working, and this is how they look.', false, { heading: 'Emails are working!', cta: { label: 'Open the SHERO app', url: APP } }));
      }
      case 'email': { // staff: invoices, blasts, anything
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const to = (b.to as string[]).filter(x => /@/.test(x));
        return json(await sendEmail(to, String(b.subject), String(b.text), to.length > 1 && b.bcc !== false,
          { heading: b.heading ? String(b.heading) : undefined, cta: b.ctaLabel && b.ctaUrl ? { label: String(b.ctaLabel), url: String(b.ctaUrl) } : undefined }));
      }
      case 'push': { // staff: announcements, schedule changes
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const to = [...(b.emails ?? []), ...(b.roles ? await roleEmails(b.roles) : [])];
        return json(await push(to, String(b.title), String(b.body), b.url));
      }
      case 'booking-invoice': // family: the invoice for a class they just booked
      case 'private-invoice': // coach (or staff): the invoice after the coach accepts a private class
      case 'invoice': { // staff: email an invoice and record it
        const { data: c } = await db.from('charge_balances').select('*').eq('id', b.id).single();
        const { data: s } = await db.from('students').select('name,guardian_emails,student_emails').eq('id', c?.student_id).single();
        if (b.kind === 'booking-invoice') {
          const mine = [...(s?.guardian_emails ?? []), ...(s?.student_emails ?? [])].some((e: string) => e.toLowerCase() === email);
          if (!c || !mine || !String(c.legacy_id ?? '').startsWith('booking-') || c.invoice_sent_at) return json({ ok: false, reason: 'not-allowed' }, 403);
          b.to = email;
          await push(await roleEmails(['admin']), 'New class booking', `${s?.name} · ${c.description}`, '/admin/schedule?t=Bookings&v=Class+bookings');
        } else if (b.kind === 'private-invoice') {
          const { data: pc } = await db.from('private_classes').select('head_coach_id,created_by').eq('charge_id', b.id).maybeSingle();
          const { data: me } = email ? await db.from('coaches').select('id').ilike('email', email).maybeSingle() : { data: null };
          if (!c || !pc || !(staff || (me && me.id === pc.head_coach_id)) || c.invoice_sent_at) return json({ ok: false, reason: 'not-allowed' }, 403);
          b.to = s?.guardian_emails?.[0] ?? s?.student_emails?.[0] ?? pc.created_by;
          await push(await roleEmails(['admin']), 'Coach accepted a private class', `${s?.name} · ${c.description}`, '/admin/schedule?t=Bookings&v=Private+classes');
        } else if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
        const inv = invoiceHtml(c, s?.name ?? 'Student', b.to, pi?.value ?? '');
        const r = await sendEmail([b.to], `SHERO invoice ${inv.no} · ${c.description}`, inv.text, false, { html: inv.html });
        if (r.ok) await db.from('student_charges').update({ invoice_sent_at: new Date().toISOString(), invoice_sent_to: b.to }).eq('id', b.id);
        await push([b.to], 'New SHERO invoice', `${c.description} · ${peso(c.balance_php)} due ${c.due_date}`, '/member/payments');
        return json(r);
      }
      case 'order': { // anyone: the order's own invoice, once (staff can resend)
        const { data: o } = await db.from('merch_orders').select('*').eq('id', b.id).single();
        if (!o || (o.invoice_status?.startsWith('Sent') && !staff)) return json({ ok: false, reason: 'already-sent' });
        const lines = (o.items as { qty: number; name: string; price: number }[]).map(i => `${i.qty}× ${i.name} · ${peso(i.qty * i.price)}`).join('\n');
        const text = `Hi ${o.name},\n\nThank you for your SHERO order.\n\n${lines}\nTotal: ${peso(o.total_php)}\nFulfilment: ${o.fulfillment}\n\nPlease pay within 3 days, then send your payment screenshot using the button below.\n\nThank you,\nSHERO`;
        const r = await sendEmail([o.email], 'Your SHERO order', text, false, { heading: 'Thank you for your order!', cta: { label: 'Pay and send screenshot', url: `${APP}/shop/order/${o.id}` } });
        if (r.ok) await db.from('merch_orders').update({ invoice_status: 'Sent ' + new Date().toISOString().slice(0, 10) }).eq('id', o.id);
        if (!staff) await push(await roleEmails(['admin']), 'New shop order', `${o.name} · ${peso(o.total_php)}`, '/admin/merch?t=Orders');
        return json(r);
      }
      case 'registration': { // anyone: receipt for their own registration, once
        const { data: g } = await db.from('registration_requests').select('*').eq('id', b.id).single();
        if (!g || g.receipt_email_status) return json({ ok: false, reason: 'already-sent' });
        const text = `Hi,\n\nWe received the SHERO registration for ${[g.first_name, g.last_name].filter(Boolean).join(' ')}.\nPackage: ${g.package ?? ''}\nPreferred start: ${g.preferred_start ?? ''}\n\nWe'll email you once your enrolment is confirmed.\n\nThank you,\nSHERO`;
        const r = await sendEmail([g.email], 'SHERO registration received', text, false, { heading: 'Welcome to SHERO!', hero: '🥋' });
        await db.from('registration_requests').update({ receipt_email_status: r.ok ? 'Sent' : 'Not sent' }).eq('id', g.id);
        await push(await roleEmails(['admin']), 'New registration', [g.first_name, g.last_name].filter(Boolean).join(' '), '/admin/members?t=Registrations');
        return json(r);
      }
      case 'alert': { // signed-in users: tell staff something needs review (fixed messages only)
        if (!email) return json({ ok: false, reason: 'sign-in' }, 401);
        const A: Record<string, [string[], string, string, string]> = {
          proof: [['finance'], 'Payment screenshot to check', 'A family sent a payment screenshot.', '/finance/proofs'],
          'class-booking': [['admin'], 'New class booking', 'A family booked a class on their package.', '/admin/schedule?t=Bookings&v=Class+bookings'],
          'family-request': [['admin'], 'New family request', 'A family sent a class or package request.', '/admin/members?t=Family%20requests'],
          'coach-request': [['admin'], 'New coach request', 'A coach sent a leave, availability or private class request.', '/admin/coaches?t=Requests'],
          booking: [['admin'], 'New booking request', 'A member asked to book the studio or a private class.', '/admin/schedule?t=Bookings'],
          'private-declined': [['admin'], 'Coach declined a private class', 'Pick another coach for the private class request.', '/admin/schedule?t=Bookings&v=Private+classes'],
        };
        const a = A[b.type]; if (!a) return json({ ok: false }, 400);
        return json(await push(await roleEmails(a[0]), a[1], a[2], a[3]));
      }
    }
    return json({ ok: false, reason: 'unknown' }, 400);
  } catch (e) {
    return json({ ok: false, reason: String(e) }, 500);
  }
});
