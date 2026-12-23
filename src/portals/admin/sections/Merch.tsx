import { notify } from '../../../lib/notify';
import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { peso } from '../../../lib/format';
import Records, { Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab, useView, Views, type Alias } from '../../../components/SubTabs';
import Loading from '../../../components/Loading';
import { F } from '../fields';
import Inventory, { groupStock, photo, titleOf, rank, type StockRow } from './Inventory';
import Dialog from '../../../components/Dialog';
import { manilaToday } from '../../../lib/format';
import { postMerch, openShopProof, nextStep, moveOrder, ORDER_VIEWS, PACK_VIEW, inView, jtCsv, jtCopy, markReturned, stillProcessing } from '../../../lib/merch';
import ShopAnnounce from './ShopAnnounce';
import EmailBuyer, { canEmail } from './EmailBuyer';

const normRef = (x?: string | null) => String(x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const TABS = ['Orders', 'Inventory', 'Pre-orders', 'POS', 'Announcements'];
const OV = Object.keys(ORDER_VIEWS);
// Old links (notifications, Finance dashboard) still land in the right place.
const ALIAS: Alias = { Sales: ['Orders'], 'Payment proofs': ['Orders', 'To check'], 'To prepare': ['Orders', 'To pack'], Ready: ['Orders', 'Packed'], Done: ['Orders', 'Completed'], 'Low stock': ['Inventory'], 'Stock history': ['Inventory'] };
type Item = { sku: string; qty: number; price?: number; name?: string };
const ACTIVE = ['Awaiting payment', 'Payment processing', 'For verification', 'Paid', 'Ready for pickup', 'Shipped', 'Returned'];

// Stock left = received − sold − reserved (unpaid orders hold stock until they expire), same as the old shop.
function useStock() {
  return useLoad('merch-stock', async () => {
    const [inv, ord] = await Promise.all([supabase.from('merch_inventory').select('*').order('product'), supabase.from('merch_orders').select('status,expires_at,items')]);
    const used = new Map<string, { reserved: number; sold: number }>();
    const now = Date.now();
    for (const o of ord.data ?? []) {
      const st = ['Awaiting payment', 'Payment processing'].includes(o.status) && o.expires_at && Date.parse(o.expires_at) <= now ? 'Expired' : o.status;
      const reserved = ['Awaiting payment', 'Payment processing', 'For verification'].includes(st);
      if (!reserved && !['Paid', 'Ready for pickup', 'Shipped', 'Completed'].includes(st)) continue;
      for (const it of (o.items ?? []) as Item[]) { const u = used.get(it.sku) ?? { reserved: 0, sold: 0 }; u[reserved ? 'reserved' : 'sold'] += Number(it.qty); used.set(it.sku, u); }
    }
    return (inv.data ?? []).map(r => { const u = used.get(r.sku) ?? { reserved: 0, sold: 0 }; return { ...r, ...u, available: Number(r.stock_added) - u.reserved - u.sold }; });
  });
}

// The customer gets one email for each of these statuses.
const STATUS_MAIL = ['Paid', 'Ready for pickup', 'Shipped', 'Completed', 'Cancelled'];

export default function Merch() {
  const [t, setT] = useSubTab(TABS, ALIAS);
  const [ov, setOv] = useView(OV, ALIAS);
  const stock = useStock();
  const counts = useLoad('merch-ord-counts', async () => {
    const { data } = await supabase.from('merch_orders').select('status,packed_at').in('status', ACTIVE);
    const c: Record<string, number> = {};
    for (const o of data ?? []) for (const v of Object.keys(ORDER_VIEWS)) if (inView(v, o)) c[v] = (c[v] ?? 0) + 1;
    return c;
  });
  const [paying, setPaying] = useState<Row | null>(null);
  const [shipping, setShipping] = useState<Row | null>(null);
  const [mailing, setMailing] = useState<Row | null>(null);
  const [delivering, setDelivering] = useState(false);
  const [bulkShip, setBulkShip] = useState(false);
  // Reference numbers already used on another shop order or a tuition screenshot (possible reused screenshot).
  const refs = useLoad('merch-refs-v2', async () => {
    const [o, p] = await Promise.all([
      supabase.from('merch_orders').select('id,name,payment_reference,status,created_at').not('payment_reference', 'is', null).neq('status', 'Cancelled').limit(2000),
      supabase.from('payment_proofs').select('id,reference,submitted_at').not('reference', 'is', null).neq('status', 'Declined').limit(2000),
    ]);
    // Plain object only: useLoad keeps results as JSON, which drops functions and Maps.
    const m: Record<string, { id: string; what: string }[]> = {};
    for (const x of o.data ?? []) { const k = normRef(x.payment_reference); if (k.length >= 6) (m[k] ??= []).push({ id: x.id, what: `${x.name}'s order (${new Date(x.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })})` }); }
    for (const x of p.data ?? []) { const k = normRef(x.reference); if (k.length >= 6) (m[k] ??= []).push({ id: x.id, what: `a tuition payment (${String(x.submitted_at ?? '').slice(0, 10)})` }); }
    return m;
  });
  const dupOf = (r: Row) => { if (!refs.data || !r.payment_reference) return ''; const other = (refs.data[normRef(r.payment_reference)] ?? []).filter(x => x.id !== r.id); return other.length ? other.map(x => x.what).join(', ') : ''; };
  const [rk, setRk] = useState(0);
  const done = () => { stock.refresh(); counts.refresh(); };
  const avail = (sku: string) => stock.data?.find(s => s.sku === sku);
  const itemsText = (items: Item[]) => (items ?? []).map(i => `${i.qty}× ${avail(i.sku) ? titleOf(avail(i.sku)!) : i.name ?? i.sku}${avail(i.sku)?.size ? ' ' + avail(i.sku)!.size : ''}`).join(', ');
  const tabCounts = { Orders: (counts.data?.['To check'] ?? 0) + (counts.data?.['To pack'] ?? 0) };
  return <>
    <div><div className="eyebrow">Merchandise</div><h2 className="h">{t === 'Orders' ? 'Orders' : t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} counts={tabCounts} />
    {t === 'Orders' && <>
      <Views views={OV} cur={ov} set={setOv} counts={counts.data ?? {}} />
      {ov in PACK_VIEW && <div className="row"><span className="small grow">{ov === 'To pack' ? 'Paid orders to pack. Tap Mark packed when the parcel is ready (no email is sent).' : 'Packed and waiting for the J&T rider. Tap Mark shipped when it leaves, so the customer gets the "on the way" email.'}</span>
        {(['copy', 'csv'] as const).map(how => <button key={how} className="btn ghost sm" onClick={async () => { let q = supabase.from('merch_orders').select('*').eq('status', 'Paid').like('fulfillment', 'Delivery%').order('created_at');
          q = PACK_VIEW[ov] ? q.not('packed_at', 'is', null) : q.is('packed_at', null);
          const { data, error } = await q; if (error) return alert(error.message); if (!data?.length) return alert('No delivery orders here.'); how === 'copy' ? jtCopy(data, itemsText) : jtCsv(data, itemsText); }}>{how === 'copy' ? 'Copy for Google Sheets' : 'Download for J&T'}</button>)}
        {ov === 'Packed' && <button className="btn sm" onClick={() => setBulkShip(true)}>Mark shipped (paste numbers)</button>}</div>}
      {bulkShip && <BulkShip onClose={() => setBulkShip(false)} onDone={() => { setBulkShip(false); done(); setRk(k => k + 1); }} />}
      {ov === 'Shipped' && <div className="row"><span className="small grow">Check every parcel at once: copy the tracking numbers, paste them on J&T Track & Trace, then tick the delivered ones here.</span>
        <button className="btn sm" onClick={() => setDelivering(true)}>Check on J&T</button></div>}
      {delivering && <DeliverDialog onClose={() => setDelivering(false)} onDone={() => { setDelivering(false); done(); setRk(k => k + 1); }} />}
      {ov === 'To pack' && stock.data && <PickList key={counts.data?.['To pack'] ?? 0} stock={stock.data as StockRow[]} />}
      <Records key={ov + rk} table="merch_orders" title="Orders" fields={F.merch_orders} noAdd cacheKey={'rec:orders:' + ov}
        filter={q => ov === 'Packed' ? q.or('status.eq."Ready for pickup",and(status.eq.Paid,packed_at.not.is.null)') : ov === 'To pack' ? q.eq('status', 'Paid').is('packed_at', null) : q.in('status', ORDER_VIEWS[ov])} order={[{ col: 'created_at', asc: !['Completed', 'Shipped', 'Returned'].includes(ov) }]}
        empty={{ 'To check': 'No payment screenshots to check.', 'To pack': 'Nothing to pack.', Packed: 'No packed orders waiting for the rider.', Shipped: 'No parcels on the way.', Returned: 'No returned parcels.', Unpaid: 'No unpaid orders.', Completed: 'No finished orders yet.' }[ov]}
        bulk={ov === 'To check' ? [{ label: 'Confirm paid', primary: true, when: r => r.status === 'For verification' && !dupOf(r), run: async rs => {
            if (!confirm(`Confirm payment for ${rs.length} order${rs.length === 1 ? '' : 's'}? Each customer gets the "paid" email and the sale is added to Finance. Orders with a duplicate reference are skipped.`)) return;
            for (const r of rs) await postMerch(r); done(); } }]
          : ov === 'To pack' ? [{ label: 'Mark packed', primary: true, when: r => r.status === 'Paid' && !r.packed_at, run: async rs => { for (const r of rs) await moveOrder(r, 'Packed'); done(); } }]
          : ov === 'Shipped' ? [{ label: 'Mark delivered', primary: true, when: r => r.status === 'Shipped', run: async rs => { if (!confirm(`Mark ${rs.length} parcel${rs.length === 1 ? '' : 's'} delivered? Each customer gets the "completed" email.`)) return; for (const r of rs) await moveOrder(r, 'Completed'); done(); } }]
          : ov === 'Unpaid' ? [{ label: 'Cancel orders', when: r => r.status === 'Awaiting payment', run: async rs => { if (!confirm(`Cancel ${rs.length} unpaid order${rs.length === 1 ? '' : 's'}? Each customer gets the "cancelled" email and the items go back to stock.`)) return; for (const r of rs) await moveOrder(r, 'Cancelled'); done(); } }]
          : undefined}
        afterSave={r => { done(); if (STATUS_MAIL.includes(r.status)) notify({ kind: 'order-status', id: r.id }); }} search={r => [r.name, r.email, r.status, r.legacy_id].join(' ')}
        actions={(r, reload) => { const n = nextStep(r); const go = async (f: () => Promise<unknown>) => { await f(); reload(); done(); };
          return <>
            {r.status === 'For verification' && <>
              <button className="btn ghost sm" onClick={() => openShopProof(r.proof_path)}>Screenshot</button>
              <button className="btn sm" onClick={() => go(() => postMerch(r))}>Confirm paid</button>
              <button className="btn ghost sm" title="The screenshot says Processing, not Successful" onClick={() => go(() => stillProcessing(r))}>Still processing</button>
              <button className="btn ghost sm" onClick={() => go(async () => { await supabase.from('merch_orders').update({ status: 'Awaiting payment' }).eq('id', r.id); })}>Reject</button></>}
            {r.status === 'Payment processing' && <>
              <span className="pill warn">Waiting for "Successful" screenshot</span>
              <button className="btn ghost sm" onClick={() => openShopProof(r.proof_path)}>Screenshot</button>
              <button className="btn sm" onClick={() => go(() => postMerch(r, 'Paid'))}>Confirm paid</button></>}
            {r.status === 'Expired' && <button className="btn ghost sm" onClick={() => setPaying(r)}>Mark paid</button>}
            {r.status === 'Awaiting payment' && <>
              <button className="btn sm" onClick={() => setPaying(r)}>Mark paid</button>
              {!/\.local$/.test(r.email ?? '') && <button className="btn ghost sm" onClick={() => go(async () => { const x = await notify({ kind: 'order', id: r.id }); if (!x.ok) alert(x.reason); })}>Resend invoice</button>}</>}
            {n && <button className="btn sm" onClick={() => n.status === 'Shipped' ? setShipping(r) : go(() => moveOrder(r, n.status))}>{n.label}</button>}
            {r.status === 'Shipped' && <button className="btn ghost sm" title="J&T returned the parcel to SHERO" onClick={() => go(() => markReturned(r))}>Returned</button>}
            {['Paid', 'Ready for pickup', 'Shipped', 'Completed'].includes(r.status) && Number(r.total_php) > 0 && !['Posted', 'No charge'].includes(r.ledger_status) &&
              <button className="btn ghost sm" onClick={() => go(() => postMerch(r, r.status))}>Add to Finance</button>}
            {canEmail(r) && <button className="btn ghost sm" onClick={() => setMailing(r)}>Email customer</button>}
          </>; }}
        columns={[
          ...(ov === 'To check' ? [{ label: 'Screenshot', render: (r: Row) => <ProofThumb r={r} dup={dupOf(r)} /> }] : []),
          { label: 'Date', render: r => new Date(r.created_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' }), className: 'nowrap' },
          { label: 'Customer', render: r => <div className="ocust"><b>{r.name}</b><div className="muted small">{canEmail(r) ? <button type="button" className="linkbtn" title={`Email ${r.email}`} onClick={() => setMailing(r)}>{r.email}</button> : /\.local$/.test(r.email ?? '') ? 'Walk-in' : r.email}</div>
            <div className="muted small">{r.fulfillment}{r.status === 'Paid' && r.packed_at ? ' · Packed' : ''}</div></div> },
          { label: 'Items', render: r => <ItemLines items={r.items} avail={avail} />, className: 'stackcell' },
          { label: 'Total', render: r => peso(r.total_php), className: 'num' },
          { label: 'Status', render: r => <><Status s={r.status === 'Awaiting payment' && r.expires_at && Date.parse(r.expires_at) < Date.now() ? 'Expired hold' : r.status} />{r.payment_reference && <div className="muted">{r.payment_reference}</div>}{r.tracking_no && <div className="muted small">J&T {r.tracking_no}</div>}</> },
        ]} />
      {shipping && <ShipDialog r={shipping} onClose={() => setShipping(null)} onDone={() => { setShipping(null); done(); }} />}
      {mailing && <EmailBuyer r={mailing} items={itemsText(mailing.items)} onClose={() => setMailing(null)} />}
      {paying && <OrderPaid r={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); done(); }} />}
    </>}
    {t === 'Inventory' && (stock.data ? <Inventory stock={stock.data as StockRow[]} onChange={() => stock.refresh()} /> : <Loading error={stock.error} />)}
    {t === 'Pre-orders' && (stock.data ? <PreOrders stock={stock.data as StockRow[]} /> : <Loading error={stock.error} />)}
    {t === 'Announcements' && <ShopAnnounce />}
    {t === 'POS' && (stock.data ? <POS stock={stock.data} onDone={done} /> : <Loading />)}
  </>;
}

// Packing-friendly item list: photo, quantity, product, then colour and size as chips.
function ItemLines({ items, avail }: { items: Item[]; avail: (sku: string) => StockRow | undefined }) {
  return <div className="ilines">{(items ?? []).map((i, k) => { const s = avail(i.sku);
    return <div className="iline" key={k}>
      {s?.photo_path ? <img className="ithumb" alt="" src={photo(s.photo_path)} /> : <div className="ithumb" />}
      <div className="grow iname"><div className="itext"><b className="iqty">{i.qty}×</b> {s ? [s.product, s.variant].filter(Boolean).join(' · ') : i.name ?? i.sku}</div>
        {s && <div className="ichips">{s.color && <span className="ichip">{s.color}</span>}{s.size && <span className="ichip size">{s.size}</span>}</div>}</div>
    </div>; })}</div>;
}

// Everything to pull from the shelf for the orders in To pack, added up by product, colour and size.
function PickList({ stock }: { stock: StockRow[] }) {
  const { data } = useLoad('merch-picklist', async () => (await supabase.from('merch_orders').select('items').eq('status', 'Paid').is('packed_at', null)).data ?? []);
  if (!data?.length) return null;
  const by = new Map<string, number>();
  for (const o of data) for (const i of (o.items ?? []) as Item[]) by.set(i.sku, (by.get(i.sku) ?? 0) + Number(i.qty || 0));
  const rows = [...by].map(([sku, n]) => ({ sku, n, s: stock.find(x => x.sku === sku) }))
    .sort((a, b) => (a.s ? titleOf(a.s) : a.sku).localeCompare(b.s ? titleOf(b.s) : b.sku) || rank(a.s?.size) - rank(b.s?.size));
  const total = rows.reduce((t, r) => t + r.n, 0);
  return <details className="card picklist" open>
    <summary><b>Pick list</b> <span className="muted small">{total} items for {data.length} orders</span></summary>
    <div className="ilines">{rows.map(r => <div className="iline pktile" key={r.sku}>
      <b className="iqty big">{r.n}×</b>
      {r.s?.photo_path ? <img className="ithumb" alt="" src={photo(r.s.photo_path)} /> : <div className="ithumb" />}
      <div className="grow iname">{r.s ? [r.s.product, r.s.variant].filter(Boolean).join(' · ') : r.sku}
        {r.s && <div className="ichips">{r.s.color && <span className="ichip">{r.s.color}</span>}{r.s.size && <span className="ichip size">{r.s.size}</span>}</div>}</div>
      </div>)}</div>
  </details>;
}

export const JT_TRACK = 'https://www.jtexpress.ph/track-and-trace';
// Shipped tab: copy all tracking numbers for J&T Track & Trace, then tick the delivered parcels.
// Delivered = Completed, which sends the customer the usual order-status email.
function DeliverDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data, error } = useLoad('deliver-list', async () => {
    const r = await supabase.from('merch_orders').select('id,name,tracking_no,created_at,status').eq('status', 'Shipped').order('created_at');
    if (r.error) throw r.error; return r.data as Row[];
  });
  const [sel, setSel] = useState<string[]>([]); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false);
  const withNo = (data ?? []).filter(r => r.tracking_no);
  async function copy() {
    const text = withNo.map(r => r.tracking_no).join('\n');
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { prompt('Copy these tracking numbers:', text.replace(/\n/g, ' ')); }
  }
  return <Dialog title="Check parcels on J&T" onClose={onClose}>
    {!data ? <Loading error={error} /> : !data.length ? <div className="empty">No parcels on the way.</div> : <div className="form">
      <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
        <li><button className="btn sm" onClick={copy}>{copied ? `Copied ${withNo.length} numbers ✓` : `Copy ${withNo.length} tracking numbers`}</button></li>
        <li style={{ marginTop: 6 }}><a className="btn ghost sm" href={JT_TRACK} target="_blank" rel="noopener">Open J&T Track & Trace</a> and paste them there.</li>
        <li style={{ marginTop: 6 }}>Tick the parcels J&T shows as delivered:</li>
      </ol>
      <div className="list">{data.map(r => <label className="item" key={r.id} style={{ cursor: 'pointer' }}>
        <input type="checkbox" checked={sel.includes(r.id)} onChange={e => setSel(s => e.target.checked ? [...s, r.id] : s.filter(x => x !== r.id))} />
        <div className="grow"><div className="title">{r.name}</div><div className="sub">{r.tracking_no ?? 'No tracking number'}</div></div></label>)}</div>
      <div className="row"><button className="btn ghost sm" onClick={() => setSel(sel.length === data.length ? [] : data.map(r => r.id))}>{sel.length === data.length ? 'Untick all' : 'Tick all'}</button><span className="grow" />
        <button className="btn" disabled={busy || !sel.length} onClick={async () => { setBusy(true);
          for (const r of data.filter(x => sel.includes(x.id))) await moveOrder(r, 'Completed');
          onDone(); }}>{busy ? 'Saving…' : `Mark ${sel.length || ''} delivered`}</button></div>
      <div className="small muted">Delivered orders move to Completed and the customer gets the usual "completed" email.</div>
    </div>}
  </Dialog>;
}

