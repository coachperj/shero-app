import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { peso } from '../../../lib/format';
import Records, { Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab, useView, Views, type Alias } from '../../../components/SubTabs';
import Loading from '../../../components/Loading';
import { F } from '../fields';

const TABS = ['Inventory', 'Sales'];
const IV = ['All items', 'Low stock', 'Stock history'], SV = ['POS', 'Orders', 'Payment proofs'];
const ALIAS: Alias = { POS: ['Sales', 'POS'], Orders: ['Sales', 'Orders'], 'Payment proofs': ['Sales', 'Payment proofs'], 'Low stock': ['Inventory', 'Low stock'], 'Stock history': ['Inventory', 'Stock history'] };
type Item = { sku: string; qty: number; price?: number; name?: string };

// Stock left = received − sold − reserved (unpaid orders hold stock until they expire), same as the old shop.
function useStock() {
  return useLoad('merch-stock', async () => {
    const [inv, ord] = await Promise.all([supabase.from('merch_inventory').select('*').order('product'), supabase.from('merch_orders').select('status,expires_at,items')]);
    const used = new Map<string, { reserved: number; sold: number }>();
    const now = Date.now();
    for (const o of ord.data ?? []) {
      const st = o.status === 'Awaiting payment' && o.expires_at && Date.parse(o.expires_at) <= now ? 'Expired' : o.status;
      const reserved = ['Awaiting payment', 'For verification'].includes(st);
      if (!reserved && !['Paid', 'Ready for pickup', 'Shipped', 'Completed'].includes(st)) continue;
      for (const it of (o.items ?? []) as Item[]) { const u = used.get(it.sku) ?? { reserved: 0, sold: 0 }; u[reserved ? 'reserved' : 'sold'] += Number(it.qty); used.set(it.sku, u); }
    }
    return (inv.data ?? []).map(r => { const u = used.get(r.sku) ?? { reserved: 0, sold: 0 }; return { ...r, ...u, available: Number(r.stock_added) - u.reserved - u.sold }; });
  });
}

