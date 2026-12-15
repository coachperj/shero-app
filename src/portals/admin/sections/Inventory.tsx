import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { peso } from '../../../lib/format';
import Dialog from '../../../components/Dialog';
import Icon from '../../../components/Icon';

// Inventory grouped like the order form: product → design and colour → sizes with stock.
export type StockRow = Record<string, any> & { sku: string; available: number; reserved: number; sold: number };
const SIZES = ['Kids XS', 'Kids S', 'Kids M', 'Kids L', 'Kids XL', 'Adult XS', 'Adult S', 'Adult M', 'Adult L', 'Adult XL', 'Adult 2XL', 'Free size'];
export const rank = (s?: string | null) => { const i = SIZES.indexOf(String(s ?? '')); return i >= 0 ? i : /^\d+$/.test(String(s)) ? 20 + Number(s) / 1000 : 99; };
const keyOf = (r: Record<string, any>) => [r.product, r.variant ?? '', r.color ?? ''].join('|');
export const titleOf = (r: Record<string, any>) => [r.product, r.variant, r.color].filter(Boolean).join(' · ');
export const photo = (p?: string | null) => p?.startsWith('/') ? p : p ? supabase.storage.from('merch').getPublicUrl(p).data.publicUrl : '';
const me = async () => (await supabase.auth.getUser()).data.user?.email;

export type Group = { key: string; first: StockRow; rows: StockRow[] };
export function groupStock(stock: StockRow[]) {
  const m = new Map<string, Group>();
  for (const r of stock) { const k = keyOf(r); const g = m.get(k) ?? { key: k, first: r, rows: [] }; g.rows.push(r); m.set(k, g); }
  for (const g of m.values()) { g.rows.sort((a, b) => rank(a.size) - rank(b.size) || String(a.size).localeCompare(String(b.size))); g.first = g.rows.find(r => r.active) ?? g.rows[0]; }
  return [...m.values()].sort((a, b) => Number(!!b.first.featured) - Number(!!a.first.featured) || titleOf(a.first).localeCompare(titleOf(b.first)));
}

export default function Inventory({ stock, onChange }: { stock: StockRow[]; onChange: () => void }) {
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'Selling' | 'Low stock' | 'Not selling'>('Selling');
  const [form, setForm] = useState<{ mode: 'new' | 'edit' | 'colour'; g?: Group } | null>(null);
  const groups = useMemo(() => groupStock(stock), [stock]);
  const selling = (g: Group) => g.rows.some(r => r.active);
  const low = (g: Group) => g.rows.some(r => r.active && !r.preorder && r.available <= Number(r.low_stock ?? 0));
  const n = { Selling: groups.filter(selling).length, 'Low stock': groups.filter(low).length, 'Not selling': groups.filter(g => !selling(g)).length };
  const shown = groups.filter(g => (show === 'Selling' ? selling(g) : show === 'Low stock' ? low(g) : !selling(g)) && (!q || (titleOf(g.first) + ' ' + g.rows.map(r => r.sku).join(' ')).toLowerCase().includes(q.toLowerCase())));
  return <>
    <div className="toolbar">
      <div className="seg grow" role="tablist">{(['Selling', 'Low stock', 'Not selling'] as const).map(v =>
        <button key={v} role="tab" aria-selected={v === show} className={v === show ? 'on' : ''} onClick={() => setShow(v)}>{v}{n[v] ? <span className="cnt">{n[v]}</span> : null}</button>)}</div>
      <input className="search" type="search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search products" />
      <button className="btn sm" onClick={() => setForm({ mode: 'new' })}><Icon name="plus" size={16} />Product</button>
    </div>
    {shown.length === 0 && <div className="card"><div className="empty">{show === 'Low stock' ? 'Everything in stock is above its low-stock level.' : show === 'Not selling' ? 'Every product is on sale.' : 'No products yet. Tap "+ Product" to add one.'}</div></div>}
    {shown.map(g => <ProductCard key={g.key} g={g} onEdit={() => setForm({ mode: 'edit', g })} onColour={() => setForm({ mode: 'colour', g })} onChange={onChange} />)}
    {form && <ProductForm mode={form.mode} g={form.g} existing={stock} onClose={() => setForm(null)} onSaved={() => { setForm(null); onChange(); }} />}
  </>;
}

