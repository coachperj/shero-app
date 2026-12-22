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
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' } });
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
    db.from('trial_bookings').select('student_name,status,slot_id').eq('class_date', today),
    db.from('studio_rentals').select('client_name,start_time,end_time,activity,status').eq('date', today),
    db.from('charge_balances').select('balance_php').gt('balance_php', 0).lt('due_date', today),
    db.from('class_slots').select('id,class_name,start_time,end_time,head_coach_id').eq('active', true).eq('day_of_week', dow).order('start_time'),
    db.from('merch_orders').select('total_php,created_at').gte('created_at', new Date(start - 7 * 864e5).toISOString()).lt('created_at', new Date(start).toISOString())
      .not('status', 'in', '(Expired,Cancelled,Awaiting payment,Payment processing)'),
  ]);
  const [{ data: ov }, { data: privs }, { data: events }, { data: leave }, { data: coaches }, { data: bdays }] = await Promise.all([
    db.from('schedule_overrides').select('slot_id,status,head_coach_id,edit_name,edit_start,edit_end').eq('date', today),
    db.from('private_classes').select('start_time,end_time,class_name,student_name,session_type,status,head_coach_id').eq('date', today),
    db.from('special_events').select('title,start_time,end_time,venue,all_day,status').lte('start_date', today).or(`end_date.gte.${today},and(end_date.is.null,start_date.eq.${today})`),
    db.from('leave_requests').select('coach_id,status').lte('start_date', today).gte('end_date', today).in('status', ['Approved', 'Pending']),
    db.from('coaches').select('id,name'),
    db.from('students').select('name,birth_date').eq('active', true).not('birth_date', 'is', null),
  ]);
  const coach = (id?: string | null) => String((coaches ?? []).find(c => c.id === id)?.name ?? '').replace(/^Coach\s+/i, '');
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
  const all = (sales.data ?? []) as { total_php: number; created_at: string }[];
  const dayOf = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(iso));
  const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(start - (7 - i) * 864e5 + 12 * 36e5); const k = dayOf(d.toISOString());
    const rows = all.filter(o => dayOf(o.created_at) === k);
    return { label: d.toLocaleDateString('en-PH', { weekday: 'short', timeZone: 'Asia/Manila' }), php: rows.reduce((a, b) => a + Number(b.total_php), 0), n: rows.length }; });
  const sold = all.filter(o => dayOf(o.created_at) === dayOf(new Date(start - 12 * 36e5).toISOString()));
  const cls = ((slots.data ?? []) as { id: string; class_name: string; start_time: string }[]).filter(c => !off.has(c.id));
  // One timeline for the day: classes (with coach, substitutes and trial students), privates, studio rentals and events.
  type Item = { start: string; end: string; kind: string; title: string; sub: string; color: string };
  const items: Item[] = [];
  for (const c of (slots.data ?? []) as { id: string; class_name: string; start_time: string; end_time: string; head_coach_id: string | null }[]) {
    if (off.has(c.id)) continue;
    const o = (ov ?? []).find(x => x.slot_id === c.id);
    const head = o?.head_coach_id ?? c.head_coach_id, sub = !!o?.head_coach_id && o.head_coach_id !== c.head_coach_id;
    const tr = t.filter(x => x.slot_id === c.id).map(x => x.student_name);
    items.push({ start: o?.edit_start ?? c.start_time, end: o?.edit_end ?? c.end_time, kind: 'Class', title: o?.edit_name || c.class_name, color: '#d0727e',
      sub: [head ? `Coach ${coach(head)}${sub ? ' (substitute)' : ''}` : '', tr.length ? `Trial: ${tr.join(', ')}` : ''].filter(Boolean).join(' · ') });
  }
  for (const p of privs ?? []) if (!/cancel|declin|pending|reject/i.test(String(p.status ?? '')))
    items.push({ start: p.start_time ?? '', end: p.end_time ?? '', kind: /extra/i.test(String(p.session_type)) ? 'Extra training' : 'Private', title: p.student_name || p.class_name || 'Private class', color: '#7a4b8c', sub: p.head_coach_id ? `Coach ${coach(p.head_coach_id)}` : '' });
  for (const x of r) items.push({ start: x.start_time ?? '', end: x.end_time ?? '', kind: 'Studio rental', title: x.client_name, color: '#c8962e', sub: x.activity ?? '' });
  for (const e of events ?? []) if (!/cancel/i.test(String(e.status ?? '')))
    items.push({ start: e.all_day ? '' : e.start_time ?? '', end: e.all_day ? '' : e.end_time ?? '', kind: 'Event', title: e.title, color: '#2f7a5b', sub: e.venue ?? '' });
  items.sort((a, b) => (a.start || '00:00').localeCompare(b.start || '00:00'));
  const away = [...new Set((leave ?? []).map(l => coach(l.coach_id) + (l.status === 'Pending' ? ' (leave not yet approved)' : '')))].filter(Boolean);
  const md = today.slice(5);
  const birthdays = (bdays ?? []).filter(b => String(b.birth_date).slice(5) === md).map(b => String(b.name));
  const stray = t.filter(x => !items.some(i => i.sub.includes(x.student_name))).map(x => x.student_name);
  const t12 = (x: string) => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };
  const todo: [number, string, string][] = ([
    [toCheck, 'shop payment', 'to check', '/admin/merch?t=Orders&v=To+check'],
    [toPack, 'order', 'to pack', '/admin/merch?t=Orders&v=To+pack'],
    [packed, 'packed order', 'waiting for J&T', '/admin/merch?t=Orders&v=Packed'],
    [proofs, 'invoice screenshot', 'to approve', '/finance/proofs'],
    [regs, 'registration', 'to review', '/admin/members?t=Registrations'],
  ] as [number, string, string, string][]).filter(x => x[0] > 0).map(([n, w, s, p]) => [n, `${w}${n > 1 ? 's' : ''} ${s}`, APP + p]);
  return {
    counts: { toCheck, toPack, packed, proofs, regs, trials: t.length, rentals: r.length, classes: cls.length, privates: items.filter(i => i.kind !== 'Class' && i.kind !== 'Studio rental' && i.kind !== 'Event').length, events: items.filter(i => i.kind === 'Event').length, away: away.length, birthdays: birthdays.length, cancelled, overdue: od.length, low: low.length },
    todo, cls, items, away, birthdays, stray, cancelled, trials: t.map(x => x.student_name), rentals: r.map(x => `${x.client_name} at ${t12(x.start_time)}`), low,
    sales: [sold.length, sold.reduce((a, b) => a + Number(b.total_php), 0)] as [number, number],
    overdue: [od.length, od.reduce((a, b) => a + Number(b.balance_php), 0)] as [number, number], t12, week,
    tiles: { toCheck, toPack, packed, proofs, regs },
  };
}

