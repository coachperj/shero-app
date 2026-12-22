import RichText from '../../components/RichText';
import { stripMarks } from '../../components/FormatBar';
import { Link } from 'react-router-dom';
import { titleCase } from '../admin/ClassList';
import { JoinCard } from './MemberPages';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { beltColor, manilaToday, peso, time12 } from '../../lib/format';
import Loading from '../../components/Loading';
import { sessionsLeft } from '../../lib/sessions';

type Student = { id: string; name: string; belt: string | null; next_grading: string | null; guardian_emails: string[]; student_emails: string[] };
type Charge = { id: string; student_id: string; description: string; due_date: string; amount_php: number; paid_php: number; balance_php: number; legacy_id: string | null };
type Notice = { id: string; title: string; message: string; pinned: boolean; start_date: string; end_date: string | null; instagram_url: string | null; photo_path: string | null; created_at: string };
type Slot = { id: string; day_of_week: number; class_name: string; start_time: string; end_time: string };
type Override = { date: string; slot_id: string; status: string; reason: string | null; edit_name: string | null; edit_start: string | null; edit_end: string | null };
type Att = { id: string; student_id: string; date: string; status: string; class_label: string | null; slot_id: string | null };
type Event = { id: string; title: string; start_date: string; start_time: string | null; venue: string | null; all_day: boolean | null };
type Product = { product: string; variant: string | null; price_php: number; photo_path: string | null; photo_paths: string[] | null; free_shipping: boolean | null; featured: boolean | null; featured_until: string | null };

