// The four read-only lookups behind the Claude connector. Everything is in Manila time and Philippine pesos.
// Columns are named one by one on purpose. Never select notes, cancellation reasons (can be medical), birth dates, addresses,
// phone numbers, email addresses, coach pay, payslips or screenshot paths here.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import { APP, OWNER } from './oauth.ts';

// Read-only by construction: this client refuses any request that isn't a plain read. The database also runs GET requests in a read-only transaction.
const readOnly: typeof fetch = (input, init) => {
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') throw new Error('The Claude connector is read-only.');
  return fetch(input, init);
};
export const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false }, global: { fetch: readOnly } });

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
export class BadInput extends Error {}

const DAY = 864e5;
const manilaDay = (d: Date | string | number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
export const today = () => manilaDay(Date.now());
/** 2026-12-24T14:05:00+08:00 */
const manilaTime = (iso: string) => new Date(Date.parse(iso) + 8 * 36e5).toISOString().slice(0, 19) + '+08:00';
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const weekday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const hm = (t?: string | null) => t ? t.slice(0, 5) : null;
const php = (n: unknown) => Math.round(Number(n ?? 0) * 100) / 100;
const sum = (rows: Row[], k: string) => php(rows.reduce((a, r) => a + Number(r[k] ?? 0), 0));
const link = (p: string) => APP + p;
const LINKS = {
  classes: link('/admin/schedule'), rentals: link('/admin/schedule?t=Bookings&v=Studio+rentals'), privates: link('/admin/schedule?t=Bookings&v=Private+classes'),
  bookings: link('/admin/schedule?t=Bookings&v=Class+bookings'), registrations: link('/admin/members?t=Requests&v=Registrations'), trials: link('/admin/members?t=Requests&v=Trials'),
  family: link('/admin/members?t=Requests&v=Family+requests'), proofs: link('/finance/proofs'), shopCheck: link('/admin/merch?t=Orders&v=To+check'),
  shopPack: link('/admin/merch?t=Orders&v=To+pack'), shopPacked: link('/admin/merch?t=Orders&v=Packed'), shopSales: link('/finance/more?t=Merchandise'),
  charges: link('/finance/charges'), members: link('/admin/members?t=Members&v=Students'),
};

// The database returns at most 1,000 rows a time, so read page by page.
// deno-lint-ignore no-explicit-any
async function all(q: () => any): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z')) && addDays(d, 0) === d;
const items = (o: Row) => ((o.items ?? []) as Row[]).map(i => ({ item: String(i.name ?? i.sku ?? ''), qty: Number(i.qty ?? 1) }));
const names = async () => new Map((await all(() => db.from('students').select('id,name').order('id'))).map(s => [s.id, s.name as string]));

export async function getSchedule(a: { from?: string; to?: string }) {
  const from = a.from ?? today(), to = a.to ?? addDays(from, 6);
  if (!isDay(from) || !isDay(to)) throw new BadInput('Dates must be real dates written like 2026-12-24.');
  if (to < from) throw new BadInput('"to" must be the same day as "from" or later.');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 61) throw new BadInput('Ask for at most 62 days at a time.');
  const [slots, overrides, coachRows, roster, bookings, trials, privates, rentals] = await Promise.all([
    all(() => db.from('class_slots').select('id,day_of_week,class_name,start_time,end_time,head_coach_id,assistant_coach_ids').eq('active', true).order('id')),
    all(() => db.from('schedule_overrides').select('date,slot_id,status,head_coach_id,assistant_coach_ids,team_override,edit_name,edit_start,edit_end').gte('date', from).lte('date', to).order('id')),
    all(() => db.from('coaches').select('id,name').order('id')),
    all(() => db.from('student_roster').select('student_id,slot_id,start_date,end_date').order('id')),
    all(() => db.from('class_bookings').select('student_id,slot_id,date').eq('status', 'Booked').gte('date', from).lte('date', to).order('id')),
    all(() => db.from('trial_bookings').select('id,slot_id,class_date').in('status', ['For verification', 'Confirmed']).gte('class_date', from).lte('class_date', to).order('id')),
    all(() => db.from('private_classes').select('id,date,start_time,end_time,class_name,student_name,session_type,status,head_coach_id,assistant_coach_ids').gte('date', from).lte('date', to).order('id')),
    all(() => db.from('studio_rentals').select('id,date,start_time,end_time,client_name,activity,status,total_php,paid_php').gte('date', from).lte('date', to).order('id')),
  ]);
  const coach = new Map(coachRows.map(c => [c.id, c.name as string]));
  const team = (head: string | null, asst: string[] | null) => ({ coach: head ? coach.get(head) ?? null : null, assistants: (asst ?? []).map(i => coach.get(i)).filter(Boolean) });
  const changed = new Map(overrides.map(o => [`${o.date}|${o.slot_id}`, o]));
  const out: Row[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) for (const s of slots) {
    if (s.day_of_week !== weekday(d)) continue;
    const o = changed.get(`${d}|${s.id}`);
    if (o?.status === 'Deleted') continue;
    const booked = new Set([
      ...roster.filter(r => r.slot_id === s.id && (!r.start_date || r.start_date <= d) && (!r.end_date || r.end_date >= d)).map(r => r.student_id),
      ...bookings.filter(b => b.slot_id === s.id && b.date === d).map(b => b.student_id),
      ...trials.filter(t => t.slot_id === s.id && t.class_date === d).map(t => 'trial:' + t.id),
    ]).size;
    out.push({ type: 'class', date: d, start: hm(o?.edit_start ?? s.start_time), end: hm(o?.edit_end ?? s.end_time), title: o?.edit_name || s.class_name,
      ...(o?.team_override ? team(o.head_coach_id, o.assistant_coach_ids) : team(s.head_coach_id, s.assistant_coach_ids)),
      booked, capacity: null, status: o?.status === 'Cancelled' ? 'Cancelled' : 'Scheduled', link: LINKS.classes });
  }
  for (const p of privates) out.push({ type: /extra/i.test(p.session_type ?? '') ? 'extra training' : 'private class', date: p.date, start: hm(p.start_time), end: hm(p.end_time),
    title: [p.class_name, p.student_name].filter(Boolean).join(' · '), ...team(p.head_coach_id, p.assistant_coach_ids), booked: null, capacity: null, status: p.status, link: LINKS.privates });
  for (const r of rentals) out.push({ type: 'studio rental', date: r.date, start: hm(r.start_time), end: hm(r.end_time), title: [r.client_name, r.activity].filter(Boolean).join(' · '),
    coach: null, assistants: [], booked: null, capacity: null, status: r.status, total_php: php(r.total_php), paid_php: php(r.paid_php), link: LINKS.rentals });
  out.sort((x, y) => (x.date + (x.start ?? '')).localeCompare(y.date + (y.start ?? '')));
  return { from, to, timezone: 'Asia/Manila', currency: 'PHP',
    note: 'SHERO does not store a maximum class size, so capacity is null (no limit set). "booked" counts students on the class list, app bookings and trials; members who simply show up are not counted.',
    count: out.length, items: out };
}

