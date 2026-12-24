import AccountOffer from './AccountOffer';
import MyOrders, { rememberOrder } from './MyOrders';
import { useAuth } from '../lib/auth';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday, peso } from '../lib/format';
import { notify } from '../lib/notify';
import Loading from '../components/Loading';
import Dialog from '../components/Dialog';
import { PublicFrame } from './Register';
import PayInfo from '../components/PayInfo';
import { DispatchNote, ShopAnnouncement } from './ShopNotice';

type Item = { sku: string; product: string; variant: string | null; color: string | null; size: string | null; price_php: number; photo_path: string | null; photo_paths?: string[] | null; product_type?: string | null; description?: string | null; preorder: boolean | null; personalize_php: number | null; soldout?: boolean; left?: number | null; compare_php?: number | null; free_shipping?: boolean; featured?: boolean; featured_until?: string | null };
type Line = Item & { qty: number; personal: string };
const photo = (p: string | null) => p?.startsWith('/') ? p : p ? supabase.storage.from('merch').getPublicUrl(p).data.publicUrl : '';

// Product list with a cart. Used by the public shop page and the Member portal.
export function ShopCatalog({ name = '', email = '', base = '/shop' }: { name?: string; email?: string; base?: string }) {
  const nav = useNavigate();
  const { data, error } = useLoad('shop', async () => {
    const r = await supabase.from('merch_inventory').select('sku,product,variant,color,size,product_type,description,price_php,photo_path,photo_paths,preorder,personalize_php,compare_php,free_shipping,featured,featured_until').eq('active', true).order('product');
    if (r.error) throw r.error;
    const left = new Map((((await supabase.rpc('shop_stock')).data ?? []) as { sku: string; left_qty: number }[]).map(x => [x.sku, x.left_qty]));
    return (r.data as Item[]).map(x => ({ ...x, left: left.get(x.sku) ?? null, soldout: left.get(x.sku) === 0 }));
  });
  // Cart key is the SKU, plus the printed name when the item is personalised.
  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkout, setCheckout] = useState(false);
  const [open, setOpen] = useState<Product | null>(null);
  const [cat, setCat] = useState('All');
  if (!data) return <Loading error={error} />;
  // One product per design (e.g. DRIFIT · SWIRL); colours and sizes are picked inside.
  const keyOf = (d: Item) => d.product + '|' + (d.variant ?? '');
  const products: Product[] = [...new Set(data.map(keyOf))].map(k => {
    const variants = data.filter(d => keyOf(d) === k).sort((a, b) => rank(a.size) - rank(b.size));
    return { key: k, name: variants[0].variant ? `${variants[0].variant}` : variants[0].product, line: variants[0].variant ? variants[0].product : '', variants, cat: category(variants[0].product, variants[0].product_type) };
  }).sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.line.localeCompare(b.line) || a.name.localeCompare(b.name));
  const cats = ['All', ...CATS.filter(c => products.some(p => p.cat === c))];
  const shown = products.filter(p => cat === 'All' || p.cat === cat);
  const featured = products.filter(p => p.variants.some(x => x.featured && (!x.featured_until || x.featured_until >= manilaToday())));
  const lines: Line[] = Object.entries(cart).filter(([, q]) => q > 0).map(([key, qty]) => { const [sku, personal = ''] = key.split('|'); return { ...data.find(d => d.sku === sku)!, qty, personal }; }).filter(l => l.sku);
  const unit = (l: Line) => Number(l.price_php) + (l.personal ? Number(l.personalize_php ?? 0) : 0);
  const total = lines.reduce((n, l) => n + l.qty * unit(l), 0);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  return <div className="store">
    <section className="shero-hero">
      <img src="/merch/hero.jpg" alt="SHERO Merch" />
    </section>
    <ShopAnnouncement />
    <DispatchNote strip />
    <MyOrders email={email} base={base} />
    {featured.map(p => <Featured key={p.key} p={p} onOpen={() => setOpen(p)} />)}
    <p className="store-intro">Official SHERO Taekwondo apparel. Made for the mat, the stands and everywhere in between.</p>
    {cats.length > 2 && <nav className="store-cats" aria-label="Collections">{cats.map(c => <button key={c} className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</nav>}
    {products.length === 0 && <div className="empty">The shop is empty right now. Check back soon!</div>}
    <div className="store-grid">{shown.map(p => <Tile key={p.key} p={p} onOpen={() => setOpen(p)} />)}</div>
    <footer className="store-foot">
      <div><b>Pre-order</b><span>Most items are made to order after payment.</span></div>
      <div><b>J&amp;T delivery</b><span>We ship every order nationwide via J&amp;T, 5–15 days after payment.</span></div>
      <div><b>Questions?</b><span><a href="mailto:info@shero.com.ph">info@shero.com.ph</a></span></div>
    </footer>
    {count > 0 && <button className="bagbtn" onClick={() => setCheckout(true)}>
      <span className="bagicon" aria-hidden="true">🛍</span><span>Bag · {count} item{count === 1 ? '' : 's'}</span><b>{peso(total)}</b><span className="bagcta">Check out →</span></button>}
    {open && <ProductView p={open} onClose={() => setOpen(null)} add={key => setCart(c => ({ ...c, [key]: (c[key] ?? 0) + 1 }))} />}
    {checkout && <Checkout lines={lines} unit={unit} total={total} name={name} email={email} setQty={(key, q) => setCart(c => ({ ...c, [key]: q }))}
      onClose={() => setCheckout(false)} onDone={id => { rememberOrder(id); nav(`${base}/order/${id}`); }} />}
  </div>;
}

type Product = { key: string; name: string; line: string; variants: Item[]; cat: string };
const CATS = ['Shirts', 'Jackets & Hoodies', 'Uniforms', 'Gear', 'Accessories'];
const category = (p: string, t?: string | null) => t === 'Uniform' || /dobok|uniform/i.test(p) ? 'Uniforms' : t === 'Gear' ? 'Gear' : /jacket|hoodie|sweat/i.test(p) ? 'Jackets & Hoodies' : /tee|shirt|drifit|jersey/i.test(p) ? 'Shirts' : 'Accessories';
const SIZES = ['Kids XS', 'Kids S', 'Kids M', 'Kids L', 'Kids XL', 'Adult XS', 'Adult S', 'Adult M', 'Adult L', 'Adult XL', 'Adult 2XL', 'Free size'];
const rank = (s?: string | null) => { const i = SIZES.indexOf(String(s ?? '')); return i >= 0 ? i : /^\d+$/.test(String(s)) ? 20 + Number(s) / 1000 : 99; };
const pics = (x: Item) => (x.photo_paths?.length ? x.photo_paths : x.photo_path ? [x.photo_path] : []);
const isChart = (p: string) => /size-chart/i.test(p);
// Swatch colours for colour names ("Black White" shows both).
const SW: Record<string, string> = { black: '#141214', white: '#ffffff', oat: '#d4c3b5', purple: '#3f2141', grey: '#8d8a90', gray: '#8d8a90', pink: '#d77f8b', red: '#c0392b', blue: '#2c4f8a', navy: '#1d2a44', gold: '#c9a24b' };
const swatch = (c: string) => { const cs = c.toLowerCase().split(/\s+/).map(w => SW[w]).filter(Boolean); return cs.length ? (cs.length === 1 ? cs[0] : `linear-gradient(135deg, ${cs.map((x, i) => `${x} ${Math.round(i / cs.length * 100)}% ${Math.round((i + 1) / cs.length * 100)}%`).join(', ')})`) : '#ccc'; };

const wasOf = (p: Product) => { const w = Math.max(0, ...p.variants.map(x => Number(x.compare_php ?? 0))); return w > Math.min(...p.variants.map(x => Number(x.price_php))) ? w : null; };

// "Limited time only" with a live countdown to the end of the last day (Manila time).
function Countdown({ until }: { until: string }) {
  const end = Date.parse(until + 'T23:59:59+08:00');
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, end - now), d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, sec = Math.floor(ms / 1e3) % 60;
  const day = new Date(until + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  return <div className="countdown">
    <span className="featured-kicker">Limited time only · until {day}</span>
    <div className="cd-boxes" role="timer" aria-label={`${d} days ${h} hours ${m} minutes left`}>{([[d, 'days'], [h, 'hrs'], [m, 'min'], [sec, 'sec']] as [number, string][]).map(([n, l]) =>
      <span key={l} className="cd-box"><b>{String(n).padStart(2, '0')}</b><small>{l}</small></span>)}</div>
  </div>;
}

// The featured product, as a big banner under the shop header.
function Featured({ p, onOpen }: { p: Product; onOpen: () => void }) {
  const byColour = [...new Set(p.variants.map(x => x.color ?? ''))].map(c => pics(p.variants.find(x => (x.color ?? '') === c)!).filter(x => !isChart(x)).at(-1)).filter(Boolean) as string[];
  const ph = byColour.length > 1 ? [...new Set(byColour)] : [...new Set(p.variants.flatMap(pics))].filter(x => !isChart(x));
  const price = Math.min(...p.variants.map(x => Number(x.price_php))), was = wasOf(p);
  const colours = [...new Set(p.variants.map(x => x.color ?? ''))].filter(Boolean);
  const until = p.variants.map(x => x.featured_until).filter(Boolean).sort().at(-1) ?? null;
  return <section className="featured" aria-label={`Featured: ${p.name}`}>
    <button className="featured-img" onClick={onOpen} aria-label={`Open ${p.name}`}>{ph.slice(0, 2).map(x => <img key={x} src={photo(x)} alt="" />)}</button>
    <div className="featured-info">
      {until ? <Countdown until={until} /> : <span className="featured-kicker">Featured{p.variants.every(x => !x.preorder) ? ' · In stock now' : ''}</span>}
      <h2 className="featured-name">{p.name}</h2>
      {p.line && <span className="tile-line">{p.line}{colours.length ? ' · ' + colours.join(', ') : ''}</span>}
      <div className="featured-price">{was && <s>{peso(was)}</s>}<b>{peso(price)}</b>{p.variants.some(x => x.free_shipping) && <span className="pill ok">+ FREE shipping</span>}</div>
      <button className="btn big" onClick={onOpen}>Shop now</button>
    </div>
  </section>;
}

function Tile({ p, onOpen }: { p: Product; onOpen: () => void }) {
  const colours = [...new Set(p.variants.map(x => x.color ?? ''))].filter(Boolean);
  const ph = [...new Set(p.variants.flatMap(pics))].filter(x => !isChart(x));
  const prices = [...new Set(p.variants.map(x => Number(x.price_php)))];
  return <button className="tile" onClick={onOpen} aria-label={`${p.line} ${p.name}`}>
    <span className="tile-img">{ph[0] ? <><img src={photo(ph[0])} alt="" loading="lazy" />{ph[1] && <img className="alt" src={photo(ph[1])} alt="" loading="lazy" />}</> : <span className="ph" />}
      <span className="tile-tags">{wasOf(p) && <i className="sale">{Math.round((1 - Math.min(...prices) / wasOf(p)!) * 100)}% OFF</i>}{p.variants.some(x => x.free_shipping) && <i className="ship">Free shipping</i>}{p.variants.some(x => x.personalize_php != null) && <i className="gold">Name print</i>}</span></span>
    {p.line && <span className="tile-line">{p.line}</span>}
    <span className="tile-name">{p.name}</span>
    {(wasOf(p) || p.variants.some(x => x.free_shipping)) && <span className="tile-deal">{wasOf(p) ? `Save ${peso(wasOf(p)! - Math.min(...prices))}` : ''}{wasOf(p) && p.variants.some(x => x.free_shipping) ? ' + ' : ''}{p.variants.some(x => x.free_shipping) ? 'FREE shipping' : ''}</span>}
    <span className="tile-row"><b className={wasOf(p) ? 'onsale' : ''}>{wasOf(p) ? <s className="was">{peso(wasOf(p)!)}</s> : null}{prices.length > 1 ? `From ${peso(Math.min(...prices))}` : peso(prices[0])}</b>
      {colours.length > 1 && <span className="dots-sw">{colours.slice(0, 5).map(c => <i key={c} style={{ background: swatch(c) }} title={c} />)}</span>}</span>
  </button>;
}

// Swipeable photos with thumbnails (and arrows on computers).
function Gallery({ photos, alt }: { photos: string[]; alt: string }) {
  const ref = useRef<HTMLDivElement>(null); const [i, setI] = useState(0);
  const go = (n: number) => { const el = ref.current; if (!el) return; const j = (n + photos.length) % photos.length; el.scrollTo({ left: j * el.clientWidth, behavior: 'smooth' }); };
  if (!photos.length) return <div className="gallery"><div className="track"><span className="ph" /></div></div>;
  return <div className="gallery">
    <div className="gmain">
      <div className="track" ref={ref} onScroll={e => setI(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
        {photos.map((p, k) => <img key={p + k} src={photo(p)} alt={k ? '' : alt} className={isChart(p) ? 'chart' : ''} />)}</div>
      {photos.length > 1 && <><button type="button" className="cnav prev" aria-label="Previous photo" onClick={() => go(i - 1)}>‹</button>
        <button type="button" className="cnav next" aria-label="Next photo" onClick={() => go(i + 1)}>›</button></>}
    </div>
    {photos.length > 1 && <div className="thumbs">{photos.map((p, k) => <button type="button" key={p + k} className={k === i ? 'on' : ''} onClick={() => go(k)} aria-label={isChart(p) ? 'Size chart' : `Photo ${k + 1}`}>
      <img src={photo(p)} alt="" loading="lazy" />{isChart(p) && <span>Size chart</span>}</button>)}</div>}
  </div>;
}

function ProductView({ p, onClose, add }: { p: Product; onClose: () => void; add: (key: string) => void }) {
  const colours = [...new Set(p.variants.map(x => x.color ?? ''))];
  const [colour, setColour] = useState(colours[0]);
  const sizes = p.variants.filter(x => (x.color ?? '') === colour);
  const [sku, setSku] = useState(sizes.length === 1 && !sizes[0].soldout ? sizes[0].sku : '');
  const [nm, setNm] = useState(''); const [added, setAdded] = useState(false);
  const v = sizes.find(x => x.sku === sku) ?? sizes[0];
  const photos = [...new Set(sizes.flatMap(pics))];
  const pickColour = (c: string) => { setColour(c); const s = p.variants.filter(x => (x.color ?? '') === c); const same = s.find(x => x.size === p.variants.find(y => y.sku === sku)?.size); setSku(same && !same.soldout ? same.sku : s.length === 1 && !s[0].soldout ? s[0].sku : ''); };
  const kids = sizes.filter(x => /^kids/i.test(x.size ?? '')), adults = sizes.filter(x => !/^kids/i.test(x.size ?? ''));
  const sizeRow = (label: string, list: Item[]) => list.length > 0 && <div className="sizerow">{kids.length > 0 && <span className="optl">{label}</span>}
    <div className="optchips">{list.map(x => <button type="button" key={x.sku} className={'ochip' + (x.sku === sku ? ' on' : '')} disabled={x.soldout} title={x.soldout ? 'Sold out' : undefined} style={x.soldout ? { opacity: .4, textDecoration: 'line-through' } : undefined} onClick={() => setSku(x.sku)}>{(x.size ?? 'One size').replace(/^(Kids|Adult) /, '')}{x.left != null && <small className={'ochip-left' + (x.left > 0 && x.left <= 3 ? ' low' : '')}>{x.left === 0 ? 'Sold out' : `${x.left} left`}</small>}</button>)}</div></div>;
  return <div className="scrim pview-scrim" onClick={onClose}>
    <div className="pview" role="dialog" aria-modal="true" aria-label={`${p.line} ${p.name}`} onClick={e => e.stopPropagation()}>
      <button className="pview-x" aria-label="Close" onClick={onClose}>×</button>
      <Gallery photos={photos} alt={`${p.line} ${p.name}`} />
      <div className="pview-info">
        {p.line && <div className="tile-line">{p.line}</div>}
        <h2 className="pview-name">{p.name}</h2>
        <div className="pview-price">{Number(v.compare_php) > Number(v.price_php) && <s className="was">{peso(v.compare_php!)}</s>}{peso(v.price_php)}{v.free_shipping && <span className="pill ok">Free shipping</span>}{v.preorder && <span className="pill warn">Pre-order</span>}</div>
        {colours.filter(Boolean).length > 0 && <div className="opt"><span className="optl">Colour · <b>{colour}</b></span>
          <div className="swatches">{colours.map(c => <button type="button" key={c} className={'swatch' + (c === colour ? ' on' : '')} style={{ background: swatch(c) }} title={c} aria-label={c} onClick={() => pickColour(c)} />)}</div></div>}
        {v.description && <p className="pview-desc">{v.description}</p>}
        {sizes.length > 1 && <div className="opt"><span className="optl">Size{sizes.every(x => /^\d+$/.test(x.size ?? '')) ? ' · height in cm' : photos.some(isChart) ? ' · see the size chart in the photos' : ''}</span>{sizeRow('Kids', kids)}{sizeRow('Adult', adults)}</div>}
        {v.personalize_php != null && <div className="opt"><span className="optl">Name on the back · +{peso(v.personalize_php)} (optional)</span>
          <input className="nameprint" aria-label="Name to print" placeholder="e.g. COACH PAULINE" maxLength={20} value={nm} onChange={e => setNm(e.target.value.replace('|', '').toUpperCase())} /></div>}
        <button className="btn big" disabled={!sku} onClick={() => { add(nm.trim() && v.personalize_php != null ? `${sku}|${nm.trim().toUpperCase()}` : sku); setNm(''); setAdded(true); setTimeout(() => { setAdded(false); onClose(); }, 700); }}>
          {!sku ? (sizes.every(x => x.soldout) ? 'Sold out' : 'Choose a size') : added ? '✓ Added to bag' : `Add to bag · ${peso(Number(v.price_php) + (nm.trim() && v.personalize_php ? Number(v.personalize_php) : 0))}`}</button>
        <p className="small">{v.preorder ? 'Pre-order: made after payment, so it takes a little longer to arrive. ' : ''}You get the payment details right after you place your order.</p>
      </div>
    </div>
  </div>;
}

function Checkout({ lines, unit, total, name, email, setQty, onClose, onDone }: { lines: Line[]; unit: (l: Line) => number; total: number; name: string; email: string;
  setQty: (sku: string, q: number) => void; onClose: () => void; onDone: (id: string) => void }) {
  const [v, setV] = useState({ name, email, mobile: '', fulfillment: '', address: '' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: string, x: string) => setV(o => ({ ...o, [k]: x }));
  const fees = useLoad('delivery-fees', async () => {
    const { data } = await supabase.from('app_settings').select('value').eq('key', 'delivery_fees').maybeSingle();
    try { return JSON.parse(data?.value ?? '{}') as Record<string, number>; } catch { return {}; }
  }).data ?? {};
  // Every item ships free: delivery costs nothing, and "Delivery" is offered even when no delivery areas are set up.
  // Free J&T shipping on everything until app_settings 'free_shipping_until' (Perj: until Dec 31, 2026).
  const promo = useLoad('free-shipping-until', async () => (await supabase.from('app_settings').select('value').eq('key', 'free_shipping_until').maybeSingle()).data?.value as string | undefined).data;
  const promoOn = !!promo && /^\d{4}-\d{2}-\d{2}$/.test(promo) && promo >= manilaToday();
  const allFree = lines.length > 0 && (promoOn || lines.every(l => l.free_shipping));
  // Pickup is off for now (Dec 2026): every order ships via J&T.
  const opts: [string, string][] = Object.keys(fees).length ? Object.entries(fees).map(([k, p]) => [k, `${k.replace(/^Delivery · /, 'J&T · ')} · ${allFree ? 'FREE shipping' : peso(p)}`])
    : allFree ? [['Delivery', 'J&T delivery · FREE shipping']] : [];
  const ful = opts.some(o => o[0] === v.fulfillment) ? v.fulfillment : opts[0]?.[0] ?? '';
  const fee = allFree ? 0 : Number(fees[ful] ?? 0);
  const delivery = true;
  async function place() {
    if (!v.name.trim()) return setMsg('Enter your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email.trim())) return setMsg('Enter a valid email.');
    if (v.mobile.replace(/\D/g, '').length < 10) return setMsg('Enter your mobile number (e.g. 0917 123 4567).');
    if (!ful) return setMsg('Delivery is not set up yet. Please message us at info@shero.com.ph.');
    if (delivery && v.address.trim().length < 10) return setMsg('Enter the full delivery address (house no., street, barangay, city).');
    setBusy(true); setMsg('');
    const { data, error } = await supabase.rpc('place_order', { p_name: v.name, p_email: v.email, p_mobile: v.mobile, p_fulfillment: ful, p_address: v.address,
      p_items: lines.map(l => ({ sku: l.sku, qty: l.qty, ...(l.personal ? { personal_name: l.personal } : {}) })) });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'order', id: data });
    onDone(data as string);
  }
  return <Dialog title="Check out" onClose={onClose} footer={<><b className="grow">Total {peso(total + fee)}</b><button className="btn ghost" onClick={onClose}>Back</button><button className="btn" disabled={busy || !lines.length} onClick={place}>{busy ? 'Placing…' : 'Place order'}</button></>}>
    <div className="list">{lines.map(l => { const key = l.personal ? `${l.sku}|${l.personal}` : l.sku; return <div className="item" key={key}><div className="grow"><div className="title">{[l.product, l.variant].filter(Boolean).join(' · ')}{l.preorder ? ' (pre-order)' : ''}</div><div className="sub">{[l.color, l.size, l.personal && `Name: ${l.personal}`].filter(Boolean).join(' · ')} · {peso(unit(l))}</div></div>
      <div className="btns"><button className="btn ghost sm icon" aria-label="Less" onClick={() => setQty(key, l.qty - 1)}>−</button><b style={{ alignSelf: 'center', minWidth: 18, textAlign: 'center' }}>{l.qty}</b><button className="btn ghost sm icon" aria-label="More" onClick={() => setQty(key, l.qty + 1)}>+</button></div></div>; })}</div>
    <div className="form">
      <div className="field"><label htmlFor="c-n">Name *</label><input id="c-n" required value={v.name} onChange={e => set('name', e.target.value)} autoComplete="name" /></div>
      <div className="field"><label htmlFor="c-e">Email *</label><input id="c-e" type="email" required value={v.email} onChange={e => set('email', e.target.value)} autoComplete="email" /></div>
      <div className="field"><label htmlFor="c-m">Mobile *</label><input id="c-m" type="tel" required placeholder="0917 123 4567" value={v.mobile} onChange={e => set('mobile', e.target.value)} autoComplete="tel" /></div>
      <div className="field"><label htmlFor="c-f">Delivery via J&amp;T</label><select id="c-f" value={ful} onChange={e => set('fulfillment', e.target.value)}>
        {opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {delivery && <div className="field full"><label htmlFor="c-a">Delivery address *</label><textarea id="c-a" rows={2} required placeholder="House no., street, barangay, city, province"  value={v.address} onChange={e => set('address', e.target.value)} autoComplete="street-address" /><span className="small">Expect delivery in <b>5–15 days</b> after your payment is confirmed.</span></div>}
    </div>
    {fee > 0 && <div className="row small"><span className="grow">Delivery fee</span><b>{peso(fee)}</b></div>}
    <div className="small">Your items are held for <b>15 minutes</b> while you pay and send your screenshot.{delivery ? ' Delivery takes 5–15 days after payment; we email you when it ships.' : ' We email you when it is ready to pick up at the studio.'}{lines.some(l => l.preorder) ? ' Pre-order items are made after payment, so they take longer to arrive.' : ''}</div>
    <DispatchNote />
    {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
  </Dialog>;
}

// After ordering: payment instructions and screenshot upload. The order link works without signing in.
export function OrderPage({ framed = true }: { framed?: boolean }) {
  const { session } = useAuth();
  const { id = '' } = useParams();
  const { data, error, refresh } = useLoad('order:' + id, async () => {
    const o = await supabase.rpc('order_info', { p_order: id });
    if (o.error) throw o.error;
    const d = (o.data ?? undefined) as { status: string; total_php: number; items: { qty: number; name: string; price: number; sku?: string; photo?: string | null; free_shipping?: boolean }[]; expires_at: string; fulfillment?: string; tracking_no?: string | null; now?: string } | undefined;
    // skew = server clock − this device's clock, so the countdown is right even if the phone's time is off.
    return { o: d, skew: d?.now ? Date.parse(d.now) - Date.now() : 0 };
  });
  useEffect(() => { if (data?.o) rememberOrder(id); }, [data?.o, id]);
  const [tick, setTick] = useState(Date.now());
  const waiting = data?.o?.status === 'Awaiting payment';
  useEffect(() => { if (!waiting) return; const t = setInterval(() => setTick(Date.now()), 1000); return () => clearInterval(t); }, [waiting]);
  const left = data?.o?.expires_at ? Date.parse(data.o.expires_at) - (tick + (data.skew ?? 0)) : Infinity;
  const timeUp = waiting && left <= 0;
  // When the time runs out, reload the order so the page shows it is no longer reserved.
  useEffect(() => { if (timeUp) refresh(); }, [timeUp, refresh]);
  const expired = data?.o?.status === 'Expired' || timeUp;
  const status = expired ? 'Expired' : data?.o?.status ?? '';
  const [file, setFile] = useState<File | null>(null);
  const [ref, setRef] = useState(''); const [date, setDate] = useState(manilaToday());
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  async function send() {
    if (!file) return setMsg('Attach your payment screenshot.');
    if (ref.trim().length < 4) return setMsg('Enter the reference number from your GCash or bank receipt.');
    setBusy(true); setMsg('');
    const path = `shop/${id}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
    const up = await supabase.storage.from('proofs').upload(path, file);
    if (up.error) { setBusy(false); return setMsg(up.error.message); }
    const { error } = await supabase.rpc('submit_order_payment', { p_order: id, p_proof: path, p_reference: ref, p_date: date });
    setBusy(false);
    if (error) return setMsg(error.message);
    notify({ kind: 'order-paid', id }); // admins are told about an order once it's paid
    refresh();
  }
  const body = !data ? <Loading error={error} /> : !data.o ? <div className="empty">We couldn't find this order. Check the link in your email.</div> : <>
    <div className="card">
      <div className="row"><b className="grow">Your order</b><span className={'pill ' + (['Awaiting payment', 'Payment processing'].includes(status) ? 'warn' : ['Cancelled', 'Expired'].includes(status) ? 'bad' : 'ok')}>{expired ? 'Not reserved' : status}</span></div>
      {data.o.items.map((i, n) => <div className="orderline" key={n}>
        {i.sku !== 'DELIVERY' && (i.photo ? <img src={photo(i.photo)} alt="" /> : <span className="ph" />)}
        <span className="grow"><b>{i.name}</b><span className="small">Qty {i.qty} · {peso(i.price)} each</span></span><b>{peso(i.qty * i.price)}</b></div>)}
      {String(data.o.fulfillment ?? '').startsWith('Delivery') && !data.o.items.some(i => i.sku === 'DELIVERY') && <div className="row"><span className="grow">Shipping</span><b className="freeship">FREE</b></div>}
      {String(data.o.fulfillment ?? '').startsWith('Delivery') && <div className="small">Expect delivery in 5–15 days after your payment is confirmed.</div>}
      {!expired && ['Awaiting payment', 'Payment processing', 'For verification', 'Paid'].includes(status) && <DispatchNote />}
      {data.o.fulfillment === 'Pickup' && <div className="row small"><span className="grow">Pickup at SHERO Taekwondo</span><span>Free</span></div>}
      <div className="row"><b className="grow">Total</b><b>{peso(data.o.total_php)}</b></div>
    </div>
    {expired && <div className="notice change" role="alert"><b>Time's up. Your items are no longer reserved.</b><p>The 15 minutes to pay have passed, so these items went back to the shop. <Link to={framed ? '/shop' : '/member/shop'}>Order again</Link> to reserve them. Already paid? Send your screenshot below and we'll confirm it if the items are still available.</p></div>}
    {data.o.tracking_no && ['Shipped', 'Completed'].includes(data.o.status) && <div className="notice"><b>{data.o.status === 'Shipped' ? 'Your order is on the way!' : 'Delivered'}</b>
      <p>J&T tracking number: <b className="mono">{data.o.tracking_no}</b> <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(data.o!.tracking_no!)}>Copy</button></p>
      <p><a className="btn sm" href={JT_TRACK} target="_blank" rel="noopener noreferrer">Track on J&T</a> <span className="small muted">Paste the number in Track &amp; Trace.</span></p></div>}
    {data.o.status === 'Payment processing' && <div className="notice change" role="alert"><b>Your payment still says "Processing"</b><p>Your items are reserved for you. Once your GCash or bank app shows the transfer as <b>Successful</b>, send that screenshot below. No need to pay again.</p></div>}
    {data.o.status === 'Awaiting payment' || data.o.status === 'Expired' || data.o.status === 'Payment processing' ? <div className="card">
      {expired ? <b>Already paid? Send your screenshot</b> : data.o.status === 'Payment processing' ? <b>Send your "Successful" screenshot</b> : <>
      {left > 3600e3 ? <div className="small">Please pay by {new Date(data.o.expires_at).toLocaleDateString('en-PH', { month: 'long', day: 'numeric' })}.</div> : <div className="paytimer" role="timer" aria-live="off">
        <span className="small">Pay and send your screenshot within</span>
        <b className={left < 3 * 60e3 ? 'late' : ''}>{Math.floor(Math.max(0, left) / 60e3)}:{String(Math.floor(Math.max(0, left) / 1e3) % 60).padStart(2, '0')}</b>
        <span className="small">Your items are reserved until the timer runs out.</span>
      </div>}
      <b>Pay and send your screenshot</b>
      <PayInfo /></>}
      <div className="form">
        <div className="field full"><label htmlFor="o-f">Payment screenshot * <span className="small muted">(must show "Successful")</span></label><input id="o-f" type="file" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} /></div>
        <div className="field"><label htmlFor="o-r">Reference number *</label><input id="o-r" required placeholder="e.g. 1234 567 890123" value={ref} onChange={e => setRef(e.target.value)} /></div>
        <div className="field"><label htmlFor="o-d">Date paid</label><input id="o-d" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      </div>
      <button className="btn" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send payment'}</button>
      {msg && <div className="notice change" role="alert"><p>{msg}</p></div>}
    </div> : data.o.status === 'For verification' ? <div className="notice"><b>Thank you!</b><p>We're checking your payment. We'll let you know when your order is ready.</p></div> : null}
    <div className="small">Keep this page's link to check your order later.</div>
  </>;
  return framed ? <PublicFrame title="Order"><Link to="/shop" className="small">← Back to the shop</Link>{body}{!session && <AccountOffer />}</PublicFrame> : body;
}

const JT_TRACK = 'https://www.jtexpress.ph/track-and-trace';
export default function PublicShop() {
  const { session, roles, loading } = useAuth();
  // Signed-in families shop inside the app, where their details are filled in and My orders shows.
  if (!loading && session && roles.includes('member')) return <Navigate to="/member/shop" replace />;
  return <PublicFrame title="SHERO Shop">{!loading && !session && <AccountOffer popup />}<ShopCatalog /></PublicFrame>;
}
