import { Children, Fragment, isValidElement, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { useLookups, slotLabel, type Lookups } from '../lib/lookups';
import { BELTS } from '../lib/format';
import Dialog from './Dialog';
import Loading from './Loading';
import Icon from './Icon';

export type FieldType = 'text' | 'number' | 'date' | 'time' | 'select' | 'textarea' | 'bool' | 'email'
  | 'coach' | 'coaches' | 'student' | 'slot' | 'package' | 'list' | 'color' | 'belt' | 'days' | 'photo' | 'sessions' | 'daycoaches' | 'repeat' | 'datetime';
type Sess = { date: string; start: string; end: string };
export type Field = { key: string; label: string; type?: FieldType; options?: string[]; labels?: string[]; required?: boolean; full?: boolean; hint?: string; newOnly?: boolean; hideIf?: string; series?: string };
export type Row = Record<string, any>;
export type Col = { label: string; render: (r: Row, L: Lookups) => ReactNode; className?: string };

type Props = {
  table: string; readTable?: string; title?: string; idKey?: string; select?: string;
  order?: { col: string; asc?: boolean }[];
  filter?: (q: any) => any;
  columns: Col[]; fields: Field[];
  defaults?: Row; addLabel?: string; noAdd?: boolean; noDelete?: boolean; noEdit?: boolean;
  search?: (r: Row, L: Lookups) => string;
  actions?: (r: Row, reload: () => void) => ReactNode;
  toolbar?: ReactNode; empty?: string; cacheKey?: string;
  only?: (r: Row) => boolean; // client-side filter, e.g. a status tab
  beforeSave?: (r: Row, isNew: boolean) => Row | Promise<Row>;
  afterSave?: (r: Row, isNew: boolean) => Promise<void> | void;
  // Tick several rows and act on them at once. `when` limits which rows can be ticked.
  bulk?: { label: string; run: (rows: Row[]) => Promise<unknown> | unknown; when?: (r: Row) => boolean; primary?: boolean }[];
};

// One reusable screen: a searchable table, plus an add/edit form, for any operations table.
export default function Records(p: Props) {
  const idKey = p.idKey ?? 'id';
  const L = useLookups();
  const { data, error, refresh } = useLoad(p.cacheKey ?? 'rec:' + p.table, async () => {
    let q: any = supabase.from(p.readTable ?? p.table).select(p.select ?? '*');
    if (p.filter) q = p.filter(q);
    for (const o of p.order ?? []) q = q.order(o.col, { ascending: o.asc ?? true });
    const { data, error } = await q.limit(1000);
    if (error) throw new Error(error.message);
    return data as Row[];
  });
  const [edit, setEdit] = useState<Row | null>(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => {
    if (!data || !L.data) return [];
    const s = q.trim().toLowerCase();
    const base = p.only ? data.filter(p.only) : data;
    if (!s) return base;
    return base.filter(r => (p.search ? p.search(r, L.data!) : JSON.stringify(r)).toLowerCase().includes(s));
  }, [data, q, L.data, p]);

  if (!data || !L.data) return <Loading error={error || L.error} />;
  const reload = () => { refresh(); L.refresh(); };
  const can = (r: Row) => !!p.bulk?.some(b => !b.when || b.when(r));
  const pickable = p.bulk ? rows.filter(can) : [];
  const picked = rows.filter(r => sel.includes(r[idKey]));
  const all = pickable.length > 0 && pickable.every(r => sel.includes(r[idKey]));
  const toggle = (id: string, on: boolean) => setSel(x => on ? [...x, id] : x.filter(y => y !== id));
  return <>
    <div className="toolbar">
      {p.title && <h3 className="h3 grow">{p.title}</h3>}
      <input className="search" type="search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search" />
      {p.toolbar}
      {!p.noAdd && <button className="btn sm" onClick={() => setEdit({ ...(p.defaults ?? {}) })}><Icon name="plus" size={16} />{p.addLabel ?? 'Add'}</button>}
    </div>
    {p.bulk && picked.length > 0 && <div className="bulkbar" role="toolbar" aria-label="Selected rows">
      <b>{picked.length} selected</b><span className="grow" />
      {p.bulk.map(b => { const ok = picked.filter(r => !b.when || b.when(r)); return <button key={b.label} className={'btn sm' + (b.primary ? '' : ' ghost')} disabled={busy || !ok.length}
        onClick={async () => { setBusy(true); try { await b.run(ok); } finally { setBusy(false); setSel([]); reload(); } }}>{b.label}{ok.length !== picked.length ? ` (${ok.length})` : ''}</button>; })}
      <button className="btn ghost sm" disabled={busy} onClick={() => setSel([])}>Clear</button></div>}
    <div className="card flush tblwrap">
      {rows.length === 0 ? <div className="empty">{p.empty ?? 'Nothing here yet.'}</div> :
        <table className="tbl"><thead><tr>{p.bulk && <th className="pick"><input type="checkbox" aria-label="Select all" checked={all} disabled={!pickable.length} onChange={e => setSel(e.target.checked ? pickable.map(r => r[idKey]) : [])} /></th>}{p.columns.map(c => <th key={c.label}>{c.label}</th>)}<th aria-label="Actions" /></tr></thead>
          <tbody>{rows.map(r => <tr key={r[idKey]}>
            {p.bulk && <td className="pick">{can(r) && <input type="checkbox" aria-label="Select" checked={sel.includes(r[idKey])} onChange={e => toggle(r[idKey], e.target.checked)} />}</td>}
            {p.columns.map(c => <td key={c.label} className={c.className}>{c.render(r, L.data!)}</td>)}
            <td className="act"><ActMenu>{p.actions?.(r, reload)}{!p.noEdit && <button className="btn ghost sm" onClick={() => setEdit(r)}>Edit</button>}</ActMenu></td>
          </tr>)}</tbody></table>}
    </div>
    <div className="small">{rows.length} of {data.length}</div>
    {edit && <Editor {...p} idKey={idKey} row={edit} L={L.data} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
  </>;
}

// Row buttons, kept tidy: the main action (a filled button) and any notes stay visible; everything else
// (Preview, Edit, Email…) goes in a "⋯" menu. Two buttons or fewer are shown as they are.
function flat(n: ReactNode): ReactElement[] {
  return Children.toArray(n).flatMap(c => isValidElement(c) && c.type === Fragment ? flat((c.props as { children?: ReactNode }).children) : isValidElement(c) ? [c] : []);
}
export function ActMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    const shut = () => setOpen(null);
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc); addEventListener('scroll', shut, true); addEventListener('resize', shut);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); removeEventListener('scroll', shut, true); removeEventListener('resize', shut); };
  }, [open]);
  const items = flat(children);
  if (items.length <= 2) return <>{items}</>;
  const cls = (e: ReactElement) => String((e.props as { className?: string }).className ?? '');
  const isInfo = (e: ReactElement) => typeof e.type === 'string' && e.type !== 'button' && e.type !== 'a' && !/\bbtn\b/.test(cls(e));
  const main = items.find(e => /\bbtn\b/.test(cls(e)) && !/\bghost\b/.test(cls(e)));
  // Custom components (approve/decline flows with their own dialogs) stay visible so their dialogs keep working.
  const shown = items.filter(e => e === main || isInfo(e) || typeof e.type === 'function');
  const rest = items.filter(e => !shown.includes(e));
  if (!rest.length) return <>{items}</>;
  const toggle = (b: HTMLElement) => { if (open) return setOpen(null); const r = b.getBoundingClientRect(); const w = 200;
    setOpen({ top: Math.min(r.bottom + 4, innerHeight - 40 * (rest.length + 1)), left: Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) }); };
  return <span className="actmenu" ref={ref}>{shown}
    <button type="button" className="btn ghost sm actmore" aria-haspopup="menu" aria-expanded={!!open} aria-label="More actions" title="More actions" onClick={e => toggle(e.currentTarget)}>⋯</button>
    {open && <span className="actpop" role="menu" style={{ top: open.top, left: open.left }} onClick={() => setOpen(null)}>{rest}</span>}</span>;
}

