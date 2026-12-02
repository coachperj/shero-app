import type { ClassItem, Coach } from '../../lib/schedule';
import { time12 } from '../../lib/format';

export default function ClassList({ items, coaches }: { items: ClassItem[]; coaches: Coach[] }) {
  const name = (id: string | null) => coaches.find(c => c.id === id)?.name ?? 'No coach';
  if (!items.length) return <div className="small">No classes.</div>;
  return <div className="list">
    {items.map(c => (
      <div className="item" key={c.slotId} style={c.cancelled ? { opacity: .6 } : undefined}>
        <div className="time">{time12(c.start)}<small>{time12(c.end)}</small></div>
        <div className="grow">
          <div style={{ fontWeight: 600, textDecoration: c.cancelled ? 'line-through' : undefined }}>{c.name}</div>
          <div className="small">{c.cancelled ? (c.reason || 'Cancelled') :
            [name(c.head), ...c.assistants.map(name)].join(' · ')}</div>
        </div>
        {c.cancelled ? <span className="pill bad">Cancelled</span> : c.changed ? <span className="pill warn">Changed</span> : null}
      </div>
    ))}
  </div>;
}