function ProductCard({ g, onEdit, onColour, onChange }: { g: Group; onEdit: () => void; onColour: () => void; onChange: () => void }) {
  const f = g.first;
  const rows = g.rows.filter(r => r.active);
  const [adj, setAdj] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState(false);
  const isLow = rows.some(r => !r.preorder && r.available <= Number(r.low_stock ?? 0));
  const changes = Object.entries(adj).map(([sku, v]) => [sku, Math.trunc(Number(v))] as const).filter(([, n]) => n);
  const total = rows.reduce((s, r) => s + r.available, 0);
  async function save() {
    setBusy(true);
    const by = await me();
    for (const [sku, n] of changes) {
      const r = g.rows.find(x => x.sku === sku)!;
      const { error } = await supabase.from('merch_inventory').update({ stock_added: Number(r.stock_added) + n }).eq('sku', sku);
      if (error) { setBusy(false); return alert(error.message); }
      await supabase.from('merch_stock_moves').insert({ sku, change: n, reason: n > 0 ? 'Stock received' : 'Stock removed', by_email: by });
    }
    setBusy(false); setAdj({}); onChange();
  }
  return <div className="card prodcard">
    <div className="prodhead">
      {f.photo_path ? <img className="thumb lg" alt="" src={photo(f.photo_path)} /> : <div className="thumb lg" />}
      <div className="grow">
        <b className="prodtitle">{titleOf(f)}</b>
        <div className="small">{Number(f.compare_php) > Number(f.price_php) && <s className="was">{peso(f.compare_php)}</s>}{peso(f.price_php)}{f.personalize_php ? ` · name printing +${peso(f.personalize_php)}` : ''} · {total} available</div>
        <div className="pills">{f.preorder && <span className="pill n">Pre-order</span>}{!rows.length && <span className="pill warn">Not selling</span>}{isLow && <span className="pill bad">Low stock</span>}{f.featured && <span className="pill ok">Featured</span>}{f.free_shipping && <span className="pill n">Free shipping</span>}</div>
      </div>
      <div className="btns"><button className="btn ghost sm" onClick={async () => { await supabase.from('merch_inventory').update({ featured: !f.featured }).in('sku', g.rows.map(r => r.sku)); onChange(); }}>{f.featured ? 'Unfeature' : 'Feature'}</button>
        <button className="btn ghost sm" onClick={() => setHist(true)}>History</button><button className="btn ghost sm" onClick={onColour}><Icon name="plus" size={14} />Colour</button><button className="btn ghost sm" onClick={onEdit}>Edit</button></div>
    </div>
    {rows.length > 0 && <div className="sizegrid">
      {rows.map(r => { const low = r.available <= Number(r.low_stock ?? 0); return <div key={r.sku} className={'sizecell' + (low ? ' low' : '')}>
        <span className="sz">{r.size || 'One size'}</span>
        <b className="av">{r.available}</b>
        <span className="rs">{!r.preorder && r.available <= 0 ? 'Sold out · ' : ''}{r.reserved ? `${r.reserved} held · ` : ''}{r.sold} sold</span>
        <input type="number" inputMode="numeric" placeholder="±" aria-label={`Add or remove stock, ${r.size}`} value={adj[r.sku] ?? ''} onChange={e => setAdj({ ...adj, [r.sku]: e.target.value })} />
      </div>; })}
    </div>}
    {changes.length > 0 && <div className="row"><span className="small grow">{changes.map(([sku, n]) => `${g.rows.find(x => x.sku === sku)?.size}: ${n > 0 ? '+' : ''}${n}`).join(' · ')}</span>
      <button className="btn ghost sm" onClick={() => setAdj({})}>Clear</button><button className="btn sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save stock'}</button></div>}
    {hist && <StockHistory g={g} onClose={() => setHist(false)} />}
  </div>;
}

// Stock received and removed for one product (all its sizes).
function StockHistory({ g, onClose }: { g: Group; onClose: () => void }) {
  const [rows, setRows] = useState<Record<string, any>[] | null>(null);
  useEffect(() => { supabase.from('merch_stock_moves').select('*').in('sku', g.rows.map(r => r.sku)).order('created_at', { ascending: false }).limit(200).then(({ data }) => setRows(data ?? [])); }, [g]);
  const size = (sku: string) => g.rows.find(r => r.sku === sku)?.size || 'One size';
  return <Dialog title={`Stock history · ${titleOf(g.first)}`} onClose={onClose}>
    {!rows ? <div className="small">Loading…</div> : !rows.length ? <div className="empty">No stock changes recorded yet.</div> :
      <div className="tblwrap"><table className="tbl"><thead><tr><th>When</th><th>Size</th><th className="num">Change</th><th>By</th></tr></thead><tbody>
        {rows.map(r => <tr key={r.id}><td className="nowrap">{new Date(r.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}</td><td>{size(r.sku)}</td>
          <td className="num"><b style={{ color: r.change < 0 ? 'var(--bad)' : 'var(--ok)' }}>{r.change > 0 ? '+' : ''}{r.change}</b></td><td className="muted">{r.by_email}</td></tr>)}
      </tbody></table></div>}
  </Dialog>;
}

const code = (s: string, n = 6) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().replace(/\s+/g, '').slice(0, n);
const initials = (s: string) => s.toUpperCase().split(/\s+/).filter(Boolean).map(w => w[0]).join('').replace(/[^A-Z0-9]/g, '');

function ProductForm({ mode, g, existing, onClose, onSaved }: { mode: 'new' | 'edit' | 'colour'; g?: Group; existing: StockRow[]; onClose: () => void; onSaved: () => void }) {
  const f = g?.first;
  const [v, setV] = useState({
    product: f?.product ?? '', variant: f?.variant ?? '', color: mode === 'colour' ? '' : f?.color ?? '', product_type: f?.product_type ?? 'Apparel',
    price_php: f ? String(f.price_php) : '', personalize_php: f?.personalize_php ? String(f.personalize_php) : '', low_stock: String(f?.low_stock ?? 2),
    preorder: f?.preorder ?? false, compare_php: f?.compare_php ? String(f.compare_php) : '', free_shipping: !!f?.free_shipping, featured: !!f?.featured, featured_until: f?.featured_until ?? '', description: f?.description ?? '', active: mode === 'edit' ? g!.rows.some(r => r.active) : true, photos: (mode === 'colour' ? [] : f?.photo_paths?.length ? f.photo_paths : f?.photo_path ? [f.photo_path] : []) as string[],
  });
  const had = mode === 'edit' ? g!.rows : [];
  const startSizes = mode === 'new' ? ['Kids S', 'Kids M', 'Kids L', 'Adult XS', 'Adult S', 'Adult M', 'Adult L', 'Adult XL']
    : mode === 'colour' ? g!.rows.filter(r => r.active).map(r => r.size) : had.filter(r => r.active).map(r => r.size);
  const [sizes, setSizes] = useState<string[]>(startSizes);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState('');
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const all = [...new Set([...SIZES, ...had.map(r => r.size), ...sizes])].filter(Boolean).sort((a, b) => rank(a) - rank(b));
  const set = (k: string, x: unknown) => setV({ ...v, [k]: x });
  const toggle = (s: string) => setSizes(sizes.includes(s) ? sizes.filter(x => x !== s) : [...sizes, s]);
  async function upload(files: File[]) {
    const added: string[] = [];
    for (const file of files) {
      if (file.size > 5 * 1024 * 1024) { alert(`${file.name} is over 5 MB. Use a smaller photo.`); continue; }
      const path = `${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      const { error } = await supabase.storage.from('merch').upload(path, file, { contentType: file.type });
      if (error) { alert(error.message); continue; } added.push(path);
    }
    setV(o => ({ ...o, photos: [...o.photos, ...added] }));
  }
  const movePhoto = (i: number, d: number) => setV(o => { const p = [...o.photos]; const j = i + d; if (j < 0 || j >= p.length) return o; [p[i], p[j]] = [p[j], p[i]]; return { ...o, photos: p }; });
  async function save() {
    if (!v.product.trim()) return setMsg('Enter the product name.');
    if (!(Number(v.price_php) >= 0) || v.price_php === '') return setMsg('Enter the price.');
    if (!sizes.length) return setMsg('Pick at least one size.');
    const key = keyOf({ product: v.product.trim(), variant: v.variant.trim() || null, color: v.color.trim() || null });
    if (mode !== 'edit' && existing.some(r => keyOf(r) === key)) return setMsg('That product and colour already exists. Use Edit on its card instead.');
    setBusy(true); setMsg('');
    const base = { product: v.product.trim(), variant: v.variant.trim() || null, color: v.color.trim() || null, product_type: v.product_type,
      price_php: Number(v.price_php), personalize_php: v.personalize_php ? Number(v.personalize_php) : null, low_stock: Number(v.low_stock) || 0,
      preorder: v.preorder, compare_php: v.compare_php ? Number(v.compare_php) : null, free_shipping: v.free_shipping, featured: v.featured, featured_until: v.featured && v.featured_until ? v.featured_until : null, photo_path: v.photos[0] ?? null, photo_paths: v.photos, description: v.description.trim() || null };
    const taken = new Set(existing.map(r => r.sku));
    const by = await me();
    // Sizes already on this product: update details, switch sizes on or off.
    for (const r of had) {
      const { error } = await supabase.from('merch_inventory').update({ ...base, active: v.active && sizes.includes(r.size) }).eq('sku', r.sku);
      if (error) { setBusy(false); return setMsg(error.message); }
    }
    // New sizes: one item per size, with its starting stock.
    const prefix = [code(base.product, 3), base.variant ? code(base.variant) : '', base.color ? initials(base.color) : ''].filter(Boolean).join('-');
    for (const s of sizes.filter(s => !had.some(r => r.size === s))) {
      let sku = `${prefix}-${code(s, 10)}`; let i = 2; while (taken.has(sku)) sku = `${prefix}-${code(s, 10)}-${i++}`; taken.add(sku);
      const n = Math.max(0, Math.trunc(Number(qty[s]) || 0));
      const { error } = await supabase.from('merch_inventory').insert({ ...base, sku, size: s, stock_added: n, active: v.active });
      if (error) { setBusy(false); return setMsg(error.message); }
      if (n) await supabase.from('merch_stock_moves').insert({ sku, change: n, reason: 'Starting stock', by_email: by });
    }
    setBusy(false); onSaved();
  }
  async function remove() {
    const used = had.filter(r => r.sold || r.reserved);
    if (used.length) return setMsg('This product already has orders, so it can\'t be deleted without losing sales records. Untick "Selling" to hide it from the shop instead.');
    if (!confirm(`Delete ${titleOf(f!)} and all ${had.length} size${had.length === 1 ? '' : 's'}? Its stock history is deleted too. This can't be undone.`)) return;
    setBusy(true);
    const skus = had.map(r => r.sku);
    const a = await supabase.from('merch_stock_moves').delete().in('sku', skus);
    const b = a.error ? a : await supabase.from('merch_inventory').delete().in('sku', skus);
    setBusy(false);
    if (b.error) return setMsg(b.error.message);
    onSaved();
  }
  const title = mode === 'new' ? 'Add product' : mode === 'colour' ? `Add a colour · ${[f!.product, f!.variant].filter(Boolean).join(' · ')}` : 'Edit product';
  return <Dialog title={title} onClose={onClose} footer={<>{mode === 'edit' && <button className="btn ghost danger" disabled={busy} onClick={remove}>Delete product</button>}<span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
    <div className="form">
      <div className="field"><label htmlFor="pf-p">Product *</label><input id="pf-p" list="pf-products" value={v.product} onChange={e => set('product', e.target.value)} placeholder="e.g. DRIFIT" />
        <datalist id="pf-products">{[...new Set(existing.map(r => r.product))].map(p => <option key={p} value={p} />)}</datalist></div>
      <div className="field"><label htmlFor="pf-v">Design</label><input id="pf-v" value={v.variant} onChange={e => set('variant', e.target.value)} placeholder="e.g. SWIRL" /></div>
      <div className="field"><label htmlFor="pf-c">Colour</label><input id="pf-c" value={v.color} onChange={e => set('color', e.target.value)} placeholder="e.g. Black White" autoFocus={mode === 'colour'} /></div>
      <div className="field"><label htmlFor="pf-t">Type</label><select id="pf-t" value={v.product_type} onChange={e => set('product_type', e.target.value)}>{['Apparel', 'Uniform', 'Gear', 'Accessory', 'Other'].map(o => <option key={o}>{o}</option>)}</select></div>
      <div className="field"><label htmlFor="pf-pr">Price (₱) *</label><input id="pf-pr" type="number" inputMode="decimal" value={v.price_php} onChange={e => set('price_php', e.target.value)} /></div>
      <div className="field"><label htmlFor="pf-w">Was price (₱)</label><input id="pf-w" type="number" inputMode="decimal" value={v.compare_php} onChange={e => set('compare_php', e.target.value)} placeholder="Blank = no sale" /></div>
      <div className="field"><label htmlFor="pf-n">Name printing (₱)</label><input id="pf-n" type="number" inputMode="decimal" value={v.personalize_php} onChange={e => set('personalize_php', e.target.value)} placeholder="Blank = not offered" /></div>
      <div className="field"><label htmlFor="pf-l">Low-stock alert at</label><input id="pf-l" type="number" inputMode="numeric" value={v.low_stock} onChange={e => set('low_stock', e.target.value)} /></div>
      <div className="field"><label>&nbsp;</label><label className="check"><input type="checkbox" checked={v.preorder} onChange={e => set('preorder', e.target.checked)} />Pre-order (sell without stock)</label>
        <label className="check"><input type="checkbox" checked={v.active} onChange={e => set('active', e.target.checked)} />Selling</label>
        <label className="check"><input type="checkbox" checked={v.free_shipping} onChange={e => set('free_shipping', e.target.checked)} />Free shipping</label>
        <label className="check"><input type="checkbox" checked={v.featured} onChange={e => set('featured', e.target.checked)} />Featured banner in the shop</label>
        {v.featured && <label className="small">Until (optional, shows a countdown) <input type="date" value={v.featured_until} onChange={e => set('featured_until', e.target.value)} /></label>}</div>
      <div className="field full"><label htmlFor="pf-d">Description (shown in the shop)</label><textarea id="pf-d" rows={2} value={v.description} onChange={e => set('description', e.target.value)} placeholder="e.g. what's included, fabric, fit" /></div>
      <div className="field full"><label>Photos <span className="small">(the first one is the cover; the shop shows them as a slideshow)</span></label>
        <div className="photoedit">{v.photos.map((p, i) => <div key={p + i} className="photoitem"><img src={photo(p)} alt="" />
          <div className="btns"><button type="button" className="btn ghost sm icon" aria-label="Move left" disabled={i === 0} onClick={() => movePhoto(i, -1)}>‹</button>
            <button type="button" className="btn ghost sm icon" aria-label="Remove photo" onClick={() => setV(o => ({ ...o, photos: o.photos.filter((_, j) => j !== i) }))}>×</button>
            <button type="button" className="btn ghost sm icon" aria-label="Move right" disabled={i === v.photos.length - 1} onClick={() => movePhoto(i, 1)}>›</button></div></div>)}
          <label className="photoadd">+ Add photos<input type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e => { const fl = [...(e.target.files ?? [])]; e.target.value = ''; upload(fl); }} /></label></div></div>
      <div className="field full"><label>Sizes{mode !== 'edit' ? ' and starting stock' : ''}</label>
        <div className="sizepick">{all.map(s => { const on = sizes.includes(s), old = had.some(r => r.size === s); return <div key={s} className={'sizeopt' + (on ? ' on' : '')}>
          <label className="check"><input type="checkbox" checked={on} onChange={() => toggle(s)} />{s}</label>
          {on && !old && <input type="number" inputMode="numeric" min={0} placeholder="Stock" aria-label={`Starting stock, ${s}`} value={qty[s] ?? ''} onChange={e => setQty({ ...qty, [s]: e.target.value })} />}
          {on && old && <span className="small">{had.find(r => r.size === s)!.available} in stock</span>}
        </div>; })}</div>
        <div className="row"><input placeholder="Another size, e.g. Adult 3XL" value={extra} onChange={e => setExtra(e.target.value)} />
          <button className="btn ghost sm" onClick={() => { const s = extra.trim(); if (s && !sizes.includes(s)) setSizes([...sizes, s]); setExtra(''); }}>Add size</button></div>
        {mode === 'edit' && <span className="small">Unticking a size stops selling it. Its sales history stays. Change stock on the card.</span>}
      </div>
    </div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}