export default function Merch() {
  const [t, setT] = useSubTab(TABS, ALIAS);
  const [iv, setIv] = useView(IV, ALIAS); const [sv, setSv] = useView(SV, ALIAS);
  const stock = useStock();
  const avail = (sku: string) => stock.data?.find(s => s.sku === sku);
  const itemsText = (items: Item[]) => (items ?? []).map(i => `${i.qty}× ${avail(i.sku)?.product ?? i.name ?? i.sku}${avail(i.sku)?.size ? ' ' + avail(i.sku)!.size : ''}`).join(', ');
  return <>
    <div><div className="eyebrow">Merchandise</div><h2 className="h">{t === 'Inventory' ? (iv === 'All items' ? 'Inventory' : iv) : sv}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} />
    {t === 'Inventory' && <Views views={IV} cur={iv} set={setIv} />}
    {t === 'Sales' && <Views views={SV} cur={sv} set={setSv} />}
    {t === 'Inventory' && iv === 'All items' && <Records table="merch_inventory" idKey="sku" title="Inventory" fields={F.merch_inventory} addLabel="Stock variant"
      defaults={{ active: true, stock_added: 0, low_stock: 2 }} order={[{ col: 'product' }, { col: 'size' }]} cacheKey="rec:inv"
      search={r => [r.sku, r.product, r.variant, r.color, r.size].join(' ')}
      afterSave={() => stock.refresh()}
      actions={(r, reload) => <button className="btn ghost sm" onClick={async () => {
        const n = Number(prompt(`Add how many to ${r.product} ${r.size ?? ''}? (use a minus number to remove)`, '1'));
        if (!n) return;
        const { error } = await supabase.from('merch_inventory').update({ stock_added: Number(r.stock_added) + n }).eq('sku', r.sku);
        if (error) return alert(error.message);
        await supabase.from('merch_stock_moves').insert({ sku: r.sku, change: n, reason: n > 0 ? 'Stock received' : 'Stock removed', by_email: (await supabase.auth.getUser()).data.user?.email });
        reload(); stock.refresh();
      }}>Stock ±</button>}
      columns={[
        { label: 'Product', render: r => <div className="row">{r.photo_path ? <img className="thumb" alt="" src={supabase.storage.from('merch').getPublicUrl(r.photo_path).data.publicUrl} /> : <div className="thumb" />}<b>{r.product}</b></div> },
        { label: 'Variant', render: r => [r.variant, r.color, r.size].filter(Boolean).join(' · ') },
        { label: 'SKU', render: r => <span className="muted">{r.sku}</span> },
        { label: 'Price', render: r => peso(r.price_php), className: 'num' },
        { label: 'Available', render: r => { const a = avail(r.sku); return a ? <b style={a.available <= r.low_stock ? { color: 'var(--bad)' } : undefined}>{a.available}</b> : ''; }, className: 'num' },
        { label: 'Reserved', render: r => avail(r.sku)?.reserved ?? '', className: 'num' },
        { label: 'Sold', render: r => avail(r.sku)?.sold ?? '', className: 'num' },
        { label: 'Selling', render: r => r.active ? <Status s="Yes" /> : <Status s="No" /> },
      ]} />}
    {t === 'Sales' && sv === 'POS' && (stock.data ? <POS stock={stock.data} onDone={() => stock.refresh()} /> : <Loading />)}
    {t === 'Sales' && sv === 'Orders' && <Records table="merch_orders" title="Orders" fields={F.merch_orders} noAdd order={[{ col: 'created_at', asc: false }]} cacheKey="rec:orders"
      afterSave={() => stock.refresh()} search={r => [r.name, r.email, r.status, r.legacy_id].join(' ')}
      columns={[
        { label: 'Date', render: r => String(r.created_at).slice(0, 10), className: 'nowrap' },
        { label: 'Customer', render: r => <><b>{r.name}</b><div className="muted">{r.email}</div></> },
        { label: 'Items', render: r => itemsText(r.items) },
        { label: 'Total', render: r => peso(r.total_php), className: 'num' },
        { label: 'Fulfilment', render: r => r.fulfillment },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Sales' && sv === 'Payment proofs' && <Records table="merch_orders" title="Shop payments to check" noAdd fields={F.merch_orders} cacheKey="rec:mproofs"
      filter={q => q.eq('status', 'For verification')} order={[{ col: 'created_at' }]} empty="No shop payments waiting for checking."
      actions={(r, reload) => <>
        <button className="btn sm" onClick={async () => { await supabase.from('merch_orders').update({ status: 'Paid' }).eq('id', r.id); reload(); stock.refresh(); }}>Confirm paid</button>
        <button className="btn ghost sm" onClick={async () => { await supabase.from('merch_orders').update({ status: 'Awaiting payment' }).eq('id', r.id); reload(); }}>Reject</button></>}
      columns={[
        { label: 'Customer', render: r => <b>{r.name}</b> },
        { label: 'Items', render: r => itemsText(r.items) },
        { label: 'Total', render: r => peso(r.total_php), className: 'num' },
        { label: 'Reference', render: r => r.payment_reference },
        { label: 'Paid on', render: r => r.payment_date, className: 'nowrap' },
      ]} />}
    {t === 'Inventory' && iv === 'Low stock' && (stock.data ? <div className="card flush tblwrap">{(() => {
      const low = stock.data.filter(s => s.active && s.available <= s.low_stock);
      return low.length === 0 ? <div className="empty">Everything is above its low-stock level.</div> :
        <table className="tbl"><thead><tr><th>Product</th><th>Variant</th><th>Available</th><th>Alert at</th></tr></thead><tbody>
          {low.map(s => <tr key={s.sku}><td><b>{s.product}</b></td><td>{[s.variant, s.color, s.size].filter(Boolean).join(' · ')}</td>
            <td className="num" style={{ color: 'var(--bad)' }}><b>{s.available}</b></td><td className="num">{s.low_stock}</td></tr>)}</tbody></table>;
    })()}</div> : <Loading />)}
    {t === 'Inventory' && iv === 'Stock history' && <Records table="merch_stock_moves" title="Stock received and removed" noAdd fields={[{ key: 'reason', label: 'Reason', full: true }]}
      order={[{ col: 'created_at', asc: false }]} empty="No stock changes recorded yet."
      columns={[
        { label: 'When', render: r => new Date(r.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }), className: 'nowrap' },
        { label: 'Item', render: r => { const s = avail(r.sku); return s ? `${s.product} ${[s.color, s.size].filter(Boolean).join(' ')}` : r.sku; } },
        { label: 'Change', render: r => <b style={{ color: r.change < 0 ? 'var(--bad)' : 'var(--ok)' }}>{r.change > 0 ? '+' : ''}{r.change}</b>, className: 'num' },
        { label: 'Reason', render: r => r.reason },
        { label: 'By', render: r => <span className="muted">{r.by_email}</span> },
      ]} />}
  </>;
}