// To check: the payment screenshot right in the row (tap to see it full size), plus a warning
// when its reference number was already used elsewhere.
function ProofThumb({ r, dup }: { r: Row; dup: string }) {
  const { data: url } = useLoad('proof-thumb:' + (r.proof_path ?? ''), async () => r.proof_path ? (await supabase.storage.from('proofs').createSignedUrl(r.proof_path, 3600)).data?.signedUrl ?? '' : '');
  return <div className="pthumb">
    {r.proof_path ? <button type="button" className="pthumb-btn" onClick={() => openShopProof(r.proof_path)} aria-label={'Open ' + r.name + "'s screenshot"}>{url ? <img src={url} alt="" loading="lazy" /> : <span className="small muted">Loading…</span>}</button> : <span className="small muted">No screenshot</span>}
    <div className="small">{r.payment_reference ? <>Ref <b>{r.payment_reference}</b></> : <span className="muted">No reference</span>}{r.payment_date ? <span className="muted"> · {r.payment_date}</span> : null}</div>
    {dup && <div className="pill bad" role="alert" title={'Also used on ' + dup}>⚠ Reference already used on {dup}</div>}
  </div>;
}

// Save the J&T tracking number (also in the note, which the "on the way" email prints), then mark shipped.
async function shipWith(r: Row, no: string) {
  const t = no.replace(/\s+/g, '');
  const line = `J&T tracking number: ${t}. Track it at https://www.jtexpress.ph/track-and-trace`;
  const notes = [String(r.notes ?? '').replace(/J&T tracking number:[^\n]*\n?/g, '').trim(), line].filter(Boolean).join('\n');
  const { error } = await supabase.from('merch_orders').update({ tracking_no: t, notes }).eq('id', r.id);
  if (error) { alert(error.message); return false; }
  await moveOrder(r, 'Shipped'); return true;
}

