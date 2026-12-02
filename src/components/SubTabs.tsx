import { useSearchParams } from 'react-router-dom';

// The second row of tabs inside a section (Calendar, Classes, Rentals…), kept in the URL.
export function useSubTab(tabs: string[]) {
  const [sp, setSp] = useSearchParams();
  const cur = tabs.includes(sp.get('t') ?? '') ? sp.get('t')! : tabs[0];
  return [cur, (t: string) => setSp({ t }, { replace: true })] as const;
}
export default function SubTabs({ tabs, cur, set }: { tabs: string[]; cur: string; set: (t: string) => void }) {
  return <div className="chips" role="tablist">{tabs.map(t =>
    <button key={t} role="tab" className="chip" aria-pressed={t === cur} aria-selected={t === cur} onClick={() => set(t)}>{t}</button>)}</div>;
}