// In-studio sale: pick items, take payment, and the stock updates right away.
function POS({ stock, onDone }: { stock: Row[]; onDone: () => void }) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [ref, setRef] = useState('');
  const [method, setMethod] = useState('Cash'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const { data: coaches } = useLoad('pos-coaches', async () => (await supabase.from('coach_names').select('name').eq('active', true).order('name')).data ?? []);
  const items = Object.entries(cart).filter(([, q]) => q > 0).map(([sku, qty]) => { const s = stock.find(x => x.sku === sku)!; return { sku, qty, price: Number(s.price_php), name: s.product }; });
  const total = items.reduce((n, i) => n + i.qty * i.price, 0);
  async function sell() {
    if (!items.length) return setMsg('Add at least one item.');
    for (const i of items) { const s = stock.find(x => x.sku === i.sku); if (!s?.preorder && i.qty > (s?.available ?? 0)) return setMsg(`Not enough ${i.name} in stock.`); }
    const later = method === 'Pay later', free = method === 'Free / staff';
    if ((later || free) && !name.trim()) return setMsg('Enter who is taking the items.');
    setBusy(true);
    const today = new Date().toISOString().slice(0, 10);
    const { error } = await supabase.from('merch_orders').insert({ name: name || 'Walk-in', email: email || 'walk-in@shero.local', fulfillment: 'Pickup', items, total_php: free ? 0 : total,
      status: later ? 'Awaiting payment' : 'Completed', expires_at: null,
      ledger_status: free ? 'No charge' : null, notes: free ? `Free / staff. Value ${peso(total)}.${ref ? ' ' + ref : ''}` : later ? `Pay later.${ref ? ' ' + ref : ''}` : null,
      payment_reference: later || free ? null : `${method}${ref ? ' · ' + ref : ''}`, payment_date: later || free ? null : today });
    setBusy(false);
    if (error) return setMsg(error.message);
    setCart({}); setName(''); setEmail(''); setRef('');
    setMsg(later ? `Recorded. ${name} owes ${peso(total)}; it shows in Orders as Awaiting payment.` : free ? `Recorded as free (value ${peso(total)}).` : `Sold for ${peso(total)}.`); onDone();
  }
  return <div className="grid2">
    <div className="card flush"><div className="list">{stock.filter(s => s.active).map(s =>
      <div className="item" key={s.sku}><div className="grow"><div className="title">{s.product}</div><div className="sub">{[s.color, s.size].filter(Boolean).join(' · ')} · {s.preorder ? 'Pre-order' : s.available + ' left'}</div></div>
        <div className="amt">{peso(s.price_php)}</div>
        <div className="btns"><button className="btn ghost sm icon" aria-label="Less" onClick={() => setCart(c => ({ ...c, [s.sku]: Math.max(0, (c[s.sku] ?? 0) - 1) }))}>−</button>
          <b className="num" style={{ minWidth: 18, textAlign: 'center', alignSelf: 'center' }}>{cart[s.sku] ?? 0}</b>
          <button className="btn ghost sm icon" aria-label="More" disabled={!s.preorder && (cart[s.sku] ?? 0) >= s.available} onClick={() => setCart(c => ({ ...c, [s.sku]: (c[s.sku] ?? 0) + 1 }))}>+</button></div>
      </div>)}</div></div>
    <div className="card">
      <b>Sale</b>
      {items.map(i => <div className="row" key={i.sku}><span className="grow">{i.qty}× {i.name}</span><span className="num">{peso(i.qty * i.price)}</span></div>)}
      <div className="row"><b className="grow">Total</b><b className="num">{peso(total)}</b></div>
      <div className="form">
        <div className="field"><label htmlFor="pn">Customer name</label><input id="pn" list="pos-coaches" value={name} onChange={e => setName(e.target.value)} placeholder="Walk-in, or pick a coach" />
          <datalist id="pos-coaches">{(coaches ?? []).map(c => <option key={c.name} value={'Coach ' + c.name} />)}</datalist></div>
        <div className="field"><label htmlFor="pe">Email (for receipt)</label><input id="pe" type="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="pm">Paid by</label><select id="pm" value={method} onChange={e => setMethod(e.target.value)}><option>Cash</option><option>GCash</option><option>Bank transfer</option><option>Card</option><option>Pay later</option><option>Free / staff</option></select></div>
        <div className="field"><label htmlFor="pr">{method === 'Pay later' || method === 'Free / staff' ? 'Note' : 'Reference'}</label><input id="pr" value={ref} onChange={e => setRef(e.target.value)} /></div>
      </div>
      <button className="btn" onClick={sell} disabled={busy}>{method === 'Pay later' ? 'Record, pay later' : method === 'Free / staff' ? 'Record as free' : 'Complete sale'}</button>
      {msg && <div className="small" role="status">{msg}</div>}
    </div>
  </div>;
}