// Packed tab: paste every J&T tracking number at once (one per line, in the same order as the J&T download),
// check the matches, then mark them all shipped. Each customer gets the "on the way" email.
function BulkShip({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { data, error } = useLoad('bulk-ship', async () => {
    const r = await supabase.from('merch_orders').select('*').eq('status', 'Paid').not('packed_at', 'is', null).like('fulfillment', 'Delivery%').order('created_at');
    if (r.error) throw r.error; return r.data as Row[];
  });
  const [nos, setNos] = useState<Record<string, string>>({}); const [paste, setPaste] = useState(''); const [busy, setBusy] = useState(false);
  const ok = (v?: string) => /^[A-Za-z0-9-]{6,}$/.test((v ?? '').replace(/\s+/g, ''));
  function fill(text: string) {
    setPaste(text);
    const list = text.split(/[\s,;]+/).map(x => x.trim()).filter(x => ok(x));
    setNos(Object.fromEntries((data ?? []).map((r, i) => [r.id, list[i] ?? ''])));
  }
  const ready = (data ?? []).filter(r => ok(nos[r.id]));
  return <Dialog title="Mark packed orders shipped" onClose={onClose}
    footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy || !ready.length} onClick={async () => {
      if (!confirm(`Mark ${ready.length} order${ready.length === 1 ? '' : 's'} shipped? Each customer gets the "on the way" email with their tracking number.`)) return;
      setBusy(true); for (const r of ready) await shipWith(r, nos[r.id]); onDone(); }}>{busy ? 'Saving…' : `Mark ${ready.length} shipped`}</button></>}>
    {!data ? <Loading error={error} /> : !data.length ? <div className="empty">No packed delivery orders.</div> : <div className="form">
      <div className="field full"><label htmlFor="bs-p">Paste all tracking numbers (one per line, same order as the J&T download)</label>
        <textarea id="bs-p" rows={4} value={paste} onChange={e => fill(e.target.value)} placeholder={'JT0029775907384\nJT0029776455535\n…'} /></div>
      <div className="small full">Check each match below. You can also type or fix a number by hand. Orders left empty stay in Packed.</div>
      <div className="list full">{data.map(r => <div className="item" key={r.id} style={{ flexWrap: 'wrap', rowGap: 6 }}>
        <div className="grow" style={{ minWidth: 160 }}><div className="title">{r.name}</div><div className="sub">{String(r.address ?? '').slice(0, 60)}</div></div>
        <input aria-label={'Tracking number for ' + r.name} value={nos[r.id] ?? ''} onChange={e => setNos(n => ({ ...n, [r.id]: e.target.value }))} placeholder="Tracking no." style={{ maxWidth: 200 }} />
        {ok(nos[r.id]) && <span className="pill ok">✓</span>}</div>)}</div>
    </div>}
  </Dialog>;
}

