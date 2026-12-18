// 8 AM summary email for the studio (info@): what needs doing today, today's classes, money, and who is low on sessions.
// Runs from pg_cron ('shero-digest') with the cron key. A request with {"dry":true} only returns the counts (no names, no email).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import nodemailer from 'npm:nodemailer@6.9.16';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const GMAIL_USER = Deno.env.get('GMAIL_USER');
const GMAIL_PASS = Deno.env.get('GMAIL_APP_PASSWORD');
const FROM = Deno.env.get('EMAIL_FROM') ?? `SHERO <${GMAIL_USER ?? 'no-reply@shero.com.ph'}>`;
const TO = (Deno.env.get('EMAIL_ARCHIVE') ?? 'info@shero.com.ph').toLowerCase();
const APP = Deno.env.get('APP_URL') ?? 'https://app.shero.com.ph';
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
const peso = (n: number) => '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const esc = (s: string) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
// deno-lint-ignore no-explicit-any
const cnt = async (t: string, f: (q: any) => any) => (await f(db.from(t).select('id', { count: 'exact', head: true }))).count ?? 0;

async function build(today: string) {
  const dow = new Date(today + 'T00:00:00Z').getUTCDay();
  const start = Date.parse(today + 'T00:00:00+08:00');
  const [toCheck, toPack, packed, proofs, regs, trials, rentals, overdue, slots, sales] = await Promise.all([
    cnt('merch_orders', q => q.in('status', ['For verification', 'Payment processing'])),
    cnt('merch_orders', q => q.eq('status', 'Paid').is('packed_at', null)),
    cnt('merch_orders', q => q.eq('status', 'Paid').not('packed_at', 'is', null)),
    cnt('payment_proofs', q => q.eq('status', 'Pending')),
    cnt('registration_requests', q => q.in('status', ['Pending', 'Processing'])),
    db.from('trial_bookings').select('student_name,status').eq('class_date', today),
    db.from('studio_rentals').select('client_name,start_time,status').eq('date', today),
    db.from('charge_balances').select('balance_php').gt('balance_php', 0).lt('due_date', today),
    db.from('class_slots').select('id,class_name,start_time').eq('active', true).eq('day_of_week', dow).order('start_time'),
    db.from('merch_orders').select('total_php').gte('created_at', new Date(start - 864e5).toISOString()).lt('created_at', new Date(start).toISOString())
      .not('status', 'in', '(Expired,Cancelled,Awaiting payment,Payment processing)'),
  ]);
  const { data: ov } = await db.from('schedule_overrides').select('slot_id,status').eq('date', today);
  const off = new Set((ov ?? []).filter(o => /cancel|delete/i.test(String(o.status ?? ''))).map(o => o.slot_id));
  const cancelled = off.size;
  // Students with 1 or 0 sessions left in their package this period.
  const low: string[] = [];
  const [{ data: plans }, { data: pkgs }, { data: studs }] = await Promise.all([
    db.from('billing_plans').select('id,student_id,package_id,first_due').eq('active', true),
    db.from('packages').select('id,sessions_included'), db.from('students').select('id,name').eq('active', true)]);
  for (const p of plans ?? []) {
    if (p.first_due && p.first_due > today) continue;
    if (!(pkgs ?? []).find(k => k.id === p.package_id)?.sessions_included) continue;
    const st = (studs ?? []).find(x => x.id === p.student_id); if (!st) continue;
    const { data: u } = await db.rpc('plan_usage', { p_plan: p.id, p_date: today });
    const use = (u ?? [])[0] as { included: number; used: number } | undefined;
    if (use && use.used > 0 && use.included - use.used <= 1) low.push(`${st.name} (${Math.max(use.included - use.used, 0)} left)`);
  }
  const live = (s: unknown) => !/cancel|declin|reject|expire/i.test(String(s ?? ''));
  const t = (trials.data ?? []).filter(x => live(x.status));
  const r = (rentals.data ?? []).filter(x => live(x.status));
  const od = (overdue.data ?? []) as { balance_php: number }[];
  const sold = (sales.data ?? []) as { total_php: number }[];
  const cls = ((slots.data ?? []) as { id: string; class_name: string; start_time: string }[]).filter(c => !off.has(c.id));
  const t12 = (x: string) => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };
  const todo: [number, string, string][] = ([
    [toCheck, 'shop payment', 'to check', '/admin/merch?t=Orders&v=To+check'],
    [toPack, 'order', 'to pack', '/admin/merch?t=Orders&v=To+pack'],
    [packed, 'packed order', 'waiting for J&T', '/admin/merch?t=Orders&v=Packed'],
    [proofs, 'invoice screenshot', 'to approve', '/finance/proofs'],
    [regs, 'registration', 'to review', '/admin/members?t=Registrations'],
  ] as [number, string, string, string][]).filter(x => x[0] > 0).map(([n, w, s, p]) => [n, `${w}${n > 1 ? 's' : ''} ${s}`, APP + p]);
  return {
    counts: { toCheck, toPack, packed, proofs, regs, trials: t.length, rentals: r.length, classes: cls.length, cancelled, overdue: od.length, low: low.length },
    todo, cls, cancelled, trials: t.map(x => x.student_name), rentals: r.map(x => `${x.client_name} at ${t12(x.start_time)}`), low,
    sales: [sold.length, sold.reduce((a, b) => a + Number(b.total_php), 0)] as [number, number],
    overdue: [od.length, od.reduce((a, b) => a + Number(b.balance_php), 0)] as [number, number], t12,
  };
}