// Open the add/edit form on its own (used by the calendar's + buttons).
export function EditRecord(p: { table: string; title: string; fields: Field[]; row: Row; idKey?: string; noDelete?: boolean; onClose: () => void; onSaved: () => void;
  beforeSave?: Props['beforeSave']; afterSave?: Props['afterSave'] }) {
  const L = useLookups();
  if (!L.data) return null;
  return <Editor {...p} columns={[]} idKey={p.idKey ?? 'id'} L={L.data} />;
}

function Editor(p: Props & { idKey: string; row: Row; L: Lookups; onClose: () => void; onSaved: () => void }) {
  const isNew = p.row[p.idKey] == null;
  const [v, setV] = useState<Row>(() => ({ ...p.row }));
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, x: any) => setV(o => ({ ...o, [k]: x }));
  // When a new record repeats on chosen weekdays, each weekday has its own times, so the main start and end are hidden.
  const repF = isNew ? p.fields.find(f => f.type === 'repeat') : undefined;
  const repeating = !!repF && ((v[repF.key]?.days ?? []) as number[]).length > 0;
  const hiddenByRepeat = (f: Field) => repeating && f.type === 'time';

  async function save() {
    for (const f of p.fields) if (f.required && !hiddenByRepeat(f) && (v[f.key] == null || v[f.key] === '' || (Array.isArray(v[f.key]) && !v[f.key].length)))
      return setMsg(`${f.label} is required.`);
    setBusy(true); setMsg('');
    let out: Row = {};
    for (const f of p.fields) if (f.type !== 'sessions' && f.type !== 'repeat') out[f.key] = f.hideIf && v[f.hideIf] ? null : clean(v[f.key], f.type);
    // Extra dates: one more record per date, same details, its own time.
    const more = isNew ? p.fields.filter(f => f.type === 'sessions').flatMap(f => (v[f.key] ?? []) as Sess[]) : [];
    if (more.some(m => !m.date || !m.start || !m.end || m.end <= m.start)) { setBusy(false); return setMsg('Each extra date needs a day, a start and an end time after the start.'); }
    if (!isNew) out[p.idKey] = p.row[p.idKey]; else if (p.idKey !== 'id') out[p.idKey] = v[p.idKey];
    try {
      if (p.beforeSave) out = await p.beforeSave(out, isNew);
      // Repeating: every ticked weekday from the date to the "until" date, same times, linked by a series id.
      const rep = isNew ? p.fields.find(f => f.type === 'repeat') : undefined;
      const rv = rep ? (v[rep.key] ?? {}) as { until?: string; days?: number[]; times?: Record<number, { start?: string; end?: string }> } : {};
      if (rep && rv.until && rv.days?.length) {
        if (rv.until < out.date) throw new Error('The "until" date must be on or after the first date.');
        const dates: string[] = [];
        for (let d = new Date(out.date + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= rv.until && dates.length < 400; d.setUTCDate(d.getUTCDate() + 1))
          if (rv.days.includes(d.getUTCDay())) dates.push(d.toISOString().slice(0, 10));
        if (!dates.length) throw new Error('None of the ticked weekdays fall between those dates.');
        if (!confirm(`This adds ${dates.length} bookings, from ${dates[0]} to ${dates[dates.length - 1]}. Continue?`)) { setBusy(false); return; }
        const series = rep.series ? { [rep.series]: 'S' + Date.now().toString(36) } : {};
        const timeOf = (d: string) => { const t = rv.times?.[new Date(d + 'T00:00:00Z').getUTCDay()] ?? {};
          return { start_time: t.start || out.start_time, end_time: t.end || out.end_time }; };
        if (dates.some(d => { const t = timeOf(d); return !t.start_time || !t.end_time || t.end_time <= t.start_time; })) throw new Error('Each weekday needs an end time after its start time.');
        const { data, error } = await supabase.from(p.table).insert(dates.map(d => ({ ...out, ...series, date: d, ...timeOf(d) }))).select();
        if (error) throw new Error(error.message);
        for (const d of data ?? []) await p.afterSave?.(d as Row, true);
      } else if (more.length) {
        const rows = [out, ...more.map(m => ({ ...out, date: m.date, start_time: m.start, end_time: m.end }))];
        const { data, error } = await supabase.from(p.table).insert(rows).select();
        if (error) throw new Error(error.message);
        for (const d of data ?? []) await p.afterSave?.(d as Row, true);
      } else {
        const { data, error } = isNew ? await supabase.from(p.table).insert(out).select().single()
          : await supabase.from(p.table).update(out).eq(p.idKey, p.row[p.idKey]).select().single();
        if (error) throw new Error(error.message);
        await p.afterSave?.(data as Row, isNew);
      }
      p.onSaved();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  async function remove() {
    if (!confirm('Delete this record? This cannot be undone.')) return;
    setBusy(true);
    const { error } = await supabase.from(p.table).delete().eq(p.idKey, p.row[p.idKey]);
    if (error) { setBusy(false); return setMsg(error.message.includes('foreign key') ? 'Other records use this one. Set it inactive instead.' : error.message); }
    p.onSaved();
  }
  return <Dialog title={(isNew ? 'Add ' : 'Edit ') + (p.title ?? '').toLowerCase().replace(/s$/, '')} onClose={p.onClose}
    footer={<>{!isNew && !p.noDelete && <button className="btn ghost sm" onClick={remove} disabled={busy} style={{ color: 'var(--bad)' }}>Delete</button>}
      <span className="grow" /><button className="btn ghost" onClick={p.onClose}>Cancel</button>
      <button className="btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
    <div className="form">
      {p.idKey !== 'id' && isNew && <FieldInput f={{ key: p.idKey, label: p.idKey.toUpperCase(), required: true }} v={v} set={set} L={p.L} />}
      {p.fields.filter(f => (isNew || !f.newOnly) && !(f.hideIf && v[f.hideIf]) && !hiddenByRepeat(f)).map(f => <FieldInput key={f.key} f={f} v={v} set={set} L={p.L} />)}
    </div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

function clean(x: any, t?: FieldType) {
  if (t === 'bool') return !!x;
  if (t === 'coaches' || t === 'days') return Array.isArray(x) ? x : [];
  if (t === 'daycoaches') return Object.fromEntries(Object.entries((x ?? {}) as Record<string, string[]>).filter(([, ids]) => ids?.length));
  if (t === 'list') return Array.isArray(x) ? x : String(x ?? '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
  if (x === '' || x === undefined) return null;
  if (t === 'number') return x == null ? null : Number(x);
  return x;
}

export function FieldInput({ f, v, set, L }: { f: Field; v: Row; set: (k: string, x: any) => void; L: Lookups }) {
  const id = 'f-' + f.key, val = v[f.key];
  const common = { id, value: val ?? '', onChange: (e: any) => set(f.key, e.target.value) };
  let input: ReactNode;
  switch (f.type) {
    case 'textarea': input = <textarea rows={3} {...common} />; break;
    case 'number': input = <input type="number" step="any" inputMode="decimal" {...common} />; break;
    case 'date': input = <input type="date" {...common} />; break;
    case 'datetime': input = <input type="datetime-local" {...common} />; break;
    case 'time': input = <input type="time" {...common} value={(val ?? '').slice(0, 5)} />; break;
    case 'email': input = <input type="email" {...common} />; break;
    case 'color': input = <input type="color" {...common} value={val || '#8c4f8a'} style={{ height: 46, padding: 4 }} />; break;
    case 'photo': {
      const url = val ? supabase.storage.from('merch').getPublicUrl(val).data.publicUrl : '';
      input = <div className="row">
        {url ? <img src={url} alt="" className="thumb lg" /> : <div className="thumb lg" />}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => {
          const file = e.target.files?.[0]; if (!file) return;
          if (file.size > 5 * 1024 * 1024) return alert('Use a photo under 5 MB.');
          const path = `${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
          const { error } = await supabase.storage.from('merch').upload(path, file, { contentType: file.type });
          if (error) return alert(error.message);
          set(f.key, path);
        }} />
      </div>;
      break;
    }
    case 'bool': return <label className="check"><input type="checkbox" checked={!!val} onChange={e => set(f.key, e.target.checked)} />{f.label}</label>;
    case 'select': input = <select {...common}><option value="">—</option>{f.options!.map((o, i) => <option key={o} value={o}>{f.labels?.[i] ?? o}</option>)}</select>; break;
    case 'belt': input = <select {...common}><option value="">—</option>{BELTS.map(o => <option key={o}>{o}</option>)}</select>; break;
    case 'coach': input = <select {...common}><option value="">—</option>{L.coaches.filter(c => c.active || c.id === val).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>; break;
    case 'student': input = <select {...common}><option value="">—</option>{L.students.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>; break;
    case 'package': input = <select {...common}><option value="">—</option>{L.packages.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>; break;
    case 'slot': input = <select {...common}><option value="">—</option>{L.slots.filter(s => s.active || s.id === val).map(s => <option key={s.id} value={s.id}>{slotLabel(s)}</option>)}</select>; break;
    case 'list': input = <input {...common} value={Array.isArray(val) ? val.join(', ') : (val ?? '')} placeholder="Separate with commas" />; break;
    case 'coaches': {
      const cur: string[] = Array.isArray(val) ? val : [];
      input = <div className="pickgrid">{L.coaches.filter(c => c.active).map(c =>
        <label key={c.id} className="check"><input type="checkbox" checked={cur.includes(c.id)}
          onChange={e => set(f.key, e.target.checked ? [...cur, c.id] : cur.filter(x => x !== c.id))} />{c.name}</label>)}</div>;
      break;
    }
    case 'days': {
      const cur: number[] = Array.isArray(val) ? val : [];
      input = <div className="pickgrid">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) =>
        <label key={d} className="check"><input type="checkbox" checked={cur.includes(i)}
          onChange={e => set(f.key, e.target.checked ? [...cur, i].sort() : cur.filter(x => x !== i))} />{d}</label>)}</div>;
      break;
    }
    case 'repeat': {
      const cur = (val ?? {}) as { until?: string; days?: number[]; times?: Record<number, { start?: string; end?: string }> };
      const days = cur.days ?? [], times = cur.times ?? {};
      const def = { start: String(v.start_time ?? '').slice(0, 5), end: String(v.end_time ?? '').slice(0, 5) };
      const setT = (i: number, k: 'start' | 'end', x: string) => set(f.key, { ...cur, times: { ...times, [i]: { ...def, ...times[i], [k]: x } } });
      input = <div className="repeatbox">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => { const on = days.includes(i), t = { ...def, ...times[i] };
          return <div key={d} className={'repday' + (on ? ' on' : '')}>
            <label className="check"><input type="checkbox" checked={on} onChange={e => set(f.key, { ...cur, days: e.target.checked ? [...days, i].sort() : days.filter(x => x !== i) })} />{d}</label>
            {on && <><input type="time" aria-label={d + ' start'} value={t.start} onChange={e => setT(i, 'start', e.target.value)} />
              <span className="small">to</span><input type="time" aria-label={d + ' end'} value={t.end} onChange={e => setT(i, 'end', e.target.value)} /></>}
          </div>; })}
        <label className="small" htmlFor={id}>Until</label>
        <input id={id} type="date" min={v.date} value={cur.until ?? ''} onChange={e => set(f.key, { ...cur, until: e.target.value })} />
      </div>;
      break;
    }
    case 'daycoaches': {
      const cur = (val ?? {}) as Record<string, string[]>;
      const from = v.start_date as string | undefined, to = (v.end_date as string | undefined) || from;
      const days: string[] = [];
      if (from && to) for (let d = new Date(from + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= to && days.length < 31; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
      if (days.length < 2) return null; // one-day event: the main coach list is enough
      input = <div className="daycoaches">{days.map(d => { const ids = cur[d] ?? [];
        return <div key={d} className="dayc"><b>{new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</b>
          <div className="pickgrid">{L.coaches.filter(c => c.active).map(c => <label key={c.id} className="check"><input type="checkbox" checked={ids.includes(c.id)}
            onChange={e => set(f.key, { ...cur, [d]: e.target.checked ? [...ids, c.id] : ids.filter(x => x !== c.id) })} />{c.name}</label>)}</div>
          {!ids.length && <span className="small">Same as above</span>}</div>; })}</div>;
      break;
    }
    case 'sessions': {
      const cur: Sess[] = Array.isArray(val) ? val : [];
      const put = (i: number, k: keyof Sess, x: string) => set(f.key, cur.map((m, j) => j === i ? { ...m, [k]: x } : m));
      const next = (): Sess => { const last = cur[cur.length - 1] ?? { date: v.date, start: String(v.start_time ?? '').slice(0, 5), end: String(v.end_time ?? '').slice(0, 5) };
        const d = last.date ? new Date(last.date + 'T00:00:00Z') : null; if (d) d.setUTCDate(d.getUTCDate() + 7);
        return { date: d ? d.toISOString().slice(0, 10) : '', start: last.start, end: last.end }; };
      input = <div className="sessrows">{cur.map((m, i) => <div className="sessrow" key={i}>
        <input type="date" aria-label={`Date ${i + 2}`} value={m.date} onChange={e => put(i, 'date', e.target.value)} />
        <input type="time" aria-label={`Start ${i + 2}`} value={m.start} onChange={e => put(i, 'start', e.target.value)} />
        <input type="time" aria-label={`End ${i + 2}`} value={m.end} onChange={e => put(i, 'end', e.target.value)} />
        <button type="button" className="btn ghost sm" aria-label="Remove this date" onClick={() => set(f.key, cur.filter((_, j) => j !== i))}>✕</button></div>)}
        <button type="button" className="btn ghost sm" onClick={() => set(f.key, [...cur, next()])}>+ Add another date</button></div>;
      break;
    }
    default: input = <input {...common} />;
  }
  return <div className={'field' + (f.full || f.type === 'photo' || f.type === 'textarea' || f.type === 'coaches' || f.type === 'days' || f.type === 'sessions' || f.type === 'daycoaches' || f.type === 'repeat' ? ' full' : '')}>
    <label htmlFor={id}>{f.label}{f.required ? ' *' : ''}</label>{input}{f.hint && <span className="small">{f.hint}</span>}</div>;
}

// Small display helpers used in table columns.
export const coachName = (L: Lookups, id?: string | null) => L.coaches.find(c => c.id === id)?.name ?? '';
export const coachNames = (L: Lookups, ids?: string[] | null) => (ids ?? []).map(i => coachName(L, i)).filter(Boolean).join(', ');
export const studentName = (L: Lookups, id?: string | null) => L.students.find(s => s.id === id)?.name ?? '';
export const Status = ({ s }: { s?: string | null }) => {
  const k = String(s ?? '');
  const cls = /approved|paid|scheduled|confirmed|completed|active|present|posted|yes|^sent$/i.test(k) ? 'ok'
    : /pending|verification|awaiting|processing|late|draft/i.test(k) ? 'warn' : /cancel|declin|reject|absent|expired|failed|no/i.test(k) ? 'bad' : 'n';
  return k ? <span className={'pill ' + cls}>{k}</span> : null;
};