// Instagram post links become an embedded post.
const igEmbed = (u: string | null) => { const m = u?.match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|tv)\/([\w-]+)/); return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/` : ''; };
const merchPhoto = (p?: string | null) => p?.startsWith('/') ? p : p ? supabase.storage.from('merch').getPublicUrl(p).data.publicUrl : '';
const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dow = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const nowHM = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const dayLabel = (d: string, today: string) => d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' });
const fmt = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
const attended = (a: Att) => a.status === 'Present' || a.status === 'Late';

// The student's usual classes: their roster, or else the classes they went to most in the last 60 days.
function usualSlots(sid: string, roster: { student_id: string; slot_id: string; end_date: string | null }[], att: Att[], today: string) {
  const r = roster.filter(x => x.student_id === sid && (!x.end_date || x.end_date >= today)).map(x => x.slot_id);
  if (r.length) return r;
  const n = new Map<string, number>();
  for (const a of att) if (a.student_id === sid && a.slot_id && attended(a) && a.date >= addDays(today, -60)) n.set(a.slot_id, (n.get(a.slot_id) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]);
}

// The next class from those, over the next 2 weeks, with any cancellation or change on the way.
function nextClass(ids: string[], slots: Slot[], ov: Override[], today: string) {
  const mine = slots.filter(s => ids.includes(s.id));
  if (!mine.length) return null;
  const now = nowHM(); const cancelled: { date: string; name: string; reason: string | null }[] = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    for (const s of mine.filter(x => x.day_of_week === dow(d)).sort((a, b) => a.start_time.localeCompare(b.start_time))) {
      const o = ov.find(x => x.date === d && x.slot_id === s.id);
      const start = o?.edit_start ?? s.start_time, end = o?.edit_end ?? s.end_time;
      if (d === today && end.slice(0, 5) <= now) continue;
      if (o && (o.status === 'Cancelled' || o.status === 'Deleted')) { cancelled.push({ date: d, name: s.class_name, reason: o.reason }); continue; }
      const changed = !!o && (!!o.edit_start || !!o.edit_end || !!o.edit_name);
      return { date: d, name: o?.edit_name || s.class_name, start, end, changed, cancelled };
    }
  }
  return { date: null, name: '', start: '', end: '', changed: false, cancelled };
}

// Weeks in a row (this week or last week counts as current) with at least one class.
function weekStreak(dates: string[], today: string) {
  const wk = (d: string) => Math.floor((Date.parse(d + 'T00:00:00Z') / 86400000 + 3) / 7); // Monday-start weeks
  const set = new Set(dates.map(wk));
  let w = wk(today); if (!set.has(w)) w--;
  let n = 0; while (set.has(w)) { n++; w--; }
  return n;
}

// One card per design (product + variant), featured first, lowest price shown. Up to 8.
function shopStrip(rows: Product[], today: string) {
  const m = new Map<string, Product & { from: number; hot: boolean; ph: string }>();
  for (const r of rows) {
    const k = r.product + '|' + (r.variant ?? '');
    const ph = r.photo_paths?.[0] ?? r.photo_path ?? '';
    const hot = !!r.featured && (!r.featured_until || r.featured_until >= today);
    const x = m.get(k);
    if (!x) m.set(k, { ...r, from: Number(r.price_php), hot, ph });
    else { x.from = Math.min(x.from, Number(r.price_php)); x.hot ||= hot; x.ph ||= ph; x.free_shipping ||= r.free_shipping; }
  }
  return [...m.values()].filter(p => p.ph).sort((a, b) => Number(b.hot) - Number(a.hot)).slice(0, 8);
}

// Cancelled classes grouped by class and reason: "Sparring class · Class break" with one chip per day.
function offGroups(list: { date: string; name: string; reason: string | null }[], today: string) {
  const m = new Map<string, { key: string; name: string; reason: string | null; days: string[] }>();
  for (const c of list) { const k = c.name + '|' + (c.reason ?? ''); if (!m.has(k)) m.set(k, { key: k, name: c.name, reason: c.reason, days: [] }); m.get(k)!.days.push(dayLabel(c.date, today)); }
  return [...m.values()];
}

export default function MemberHome() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const { data, error } = useLoad('member-home-v3:' + email, async () => {
    const today = manilaToday();
    const { data: students, error: e1 } = await supabase.from('students')
      .select('id,name,belt,next_grading,guardian_emails,student_emails').or('active.eq.true,demo.eq.true').order('name');
    if (e1) throw e1;
    const mine = (students ?? []).filter(s => [...s.guardian_emails, ...s.student_emails].some((e: string) => e.toLowerCase() === email)) as Student[];
    const ids = mine.length ? mine.map(s => s.id) : ['00000000-0000-0000-0000-000000000000'];
    const [charges, notices, roster, att, slots, ov, pkgs, events, feat] = await Promise.all([
      supabase.from('charge_balances').select('id,student_id,description,due_date,amount_php,paid_php,balance_php,legacy_id').in('student_id', ids),
      supabase.from('family_announcements').select('id,title,message,pinned,start_date,end_date,instagram_url,photo_path,created_at')
        .eq('active', true).in('audience', ['Members', 'Everyone']).lte('start_date', today).order('pinned', { ascending: false }).order('start_date', { ascending: false }).limit(12),
      supabase.from('student_roster').select('student_id,slot_id,end_date').in('student_id', ids),
      supabase.from('student_attendance').select('id,student_id,date,status,class_label,slot_id').in('student_id', ids).neq('status', 'Removed').gte('date', addDays(today, -400)).order('date', { ascending: false }).limit(3000),
      supabase.from('class_slots').select('id,day_of_week,class_name,start_time,end_time').eq('active', true),
      supabase.from('schedule_overrides').select('date,slot_id,status,reason,edit_name,edit_start,edit_end').gte('date', today).lte('date', addDays(today, 14)),
      supabase.from('packages').select('id,name,sessions_included'),
      supabase.from('special_events').select('id,title,start_date,start_time,venue,all_day').eq('family_visible', true).eq('status', 'Scheduled').gte('start_date', today).order('start_date').limit(4),
      supabase.from('merch_inventory').select('product,variant,price_php,photo_path,photo_paths,free_shipping,featured,featured_until').eq('active', true).limit(300),
    ]);
    const all = ((notices.data ?? []) as Notice[]).filter(n => !n.end_date || n.end_date >= today);
    return { today, students: mine, charges: (charges.data ?? []) as Charge[], pinned: all.filter(n => n.pinned), latest: all.filter(n => !n.pinned).slice(0, 3),
      roster: roster.data ?? [], att: (att.data ?? []) as Att[], slots: (slots.data ?? []) as Slot[], ov: (ov.data ?? []) as Override[],
      pkgs: pkgs.data ?? [], events: (events.data ?? []) as Event[], shop: shopStrip((feat.data ?? []) as Product[], today) };
  });

  if (!data || !data.pinned) return <Loading error={error} />;
  const { today } = data;
  const month = today.slice(0, 7);
  const gradings = data.students.filter(s => s.next_grading && s.next_grading >= today);
  return <>
    <h2 className="h">Home</h2>
    {data.students.length === 0 && <JoinCard />}
    {data.students.length > 0 && (data.pinned.length > 0 || data.latest.length > 0) && <><h3 className="sec" style={{ marginTop: 0 }}>Latest from the Feed <Link to="../feed" className="small" style={{ fontWeight: 500 }}>See all</Link></h3>
    {data.students.length > 0 && data.pinned.map(n => <div key={n.id} className="notice"><b>📌 {n.title}</b><RichText text={n.message} />
      {igEmbed(n.instagram_url) && <iframe className="igframe" src={igEmbed(n.instagram_url)} title={'Instagram post: ' + n.title} loading="lazy" style={{ marginTop: 10 }} />}</div>)}
    {data.students.length > 0 && data.latest.length > 0 && <div className="card flush"><div className="list">{data.latest.map(n => <Link to="../feed" className="item" key={n.id} style={{ textDecoration: 'none', color: 'inherit' }}>
        {n.photo_path && <img src={merchPhoto(n.photo_path)} alt="" className="home-thumb" loading="lazy" />}
        <div className="grow"><div className="title">{n.title}</div><div className="small home-clip">{stripMarks(n.message)}</div></div></Link>)}</div></div>}
</>}


    {data.students.map(s => {
      const open = data.charges.filter(c => c.student_id === s.id && Number(c.balance_php) > 0);
      const overdue = open.filter(c => c.due_date < today).reduce((n, c) => n + Number(c.balance_php), 0);
      const due = open.filter(c => c.due_date >= today).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
      const att = data.att.filter(a => a.student_id === s.id);
      const nc = nextClass(usualSlots(s.id, data.roster, att, today), data.slots, data.ov, today);
      const sl = sessionsLeft(data.charges.filter(c => c.student_id === s.id), att, data.pkgs as { id: string; name: string; sessions_included: number | null }[], null, today);
      const left = sl.included != null ? Math.max(0, sl.included - sl.used) : null;
      const thisMonth = att.filter(a => attended(a) && a.date.startsWith(month)).length;
      const streak = weekStreak(att.filter(attended).map(a => a.date), today);
      return <div className="card home-kid" key={s.id}>
        <div className="row" style={{ alignItems: 'center' }}>
          <div className="grow"><div className="title" style={{ fontWeight: 700 }}>{s.name}</div><span className={'belt ' + beltColor(s.belt)}>{s.belt ?? 'Belt not recorded'}</span></div>
          <Link to="../payments" style={{ textDecoration: 'none' }}>{overdue ? <span className="pill bad">{peso(overdue)} overdue</span>
            : due ? <span className="pill warn">{peso(due.balance_php)} due {fmt(due.due_date)}</span> : <span className="pill ok">Paid up</span>}</Link>
        </div>
        <div className="home-tiles">
          <Link to="../schedule" className="home-tile">
            <span className="l">Next class</span>
            {nc?.date ? <><b className="v">{dayLabel(nc.date, today)} · {time12(nc.start)}</b><span className="s">{nc.name}{nc.changed ? ' · time changed' : ''}</span></>
              : <><b className="v">See schedule</b><span className="s">{nc ? 'No class in the next 2 weeks' : 'Pick a class on the Schedule'}</span></>}
          </Link>
          <div className="home-tile">
            <span className="l">Sessions left</span>
            {sl.name ? <><b className="v">{left == null ? 'Unlimited' : <>{left}<small> of {sl.included}</small></>}</b><span className="s">{sl.name}{sl.end ? ` · until ${fmt(addDays(sl.end, -1))}` : ''}</span></>
              : <><b className="v">—</b><span className="s">No package found</span></>}
          </div>
          <div className="home-tile">
            <span className="l">This month</span>
            <b className="v">{thisMonth} class{thisMonth === 1 ? '' : 'es'}</b>
            <span className="s">{streak >= 2 ? `🔥 ${streak}-week streak` : streak === 1 ? 'Trained this week. Keep it up!' : 'Come train this week!'}</span>
          </div>
        </div>
        {nc?.cancelled.length ? <div className="home-off">{offGroups(nc.cancelled, today).map(g => <div key={g.key}>
          <span className="l">No class{g.reason ? ' · ' + titleCase(g.reason) : ''}</span>
          <b>{titleCase(g.name)}</b><div className="home-off-days">{g.days.map(d => <span key={d} className="ichip">{d}</span>)}</div></div>)}</div> : null}
      </div>;
    })}

    {data.shop.length > 0 && <><h3 className="sec">SHERO Shop <Link to="../shop" className="small" style={{ fontWeight: 500 }}>See all</Link></h3>
      {(() => { const p = data.shop[0]; return <Link to="../shop" className="card home-hero">
        <img src={merchPhoto(p.ph)} alt="" />
        <div className="grow"><span className="l">{p.hot ? 'New · Limited time' : 'SHERO merch'}</span><b>{p.variant ?? p.product}</b>
          <span className="small">{p.variant ? p.product + ' · ' : ''}{peso(p.from)}{p.free_shipping ? ' · FREE shipping' : ''}</span>
          <span className="btn sm">Shop now</span></div>
      </Link>; })()}
      {data.shop.length > 1 && <div className="home-strip">{data.shop.slice(1).map(p => <Link to="../shop" className="home-prod" key={p.product + p.variant}>
        <span className="ph"><img src={merchPhoto(p.ph)} alt="" loading="lazy" />{p.hot && <i>New</i>}</span>
        <b>{p.variant ?? p.product}</b>
        <span className="small">{peso(p.from)}{p.free_shipping ? ' · Free ship' : ''}</span>
      </Link>)}</div>}</>}

    {(data.events.length > 0 || gradings.length > 0) && <><h3 className="sec">Coming up</h3>
      <div className="card flush"><div className="list">
        {gradings.map(s => <div className="item" key={'g' + s.id}><div className="home-date"><b>{new Date(s.next_grading! + 'T00:00:00').getDate()}</b><small>{new Date(s.next_grading! + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short' })}</small></div>
          <div className="grow"><div className="title">Belt grading</div><div className="small">{s.name}</div></div></div>)}
        {data.events.map(e => <div className="item" key={e.id}><div className="home-date"><b>{new Date(e.start_date + 'T00:00:00').getDate()}</b><small>{new Date(e.start_date + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short' })}</small></div>
          <div className="grow"><div className="title">{e.title}</div><div className="small">{dayLabel(e.start_date, today)}{!e.all_day && e.start_time ? ' · ' + time12(e.start_time) : ''}{e.venue ? ' · ' + e.venue : ''}</div></div></div>)}
      </div></div></>}


  </>;
}
