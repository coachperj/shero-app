import type { ClassItem, Coach } from '../../lib/schedule';
import { time12 } from '../../lib/format';

export default function ClassList({ items, coaches }: { items: ClassItem[]; coaches: Coach[] }) {
  const name = (id: string | null) => coaches.find(c => c.id === id)?.name ?? 'No coach';
  if (!items.length) return <div className="empty" style={{ padding: '20px 0' }}>No classes this day.</div>;
  return <div className="list">
    {items.map(c => (
      <div className={'item' + (c.cancelled ? ' off' : '')} key={c.slotId}>
        <div className="time">{time12(c.start)}<small>{time12(c.end)}</small></div>
        <div className="grow">
          <div className="title">{titleCase(c.name)}</div>
          <div className="sub">{c.cancelled ? (c.reason ? titleCase(c.reason) : 'Cancelled') :
            [name(c.head), ...c.assistants.map(name)].join(', ')}</div>
        </div>
        {c.cancelled ? <span className="pill bad">Cancelled</span> : c.changed ? <span className="pill warn">Sub</span> : null}
      </div>
    ))}
  </div>;
}

// The Sheet stores class names in capitals; show them in a calmer case.
export const titleCase = (s: string) => { const t = s.trim().toLowerCase(); return (t.charAt(0).toUpperCase() + t.slice(1)).replace(/\bchristmas\b/g, 'Christmas'); };
