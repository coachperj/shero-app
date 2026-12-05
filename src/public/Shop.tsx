import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday, peso } from '../lib/format';
import { notify } from '../lib/notify';
import Loading from '../components/Loading';
import Dialog from '../components/Dialog';
import { PublicFrame } from './Register';
import PayInfo from '../components/PayInfo';

type Item = { sku: string; product: string; variant: string | null; color: string | null; size: string | null; price_php: number; photo_path: string | null; photo_paths?: string[] | null; preorder: boolean | null; personalize_php: number | null };
type Line = Item & { qty: number; personal: string };
const photo = (p: string | null) => p?.startsWith('/') ? p : p ? supabase.storage.from('merch').getPublicUrl(p).data.publicUrl : '';

// Product list with a cart. Used by the public shop page and the Member portal.
export function ShopCatalog({ name = '', email = '', base = '/shop' }: { name?: string; email?: string; base?: string }) {
  const nav = useNavigate();
  const { data, error } = useLoad('shop', async () => {
    const r = await supabase.from('merch_inventory').select('sku,product,variant,color,size,price_php,photo_path,photo_paths,preorder,personalize_php').eq('active', true).order('product');
    if (r.error) throw r.error; return r.data as Item[];
  });
  // Cart key is the SKU, plus the printed name when the item is personalised.
  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkout, setCheckout] = useState(false);
  if (!data) return <Loading error={error} />;
  // One card per product design (e.g. DRIFIT · SWIRL); colours and sizes are picked on the card.
  const keyOf = (d: Item) => d.product + '|' + (d.variant ?? '');
  const products = [...new Set(data.map(keyOf))].map(k => { const variants = data.filter(d => keyOf(d) === k).sort((a, b) => rank(a.size) - rank(b.size)); return { name: [variants[0].product, variants[0].variant].filter(Boolean).join(' · '), variants }; });
  const lines: Line[] = Object.entries(cart).filter(([, q]) => q > 0).map(([key, qty]) => { const [sku, personal = ''] = key.split('|'); return { ...data.find(d => d.sku === sku)!, qty, personal }; });
  const unit = (l: Line) => Number(l.price_php) + (l.personal ? Number(l.personalize_php ?? 0) : 0);
  const total = lines.reduce((n, l) => n + l.qty * unit(l), 0);
  return <>
    {products.length === 0 && <div className="empty">The shop is empty right now.</div>}
    <div className="shopgrid">{products.map(p => <ProductCard key={p.name} p={p} add={sku => setCart(c => ({ ...c, [sku]: (c[sku] ?? 0) + 1 }))} />)}</div>
    {lines.length > 0 && <div className="cartbar card">
      <div className="grow"><b>{lines.reduce((n, l) => n + l.qty, 0)} items · {peso(total)}</b>
        <div className="small">{lines.map(l => `${l.qty}× ${[l.product, l.variant, l.color].filter(Boolean).join(' ')}${l.size ? ' ' + l.size : ''}${l.personal ? ` "${l.personal}"` : ''}`).join(', ')}</div></div>
      <button className="btn ghost sm" onClick={() => setCart({})}>Clear</button>
      <button className="btn" onClick={() => setCheckout(true)}>Check out</button>
    </div>}
    {checkout && <Checkout lines={lines} unit={unit} total={total} name={name} email={email} setQty={(key, q) => setCart(c => ({ ...c, [key]: q }))}
      onClose={() => setCheckout(false)} onDone={id => nav(`${base}/order/${id}`)} />}
  </>;
}

const SIZES = ['Kids XS', 'Kids S', 'Kids M', 'Kids L', 'Kids XL', 'Adult XS', 'Adult S', 'Adult M', 'Adult L', 'Adult XL', 'Adult 2XL', 'Free size'];
const rank = (s?: string | null) => { const i = SIZES.indexOf(String(s ?? '')); return i < 0 ? 99 : i; };
const pics = (x: Item) => (x.photo_paths?.length ? x.photo_paths : x.photo_path ? [x.photo_path] : []);