function html(today: string, d: Awaited<ReturnType<typeof build>>) {
  const nice = new Date(today + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const h2 = (s: string) => `<div style="margin:22px 0 8px;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#8a7f8d">${s}</div>`;
  const li = (s: string) => `<div style="padding:9px 0;border-bottom:1px solid #f1ebf2;font-size:14px;line-height:1.45">${s}</div>`;
  const todo = d.todo.length ? d.todo.map(([n, w, u]) => li(`<a href="${u}" style="color:#3f2141;text-decoration:none"><b style="display:inline-block;min-width:28px;font-size:16px">${n}</b> ${esc(w)} <span style="color:#7b3f7a">→</span></a>`)).join('') : li('Nothing waiting. 🎉');
  const day = [
    d.cls.length || d.cancelled ? li(`<b>${d.cls.length} class${d.cls.length > 1 ? 'es' : ''}</b>: ${d.cls.map(c => `${d.t12(c.start_time)} ${esc(c.class_name)}`).join(' · ')}${d.cancelled ? ` <span style="color:#b4533e">(${d.cancelled} cancelled today)</span>` : ''}`) : li('No regular classes today'),
    d.trials.length ? li(`<b>${d.trials.length} trial${d.trials.length > 1 ? 's' : ''}</b>: ${d.trials.map(esc).join(', ')}`) : '',
    d.rentals.length ? li(`<b>Studio rental${d.rentals.length > 1 ? 's' : ''}</b>: ${d.rentals.map(esc).join(', ')}`) : '',
  ].join('');
  const money = li(`Yesterday's shop sales: <b>${peso(d.sales[1])}</b> (${d.sales[0]} order${d.sales[0] === 1 ? '' : 's'})`) + li(`Overdue invoices: <b>${d.overdue[0]}</b> · ${peso(d.overdue[1])}`);
  const low = d.low.length ? d.low.map(x => li(esc(x))).join('') : li('No one');
  return `<!doctype html><html><body style="margin:0;background:#f3eff4;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#231c25">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3eff4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:18px;overflow:hidden">
<tr><td style="background:#3f2141;padding:22px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><img src="${APP}/logo-white.png" alt="SHERO" height="26" style="display:block;height:26px"></td>
<td align="right" style="color:#d9c3da;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Daily summary</td></tr></table></td></tr>
<tr><td style="padding:26px 28px 28px"><h1 style="margin:0;font-size:22px;color:#3f2141">Good morning! ☀️</h1><div style="color:#6b6170;font-size:14px;margin-top:4px">${esc(nice)}</div>
${h2('To do')}${todo}${h2('Today')}${day}${h2('Money')}${money}${h2('Low on sessions (1 or 0 left)')}${low}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0"><tr><td style="background:#3f2141;border-radius:10px"><a href="${APP}/admin" style="display:inline-block;padding:12px 22px;color:#fff;text-decoration:none;font-weight:700;font-size:14px">Open the admin portal →</a></td></tr></table>
</td></tr></table></td></tr></table></body></html>`;
}

Deno.serve(async req => {
  const b = await req.json().catch(() => ({}));
  const today = manila();
  if (b.dry) { const d = await build(today); return json({ ok: true, today, counts: d.counts }); }
  const { data: k } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
  if (!k || req.headers.get('x-cron-key') !== k.value) return json({ ok: false }, 403);
  const { error: dup } = await db.from('notification_log').insert({ key: `digest:${today}` });
  if (dup) return json({ ok: true, already: true });
  if (!GMAIL_USER || !GMAIL_PASS) return json({ ok: false, reason: 'no-email-sender' });
  const d = await build(today);
  const n = d.todo.reduce((a, x) => a + x[0], 0);
  const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } });
  const text = [`SHERO today (${today})`, '', 'To do:', ...(d.todo.length ? d.todo.map(([c, w, u]) => `- ${c} ${w}: ${u}`) : ['- Nothing waiting']),
    '', `Classes: ${d.cls.length}`, `Trials: ${d.trials.join(', ') || 'none'}`, `Yesterday's shop sales: ${peso(d.sales[1])}`, `Overdue invoices: ${d.overdue[0]} (${peso(d.overdue[1])})`,
    '', 'Low on sessions:', ...(d.low.length ? d.low.map(x => '- ' + x) : ['- No one'])].join('\n');
  await mail.sendMail({ from: FROM, to: TO, subject: `SHERO today · ${n ? `${n} to do` : 'all clear'} · ${today}`, text, html: html(today, d) });
  return json({ ok: true, counts: d.counts });
});