// Mark shipped: save the J&T tracking number first, so the "on the way" email and the order page show it.
function ShipDialog({ r, onClose, onDone }: { r: Row; onClose: () => void; onDone: () => void }) {
  const [no, setNo] = useState(r.tracking_no ?? ''); const [busy, setBusy] = useState(false);
  const ok = /^\s*[A-Za-z0-9-]{6,}\s*$/.test(no);
  return <Dialog title={`Mark shipped · ${r.name}`} onClose={onClose}>
    <div className="form">
      <div className="field"><label htmlFor="sh-no">J&T tracking number (waybill no.)</label>
        <input id="sh-no" autoFocus inputMode="text" value={no} onChange={e => setNo(e.target.value)} placeholder="e.g. 7802 1234 5678" /></div>
      <div className="small muted">The customer gets the "on the way" email with this number and a link to track it. It also shows on their order page.</div>
      <div className="row"><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn ghost" disabled={busy} onClick={async () => { setBusy(true); await moveOrder(r, 'Shipped'); onDone(); }}>Ship without number</button>
        <button className="btn" disabled={busy || !ok} onClick={async () => { setBusy(true);
          if (await shipWith(r, no)) onDone(); else setBusy(false); }}>{busy ? 'Saving…' : 'Mark shipped'}</button></div>
    </div>
  </Dialog>;
}

