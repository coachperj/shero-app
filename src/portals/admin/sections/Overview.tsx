import MemberChart from '../../../components/MemberChart';
import { Link } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { manilaToday, peso } from '../../../lib/format';
import { addDays, loadSchedule } from '../../../lib/schedule';
import Loading from '../../../components/Loading';
import ClassList from '../ClassList';
import { findCoverage } from '../../../lib/coverage';
import { COVER_DAYS } from '../SubConflicts';

// The old Operations Dashboard: this month at a glance, plus today.
export default function Overview() {
  const today = manilaToday();
  const start = today.slice(0, 8) + '01';
  const end = (() => { const d = new Date(start + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return addDays(d.toISOString().slice(0, 10), -1); })();
  const { data, error } = useLoad('overview:' + today, async () => {
    const cnt = (t: string, col: string, v: string[]) => supabase.from(t).select('*', { count: 'exact', head: true }).in(col, v);
    const [sched, priv, rent, logs, leave, avail, privReq, regs, links, cls, pkgs, proofs, shop, overdue, pack, ship, trials, rentals, msgs] = await Promise.all([
      loadSchedule(start, end),
      supabase.from('private_classes').select('date,session_type,status,head_coach_id,assistant_coach_ids').gte('date', start).lte('date', end).in('status', ['Scheduled', 'Completed']),
      supabase.from('studio_rentals').select('client_name,date,status,total_php,paid_php').gte('date', start).lte('date', end).in('status', ['Confirmed', 'Completed']),
      supabase.from('coach_time_logs').select('coach_id,time_in,time_out').eq('date', today),
      cnt('leave_requests', 'status', ['Pending']), cnt('availability_rules', 'approval_status', ['Pending']), cnt('private_classes', 'status', ['Pending', 'Declined by coach']),
      cnt('registration_requests', 'status', ['Pending', 'Processing']), cnt('family_link_requests', 'status', ['Pending']),
      cnt('family_class_requests', 'status', ['Pending']), cnt('family_package_requests', 'status', ['Pending']),
      cnt('payment_proofs', 'status', ['Pending']), cnt('merch_orders', 'status', ['For verification']),
      supabase.from('charge_balances').select('balance_php').lt('due_date', today).gt('balance_php', 0),
      supabase.from('merch_orders').select('*', { count: 'exact', head: true }).eq('status', 'Paid').is('packed_at', null),
      supabase.from('merch_orders').select('*', { count: 'exact', head: true }).eq('status', 'Paid').not('packed_at', 'is', null),
      cnt('trial_bookings', 'status', ['For verification']), cnt('studio_rentals', 'status', ['Pending', 'For verification']), cnt('contact_messages', 'status', ['New']),
    ]);
    return { sched, priv: priv.data ?? [], rent: rent.data ?? [], logs: logs.data ?? [],
      n: { leave: leave.count ?? 0, avail: avail.count ?? 0, privReq: privReq.count ?? 0, regs: regs.count ?? 0, links: links.count ?? 0, cls: cls.count ?? 0, pkgs: pkgs.count ?? 0, proofs: proofs.count ?? 0, shop: shop.count ?? 0, pack: pack.count ?? 0, ship: ship.count ?? 0, trials: trials.count ?? 0, rentals: rentals.count ?? 0, msgs: msgs.count ?? 0 },
      overdue: (overdue.data ?? []).reduce((s, r) => s + Number(r.balance_php), 0) };
  });
  const cover = useLoad('cover2:' + today, () => findCoverage(today, addDays(today, COVER_DAYS)));
  if (!data) return <Loading error={error} />;
  const coaches = data.sched.coaches;
  const classes = Object.values(data.sched.days).flat().filter(c => !c.cancelled);
  const extra = data.priv.filter(p => String(p.session_type).toLowerCase().startsWith('extra')).length;
  const privates = data.priv.length - extra;
  const total = classes.length + data.priv.length;
  const work = coaches.map(c => ({ c,
    head: classes.filter(k => k.head === c.id).length + data.priv.filter(p => p.head_coach_id === c.id).length,
    asst: classes.filter(k => k.assistants.includes(c.id)).length + data.priv.filter(p => (p.assistant_coach_ids ?? []).includes(c.id)).length }));
  const max = Math.max(1, ...work.map(w => w.head + w.asst));
  const name = (id: string) => coaches.find(c => c.id === id)?.name ?? id;
  const monthLabel = new Date(start + 'T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
  const pct = (n: number) => total ? (n / total) * 100 : 0;
  const renters = Object.entries(data.rent.reduce<Record<string, number>>((m, r) => ({ ...m, [r.client_name]: (m[r.client_name] ?? 0) + 1 }), {}));
  const attention = [
    { n: cover.data?.alerts.length ?? 0, label: 'classes need a substitute (next 8 weeks)', to: '../coaches?t=Substitutes' },
    { n: data.n.regs, label: 'registrations to review', to: '../members?t=Requests&v=Registrations' },
    { n: data.n.links + data.n.cls + data.n.pkgs, label: 'family requests', to: '../members?t=Requests&v=Family+requests' },
    { n: data.n.privReq, label: 'private class requests', to: '../schedule?t=Bookings&v=Private+classes' },
    { n: data.n.leave + data.n.avail, label: 'coach leave and availability requests', to: '../coaches?t=Requests' },
    { n: data.n.trials, label: 'trial classes to confirm', to: '../members?t=Requests&v=Trials' },
    { n: data.n.rentals, label: 'studio rentals to confirm', to: '../schedule?t=Bookings&v=Studio+rentals' },
    { n: data.n.msgs, label: 'new messages', to: '../members?t=Requests&v=Messages' },
    { n: data.n.shop, label: 'shop payments to check', to: '../merch?t=Orders&v=To+check' },
    { n: data.n.pack, label: 'shop orders to pack', to: '../merch?t=Orders&v=To+pack' },
    { n: data.n.ship, label: 'packed orders waiting for J&T', to: '../merch?t=Orders&v=Packed' },
    { n: data.n.proofs, label: 'tuition screenshots to approve (Finance)', to: '/finance/proofs' },
  ].filter(a => a.n > 0);
  const todo = attention.reduce((n, a) => n + a.n, 0);
  return <>
    <div className="section-h"><div className="grow"><div className="eyebrow">{monthLabel}</div><h2 className="h">Operations dashboard</h2></div></div>
    <div className="card">
      <div className="row"><b className="grow">To do</b>{todo > 0 && <span className="pill warn">{todo}</span>}</div>
      {attention.length === 0 && <div className="small">All caught up. Nothing is waiting on you right now ✓</div>}
      <div className="list">{attention.map(a => <Link key={a.label} to={a.to} className="item">
        <span className="badge num" style={{ minWidth: 28, textAlign: 'center', fontWeight: 700, color: 'var(--gold-ink)' }}>{a.n}</span>
        <span className="grow">{a.label}</span><span className="chev">›</span></Link>)}</div>
      {data.overdue > 0 && <div className="small"><Link to="/finance/charges">Overdue tuition: <b style={{ color: 'var(--bad)' }}>{peso(data.overdue)}</b> (Finance)</Link></div>}
    </div>
    <div className="stat4">
      <div className="card"><span className="v">{total}</span><span className="l">Scheduled sessions this month</span></div>
      <div className="card"><span className="v">{data.rent.length}</span><span className="l">Studio rentals</span></div>
      <div className="card"><span className="v">{coaches.length}</span><span className="l">Active coaches</span></div>
      <div className="card"><span className="v">{data.logs.length}</span><span className="l">Clocked in today</span></div>
    </div>
    <MemberChart link="/admin/members?t=Students" />
    <div className="grid2">
      <div className="card">
        <b>Session mix</b><span className="small">Active sessions this month</span>
        <div className="row" style={{ gap: 20 }}>
          <div aria-hidden="true" style={{ width: 120, height: 120, borderRadius: '50%', flex: 'none',
            background: `conic-gradient(var(--plum) 0 ${pct(classes.length)}%, #b58cb8 0 ${pct(classes.length + privates)}%, #e0c9e2 0 100%)`,
            WebkitMask: 'radial-gradient(circle, transparent 52%, #000 53%)', mask: 'radial-gradient(circle, transparent 52%, #000 53%)' }} />
          <div className="small" style={{ display: 'grid', gap: 6 }}>
            <span><i className="dot" style={{ background: 'var(--plum)' }} />Regular: <b>{classes.length}</b></span>
            <span><i className="dot" style={{ background: '#b58cb8' }} />Private: <b>{privates}</b></span>
            <span><i className="dot" style={{ background: '#e0c9e2' }} />Extra training: <b>{extra}</b></span>
            <span>{total} total</span></div>
        </div>
      </div>
      <div className="card">
        <b>Coach workload</b>
        <div className="legend"><span><i className="dot" style={{ background: 'var(--plum)' }} />Head coach</span><span><i className="dot" style={{ background: '#b58cb8' }} />Assistant</span></div>
        {work.map(w => <div className="hbar" key={w.c.id}><span><i className="dot" style={{ background: w.c.color ?? '#ccc' }} />{w.c.name}</span>
          <span className="track"><i style={{ width: `${w.head / max * 100}%`, background: 'var(--plum)' }} /><i style={{ width: `${w.asst / max * 100}%`, background: '#b58cb8' }} /></span>
          <span className="n">{w.head} head · {w.asst} asst.</span></div>)}
      </div>
    </div>
    <div className="grid2">
      <div><h3 className="sec" style={{ marginBottom: 8 }}>Today's classes</h3><div className="card flush"><ClassList items={data.sched.days[today] ?? []} coaches={coaches} /></div></div>
      <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
        <div className="card"><b>Coaches clocked in today</b>{data.logs.length === 0 ? <span className="small">No time-ins recorded today.</span> :
          data.logs.map((l, i) => <div className="row" key={i}><span className="grow">{name(l.coach_id)}</span><span className="small">{l.time_out ? 'Timed out' : 'On the floor'}</span></div>)}</div>
        <div className="card"><b>Studio rentals · who is renting?</b><span className="small">{data.rent.length} bookings · {renters.length} clients this month</span>
          {renters.map(([n, k]) => <div className="row" key={n}><span className="grow">{n}</span><span className="small">{k} booking{k === 1 ? '' : 's'}</span></div>)}</div>
      </div>
    </div>
  </>;
}
