import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday, peso } from '../lib/format';
import { notify } from '../lib/notify';
import Loading from '../components/Loading';
import Dialog from '../components/Dialog';
import { PublicFrame } from './Register';

type Item = { sku: string; product: string; variant: string | null; color: string | null; size: string | null; price_php: number; photo_path: string | null };
const photo = (p: string | null) => p ? supabase.storage.from('merch').getPublicUrl(p).data.publicUrl : '';

// Product list with a cart. Used by the public shop page and the Member portal.
export function ShopCatalog({ name = '', email = '', base = '/shop' }: { name?: string; email?: string; base?: string }) {
  const nav = useNavigate();
  const { data, error } = useLoad('shop', async () => {
    const r = await supabase.from('merch_inventory').select('sku,product,variant,color,size,price_php,photo_path').eq('active', true).order('product');
    if (r.error) throw r.error; return r.data as Item[];
  });
  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkout, setCheckout] = useState(false);
  if (!data) return <Loading error={error} />;
  // Group sizes and colours of the same product into one card.
  const products = [...new Set(data.map(d => d.product))].map(p => ({ name: p, variants: data.filter(d => d.product === p) }));
  const lines = Object.entries(cart).filter(([, q]) => q > 0).map(([sku, qty]) => ({ ...data.find(d => d.sku === sku)!, qty }));
  const total = lines.reduce((n, l) => n + l.qty * l.price_php, 0);
  return <>
    {products.length === 0 && <div className="empty">The shop is empty right now.</div>}
    <div className="shopgrid">{products.map(p => <ProductCard key={p.name} p={p} add={sku => setCart(c => ({ ...c, [sku]: (c[sku] ?? 0) + 1 }))} />)}</div>
    {lines.length > 0 && <div className="cartbar card">
      <div className="grow"><b>{lines.reduce((n, l) => n + l.qty, 0)} items · {peso(total)}</b>
        <div className="small">{lines.map(l => `${l.qty}× ${l.product}${l.size ? ' ' + l.size : ''}`).join(', ')}</div></div>
      <button className="btn ghost sm" onClick={() => setCart({})}>Clear</button>
      <button className="btn" onClick={() => setCheckout(true)}>Check out</button>
    </div>}
    {checkout && <Checkout lines={lines} total={total} name={name} email={email} setQty={(sku, q) => setCart(c => ({ ...c, [sku]: q }))}
      onClose={() => setCheckout(false)} onDone={id => nav(`${base}/order/${id}`)} />}
  </>;
}

function ProductCard({ p, add }: { p: { name: string; variants: Item[] }; add: (sku: string) => void }) {
  const [sku, setSku] = useState(p.variants[0].sku);
  const v = p.variants.find(x => x.sku === sku)!;
  const img = photo(v.photo_path) || photo(p.variants.find(x => x.photo_path)?.photo_path ?? null);
  const label = (x: Item) => [x.variant, x.color, x.size].filter(Boolean).join(' · ') || 'One size';
  return <div className="card product">
    {img ? <img src={img} alt={p.name} loading="lazy" /> : <div className="ph" aria-hidden="true" />}
    <b>{p.name}</b>
    <div className="row"><span className="grow">{peso(v.price_php)}</span></div>
    {p.variants.length > 1 && <select aria-label={'Option for ' + p.name} value={sku} onChange={e => setSku(e.target.value)} className="search">
      {p.variants.map(x => <option key={x.sku} value={x.sku}>{label(x)}</option>)}</select>}
    <button className="btn sm" onClick={() => add(sku)}>Add to cart</button>
  </div>;
}

function Checkout({ lines, total, name, email, setQty, onClose, onDone }: { lines: (Item & { qty: number })[]; total: number; name: string; email: string;
  setQty: (sku: string, q: number) => void; onClose: () => void; onDone: (id: string) => void }) {
  const [v, setV] = useState({ name, email, mobile: '', fulfillment: 'Pickup', address: '' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: string, x: string) => setV(o => ({ ...o, [k]: x }));
  async function place() {
    if (v.fulfillment === 'Delivery' && !v.address.trim()) return setMsg('Enter the delivery address.');
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('place_order', { p_name: v.name, p_email: v.email, p_mobile: v.mobile, p_fulfillment: v.fulfillment, p_address: v.address,
      p_items: lines.map(l => ({ sku: l.sku, qty: l.qty })) });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'order', id: data });
    onDone(data as string);
  }
  return <Dialog title="Check out" onClose={onClose} footer={<><b className="grow">Total {peso(total)}</b><button className="btn ghost" onClick={onClose}>Back</button><button className="btn" disabled={busy || !lines.length} onClick={place}>{busy ? 'Placing…' : 'Place order'}</button></>}>
    <div className="list">{lines.map(l => <div className="item" key={l.sku}><div className="grow"><div className="title">{l.product}</div><div className="sub">{[l.color, l.size].filter(Boolean).join(' · ')} · {peso(l.price_php)}</div></div>
      <div className="btns"><button className="btn ghost sm icon" aria-label="Less" onClick={() => setQty(l.sku, l.qty - 1)}>−</button><b style={{ alignSelf: 'center', minWidth: 18, textAlign: 'center' }}>{l.qty}</b><button className="btn ghost sm icon" aria-label="More" onClick={() => setQty(l.sku, l.qty + 1)}>+</button></div></div>)}</div>
    <div className="form">
      <div className="field"><label htmlFor="c-n">Name</label><input id="c-n" value={v.name} onChange={e => set('name', e.target.value)} autoComplete="name" /></div>
      <div className="field"><label htmlFor="c-e">Email</label><input id="c-e" type="email" value={v.email} onChange={e => set('email', e.target.value)} autoComplete="email" /></div>
      <div className="field"><label htmlFor="c-m">Mobile</label><input id="c-m" type="tel" value={v.mobile} onChange={e => set('mobile', e.target.value)} autoComplete="tel" /></div>
      <div className="field"><label htmlFor="c-f">Pickup or delivery</label><select id="c-f" value={v.fulfillment} onChange={e => set('fulfillment', e.target.value)}><option>Pickup</option><option>Delivery</option></select></div>
      {v.fulfillment === 'Delivery' && <div className="field full"><label htmlFor="c-a">Delivery address</label><textarea id="c-a" rows={2} value={v.address} onChange={e => set('address', e.target.value)} autoComplete="street-address" /></div>}
    </div>
    <div className="small">Your items are held for 3 days while you pay. Pickup is at the studio.</div>
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

// After ordering: payment instructions and screenshot upload. The order link works without signing in.
export function OrderPage({ framed = true }: { framed?: boolean }) {
  const { id = '' } = useParams();
  const { data, error, refresh } = useLoad('order:' + id, async () => {
    const [o, pay] = await Promise.all([supabase.rpc('order_status', { p_order: id }), supabase.rpc('payment_info')]);
    if (o.error) throw o.error;
    return { o: (o.data ?? [])[0] as { status: string; total_php: number; items: { qty: number; name: string; price: number }[]; expires_at: string } | undefined, pay: (pay.data ?? '') as string };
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
      {data.pay ? <div className="small" style={{ whiteSpace: 'pre-line' }}>{data.pay}</div> : <div className="small">Pay through GCash or bank transfer, then upload your screenshot below.</div>}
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