// An unpaid order paid in person or by QR: record how, then it goes to Finance and the customer gets the "Paid" email.
function OrderPaid({ r, onClose, onDone }: { r: Row; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState('Cash'); const [ref, setRef] = useState(''); const [date, setDate] = useState(manilaToday()); const [busy, setBusy] = useState(false);
  return <Dialog title={`Mark paid · ${r.name}`} onClose={onClose}>
    <div className="form">
      <div className="small">{peso(r.total_php)}</div>
      <div className="field"><label htmlFor="op-m">Paid by</label><select id="op-m" value={method} onChange={e => setMethod(e.target.value)}><option>Cash</option><option>GCash</option><option>Bank transfer</option><option>Card</option></select></div>
      <div className="field"><label htmlFor="op-r">Reference (optional)</label><input id="op-r" value={ref} onChange={e => setRef(e.target.value)} /></div>
      <div className="field"><label htmlFor="op-d">Date paid</label><input id="op-d" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="row"><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn" disabled={busy} onClick={async () => { setBusy(true); const x = { ...r, payment_reference: method + (ref ? ' · ' + ref : ''), payment_date: date };
          await supabase.from('merch_orders').update({ payment_reference: x.payment_reference, payment_date: date }).eq('id', r.id);
          if (await postMerch(x)) onDone(); else setBusy(false); }}>{busy ? 'Saving…' : 'Mark paid'}</button></div>
    </div>
  </Dialog>;
}

