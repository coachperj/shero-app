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
  if (r.status === 'Paid') return delivery(r) ? { label: 'Mark shipped', status: 'Shipped' } : { label: 'Ready for pickup', status: 'Ready for pickup' };
  if (r.status === 'Ready for pickup') return { label: 'Picked up', status: 'Completed' };
  if (r.status === 'Shipped') return { label: 'Delivered', status: 'Completed' };
  return null;
}
// The screenshot still says "Processing": keep the order reserved for 2 days and ask the customer
// (by email) to send the "Successful" screenshot again from their order page.
export async function stillProcessing(r: Row) {
  const { error } = await supabase.from('merch_orders').update({ status: 'Payment processing', expires_at: new Date(Date.now() + 2 * 864e5).toISOString() }).eq('id', r.id);
  if (error) return alert(error.message);
  if (!/@/.test(r.email ?? '') || /\.local$/.test(r.email)) return;
  const first = String(r.name ?? '').split(' ')[0];
  const x = await notify({ kind: 'email', to: [r.email], bcc: false, subject: 'Your SHERO payment is still processing',
    heading: `Almost there, ${first}!`, ctaLabel: 'Send the Successful screenshot', ctaUrl: `${location.origin}/shop/order/${r.id}`,
    text: `Hi ${first},\n\nThanks for paying for your SHERO order! The screenshot you sent still shows the transfer as **Processing**, so we can't confirm it yet.\n\n**Your items are reserved for you for the next 2 days.** Once your GCash or bank app shows the transfer as **Successful**, tap the button below and send that screenshot with the reference number.\n\nNo need to pay again. If the transfer failed, you can pay again from the same page.\n\nThank you,\nSHERO` });
  if (!x.ok) alert('Order moved to Still processing, but the email was not sent: ' + (x.reason ?? 'unknown error'));
}
// Finance: this payment was seen in SHERO's bank or GCash.
export async function bankCheck(r: Row, by: string, on: boolean) {
  const { error } = await supabase.from('merch_orders').update(on ? { bank_checked_at: new Date().toISOString(), bank_checked_by: by } : { bank_checked_at: null, bank_checked_by: null }).eq('id', r.id);
  if (error) alert(error.message);
}
export async function moveOrder(r: Row, status: string) {
  const { error } = await supabase.from('merch_orders').update({ status }).eq('id', r.id);
  if (error) return alert(error.message);
  notify({ kind: 'order-status', id: r.id });
}

// Order inbox groups.
export const ORDER_VIEWS: Record<string, string[]> = {
  'To check': ['For verification', 'Payment processing'],
  'To prepare': ['Paid'],
  'Ready': ['Ready for pickup', 'Shipped'],
  'Unpaid': ['Awaiting payment'],
  'Done': ['Completed', 'Cancelled', 'Expired'],
};