/** "since" as a moment. A date, or a time with no zone, is read as Manila time. */
function moment(since?: string) {
  if (!since) return Date.now() - DAY;
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(since.trim());
  const t = m && isDay(m[1]) ? Date.parse(`${m[1]}T${m[2] ?? '00:00'}${m[3] ?? '+08:00'}`) : NaN;
  if (Number.isNaN(t)) throw new BadInput('"since" must look like 2026-12-24 or 2026-12-24T09:00 (Manila time).');
  return t;
}

// Rental requests don't record when they came in, but the admin bell does.
const BELL: Record<string, [string, string]> = { 'New booking request': ['booking', link('/admin/schedule?t=Bookings')], 'New studio rental to confirm': ['booking', LINKS.rentals] };

export async function getNotifications(a: { since?: string }) {
  const at = moment(a.since), since = new Date(at).toISOString();
  if (Date.now() - at > 92 * DAY) throw new BadInput('Ask for at most the last 3 months.');
  const [bell, bookings, trials, regs, proofs, orders, classReq, pkgReq, charges, slots, who] = await Promise.all([
    all(() => db.from('notifications').select('title,body,created_at').eq('email', OWNER).in('title', Object.keys(BELL)).gte('created_at', since).order('id')),
    all(() => db.from('class_bookings').select('student_id,slot_id,date,status,created_at').gte('created_at', since).order('id')),
    all(() => db.from('trial_bookings').select('student_name,class_label,class_date,amount_php,status,created_at').gte('created_at', since).order('id')),
    all(() => db.from('registration_requests').select('first_name,last_name,package,price_php,status,submitted_at').gte('submitted_at', since).order('id')),
    all(() => db.from('payment_proofs').select('charge_id,amount_php,status,submitted_at').gte('submitted_at', since).order('id')),
    all(() => db.from('merch_orders').select('name,total_php,status,created_at').in('status', ['For verification', 'Payment processing', 'Paid', 'Ready for pickup', 'Shipped', 'Completed']).gte('created_at', since).order('id')),
    all(() => db.from('family_class_requests').select('student_id,class_name,date,status,requested_at').gte('requested_at', since).order('id')),
    all(() => db.from('family_package_requests').select('student_id,package_id,status,requested_at').gte('requested_at', since).order('id')),
    all(() => db.from('charge_balances').select('id,student_id,description').order('id')),
    all(() => db.from('class_slots').select('id,class_name').order('id')),
    names(),
  ]);
  const cls = new Map(slots.map(s => [s.id, s.class_name])), charge = new Map(charges.map(c => [c.id, c]));
  const student = (id: string) => who.get(id) ?? 'Student';
  const out: Row[] = [];
  const add = (type: string, when: string, title: string, status: string | null, url: string, amount?: unknown) =>
    out.push({ type, time: manilaTime(when), title, status, ...(amount == null ? {} : { amount_php: php(amount) }), link: url });
  for (const n of bell) add(BELL[n.title][0], n.created_at, `${n.title}: ${n.body}`, null, BELL[n.title][1]);
  for (const b of bookings) add('booking', b.created_at, `Class booking: ${student(b.student_id)}, ${cls.get(b.slot_id) ?? 'class'} on ${b.date}`, b.status, LINKS.bookings);
  for (const r of classReq) add('booking', r.requested_at, `Class request: ${student(r.student_id)}, ${r.class_name ?? 'class'}${r.date ? ' on ' + r.date : ''}`, r.status, LINKS.family);
  for (const r of pkgReq) add('booking', r.requested_at, `Package request: ${student(r.student_id)}, ${r.package_id ?? 'package'}`, r.status, LINKS.family);
  for (const t of trials) add('trial request', t.created_at, `Trial class: ${t.student_name}, ${t.class_label ?? 'class'} on ${t.class_date}`, t.status, LINKS.trials, t.amount_php);
  for (const r of regs) add('registration', r.submitted_at, `Registration: ${[r.first_name, r.last_name].filter(Boolean).join(' ')}${r.package ? ', ' + r.package : ''}`, r.status, LINKS.registrations, r.price_php);
  for (const p of proofs) { const c = charge.get(p.charge_id); add('payment', p.submitted_at, `Invoice payment sent: ${c ? `${student(c.student_id)}, ${c.description}` : 'invoice'}`, p.status, LINKS.proofs, p.amount_php); }
  for (const o of orders) add('payment', o.created_at, `Shop order: ${o.name}`, o.status, o.status === 'Paid' ? LINKS.shopPack : ['For verification', 'Payment processing'].includes(o.status) ? LINKS.shopCheck : LINKS.shopSales, o.total_php);
  out.sort((x, y) => y.time.localeCompare(x.time));
  return { since: manilaTime(since), timezone: 'Asia/Manila', currency: 'PHP',
    note: 'Newest first. Shop payments show the time the order was placed. Payments staff record by hand only have a date, so they are not listed here.', count: out.length, items: out.slice(0, 300) };
}

