// Sessions left in a member's package, worked out from their latest package invoice.
type Att = { date: string; status: string };
type Inv = { description: string; due_date: string; balance_php: number };
type Pkg = { id: string; name: string; sessions_included: number | null };
const addMonth = (d: string) => { const x = new Date(d + 'T00:00:00'); x.setMonth(x.getMonth() + 1); return x.toISOString().slice(0, 10); };

// Works out the package a member is on from their latest package invoice, and how many classes
// they used since it started (one month from the invoice date).
export function sessionsLeft(inv: Inv[], att: Att[], pkgs: Pkg[], gymdesk: string | null | undefined, today: string) {
  const match = (t: string) => {
    const s = t.toLowerCase();
    if (/unlimited/.test(s)) return { name: 'Monthly Unlimited', included: null as number | null };
    const id = /champion/.test(s) ? 'champion' : /essential/.test(s) ? 'essential' : /4 class pack|4-pack|4 sessions/.test(s) ? 'adult-four' : '';
    const p = pkgs.find(k => k.id === id);
    return p ? { name: p.name, included: p.sessions_included } : null;
  };
  const last = [...inv].filter(i => i.due_date <= today).sort((a, b) => b.due_date.localeCompare(a.due_date)).map(i => ({ i, m: match(i.description) })).find(x => x.m);
  if (!last) return { name: gymdesk || null, start: null, end: null, included: null, used: 0 };
  const start = last.i.due_date, end = addMonth(start);
  const used = att.filter(a => a.date >= start && a.date < end && (a.status === 'Present' || a.status === 'Late')).length;
  return { name: last.m!.name, start, end, included: last.m!.included, used, paid: Number(last.i.balance_php) <= 0 };
}

