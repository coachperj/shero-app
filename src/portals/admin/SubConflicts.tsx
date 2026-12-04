import { useState } from 'react';
import { useLoad } from '../../lib/useQuery';
import { manilaToday, time12 } from '../../lib/format';
import { addDays } from '../../lib/schedule';
import { assignSub, findCoverage, type Alert } from '../../lib/coverage';
import Loading from '../../components/Loading';
import { titleCase } from './ClassList';

export const COVER_DAYS = 55;

// "Check substitute conflicts": flags classes whose coach can't make it and suggests who is free. Admin confirms each one.
export default function SubConflicts() {
  const today = manilaToday();
  const [from, setFrom] = useState(today);
  const to = addDays(from, COVER_DAYS);
  const { data, error, refresh } = useLoad(`cover2:${from}`, () => findCoverage(from, to));
  const nm = (id: string) => data?.names?.[id] ?? id;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  async function pick(a: Alert, outId: string, inId: string, reasons: string[]) {
    if (!data) return;
    if (!confirm(`Assign ${nm(inId)} to cover ${nm(outId)} on ${a.cls.date} (${titleCase(a.cls.name)})?`)) return;
    setBusy(a.cls.date + a.cls.slotId);
    const { error } = await assignSub(a.cls, outId, inId, `Sub for ${nm(outId)} (${reasons[0]})`);
    setBusy(''); setMsg(error ? error.message : `${nm(inId)} now covers ${titleCase(a.cls.name)} on ${a.cls.date}.`); refresh();
  }
  return <div className="card">
    <div className="toolbar"><b className="grow">Substitute conflicts · next 8 weeks</b>
      <input type="date" className="search" value={from} onChange={e => setFrom(e.target.value)} aria-label="Check from" />
      <button className="btn ghost sm" onClick={refresh}>Check again</button></div>
    {msg && <div className="small" role="status">{msg}</div>}
    {!data ? <Loading error={error} /> : data.alerts.length === 0 ? <div className="small">No conflicts. Every class has its coaches available.</div> :
      <div className="list">{data.alerts.map(a => <div className="item" key={a.cls.date + a.cls.slotId} style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 8 }}>
        <div><b>{new Date(a.cls.date + 'T00:00:00').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })} · {time12(a.cls.start)} · {titleCase(a.cls.name)}</b></div>
        {a.problems.map(p => <div key={p.coachId} style={{ display: 'grid', gap: 6, width: '100%' }}>
          <div className="small"><span className="pill bad">{nm(p.coachId)}</span> {p.reasons.join(', ')}</div>
          {p.candidates.length === 0 ? <div className="small">Nobody is free at this time. Consider cancelling or moving the class.</div> :
            <div className="chips" style={{ flexWrap: 'wrap' }}>{p.candidates.slice(0, 6).map(c =>
              <button key={c.id} className="chip" disabled={busy === a.cls.date + a.cls.slotId} title={`${c.load} classes in this period${c.qualified ? '' : ' · not listed as qualified'}`}
                onClick={() => pick(a, p.coachId, c.id, p.reasons)}>Assign {c.name}{c.qualified ? ' ✓' : ''} <span className="muted">· {c.load}</span></button>)}</div>}
        </div>)}
      </div>)}</div>}
    <div className="small">✓ = qualified for this class. The number is how many classes they already have in this period, so the lightest load is suggested first.</div>
  </div>;
}