export async function getPending() {
  const now = new Date().toISOString();
  const [rentals, regs, trials, proofs, orders, privates, classReq, pkgReq, linkReq, charges, who] = await Promise.all([
    all(() => db.from('studio_rentals').select('id,date,start_time,end_time,client_name,activity,status,total_php,paid_php').in('status', ['Pending', 'For verification']).order('date').order('id')),
    all(() => db.from('registration_requests').select('id,first_name,last_name,package,price_php,preferred_start,status,submitted_at').in('status', ['Pending', 'Processing']).order('submitted_at').order('id')),
    all(() => db.from('trial_bookings').select('id,student_name,class_label,class_date,amount_php,status,created_at').eq('status', 'For verification').order('created_at').order('id')),
    all(() => db.from('payment_proofs').select('id,charge_id,amount_php,payment_date,status,submitted_at').eq('status', 'Pending').order('submitted_at').order('id')),
    all(() => db.from('merch_orders').select('id,name,total_php,items,status,created_at').in('status', ['For verification', 'Payment processing']).order('created_at').order('id')),
    all(() => db.from('private_classes').select('id,date,start_time,end_time,class_name,student_name,status').in('status', ['Pending', 'Declined by coach']).order('date').order('id')),
    all(() => db.from('family_class_requests').select('id').eq('status', 'Pending').order('id')),
    all(() => db.from('family_package_requests').select('id').eq('status', 'Pending').order('id')),
    all(() => db.from('family_link_requests').select('id').eq('status', 'Pending').order('id')),
    all(() => db.from('charge_balances').select('id,student_id,description').order('id')),
    names(),
  ]);
  const charge = new Map(charges.map(c => [c.id, c]));
  const out = {
    rentals: rentals.map(r => ({ client: r.client_name, activity: r.activity, date: r.date, start: hm(r.start_time), end: hm(r.end_time), status: r.status, total_php: php(r.total_php), paid_php: php(r.paid_php), link: LINKS.rentals })),
    registrations: regs.map(r => ({ student: [r.first_name, r.last_name].filter(Boolean).join(' '), package: r.package, price_php: php(r.price_php), preferred_start: r.preferred_start, status: r.status, submitted: manilaTime(r.submitted_at), link: LINKS.registrations })),
    trials: trials.map(t => ({ student: t.student_name, class: t.class_label, date: t.class_date, amount_php: php(t.amount_php), status: t.status, submitted: manilaTime(t.created_at), link: LINKS.trials })),
    payments: [
      ...proofs.map(p => { const c = charge.get(p.charge_id); return { type: 'invoice', from: c ? who.get(c.student_id) ?? 'Student' : 'Student', for: c?.description ?? 'Invoice', amount_php: php(p.amount_php), status: p.status, submitted: manilaTime(p.submitted_at), link: LINKS.proofs }; }),
      ...orders.map(o => ({ type: 'shop order', from: o.name, for: items(o).map(i => `${i.qty}x ${i.item}`).join(', '), amount_php: php(o.total_php), status: o.status, submitted: manilaTime(o.created_at), link: LINKS.shopCheck })),
    ],
    private_classes: privates.map(p => ({ student: p.student_name, class: p.class_name, date: p.date, start: hm(p.start_time), end: hm(p.end_time), status: p.status, link: LINKS.privates })),
    family_requests: { count: classReq.length + pkgReq.length + linkReq.length, link: LINKS.family },
  };
  return { as_of: manilaTime(now), timezone: 'Asia/Manila', currency: 'PHP',
    total_waiting: out.rentals.length + out.registrations.length + out.trials.length + out.payments.length + out.private_classes.length + out.family_requests.count, ...out };
}

