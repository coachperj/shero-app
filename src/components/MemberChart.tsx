import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';

const ORDER: [string, string, string][] = [['Member', 'Members', '#3f9a5b'], ['Visitor', 'Visitors', '#3d7fd6'], ['Frozen', 'Frozen', '#2e9fd8'], ['Canceled', 'Canceled', '#8a8490'], ['Lead', 'Leads', '#d98a2b']];

// Member totals by status (like Gymdesk's Members tabs) as a bar chart, for the Admin and Finance dashboards.
export default function MemberChart({ link }: { link?: string }) {
  const { data } = useLoad('member-counts', async () => Object.fromEntries(((await supabase.rpc('member_status_counts')).data ?? []).map((r: { status: string; n: number }) => [r.status, Number(r.n)])) as Record<string, number>);
  const max = Math.max(1, ...ORDER.map(([k]) => data?.[k] ?? 0));
  const total = ORDER.slice(0, 3).reduce((n, [k]) => n + (data?.[k] ?? 0), 0);
  return <div className="card">
    <div className="row"><b className="grow">Members</b>{link && <Link className="small" to={link}>See list ›</Link>}</div>
    <span className="small">{data ? `${total} on the books (members, visitors and frozen)` : 'Loading…'}</span>
    <div className="mchart" role="img" aria-label={ORDER.map(([k, l]) => `${l} ${data?.[k] ?? 0}`).join(', ')}>
      {ORDER.map(([k, l, c]) => <div key={k} className="mbar">
        <span className="mbar-n">{data?.[k] ?? '…'}</span>
        <span className="mbar-b" style={{ height: `${((data?.[k] ?? 0) / max) * 100}%`, background: c }} />
        <span className="mbar-l">{l}</span>
      </div>)}
    </div>
  </div>;
}
