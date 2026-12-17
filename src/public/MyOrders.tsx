import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { peso } from '../lib/format';

// "My orders" strip at the top of the shop: To pay, Checking, Preparing, To receive, Done, plus the latest order.
// Signed-in families see every order on their email; guests see the orders placed (or opened) on this device.
type Ord = { id: string; status: string; total_php: number; items: { qty: number; name: string; sku?: string; photo?: string | null }[]; expires_at?: string | null; created_at?: string; fulfillment?: string | null };
const KEY = 'shero-my-orders';
export function rememberOrder(id: string) {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? '[]') as { id: string; at: string }[];
    if (!l.some(x => x.id === id)) localStorage.setItem(KEY, JSON.stringify([{ id, at: new Date().toISOString() }, ...l].slice(0, 20)));
  } catch { /* storage blocked */ }
}
const photo = (p?: string | null) => p?.startsWith('/') ? p : p ? supabase.storage.from('merch').getPublicUrl(p).data.publicUrl : '';
const expired = (o: Ord) => o.status === 'Expired' || (o.status === 'Awaiting payment' && !!o.expires_at && Date.parse(o.expires_at) <= Date.now());
const stage = (o: Ord) => expired(o) || o.status === 'Cancelled' ? 'Cancelled' : o.status;

const I = (d: string) => <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const TABS: { key: string; label: string; has: string[]; icon: JSX.Element }[] = [
  { key: 'pay', label: 'To pay', has: ['Awaiting payment', 'Payment processing'], icon: I('M3 8h18v11H3zM3 8l5-4 4 3 3-2 4 3M15 15h3') },
  { key: 'check', label: 'Checking', has: ['For verification'], icon: I('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M8 11l2 2 4-4') },
  { key: 'prep', label: 'Preparing', has: ['Paid'], icon: I('M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10') },
  { key: 'recv', label: 'To receive', has: ['Ready for pickup', 'Shipped'], icon: I('M2 6h11v10H2zM13 9h4l4 4v3h-8M6 19a2 2 0 1 0 0-.01M17 19a2 2 0 1 0 0-.01') },
  { key: 'done', label: 'Done', has: ['Completed', 'Cancelled'], icon: I('M6 8h12l-1 12H7zM9 8a3 3 0 0 1 6 0M9 14l2 2 4-4') },
];
const NOTE: Record<string, string> = {
  'Awaiting payment': 'Pay and send your screenshot to keep your items reserved.',
  'For verification': "We're checking your payment.",
  'Payment processing': 'Your payment still says Processing. Send the "Successful" screenshot.',
  Paid: "Payment received. We're preparing your order.",
  'Ready for pickup': 'Ready to pick up at the SHERO studio.',
  Shipped: 'On the way to you.',
  Completed: 'Completed. Enjoy your SHERO gear!',
  Cancelled: 'Not paid in time or cancelled. Items are no longer reserved.',
};
const LABEL: Record<string, string> = { 'Awaiting payment': 'To pay', 'For verification': 'Checking payment', 'Payment processing': 'Send Successful screenshot', Paid: 'Preparing', 'Ready for pickup': 'Ready for pickup', Shipped: 'In transit', Completed: 'Completed', Cancelled: 'Not reserved' };

export default function MyOrders({ email, base }: { email?: string; base: string }) {
  const [tab, setTab] = useState<string | null>(null);
  const { data } = useLoad('my-orders-v1:' + (email || 'device'), async () => {
    if (email) {
      const r = await supabase.from('merch_orders').select('id,status,total_php,items,expires_at,created_at,fulfillment').eq('email', email).order('created_at', { ascending: false }).limit(30);
      return (r.data ?? []) as Ord[];
    }
    let ids: { id: string; at: string }[] = [];
    try { ids = JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { /* none */ }
    const got = await Promise.all(ids.slice(0, 10).map(async x => {
      const r = await supabase.rpc('order_info', { p_order: x.id });
      return r.data ? { ...(r.data as Ord), id: x.id, created_at: x.at } : null;
    }));
    return got.filter(Boolean) as Ord[];
  });
  if (!data?.length) return null;
  const count = (t: typeof TABS[number]) => data.filter(o => t.has.includes(stage(o))).length;
  const list = tab === 'all' ? data : tab ? data.filter(o => TABS.find(t => t.key === tab)!.has.includes(stage(o))) : data.slice(0, 1);
  const when = (s?: string) => s ? new Date(s).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  return <section className="myorders" aria-label="My orders">
    <div className="mo-head"><h3>My orders</h3><button className="mo-all" onClick={() => setTab(tab === 'all' ? null : 'all')}>{tab === 'all' ? 'Show less' : 'View all orders'} ›</button></div>
    <div className="mo-tabs">{TABS.map(t => { const n = count(t); return <button key={t.key} className={'mo-tab' + (tab === t.key ? ' on' : '')} onClick={() => setTab(tab === t.key ? null : t.key)}>
      <span className="mo-ic">{t.icon}{n > 0 && t.key !== 'done' && <b className="mo-badge">{n}</b>}</span><span>{t.label}</span></button>; })}</div>
    {list.length === 0 ? <div className="mo-empty">No orders here.</div> : list.map(o => {
      const s = stage(o), first = o.items.find(i => i.sku !== 'DELIVERY');
      const more = o.items.filter(i => i.sku !== 'DELIVERY').length - 1;
      return <Link key={o.id} className="mo-row" to={`${base}/order/${o.id}`}>
        {first?.photo ? <img src={photo(first.photo)} alt="" /> : <span className="mo-ph" />}
        <span className="mo-txt"><span className="mo-top"><b>{LABEL[s] ?? s} ›</b><small>{when(o.created_at)}</small></span>
          <span className="mo-sub">{first ? `${first.name}${more > 0 ? ` + ${more} more` : ''} · ${peso(o.total_php)}` : peso(o.total_php)}</span>
          <span className="mo-note">{NOTE[s] ?? ''}</span></span></Link>;
    })}
  </section>;
}