// What to order from the supplier: pre-order items people have ordered, by product and size, minus stock on hand.
function PreOrders({ stock }: { stock: StockRow[] }) {
  const { data, error } = useLoad('merch-preorders', async () => (await supabase.from('merch_orders').select('status,expires_at,items').in('status', ['Awaiting payment', 'For verification', 'Paid'])).data ?? []);
  if (!data) return <Loading error={error} />;
  const by = new Map<string, { paid: number; unpaid: number }>();
  const now = Date.now();
  for (const o of data) {
    if (o.status === 'Awaiting payment' && o.expires_at && Date.parse(o.expires_at) <= now) continue;
    for (const it of (o.items ?? []) as Item[]) { const s = stock.find(x => x.sku === it.sku); if (!s?.preorder) continue;
      const u = by.get(it.sku) ?? { paid: 0, unpaid: 0 }; u[o.status === 'Paid' ? 'paid' : 'unpaid'] += Number(it.qty); by.set(it.sku, u); }
  }
  const groups = groupStock(stock.filter(s => by.has(s.sku)));
  if (!groups.length) return <div className="card"><div className="empty">No pre-orders waiting. When families order pre-order items, they add up here by size.</div></div>;
  return <>
    <p className="small">Paid orders are ready to order from the supplier. Unpaid ones are still waiting for payment. When the items arrive, add them as stock in Inventory, then mark the orders Ready for pickup.</p>
    {groups.map(g => { const rows = g.rows.map(r => ({ r, ...by.get(r.sku)!, toOrder: Math.max(0, -r.available - (by.get(r.sku)!.unpaid)) }));
      return <div className="card flush tblwrap" key={g.key}>
        <div className="prodhead" style={{ padding: '12px 14px' }}>{g.first.photo_path ? <img className="thumb" alt="" src={photo(g.first.photo_path)} /> : <div className="thumb" />}<b className="grow">{titleOf(g.first)}</b>
          <span className="small">{rows.reduce((n, x) => n + x.toOrder, 0)} to order</span></div>
        <table className="tbl"><thead><tr><th>Size</th><th className="num">Paid</th><th className="num">Unpaid</th><th className="num">To order</th></tr></thead><tbody>
          {rows.map(x => <tr key={x.r.sku}><td>{x.r.size || 'One size'}</td><td className="num">{x.paid}</td><td className="num muted">{x.unpaid}</td><td className="num"><b>{x.toOrder}</b></td></tr>)}
        </tbody></table></div>; })}
  </>;
}

