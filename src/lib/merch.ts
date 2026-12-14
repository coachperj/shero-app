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
  const next = status ?? (r.status === 'For verification' || r.status === 'Awaiting payment' ? 'Paid' : r.status);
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
  if (r.status === 'Paid') return delivery(r) ? { label: 'Mark shipped', status: 'Shipped' } : { label: 'Ready for pickup', status: 'Ready for pickup' };
  if (r.status === 'Ready for pickup') return { label: 'Picked up', status: 'Completed' };
  if (r.status === 'Shipped') return { label: 'Delivered', status: 'Completed' };
  return null;
}
export async function moveOrder(r: Row, status: string) {
  const { error } = await supabase.from('merch_orders').update({ status }).eq('id', r.id);
  if (error) return alert(error.message);
  notify({ kind: 'order-status', id: r.id });
}

// Order inbox groups.
export const ORDER_VIEWS: Record<string, string[]> = {
  'To check': ['For verification'],
  'To prepare': ['Paid'],
  'Ready': ['Ready for pickup', 'Shipped'],
  'Unpaid': ['Awaiting payment'],
  'Done': ['Completed', 'Cancelled', 'Expired'],
};
