import { useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import Loading from '../../components/Loading';
import Icon from '../../components/Icon';

type Access = { id: string; email: string; role: string; active: boolean };
type CoachRow = { id: string; name: string; email: string | null };
const ROLES = ['coach', 'admin', 'finance', 'member'];
const LABEL: Record<string, string> = { coach: 'Coach', admin: 'Admin', finance: 'Finance', member: 'Member' };

// Who can open which portal. Adding a coach also links their coach record, so their classes and time logs show up.
export default function TeamAccess() {
  const { data, error, refresh } = useLoad('admin-access', async () => {
    const [a, c] = await Promise.all([
      supabase.from('portal_access').select('id,email,role,active').eq('active', true).order('email'),
      supabase.from('coaches').select('id,name,email').eq('active', true).order('name'),
    ]);
    if (a.error) throw new Error(a.error.message);
    return { access: (a.data ?? []) as Access[], coaches: (c.data ?? []) as CoachRow[] };
  });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('coach');
  const [coachId, setCoachId] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (role === 'coach' && !coachId) return setMsg('Pick which coach this email belongs to.');
    setBusy(true); setMsg('');
    const { error: e1 } = await supabase.from('portal_access').upsert({ email: em, role, active: true }, { onConflict: 'email,role' });
    if (!e1 && role === 'coach') {
      const { error: e2 } = await supabase.from('coaches').update({ email: em }).eq('id', coachId);
      if (e2) { setBusy(false); return setMsg(e2.message); }
    }
    setBusy(false);
    if (e1) return setMsg(e1.message);
    setMsg(`${em} can now open ${LABEL[role]}. They sign in with this email, using Google or "Email me a sign-in link".`);
    setEmail(''); setCoachId(''); refresh();
  }

  async function remove(a: Access) {
    if (!confirmRemove(a)) return;
    const { error: e } = await supabase.from('portal_access').update({ active: false }).eq('id', a.id);
    setMsg(e ? e.message : `Removed ${LABEL[a.role]} access for ${a.email}.`);
    refresh();
  }

  if (!data) return <Loading error={error} />;
  const people = [...new Set(data.access.map(a => a.email.toLowerCase()))];
  const unlinked = data.coaches.filter(c => !c.email);
  return <>
    <div><div className="eyebrow">Who can open which portal</div><h2 className="h">Team access</h2></div>
    <form className="card" onSubmit={add}>
      <b>Give someone access</b>
      <div className="access-add">
        <div className="field"><label htmlFor="ae">Email</label>
          <input id="ae" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@gmail.com" /></div>
        <div className="field"><label htmlFor="ar">Portal</label>
          <select id="ar" value={role} onChange={e => setRole(e.target.value)}>{ROLES.map(r => <option key={r} value={r}>{LABEL[r]}</option>)}</select></div>
        {role === 'coach' ? <div className="field"><label htmlFor="ac">Coach</label>
          <select id="ac" value={coachId} onChange={e => setCoachId(e.target.value)}>
            <option value="">Choose…</option>
            {data.coaches.map(c => <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ''}</option>)}
          </select></div> : <div />}
        <button className="btn" disabled={busy}><Icon name="plus" size={18} />Add</button>
      </div>
      {msg && <div className="small" role="status">{msg}</div>}
    </form>
    {unlinked.length > 0 && <div className="notice change"><b>{unlinked.length} coaches have no sign-in email yet</b>
      <p>{unlinked.map(c => c.name).join(', ')}. Add each one above with the Coach portal so they can time in.</p></div>}
    <h3 className="sec">{people.length} people</h3>
    <div className="card flush"><div className="list">
      {people.map(p => {
        const mine = data.access.filter(a => a.email.toLowerCase() === p);
        const coach = data.coaches.find(c => c.email?.toLowerCase() === p);
        return <div className="item" key={p} style={{ flexWrap: 'wrap' }}>
          <div className="grow"><div className="title">{coach ? coach.name : p}</div>{coach && <div className="sub">{p}</div>}</div>
          <div className="btns">{mine.map(a =>
            <button key={a.id} className="pill n" style={{ border: 0, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              title={`Remove ${LABEL[a.role]} access`} onClick={() => remove(a)}>{LABEL[a.role]}<Icon name="x" size={12} /></button>)}</div>
        </div>;
      })}
    </div></div>
    <div className="small">Tap a portal tag to remove that access. Nobody needs a password from you: they sign in with their own email.</div>
  </>;
}

function confirmRemove(a: Access) {
  return window.confirm(`Remove ${LABEL[a.role]} access for ${a.email}?`);
}
