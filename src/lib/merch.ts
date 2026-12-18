import { supabase } from './supabase';
import { manilaToday } from './format';
import { notify } from './notify';

type Row = Record<string, any>;

// A paid shop order goes into Finance as merchandise income, once.
export async function postMerch(r: Row, status?: string) {
  if (r.ledger_status !== 'Posted' && r.ledger_status !== 'No charge' && Number(r.total_php) > 0) {
    const { error } = await supabase.from('finance_ledger').insert({ type: 'Other income', category: 'Merchandise', date: r.payment_date || manilaToday(),
      description: `Shop order · ${r.name}`, amount_php: r.total_php, reference: r.payment_reference || r.id });
    if (error) { await supabase.from('merch_orders').update({ ledger_status: 'Failed' }).eq('id', r.id); alert(error.message); return false; }
  }
  const next = status ?? (['For verification', 'Awaiting payment', 'Payment processing'].includes(r.status) ? 'Paid' : r.status);
  await supabase.from('merch_orders').update({ status: next, ledger_status: Number(r.total_php) > 0 ? 'Posted' : r.ledger_status ?? 'No charge', payment_date: r.payment_date || manilaToday() }).eq('id', r.id);
  if (next !== r.status) notify({ kind: 'order-status', id: r.id });
  return true;
}

export async function openShopProof(path?: string | null) {
  if (!path) return alert('No screenshot attached.');
  const { data, error } = await supabase.storage.from('proofs').createSignedUrl(path, 300);
  if (error) return alert(error.message);
  window.open(data.signedUrl, '_blank', 'noopener');
}

const delivery = (r: Row) => String(r.fulfillment ?? '').startsWith('Delivery');
// The one next step for an order, shown as its main button.
export function nextStep(r: Row): { label: string; status: string } | null {
  if (r.status === 'Paid' && delivery(r) && !r.packed_at) return { label: 'Mark packed', status: 'Packed' };
  if (r.status === 'Paid') return delivery(r) ? { label: 'Mark shipped', status: 'Shipped' } : { label: 'Ready for pickup', status: 'Ready for pickup' };
  if (r.status === 'Ready for pickup') return { label: 'Picked up', status: 'Completed' };
  if (r.status === 'Shipped') return { label: 'Delivered', status: 'Completed' };
  return null;
}
// The screenshot still says "Processing": keep the order reserved for 1 day and ask the customer
// (by email) to send the "Successful" screenshot again from their order page.
export async function stillProcessing(r: Row) {
  const { error } = await supabase.from('merch_orders').update({ status: 'Payment processing', expires_at: new Date(Date.now() + 864e5).toISOString() }).eq('id', r.id);
  if (error) return alert(error.message);
  if (!/@/.test(r.email ?? '') || /\.local$/.test(r.email)) return;
  const first = String(r.name ?? '').split(' ')[0];
  const x = await notify({ kind: 'email', to: [r.email], bcc: false, subject: 'Your SHERO payment is still processing',
    heading: `Almost there, ${first}!`, ctaLabel: 'Send the Successful screenshot', ctaUrl: `${location.origin}/shop/order/${r.id}`,
    text: `Hi ${first},\n\nThanks for paying for your SHERO order! The screenshot you sent still shows the transfer as **Processing**, so we can't confirm it yet.\n\n**Your items are reserved for you for the next 24 hours.** Once your GCash or bank app shows the transfer as **Successful**, tap the button below and send that screenshot with the reference number.\n\nNo need to pay again. If the transfer failed, you can pay again from the same page.\n\nThank you,\nSHERO` });
  if (!x.ok) alert('Order moved to Still processing, but the email was not sent: ' + (x.reason ?? 'unknown error'));
}
// Finance: this payment was seen in SHERO's bank or GCash.
export async function bankCheck(r: Row, by: string, on: boolean) {
  const { error } = await supabase.from('merch_orders').update(on ? { bank_checked_at: new Date().toISOString(), bank_checked_by: by } : { bank_checked_at: null, bank_checked_by: null }).eq('id', r.id);
  if (error) alert(error.message);
}
export async function moveOrder(r: Row, status: string) {
  // Packed is a step inside Paid: no status change and no customer email.
  if (status === 'Packed') { const { error } = await supabase.from('merch_orders').update({ packed_at: new Date().toISOString() }).eq('id', r.id); if (error) alert(error.message); return; }
  const { error } = await supabase.from('merch_orders').update({ status }).eq('id', r.id);
  if (error) return alert(error.message);
  notify({ kind: 'order-status', id: r.id });
}

// Order inbox groups.
export const ORDER_VIEWS: Record<string, string[]> = {
  'To check': ['For verification', 'Payment processing'],
  'To pack': ['Paid'],
  'Packed': ['Paid'],
  'Shipped': ['Shipped'],
  'Returned': ['Returned'],
  'Unpaid': ['Awaiting payment'],
  'Completed': ['Completed', 'Cancelled', 'Expired'],
};
// Paid orders split into To pack / Packed by packed_at (Packed also holds old "Ready for pickup" orders).
export const PACK_VIEW: Record<string, boolean> = { 'To pack': false, 'Packed': true };
export const inView = (v: string, r: { status: string; packed_at?: string | null }) =>
  r.status === 'Ready for pickup' ? v === 'Packed' :
  ORDER_VIEWS[v].includes(r.status) && (!(v in PACK_VIEW) || !!r.packed_at === PACK_VIEW[v]);
// A shipped parcel came back (J&T return to sender). No email; its stock counts as available again.
export async function markReturned(r: Row) {
  if (!confirm(`Mark ${r.name}'s parcel as returned? The items go back to available stock. No email is sent.`)) return;
  const { error } = await supabase.from('merch_orders').update({ status: 'Returned' }).eq('id', r.id);
  if (error) alert(error.message);
}

// CSV of orders for booking J&T (opens in Excel / Google Sheets).
export function jtCsv(rows: Row[], itemsText: (items: any[]) => string) {
  const cell = (v: unknown) => { const t = String(v ?? '').replace(/\r?\n/g, ', '); return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const head = ['Order', 'Receiver', 'Mobile', 'Address', 'Items', 'Qty', 'Declared value (PHP)', 'COD (PHP)', 'Email'];
  const lines = rows.map(r => [r.legacy_id || String(r.id).slice(0, 8), r.name, r.mobile, r.address, itemsText(r.items), (r.items ?? []).reduce((n: number, i: any) => n + Number(i.qty || 0), 0), Number(r.total_php) || 0, 0, r.email].map(cell).join(','));
  const blob = new Blob(['\ufeff' + [head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `jnt-orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
