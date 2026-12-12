import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { manilaToday, peso } from '../lib/format';
import Dialog from './Dialog';
import { notify } from '../lib/notify';

const METHODS = ['Cash', 'GCash', 'Bank transfer', 'Card', 'Other'];

// Record a payment by hand (cash at the desk, a transfer seen in the bank app...).
// Adds a 'Student payment' to the ledger for the charge, so its balance and status update everywhere.
export default function MarkPaid({ c, label, onClose, onDone }: { c: { id: string; description?: string; balance_php: number | string }; label?: string; onClose: () => void; onDone: () => void }) {
  const bal = Number(c.balance_php);
  const [amt, setAmt] = useState(String(bal));
  const [date, setDate] = useState(manilaToday());
  const [method, setMethod] = useState('Cash');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState('');
  const [mail, setMail] = useState(true);
  async function save() {
    const a = Number(amt);
    if (!(a > 0)) return setMsg('Enter the amount paid.');
    if (a > bal + 0.001) return setMsg(`That's more than the balance (${peso(bal)}).`);
    setMsg('Saving…');
    const { error } = await supabase.from('finance_ledger').insert({ type: 'Student payment', charge_id: c.id, date, category: 'Tuition',
      description: c.description ?? 'Student payment', amount_php: a, reference: [method, ref.trim()].filter(Boolean).join(' · ') });
    if (error) return setMsg(error.message);
    if (mail) { setMsg('Emailing the receipt…'); await notify({ kind: 'paid-receipt', id: c.id, amount: a, method: [method, ref.trim()].filter(Boolean).join(' · '), date }).catch(() => null); }
    onDone(); onClose();
  }
  return <Dialog title="Mark as paid" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" onClick={save}>{Number(amt) < bal ? 'Record part payment' : 'Mark as paid'}</button></>}>
    <div className="small">{label ? label + ' · ' : ''}{c.description} · balance {peso(bal)}</div>
    <div className="form">
      <div className="field"><label htmlFor="mp-amt">Amount paid (₱)</label><input id="mp-amt" type="number" inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value)} /></div>
      <div className="field"><label htmlFor="mp-date">Date paid</label><input id="mp-date" type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="field"><label htmlFor="mp-m">Method</label><select id="mp-m" value={method} onChange={e => setMethod(e.target.value)}>{METHODS.map(m => <option key={m}>{m}</option>)}</select></div>
      <div className="field"><label htmlFor="mp-ref">Reference (optional)</label><input id="mp-ref" value={ref} placeholder="Receipt or transaction no." onChange={e => setRef(e.target.value)} /></div>
    </div>
    <label className="row" style={{ gap: 8, marginTop: 10 }}><input type="checkbox" checked={mail} onChange={e => setMail(e.target.checked)} /> Email the family a payment receipt</label>
    {msg && <div className="small" role="status">{msg}</div>}
  </Dialog>;
}
