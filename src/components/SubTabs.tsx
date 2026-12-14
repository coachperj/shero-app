import { useSearchParams } from 'react-router-dom';

// Old tab names (in links and notifications) that now live inside a merged tab: name → [tab, view].
export type Alias = Record<string, [string, string?]>;

// The second row of tabs inside a section (Calendar, Classes, Rentals…), kept in the URL.
export function useSubTab(tabs: string[], alias: Alias = {}) {
  const [sp, setSp] = useSearchParams();
  const raw = sp.get('t') ?? '';
  const cur = tabs.includes(raw) ? raw : alias[raw]?.[0] ?? tabs[0];
  return [cur, (t: string) => setSp({ t }, { replace: true })] as const;
}
export default function SubTabs({ tabs, cur, set, counts }: { tabs: string[]; cur: string; set: (t: string) => void; counts?: Record<string, number> }) {
  return <div className="chips" role="tablist">{tabs.map(t =>
    <button key={t} role="tab" className="chip" aria-pressed={t === cur} aria-selected={t === cur} onClick={() => set(t)}>{t}{counts?.[t] ? <span className="cnt">{counts[t]}</span> : null}</button>)}</div>;
}

// A smaller switch inside a merged tab (e.g. Sales: POS · Orders · Payment proofs).
export function useView(views: string[], alias: Alias = {}) {
  const [sp, setSp] = useSearchParams();
  const v = sp.get('v') ?? alias[sp.get('t') ?? '']?.[1] ?? '';
  const cur = views.includes(v) ? v : views[0];
  return [cur, (x: string) => { const n = new URLSearchParams(sp); n.set('v', x); const a = alias[n.get('t') ?? '']; if (a) n.set('t', a[0]); setSp(n, { replace: true }); }] as const;
}
export function Views({ views, cur, set, counts }: { views: string[]; cur: string; set: (v: string) => void; counts?: Record<string, number> }) {
  return <div className="seg" role="tablist">{views.map(v =>
    <button key={v} role="tab" aria-selected={v === cur} className={v === cur ? 'on' : ''} onClick={() => set(v)}>{v}{counts?.[v] ? <span className="cnt">{counts[v]}</span> : null}</button>)}</div>;
}
