import { useState } from 'react';
import { useLoad } from '../../lib/useQuery';
import { manilaToday } from '../../lib/format';
import { addDays, loadSchedule, weekday } from '../../lib/schedule';
import ClassList from './ClassList';

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function AdminCalendar() {
  const today = manilaToday();
  const [start, setStart] = useState(() => addDays(today, -weekday(today)));
  const [day, setDay] = useState(today);
  const end = addDays(start, 6);
  const { data, error } = useLoad('admin-cal:' + start, () => loadSchedule(start, end));
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const shift = (n: number) => { const s = addDays(start, n); setStart(s); setDay(s); };
  const month = new Date(start + 'T00:00:00').toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
  return <>
    <div className="row">
      <h2 className="h grow">{month}</h2>
      <button className="btn ghost sm" aria-label="Previous week" onClick={() => shift(-7)}>‹</button>
      <button className="btn ghost sm" onClick={() => { const s = addDays(today, -weekday(today)); setStart(s); setDay(today); }}>Today</button>
      <button className="btn ghost sm" aria-label="Next week" onClick={() => shift(7)}>›</button>
    </div>
    <div className="days">
      {dates.map(d => {
        const changed = data?.days[d]?.some(c => c.cancelled || c.changed);
        return <button key={d} aria-pressed={d === day} className={changed ? 'has' : ''} onClick={() => setDay(d)}>
          {WD[weekday(d)]}<b>{Number(d.slice(8))}</b><i /></button>;
      })}
    </div>
    <div className="card">
      {data ? <ClassList items={data.days[day] ?? []} coaches={data.coaches} /> : <div className="small">{error || 'Loading…'}</div>}
    </div>
    <div className="small">A gold dot means that day has a sub or a cancellation. Editing the calendar comes next.</div>
  </>;
}