function html(today: string, d: Awaited<ReturnType<typeof build>>) {
  const nice = new Date(today + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const h2 = (s: string) => `<div style="margin:26px 0 10px;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#8a7f8d">${s}</div>`;
  // Stat tiles: amber when something is waiting, soft grey when clear.
  const tile = (n: number, label: string, path: string) => `<td width="33%" valign="top" style="padding:5px"><a href="${APP}${path}" style="display:block;height:100px;box-sizing:border-box;text-decoration:none;border-radius:14px;padding:14px 12px;background:${n ? '#fff3dc' : '#f5f1f6'};border:1px solid ${n ? '#f3d9a4' : '#ece4ee'}">
<div style="font-size:30px;line-height:1;font-weight:800;color:${n ? '#8a4b00' : '#b7aeba'}">${n}</div><div style="margin-top:6px;font-size:12px;line-height:1.3;color:${n ? '#5a3a10' : '#8a7f8d'};font-weight:600">${label}</div></a></td>`;
  const T = d.tiles;
  const tiles = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -5px"><tr>${tile(T.toCheck, 'Shop payments to check', '/admin/merch?t=Orders&v=To+check')}${tile(T.toPack, 'Orders to pack', '/admin/merch?t=Orders&v=To+pack')}${tile(T.packed, 'Packed, waiting for J&T', '/admin/merch?t=Orders&v=Packed')}</tr>
<tr>${tile(T.proofs, 'Invoice screenshots to approve', '/finance/proofs')}${tile(T.regs, 'Registrations to review', '/admin/members?t=Registrations')}${tile(d.low.length, 'Low on sessions', '/admin/members')}</tr></table>`;
  // 7-day shop sales bar chart (plain table cells, so every mail app shows it).
  const max = Math.max(1, ...d.week.map(w => w.php)); const H = 90;
  const bars = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${d.week.map((w, i) => { const h = w.php ? Math.max(4, Math.round(w.php / max * H)) : 2; const last = i === 6;
    return `<td valign="bottom" align="center" style="padding:0 4px;height:${H + 18}px"><div style="font-size:10px;color:#6b6170;margin-bottom:3px">${w.php ? '₱' + (w.php >= 1000 ? (w.php / 1000).toFixed(w.php >= 10000 ? 0 : 1) + 'k' : w.php) : ''}</div><div style="height:${h}px;background:${last ? '#d0727e' : '#3f2141'};border-radius:6px 6px 2px 2px;${w.php ? '' : 'opacity:.25'}"></div></td>`; }).join('')}</tr>
<tr>${d.week.map((w, i) => `<td align="center" style="padding-top:6px;font-size:11px;color:${i === 6 ? '#d0727e' : '#8a7f8d'};font-weight:${i === 6 ? 700 : 400}">${w.label}</td>`).join('')}</tr></table>`;
  const wk = d.week.reduce((a, w) => a + w.php, 0), wkN = d.week.reduce((a, w) => a + w.n, 0);
  const money = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -5px"><tr>
<td width="50%" style="padding:5px"><div style="border-radius:14px;padding:14px;background:#f5f1f6"><div style="font-size:12px;color:#8a7f8d;font-weight:600">Shop sales, last 7 days</div><div style="font-size:22px;font-weight:800;color:#3f2141;margin-top:4px">${peso(wk)}</div><div style="font-size:12px;color:#6b6170">${wkN} order${wkN === 1 ? '' : 's'} · yesterday ${peso(d.sales[1])}</div></div></td>
<td width="50%" style="padding:5px"><a href="${APP}/finance/charges" style="display:block;text-decoration:none;border-radius:14px;padding:14px;background:${d.overdue[0] ? '#fdeaea' : '#f5f1f6'}"><div style="font-size:12px;color:${d.overdue[0] ? '#9b2c2c' : '#8a7f8d'};font-weight:600">Overdue invoices</div><div style="font-size:22px;font-weight:800;color:${d.overdue[0] ? '#9b2c2c' : '#3f2141'};margin-top:4px">${peso(d.overdue[1])}</div><div style="font-size:12px;color:#6b6170">${d.overdue[0]} invoice${d.overdue[0] === 1 ? '' : 's'}</div></a></td></tr></table>`;
  // Today: classes, privates, studio rentals and events on one timeline.
  const span = (i: { start: string; end: string }) => i.start ? d.t12(i.start) + (i.end ? `<div style="font-weight:400;color:#8a7f8d;font-size:11px">to ${d.t12(i.end)}</div>` : '') : 'All day';
  const cls = d.items.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${d.items.map(i => `<tr><td width="74" valign="top" style="padding:7px 0;font-size:13px;font-weight:700;color:#3f2141;white-space:nowrap">${span(i)}</td><td style="padding:7px 0"><div style="border-left:3px solid ${i.color};padding-left:10px"><div style="font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${i.color}">${esc(i.kind)}</div><div style="font-size:14px;font-weight:600">${esc(i.title)}</div>${i.sub ? `<div style="font-size:12px;color:#6b6170">${esc(i.sub)}</div>` : ''}</div></td></tr>`).join('')}</table>`
    : `<div style="font-size:14px;color:#6b6170">${d.cancelled ? `All ${d.cancelled} classes are cancelled today, and nothing else is booked.` : 'Nothing is booked today.'}</div>`;
  const extra = [d.cls.length && d.cancelled ? `<span style="color:#b4533e">${d.cancelled} class${d.cancelled === 1 ? '' : 'es'} cancelled</span>` : '', d.stray.length ? `<b>Trials:</b> ${d.stray.map(esc).join(', ')}` : '',
    d.away.length ? `<b>Coaches away:</b> ${d.away.map(esc).join(', ')}` : '', d.birthdays.length ? `🎂 <b>Birthday:</b> ${d.birthdays.map(esc).join(', ')}` : ''].filter(Boolean);
  const low = d.low.length ? `<div style="font-size:13px;line-height:1.9">${d.low.map(x => `<span style="display:inline-block;background:#f5f1f6;border-radius:999px;padding:1px 10px;margin:0 4px 4px 0">${esc(x)}</span>`).join('')}</div>` : `<div style="font-size:14px;color:#6b6170">No one is running low.</div>`;
  return `<!doctype html><html><body style="margin:0;background:#f3eff4;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#231c25">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3eff4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:18px;overflow:hidden">
<tr><td style="background:#3f2141;padding:22px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td><img src="${APP}/logo-white.png" alt="SHERO" height="26" style="display:block;height:26px"></td>
<td align="right" style="color:#d9c3da;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Daily summary</td></tr></table></td></tr>
<tr><td style="padding:26px 28px 28px"><h1 style="margin:0;font-size:22px;color:#3f2141">Good morning! ☀️</h1><div style="color:#6b6170;font-size:14px;margin-top:4px">${esc(nice)}</div>
${h2('Needs you')}${tiles}
${h2('Today')}${cls}${extra.length ? `<div style="margin-top:8px;font-size:13px;color:#3a3140;line-height:1.6">${extra.join(' · ')}</div>` : ''}
${h2('Shop sales')}${bars}
${h2('Money')}${money}
${h2('Low on sessions (1 or 0 left)')}${low}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 0"><tr><td style="background:#3f2141;border-radius:10px"><a href="${APP}/admin" style="display:inline-block;padding:12px 22px;color:#fff;text-decoration:none;font-weight:700;font-size:14px">Open the admin portal →</a></td></tr></table>
</td></tr></table></td></tr></table></body></html>`;
}

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key' };
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const b = await req.json().catch(() => ({}));
  const today = manila();
  if (b.dry) { const d = await build(today); return json({ ok: true, today, counts: d.counts }); }
  if (b.now) { // an admin pressed "Send today's summary now" (Admin → Settings → Emails): send again, any time
    const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
    const { data: u } = token.split('.').length === 3 ? await db.auth.getUser(token) : { data: { user: null } };
    const email = u.user?.email?.toLowerCase() ?? '';
    const { data: acc } = email ? await db.from('portal_access').select('role').eq('email', email).eq('role', 'admin').eq('active', true) : { data: [] };
    if (!acc?.length) return json({ ok: false, reason: 'admins only' }, 403);
  } else {
    const { data: k } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
    if (!k || req.headers.get('x-cron-key') !== k.value) return json({ ok: false }, 403);
    const { error: dup } = await db.from('notification_log').insert({ key: `digest:${today}` });
    if (dup) return json({ ok: true, already: true });
  }
  if (!GMAIL_USER || !GMAIL_PASS) return json({ ok: false, reason: 'no-email-sender' });
  const d = await build(today);
  const n = d.todo.reduce((a, x) => a + x[0], 0);
  const mail = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } });
  const text = [`SHERO today (${today})`, '', 'To do:', ...(d.todo.length ? d.todo.map(([c, w, u]) => `- ${c} ${w}: ${u}`) : ['- Nothing waiting']),
    '', 'Today:', ...(d.items.length ? d.items.map(i => `- ${i.start ? d.t12(i.start) : 'All day'} ${i.kind}: ${i.title}${i.sub ? ' (' + i.sub + ')' : ''}`) : ['- Nothing booked']),
    ...(d.away.length ? [`Coaches away: ${d.away.join(', ')}`] : []), ...(d.birthdays.length ? [`Birthday: ${d.birthdays.join(', ')}`] : []), `Yesterday's shop sales: ${peso(d.sales[1])}`, `Overdue invoices: ${d.overdue[0]} (${peso(d.overdue[1])})`,
    '', 'Low on sessions:', ...(d.low.length ? d.low.map(x => '- ' + x) : ['- No one'])].join('\n');
  await mail.sendMail({ from: FROM, to: TO, subject: `SHERO today · ${n ? `${n} to do` : 'all clear'} · ${today}`, text, html: html(today, d) });
  return json({ ok: true, counts: d.counts });
});
