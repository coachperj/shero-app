import { Link } from 'react-router-dom';
import { JoinCard } from './MemberPages';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/auth';
import { useLoad } from '../../lib/useQuery';
import { beltColor, manilaToday, peso } from '../../lib/format';
import Loading from '../../components/Loading';

type Student = { id: string; name: string; belt: string | null };
type Charge = { id: string; student_id: string; description: string; due_date: string; balance_php: number };
type Notice = { id: string; title: string; message: string; pinned: boolean; start_date: string; end_date: string | null; instagram_url: string | null };

// Instagram post links become an embedded post.
const igEmbed = (u: string | null) => { const m = u?.match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|tv)\/([\w-]+)/); return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/` : ''; };

export default function MemberHome() {
  const { session } = useAuth();
  const email = session?.user.email?.toLowerCase() ?? '';
  const { data, error } = useLoad('member-home:' + email, async () => {
    const today = manilaToday();
    const { data: students, error: e1 } = await supabase.from('students')
      .select('id,name,belt,guardian_emails,student_emails').or('active.eq.true,demo.eq.true');
    if (e1) throw e1;
    const mine = (students ?? []).filter(s => [...s.guardian_emails, ...s.student_emails].some((e: string) => e.toLowerCase() === email));
    const ids = mine.map(s => s.id);
    const [{ data: charges }, { data: notices }] = await Promise.all([
      supabase.from('charge_balances').select('id,student_id,description,due_date,balance_php')
        .in('student_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).gt('balance_php', 0),
      supabase.from('family_announcements').select('id,title,message,pinned,start_date,end_date,instagram_url')
        .eq('active', true).eq('pinned', true).in('audience', ['Members', 'Everyone']).lte('start_date', today).order('pinned', { ascending: false }).order('start_date', { ascending: false }),
    ]);
    return { today, students: mine as Student[], charges: (charges ?? []) as Charge[], notices: ((notices ?? []) as Notice[]).filter(n => !n.end_date || n.end_date >= today) };
  });

  if (!data) return <Loading error={error} />;
  const due = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  return <>
    <h2 className="h">Home</h2>
    {data.students.length === 0 && <JoinCard />}
    {data.students.length > 0 && data.notices.length > 0 && <div className="small">Pinned from the <Link to="../feed">Feed</Link></div>}
    {data.students.length > 0 && data.notices.map(n => <div key={n.id} className="notice"><b>{n.pinned ? '📌 ' : ''}{n.title}</b><p style={{ whiteSpace: 'pre-line' }}>{n.message}</p>
      {igEmbed(n.instagram_url) && <iframe className="igframe" src={igEmbed(n.instagram_url)} title={'Instagram post: ' + n.title} loading="lazy" style={{ marginTop: 10 }} />}</div>)}
    <h3 className="sec">Payments</h3>
    <div className="card flush">
      {data.students.length === 0 ? <div className="empty" style={{ padding: '20px 0' }}>No students on this account yet. <Link to="../join">Join SHERO classes</Link></div> :
      <div className="list">{data.students.map(s => {
        const open = data.charges.filter(c => c.student_id === s.id);
        const overdue = open.filter(c => c.due_date < data.today).reduce((n, c) => n + Number(c.balance_php), 0);
        const next = open.filter(c => c.due_date >= data.today).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
        return <div className="item" key={s.id}>
          <div className="grow"><div className="title">{s.name}</div><span className={'belt ' + beltColor(s.belt)}>{s.belt ?? 'Belt not recorded'}</span></div>
          {overdue ? <div className="amt" style={{ color: 'var(--bad)' }}>{peso(overdue)}<small>Overdue</small></div>
            : next ? <div className="amt">{peso(next.balance_php)}<small>Due {due(next.due_date)}</small></div>
            : <span className="pill ok">Paid up</span>}
        </div>;
      })}</div>}
    </div>
  </>;
}
