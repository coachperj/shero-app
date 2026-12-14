import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { addDays } from '../lib/schedule';
import { manilaToday, peso } from '../lib/format';
import type { Row } from './Records';
import SendInvoice from './SendInvoice';
import MarkPaid from './MarkPaid';

type Charge = { id: string; student_id: string; description: string; balance_php: number; invoice_sent_at: string | null };

// Invoice buttons for a private class: make the invoice if there is none yet, send or resend it, and record a payment.
export default function PrivateBilling({ r, reload }: { r: Row; reload: () => void }) {
  const [c, setC] = useState<Charge | null>(null);
  const [mode, setMode] = useState<'send' | 'pay' | null>(null);
  const [busy, setBusy] = useState(false);
  if (r.status === 'Cancelled' || (!r.charge_id && !(Number(r.rate_php) > 0))) return null;
  async function load(): Promise<Charge | null> {
    if (r.charge_id) {
      const { data } = await supabase.from('charge_balances').select('id,student_id,description,balance_php,invoice_sent_at').eq('id', r.charge_id).maybeSingle();
      return data as Charge | null;
    }
    if (!r.student_id) { alert('Link this private class to a student first (Edit → Student), so the invoice goes to their family.'); return null; }
    if (!confirm(`Create a ${peso(r.rate_php)} invoice for this private class?`)) return null;
    const due = r.date > manilaToday() ? addDays(r.date, -2) < manilaToday() ? manilaToday() : addDays(r.date, -2) : manilaToday();
    const { data, error } = await supabase.from('student_charges').insert({ student_id: r.student_id, description: `${r.class_name || 'Private class'} · ${r.date}`, due_date: due, amount_php: r.rate_php, legacy_id: 'private-' + r.id }).select('id').single();
    if (error) { alert(error.message); return null; }
    const { error: e2 } = await supabase.from('private_classes').update({ charge_id: data.id }).eq('id', r.id);
    if (e2) alert(e2.message);
    reload();
    const { data: cb } = await supabase.from('charge_balances').select('id,student_id,description,balance_php,invoice_sent_at').eq('id', data.id).maybeSingle();
    return cb as Charge | null;
  }
  async function open(m: 'send' | 'pay') {
    setBusy(true); const x = await load(); setBusy(false);
    if (!x) return;
    if (m === 'pay' && Number(x.balance_php) <= 0) return alert('This invoice is already paid.');
    setC(x); setMode(m);
  }
  return <>
    <button className="btn ghost sm" disabled={busy} onClick={() => open('send')}>{r.charge_id ? 'Invoice' : 'Create invoice'}</button>
    {r.charge_id && <button className="btn ghost sm" disabled={busy} onClick={() => open('pay')}>Mark as paid</button>}
    {c && mode === 'send' && <SendInvoice c={c} reminder={!!c.invoice_sent_at && Number(c.balance_php) > 0} onClose={() => setMode(null)} onSent={reload} />}
    {c && mode === 'pay' && <MarkPaid c={c} onClose={() => setMode(null)} onDone={reload} />}
  </>;
}