const SOLD = ['Paid', 'Ready for pickup', 'Shipped', 'Completed'];
export async function getSummary() {
  const day = today(), month = day.slice(0, 8) + '01', week = addDays(day, -6), start = week < month ? week : month;
  const [toPack, packed, sales, overdue, plans, packages, students] = await Promise.all([
    all(() => db.from('merch_orders').select('id,name,items,total_php,payment_date,fulfillment').eq('status', 'Paid').is('packed_at', null).order('created_at').order('id')),
    all(() => db.from('merch_orders').select('id').eq('status', 'Paid').not('packed_at', 'is', null).order('id')),
    all(() => db.from('merch_orders').select('id,total_php,payment_date').in('status', SOLD).gte('payment_date', start).lte('payment_date', day).order('id')),
    all(() => db.from('charge_balances').select('id,balance_php').gt('balance_php', 0).lt('due_date', day).order('id')),
    all(() => db.from('billing_plans').select('id,student_id,package_id,first_due').eq('active', true).order('id')),
    all(() => db.from('packages').select('id,name,sessions_included').order('id')),
    all(() => db.from('students').select('id,name').eq('active', true).order('id')),
  ]);
  const pkg = new Map(packages.map(p => [p.id, p])), who = new Map(students.map(s => [s.id, s.name]));
  // Same rule as the 8 AM "SHERO today" email: 1 or 0 sessions left in a package that has been used this period.
  const counted = plans.filter(p => (!p.first_due || p.first_due <= day) && pkg.get(p.package_id)?.sessions_included && who.has(p.student_id));
  const low = (await Promise.all(counted.map(async p => {
    const { data, error } = await db.rpc('plan_usage', { p_plan: p.id, p_date: day }, { get: true });
    if (error) throw new Error(error.message);
    const u = (data as Row[])[0];
    return u && u.used > 0 && u.included - u.used <= 1 ? { student: who.get(p.student_id), package: pkg.get(p.package_id)!.name, sessions_left: Math.max(u.included - u.used, 0), sessions_included: u.included } : null;
  }))).filter(x => x !== null).sort((x, y) => x.sessions_left - y.sessions_left || String(x.student).localeCompare(String(y.student)));
  const range = (from: string, to = day) => { const r = sales.filter(o => o.payment_date >= from && o.payment_date <= to); return { orders: r.length, total_php: sum(r, 'total_php') }; };
  const yesterday = addDays(day, -1);
  return { as_of: manilaTime(new Date().toISOString()), timezone: 'Asia/Manila', currency: 'PHP',
    orders_to_pack: { count: toPack.length, orders: toPack.map(o => ({ customer: o.name, items: items(o), total_php: php(o.total_php), paid_on: o.payment_date, delivery: o.fulfillment })), link: LINKS.shopPack },
    orders_packed_waiting_to_ship: { count: packed.length, link: LINKS.shopPacked },
    shop_sales: { today: range(day), yesterday: range(yesterday, yesterday), last_7_days: range(week), this_month: range(month), link: LINKS.shopSales },
    overdue_invoices: { count: overdue.length, total_php: sum(overdue, 'balance_php'), link: LINKS.charges },
    low_on_sessions: { count: low.length, students: low, link: LINKS.members } };
}
