import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { peso } from '../lib/format';
import MemberProfile from '../portals/admin/MemberProfile';
import type { Row } from './Records';

type Hit = { kind: 'Student' | 'Order' | 'Coach'; id: string; title: string; sub: string; go: () => void };
const where = (s: string) => ({ 'For verification': 'To check', 'Payment processing': 'To check', 'Awaiting payment': 'Unpaid', Shipped: 'Shipped', Returned: 'Returned', 'Ready for pickup': 'Packed' } as Record<string, string>)[s] ?? 'Completed';

// Staff search from the top bar: students (opens the profile), shop orders and coaches.
export default function GlobalSearch({ admin }: { admin: boolean }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[] | null>(null);
  const [profile, setProfile] = useState<Row | null>(null);
  const nav = useNavigate(); const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) setTimeout(() => box.current?.focus(), 50); }, [open]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  useEffect(() => {
    const t = q.trim().replace(/[%,()]/g, ' ').trim();
    if (t.length < 2) { setHits(null); return; }
    const id = setTimeout(async () => {
      const like = `%${t}%`;
      const [st, ord, co] = await Promise.all([
        (t.includes('@') ? supabase.from('students').select('*').is('merged_into', null).or(`guardian_emails.cs.{${t.toLowerCase()}},student_emails.cs.{${t.toLowerCase()}}`) : supabase.from('students').select('*').is('merged_into', null).or(`name.ilike.${like},name_original.ilike.${like}`)).order('active', { ascending: false }).limit(8),
        admin ? supabase.from('merch_orders').select('id,name,email,status,total_php,created_at,tracking_no,legacy_id,packed_at').or(`name.ilike.${like},email.ilike.${like},tracking_no.ilike.${like},legacy_id.ilike.${like}`).order('created_at', { ascending: false }).limit(6) : Promise.resolve({ data: [] }),
        admin ? supabase.from('coaches').select('id,name,email').ilike('name', like).limit(4) : Promise.resolve({ data: [] }),
      ]);
      const out: Hit[] = [];
      for (const s of (st.data ?? []) as Row[]) out.push({ kind: 'Student', id: s.id, title: s.name, sub: [s.belt, s.member_status ?? (s.active ? 'Member' : 'Inactive')].filter(Boolean).join(' · '), go: () => setProfile(s) });
      for (const o of (ord.data ?? []) as Row[]) { const v = o.status === 'Paid' ? (o.packed_at ? 'Packed' : 'To pack') : where(o.status);
        out.push({ kind: 'Order', id: o.id, title: o.name, sub: `${o.status} · ${peso(o.total_php)} · ${new Date(o.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}${o.tracking_no ? ' · ' + o.tracking_no : ''}`,
          go: () => { setOpen(false); nav(`/admin/merch?t=Orders&v=${encodeURIComponent(v)}`); } }); }
      for (const c of (co.data ?? []) as Row[]) out.push({ kind: 'Coach', id: c.id, title: c.name, sub: c.email ?? '', go: () => { setOpen(false); nav('/admin/coaches?t=Coaches'); } });
      setHits(out);
    }, 250);
    return () => clearTimeout(id);
  }, [q, admin, nav]);
  return <>
    <button className="searchbar" aria-label="Search" title="Search (Ctrl+K)" onClick={() => setOpen(true)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3" /></svg>
      <span className="searchbar-t"><span className="sb-long">{admin ? 'Search students, orders, coaches…' : 'Search students…'}</span><span className="sb-short">Search</span></span></button>
    {open && <div className="gsearch-scrim" onClick={() => setOpen(false)}>
      <div className="gsearch" role="dialog" aria-label="Search" onClick={e => e.stopPropagation()}>
        <input ref={box} type="search" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && hits?.[0]) hits[0].go(); }}
          placeholder={admin ? 'Search students, emails, orders, tracking no., coaches' : 'Search students (name or email)'} aria-label="Search" />
        <div className="gsearch-list">
          {q.trim().length < 2 ? <div className="small muted">Type at least 2 letters.</div> : hits == null ? <div className="small muted">Searching…</div> : !hits.length ? <div className="small muted">Nothing found.</div> :
            hits.map(h => <button key={h.kind + h.id} className="gsearch-hit" onClick={h.go}><span className="pill">{h.kind}</span><span className="grow"><b>{h.title}</b><span className="small muted">{h.sub}</span></span></button>)}
        </div>
      </div>
    </div>}
    {profile && <MemberProfile key={profile.id} s={profile} onClose={() => setProfile(null)} onOpen={setProfile} />}
  </>;
}
