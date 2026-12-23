// Coach payslip email (v83): "Payroll for December 2026" with the class-by-class breakdown.
// Its own small function so the large notify function doesn't need redeploying. Admin/Finance only.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import nodemailer from 'npm:nodemailer@6.9.16';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const GMAIL_USER = Deno.env.get('GMAIL_USER');
const GMAIL_PASS = Deno.env.get('GMAIL_APP_PASSWORD');
const FROM = Deno.env.get('EMAIL_FROM') ?? `SHERO <${GMAIL_USER ?? 'no-reply@shero.com.ph'}>`;
const REPLY_TO = Deno.env.get('EMAIL_REPLY_TO') ?? 'info@shero.com.ph';
const ARCHIVE = (Deno.env.get('EMAIL_ARCHIVE') ?? 'info@shero.com.ph').toLowerCase();
const APP = Deno.env.get('APP_URL') ?? 'https://app.shero.com.ph';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const peso = (n: number) => '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
const fd = (d: string) => new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

// Same look as every other SHERO email: plum header, headline, message, breakdown table, button, footer.
function page(heading: string, paras: string[], rows: [string, string][], total: [string, string], pre: string) {
  const cell = (i: number) => i ? 'border-top:1px solid #f1ebf2;' : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f3eff4;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#231c25">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3eff4;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 2px 6px rgba(63,33,65,.06)">
<tr><td style="background:#3f2141;padding:24px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><img src="${APP}/logo-white.png" alt="SHERO" height="28" style="display:block;height:28px;border:0;color:#ffffff;font-size:20px;font-weight:800;letter-spacing:2px"></td>
<td align="right" style="color:#d9c3da;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Payslip</td></tr></table></td></tr>
<tr><td style="padding:34px 32px 10px"><h1 style="margin:0 0 18px;font-size:23px;line-height:1.3;font-weight:800;color:#3f2141">${esc(heading)}</h1>
<div style="font-size:15px;line-height:1.65;color:#3a3140">${paras.map(p => `<p style="margin:0 0 16px">${p}</p>`).join('')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;border:1px solid #ece4ee;border-radius:12px;border-collapse:separate;overflow:hidden">
${rows.map(([k, v], i) => `<tr><td style="padding:12px 16px;font-size:14px;color:#6b6170;${cell(i)}">${esc(k)}</td><td align="right" style="padding:12px 16px;font-size:14px;color:#231c25;font-weight:600;${cell(i)}">${esc(v)}</td></tr>`).join('')}
<tr><td style="padding:14px 16px;font-size:14px;font-weight:700;color:#3f2141;background:#f7f2f8;border-top:1px solid #ece4ee">${esc(total[0])}</td><td align="right" style="padding:14px 16px;font-size:17px;font-weight:800;color:#3f2141;background:#f7f2f8;border-top:1px solid #ece4ee">${esc(total[1])}</td></tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 26px"><tr><td style="background:#3f2141;border-radius:10px"><a href="${APP}/coach/today" style="display:inline-block;padding:14px 26px;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px">Open the SHERO app &rarr;</a></td></tr></table>
</td></tr>
<tr><td style="padding:0 32px"><div style="border-top:1px solid #efe8f0"></div></td></tr>
<tr><td style="padding:22px 32px 28px;font-size:12px;line-height:1.6;color:#8a7f8d">
<b style="color:#3f2141;font-size:13px">SHERO Taekwondo</b><br>BGC, Taguig · <a href="mailto:info@shero.com.ph" style="color:#7b3f7a;text-decoration:none">info@shero.com.ph</a><br>
<a href="${APP}" style="color:#7b3f7a;text-decoration:none;font-weight:600">Open the SHERO app</a> · Questions? Just reply to this email.</td></tr>
</table></td></tr></table></body></html>`;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
    const { data: u } = token.split('.').length === 3 ? await db.auth.getUser(token) : { data: { user: null } };
    const email = u.user?.email?.toLowerCase() ?? '';
    const { data: acc } = email ? await db.from('portal_access').select('role').eq('email', email).eq('active', true) : { data: [] };
    const roles = (acc ?? []).map(r => r.role);
    if (!roles.includes('admin') && !roles.includes('finance')) return json({ ok: false, reason: 'not-allowed' }, 403);
    if (!GMAIL_USER || !GMAIL_PASS) return json({ ok: false, reason: 'no-email-sender' });

    const { data: run } = await db.from('payroll_runs').select('*').eq('id', b.run_id).single();
    if (!run) return json({ ok: false, reason: 'not-found' }, 404);
    const { data: co } = await db.from('coaches').select('name,email').eq('id', run.coach_id).single();
    const to = String(co?.email ?? '').toLowerCase();
    if (!/@/.test(to)) return json({ ok: false, reason: 'no-email' });

    const ps = String(run.period_start).slice(0, 10), pe = String(run.period_end).slice(0, 10);
    const period = `${fd(ps)} to ${fd(pe)}`;
    const lastDay = new Date(Date.UTC(+pe.slice(0, 4), +pe.slice(5, 7), 0)).getUTCDate();
    const label = ps.slice(0, 7) === pe.slice(0, 7) && ps.endsWith('-01') && +pe.slice(8) === lastDay
      ? new Date(ps + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : period;
    const heading = `Payroll for ${label}`;
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 80) as { label?: string; amount?: string }[];
    const rows: [string, string][] = lines.map(l => [String(l.label ?? '').slice(0, 90), String(l.amount ?? '').slice(0, 30)]);
    rows.push(['Paid on', run.paid_on ? fd(run.paid_on) : fd(manila())]);
    if (run.paid_method) rows.push(['Paid by', String(run.paid_method)]);
    const first = String(co?.name ?? 'Coach').replace(/^Coach\s+/i, '');
    const html = page(heading, [`Hi Coach ${esc(first)},`, `Your pay for <b>${esc(period)}</b> has been sent. Thank you for all your hard work on the mat!`, "Here's the breakdown. If anything looks off, just reply to this email."],
      rows, ['Total paid', peso(run.total_php)], `${peso(run.total_php)} for ${period}`);
    const text = `Hi Coach ${first},\n\nYour pay for ${period} has been sent. Thank you for all your hard work on the mat!\n\n${rows.map(r => r.join(': ')).join('\n')}\nTotal paid: ${peso(run.total_php)}\n\nSHERO`;
    const subject = heading;

    const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } });
    await mail.sendMail({ from: FROM, replyTo: REPLY_TO, to: [to], subject, text, html });
    // The studio keeps its own copy, as with every SHERO email.
    if (ARCHIVE && to !== ARCHIVE) { try { await mail.sendMail({ from: FROM, replyTo: REPLY_TO, to: [ARCHIVE], subject: `${subject} · Coach ${first}`, text, html }); } catch { /* the coach's copy went out */ } }
    await db.from('payroll_runs').update({ payslip_sent_at: new Date().toISOString() }).eq('id', run.id);
    // In-app bell for the coach.
    await db.from('notifications').insert({ email: to, title: heading, body: `${peso(run.total_php)} for ${period}. See your payslip in your email.`, url: '/coach/today' });
    return json({ ok: true, sent: 1 });
  } catch (e) {
    return json({ ok: false, reason: String(e instanceof Error ? e.message : e) }, 500);
  }
});
