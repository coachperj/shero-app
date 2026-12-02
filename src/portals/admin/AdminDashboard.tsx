import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { manilaToday, peso } from '../../lib/format';
import { loadSchedule } from '../../lib/schedule';
import ClassList from './ClassList';

const INBOX: [string, string, string][] = [
  ['leave_requests', 'status', 'Coach leave'],
  ['availability_rules', 'approval_status', 'Schedule preferences'],
  ['registration_requests', 'status', 'New registrations'],
  ['family_link_requests', 'status', 'Family links'],
  ['family_class_requests', 'status', 'Class sign-ups'],
  ['family_package_requests', 'status', 'Package requests'],
  ['payment_proofs', 'status', 'Payment proofs'],
  ['merch_orders', 'status', 'Shop orders'],
];

export default function AdminDashboard() {
  const today = manilaToday();
  const { data, error } = useLoad('admin-dash:' + today, async () => {
    const [sched, onFloor, overdue, ...counts] = await Promise.all([
      loadSchedule(today, today),
      supabase.from('coach_time_logs').select('coach_id').eq('date', today).is('time_out', null),
      supabase.from('charge_balances').select('balance_php').lt('due_date', today).gt('balance_php', 0),
      ...INBOX.map(([t, col]) => supabase.from(t).select('*', { count: 'exact', head: true }).eq(col, 'Pending')),
    ]);
    return {
      classes: sched.days[today] ?? [], coaches: sched.coaches,
      onFloor: (onFloor.data ?? []).map(r => r.coach_id as string),
      overdueCount: overdue.data?.length ?? 0,
      overdueTotal: (overdue.data ?? []).reduce((s, r) => s + Number(r.balance_php), 0),
      inbox: INBOX.map(([, , label], i) => ({ label, n: counts[i].count ?? 0 })),
    };
  });
  if (!data) return <div className="empty">{error || 'Loading…'}</div>;
  const live = data.classes.filter(c => !c.cancelled).length;
  const pending = data.inbox.reduce((s, x) => s + x.n, 0);
  const dateLabel = new Date(today + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' });
  return <>
    <div><div className="small">{dateLabel}</div><h2 className="h">Today at SHERO</h2></div>
    <div className="stat">
      <div className="card"><span className="small">Classes today</span><span className="big num">{live}</span></div>
      <div className="card"><span className="small">Coaches timed in</span><span className="big num">{data.onFloor.length}</span></div>
      <Link to="../approvals" className="card" style={{ color: 'inherit', textDecoration: 'none' }}>
        <span className="small">Waiting for you</span><span className="big num">{pending}</span></Link>
      <div className="card"><span className="small">Overdue ({data.overdueCount})</span><span className="big num">{peso(data.overdueTotal)}</span></div>
    </div>
    <h3 className="sec">Today's classes</h3>
    <div className="card"><ClassList items={data.classes} coaches={data.coaches} /></div>
    {data.onFloor.length > 0 && <>
      <h3 className="sec">On the floor now</h3>
      <div className="card small">{data.onFloor.map(id => data.coaches.find(c => c.id === id)?.name ?? id).join(', ')}</div>
    </>}
  </>;
}