// In-studio sale: pick items, take payment, and the stock updates right away.
function POS({ stock, onDone }: { stock: Row[]; onDone: () => void }) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [ref, setRef] = useState('');
  const [method, setMethod] = useState('Cash'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const { data: coaches } = useLoad('pos-coaches', async () => (await supabase.from('coach_names').select('name').eq('active', true).order('name')).data ?? []);
  const items = Object.entries(cart).filter(([, q]) => q > 0).map(([sku, qty]) => { const s = stock.find(x => x.sku === sku)!; return { sku, qty, price: Number(s.price_php), name: [titleOf(s), s.size].filter(Boolean).join(' · ') }; });
  const total = items.reduce((n, i) => n + i.qty * i.price, 0);
  async function sell() {
    if (!items.length) return setMsg('Add at least one item.');
    for (const i of items) { const s = stock.find(x => x.sku === i.sku); if (!s?.preorder && i.qty > (s?.available ?? 0)) return setMsg(`Not enough ${i.name} in stock.`); }
    const later = method === 'Pay later', free = method === 'Free / staff';
    if ((later || free) && !name.trim()) return setMsg('Enter who is taking the items.');
    setBusy(true);
    const today = manilaToday();
    const { data: row, error } = await supabase.from('merch_orders').insert({ name: name || 'Walk-in', email: email || 'walk-in@shero.local', fulfillment: 'Pickup', items, total_php: free ? 0 : total,
      status: later ? 'Awaiting payment' : 'Completed', expires_at: null,
      ledger_status: free ? 'No charge' : null, notes: free ? `Free / staff. Value ${peso(total)}.${ref ? ' ' + ref : ''}` : later ? `Pay later.${ref ? ' ' + ref : ''}` : null,
      payment_reference: later || free ? null : `${method}${ref ? ' · ' + ref : ''}`, payment_date: later || free ? null : today }).select().single();
    if (!error && row && !later && !free) await postMerch(row, 'Completed'); // paid now: goes straight into Finance as merchandise income
    setBusy(false);
    if (error) return setMsg(error.message);
    setCart({}); setName(''); setEmail(''); setRef('');
    setMsg(later ? `Recorded. ${name} owes ${peso(total)}; it shows in Orders as Awaiting payment.` : free ? `Recorded as free (value ${peso(total)}).` : `Sold for ${peso(total)}. Added to Finance.`); onDone();
  }
  const [q, setQ] = useState('');
  const add = (sku: string, d: number) => setCart(c => ({ ...c, [sku]: Math.max(0, (c[sku] ?? 0) + d) }));
  const groups = groupStock((stock as StockRow[]).filter(s => s.active)).filter(g => !q || titleOf(g.first).toLowerCase().includes(q.toLowerCase()));
  return <div className="grid2 pos">
    <div className="col">
      <input className="search" type="search" placeholder="Search products" value={q} onChange={e => setQ(e.target.value)} aria-label="Search products" />
      {groups.map(g => <div className="card" key={g.key}>
        <div className="prodhead">{g.first.photo_path ? <img className="thumb" alt="" src={photo(g.first.photo_path)} /> : <div className="thumb" />}
          <div className="grow"><b>{titleOf(g.first)}</b><div className="small">{peso(g.first.price_php)}{g.first.preorder ? ' · Pre-order' : ''}</div></div></div>
        <div className="sizegrid">{g.rows.map(s => { const n = cart[s.sku] ?? 0, out = !s.preorder && n >= s.available;
          return <button key={s.sku} className={'sizecell possize' + (n ? ' on' : '')} disabled={out} onClick={() => add(s.sku, 1)}>
            <span className="sz">{s.size || 'One size'}</span><b className="av">{n ? '×' + n : '+'}</b><span className="rs">{Math.max(0, s.available)} left</span></button>; })}</div>
      </div>)}
    </div>
    <div className="card">
      <b>Sale</b>
      {!items.length && <div className="small">Tap a size to add it.</div>}
      {items.map(i => <div className="row" key={i.sku}><span className="grow">{i.name}</span>
        <button className="btn ghost sm icon" aria-label="Less" onClick={() => add(i.sku, -1)}>−</button><b className="num">{i.qty}</b>
        <button className="btn ghost sm icon" aria-label="More" onClick={() => add(i.sku, 1)}>+</button><span className="num" style={{ minWidth: 64, textAlign: 'right' }}>{peso(i.qty * i.price)}</span></div>)}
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