// Swipeable photos with dots (and arrows on computers).
function Carousel({ photos, alt }: { photos: string[]; alt: string }) {
  const ref = useRef<HTMLDivElement>(null); const [i, setI] = useState(0);
  const go = (n: number) => { const el = ref.current; if (!el) return; const j = (n + photos.length) % photos.length; el.scrollTo({ left: j * el.clientWidth, behavior: 'smooth' }); };
  if (!photos.length) return <div className="carousel"><div className="ph" aria-hidden="true" /></div>;
  return <div className="carousel">
    <div className="track" ref={ref} onScroll={e => setI(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
      {photos.map((p, k) => <img key={p + k} src={photo(p)} alt={k ? '' : alt} loading="lazy" />)}</div>
    {photos.length > 1 && <>
      <button type="button" className="cnav prev" aria-label="Previous photo" onClick={() => go(i - 1)}>‹</button>
      <button type="button" className="cnav next" aria-label="Next photo" onClick={() => go(i + 1)}>›</button>
      <div className="dots">{photos.map((_, k) => <button type="button" key={k} aria-label={`Photo ${k + 1}`} className={k === i ? 'on' : ''} onClick={() => go(k)} />)}</div></>}
  </div>;
}

function ProductCard({ p, add }: { p: { name: string; variants: Item[] }; add: (key: string) => void }) {
  const colours = [...new Set(p.variants.map(x => x.color ?? ''))];
  const [colour, setColour] = useState(colours[0]);
  const sizes = p.variants.filter(x => (x.color ?? '') === colour);
  const [sku, setSku] = useState(sizes.length === 1 ? sizes[0].sku : '');
  const [nm, setNm] = useState(''); const [added, setAdded] = useState(false);
  const v = sizes.find(x => x.sku === sku) ?? sizes[0];
  // Photos of the chosen colour first, then the other colours.
  const photos = [...new Set([...sizes.flatMap(pics), ...p.variants.flatMap(pics)])];
  const pickColour = (c: string) => { setColour(c); const s = p.variants.filter(x => (x.color ?? '') === c); const same = s.find(x => x.size === p.variants.find(y => y.sku === sku)?.size); setSku(same?.sku ?? (s.length === 1 ? s[0].sku : '')); };
  return <div className="card product">
    <Carousel photos={photos} alt={p.name} />
    <div className="pinfo">
      <div className="row"><b className="grow pname">{p.name}</b>{v.preorder && <span className="pill warn">Pre-order</span>}</div>
      <div className="pprice">{peso(v.price_php)}</div>
      {colours.length > 1 && <div className="opt"><span className="optl">Colour{colour ? ': ' + colour : ''}</span>
        <div className="optchips">{colours.map(c => <button type="button" key={c} className={'ochip' + (c === colour ? ' on' : '')} onClick={() => pickColour(c)}>{c || 'Standard'}</button>)}</div></div>}
      {colours.length === 1 && colour && <div className="small">Colour: {colour}</div>}
      {sizes.length > 1 && <div className="opt"><span className="optl">Size</span>
        <div className="optchips">{sizes.map(x => <button type="button" key={x.sku} className={'ochip' + (x.sku === sku ? ' on' : '')} onClick={() => setSku(x.sku)}>{x.size || 'One size'}</button>)}</div></div>}
      {v.personalize_php != null && <input className="nameprint" aria-label={'Name to print on ' + p.name} placeholder={`Name on the back (+${peso(v.personalize_php)}, optional)`} maxLength={20} value={nm} onChange={e => setNm(e.target.value.replace('|', ''))} />}
      <button className="btn" disabled={!sku} onClick={() => { add(nm.trim() && v.personalize_php != null ? `${sku}|${nm.trim().toUpperCase()}` : sku); setNm(''); setAdded(true); setTimeout(() => setAdded(false), 1500); }}>
        {!sku ? 'Choose a size' : added ? '✓ Added' : 'Add to cart'}</button>
    </div>
  </div>;
}

function Checkout({ lines, unit, total, name, email, setQty, onClose, onDone }: { lines: Line[]; unit: (l: Line) => number; total: number; name: string; email: string;
  setQty: (sku: string, q: number) => void; onClose: () => void; onDone: (id: string) => void }) {
  const [v, setV] = useState({ name, email, mobile: '', fulfillment: 'Pickup', address: '' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: string, x: string) => setV(o => ({ ...o, [k]: x }));
  async function place() {
    if (v.fulfillment === 'Delivery' && !v.address.trim()) return setMsg('Enter the delivery address.');
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('place_order', { p_name: v.name, p_email: v.email, p_mobile: v.mobile, p_fulfillment: v.fulfillment, p_address: v.address,
      p_items: lines.map(l => ({ sku: l.sku, qty: l.qty, ...(l.personal ? { personal_name: l.personal } : {}) })) });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'order', id: data });
    onDone(data as string);
  }
  return <Dialog title="Check out" onClose={onClose} footer={<><b className="grow">Total {peso(total)}</b><button className="btn ghost" onClick={onClose}>Back</button><button className="btn" disabled={busy || !lines.length} onClick={place}>{busy ? 'Placing…' : 'Place order'}</button></>}>
    <div className="list">{lines.map(l => { const key = l.personal ? `${l.sku}|${l.personal}` : l.sku; return <div className="item" key={key}><div className="grow"><div className="title">{[l.product, l.variant].filter(Boolean).join(' · ')}{l.preorder ? ' (pre-order)' : ''}</div><div className="sub">{[l.color, l.size, l.personal && `Name: ${l.personal}`].filter(Boolean).join(' · ')} · {peso(unit(l))}</div></div>
      <div className="btns"><button className="btn ghost sm icon" aria-label="Less" onClick={() => setQty(key, l.qty - 1)}>−</button><b style={{ alignSelf: 'center', minWidth: 18, textAlign: 'center' }}>{l.qty}</b><button className="btn ghost sm icon" aria-label="More" onClick={() => setQty(key, l.qty + 1)}>+</button></div></div>; })}</div>
    <div className="form">
      <div className="field"><label htmlFor="c-n">Name</label><input id="c-n" value={v.name} onChange={e => set('name', e.target.value)} autoComplete="name" /></div>
      <div className="field"><label htmlFor="c-e">Email</label><input id="c-e" type="email" value={v.email} onChange={e => set('email', e.target.value)} autoComplete="email" /></div>
      <div className="field"><label htmlFor="c-m">Mobile</label><input id="c-m" type="tel" value={v.mobile} onChange={e => set('mobile', e.target.value)} autoComplete="tel" /></div>
      <div className="field"><label htmlFor="c-f">Pickup or delivery</label><select id="c-f" value={v.fulfillment} onChange={e => set('fulfillment', e.target.value)}><option>Pickup</option><option>Delivery</option></select></div>
      {v.fulfillment === 'Delivery' && <div className="field full"><label htmlFor="c-a">Delivery address</label><textarea id="c-a" rows={2} value={v.address} onChange={e => set('address', e.target.value)} autoComplete="street-address" /></div>}
    </div>
    <div className="small">Your items are held for 3 days while you pay. Pickup is at the studio.{lines.some(l => l.preorder) ? ' Pre-order items are made after payment, so they take longer to arrive.' : ''}</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

// After ordering: payment instructions and screenshot upload. The order link works without signing in.
export function OrderPage({ framed = true }: { framed?: boolean }) {
  const { id = '' } = useParams();
  const { data, error, refresh } = useLoad('order:' + id, async () => {
    const o = await supabase.rpc('order_status', { p_order: id });
    if (o.error) throw o.error;
    return { o: (o.data ?? [])[0] as { status: string; total_php: number; items: { qty: number; name: string; price: number }[]; expires_at: string } | undefined };
  });
  const [file, setFile] = useState<File | null>(null);
  const [ref, setRef] = useState(''); const [date, setDate] = useState(manilaToday());
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function send() {
    if (!file) return setMsg('Attach your payment screenshot.');
    setBusy(true); setMsg('');
    const path = `shop/${id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const up = await supabase.storage.from('proofs').upload(path, file);
    if (up.error) { setBusy(false); return setMsg(up.error.message); }
    const { error } = await supabase.rpc('submit_order_payment', { p_order: id, p_proof: path, p_reference: ref, p_date: date });
    setBusy(false);
    if (error) return setMsg(error.message);
    refresh();
  }
  const body = !data ? <Loading error={error} /> : !data.o ? <div className="empty">We couldn't find this order. Check the link in your email.</div> : <>
    <div className="card">
      <div className="row"><b className="grow">Your order</b><span className={'pill ' + (data.o.status === 'Awaiting payment' ? 'warn' : ['Cancelled', 'Expired'].includes(data.o.status) ? 'bad' : 'ok')}>{data.o.status}</span></div>
      {data.o.items.map((i, n) => <div className="row" key={n}><span className="grow">{i.qty}× {i.name}</span><span>{peso(i.qty * i.price)}</span></div>)}
      <div className="row"><b className="grow">Total</b><b>{peso(data.o.total_php)}</b></div>
    </div>
    {data.o.status === 'Awaiting payment' ? <div className="card">
      <b>Pay and send your screenshot</b>
      <PayInfo />
      <div className="small">Please pay by {new Date(data.o.expires_at).toLocaleDateString('en-PH', { month: 'long', day: 'numeric' })}, or the order is cancelled.</div>
      <div className="form">
        <div className="field full"><label htmlFor="o-f">Payment screenshot</label><input id="o-f" type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="field"><label htmlFor="o-r">Reference number</label><input id="o-r" value={ref} onChange={e => setRef(e.target.value)} /></div>
        <div className="field"><label htmlFor="o-d">Date paid</label><input id="o-d" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      </div>
      <button className="btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send payment'}</button>
      {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
    </div> : data.o.status === 'For verification' ? <div className="notice"><b>Thank you!</b><p>We're checking your payment. We'll let you know when your order is ready.</p></div> : null}
    <div className="small">Keep this page's link to check your order later.</div>
  </>;
  return framed ? <PublicFrame title="Order"><Link to="/shop" className="small">← Back to the shop</Link>{body}</PublicFrame> : body;
}

export default function PublicShop() {
  return <PublicFrame title="SHERO Shop"><ShopCatalog /></PublicFrame>;
}
