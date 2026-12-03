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
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const peso = (n: number) => '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

async function sendEmail(to: string[], subject: string, text: string, bcc = false) {
  if (!gmail && !RESEND) return { ok: false, reason: 'no-email-sender' };
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222">${esc(text).replace(/\n/g, '<br>')}</div>`;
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

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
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
        return json(await sendEmail([email], 'SHERO app test email', 'This is a test from the SHERO app. Emails are working.'));
      }
      case 'email': { // staff: invoices, blasts, anything
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const to = (b.to as string[]).filter(x => /@/.test(x));
        return json(await sendEmail(to, String(b.subject), String(b.text), to.length > 1 && b.bcc !== false));
      }
      case 'push': { // staff: announcements, schedule changes
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const to = [...(b.emails ?? []), ...(b.roles ? await roleEmails(b.roles) : [])];
        return json(await push(to, String(b.title), String(b.body), b.url));
      }
      case 'invoice': { // staff: email an invoice and record it
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: c } = await db.from('charge_balances').select('*').eq('id', b.id).single();
        const { data: s } = await db.from('students').select('name').eq('id', c.student_id).single();
        const text = `Hi,\n\nHere is SHERO's invoice for ${s?.name}.\n\nCharge: ${c.description}\nDue date: ${c.due_date}\nAmount: ${peso(c.amount_php)}\nBalance: ${peso(c.balance_php)}\n\nTo pay, sign in to the SHERO app, open Payments, and upload your payment screenshot for this invoice:\n${APP}/member/payments\n\nThank you,\nSHERO`;
        const r = await sendEmail([b.to], `SHERO invoice · ${c.description}`, text);
        if (r.ok) await db.from('student_charges').update({ invoice_sent_at: new Date().toISOString(), invoice_sent_to: b.to }).eq('id', b.id);
        await push([b.to], 'New SHERO invoice', `${c.description} · ${peso(c.balance_php)} due ${c.due_date}`, '/member/payments');
        return json(r);
      }
      case 'order': { // anyone: the order's own invoice, once (staff can resend)
        const { data: o } = await db.from('merch_orders').select('*').eq('id', b.id).single();
        if (!o || (o.invoice_status?.startsWith('Sent') && !staff)) return json({ ok: false, reason: 'already-sent' });
        const lines = (o.items as { qty: number; name: string; price: number }[]).map(i => `${i.qty}× ${i.name} · ${peso(i.qty * i.price)}`).join('\n');
        const text = `Hi ${o.name},\n\nThank you for your SHERO order.\n\n${lines}\nTotal: ${peso(o.total_php)}\nFulfilment: ${o.fulfillment}\n\nPlease pay within 3 days and send your payment screenshot here:\n${APP}/shop/order/${o.id}\n\nThank you,\nSHERO`;
        const r = await sendEmail([o.email], 'Your SHERO order', text);
        if (r.ok) await db.from('merch_orders').update({ invoice_status: 'Sent ' + new Date().toISOString().slice(0, 10) }).eq('id', o.id);
        if (!staff) await push(await roleEmails(['admin']), 'New shop order', `${o.name} · ${peso(o.total_php)}`, '/admin/merch?t=Orders');
        return json(r);
      }
      case 'registration': { // anyone: receipt for their own registration, once
        const { data: g } = await db.from('registration_requests').select('*').eq('id', b.id).single();
        if (!g || g.receipt_email_status) return json({ ok: false, reason: 'already-sent' });
        const text = `Hi,\n\nWe received the SHERO registration for ${[g.first_name, g.last_name].filter(Boolean).join(' ')}.\nPackage: ${g.package ?? ''}\nPreferred start: ${g.preferred_start ?? ''}\n\nWe'll email you once your enrolment is confirmed.\n\nThank you,\nSHERO`;
        const r = await sendEmail([g.email], 'SHERO registration received', text);
        await db.from('registration_requests').update({ receipt_email_status: r.ok ? 'Sent' : 'Not sent' }).eq('id', g.id);
        await push(await roleEmails(['admin']), 'New registration', [g.first_name, g.last_name].filter(Boolean).join(' '), '/admin/members?t=Registrations');
        return json(r);
      }
      case 'alert': { // signed-in users: tell staff something needs review (fixed messages only)
        if (!email) return json({ ok: false, reason: 'sign-in' }, 401);
        const A: Record<string, [string[], string, string, string]> = {
          proof: [['finance'], 'Payment screenshot to check', 'A family sent a payment screenshot.', '/finance/proofs'],
          'family-request': [['admin'], 'New family request', 'A family sent a class or package request.', '/admin/members?t=Family%20requests'],
          'coach-request': [['admin'], 'New coach request', 'A coach sent a leave, availability or private class request.', '/admin/coaches?t=Requests'],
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
