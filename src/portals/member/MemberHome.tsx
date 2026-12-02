import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { beltColor, manilaToday, peso } from '../../lib/format';

type Student = { id: string; name: string; belt: string | null };
type Charge = { id: string; student_id: string; description: string; due_date: string; balance_php: number };
type Notice = { id: string; title: string; message: string; pinned: boolean; start_date: string };

export default function MemberHome() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const { data, error } = useLoad('member-home:' + email, async () => {
    const today = manilaToday();
    const { data: students, error: e1 } = await supabase.from('students')
      .select('id,name,belt').contains('guardian_emails', [email]).eq('active', true);
    if (e1) throw e1;
    const ids = (students ?? []).map(s => s.id);
    const [{ data: charges }, { data: notices }] = await Promise.all([
      supabase.from('charge_balances').select('id,student_id,description,due_date,balance_php')
        .in('student_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).gt('balance_php', 0),
      supabase.from('family_announcements').select('id,title,message,pinned,start_date')
        .eq('active', true).lte('start_date', today).order('pinned', { ascending: false }).order('start_date', { ascending: false }),
    ]);
    return { today, students: (students ?? []) as Student[], charges: (charges ?? []) as Charge[], notices: (notices ?? []) as Notice[] };
  });

  if (!data) return <div className="empty">{error || 'Loading…'}</div>;
  return <>
    <h2 className="h">Home</h2>
    {data.notices.map(n => <div key={n.id} className="notice ann"><div><b>{n.pinned ? 'Pinned · ' : ''}{n.title}</b><p>{n.message}</p></div></div>)}
    <h3 className="sec">Billing</h3>
    {data.students.length === 0 && <div className="card">Add a profile or register for classes to see it here.</div>}
    {data.students.map(s => {
      const open = data.charges.filter(c => c.student_id === s.id);
      const overdue = open.filter(c => c.due_date < data.today).reduce((n, c) => n + Number(c.balance_php), 0);
      const next = open.filter(c => c.due_date >= data.today).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
      return <article key={s.id} className="card">
        <div className="row"><b className="grow">{s.name}</b><span className={'belt ' + beltColor(s.belt)}>{s.belt ?? 'Not recorded'}</span></div>
        <div className="kv"><div><span>Next payment</span><strong>{next ? `${peso(next.balance_php)} · ${next.due_date}` : 'None scheduled'}</strong></div>
          <div><span>Overdue</span><strong>{overdue ? peso(overdue) : 'None'}</strong></div></div>
      </article>;
    })}
  </>;
}
