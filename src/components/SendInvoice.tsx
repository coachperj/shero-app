import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { notify } from '../lib/notify';
import { peso } from '../lib/format';
import Dialog from './Dialog';
import Loading from './Loading';

type C = { id: string; student_id: string; description?: string; balance_php: number | string; invoice_sent_at?: string | null };
// A studio rental invoice covers several dates for one renter (no student record).
type Rental = { ids: string[]; name: string; email?: string | null; balance: number };

// Shows the invoice (or the reminder) exactly as the family will get it, then sends it.
export default function SendInvoice({ c, rental, reminder, onClose, onSent }: { c?: C; rental?: Rental; reminder?: boolean; onClose: () => void; onSent?: () => void }) {
  const [emails, setEmails] = useState<string[] | null>(null);
  const [name, setName] = useState('');
  const [to, setTo] = useState('');
  const [pv, setPv] = useState<{ html?: string; subject?: string; err?: string } | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { (async () => {
    if (rental) {
      const e = rental.email ? [rental.email.toLowerCase()] : [];
      setEmails(e); setTo(e[0] ?? ''); setName(rental.name);
      const r = await notify({ kind: 'rental-invoice-view', ids: rental.ids }) as { ok?: boolean; html?: string; subject?: string; reason?: string };
      return setPv(r.html ? { html: r.html, subject: r.subject } : { err: r.reason ?? 'Could not load the preview.' });
    }
    if (!c) return;
    const { data: s } = await supabase.from('students').select('name,guardian_emails,student_emails').eq('id', c.student_id).maybeSingle();
    const e = [...new Set([...(s?.guardian_emails ?? []), ...(s?.student_emails ?? [])].map((x: string) => x.toLowerCase()))];
    setEmails(e); setTo(e[0] ?? ''); setName(s?.name ?? '');
    const r = await notify({ kind: 'invoice-view', id: c.id, reminder: !!reminder }) as { ok?: boolean; html?: string; subject?: string; reason?: string };
    setPv(r.html ? { html: r.html, subject: r.subject } : { err: r.reason ?? 'Could not load the preview.' });
  })(); }, [c?.id, c?.student_id, rental?.ids.join(), reminder]); // eslint-disable-line react-hooks/exhaustive-deps
  async function send() {
    setMsg('Sending…');
    const r = rental ? await notify({ kind: 'rental-invoice', ids: rental.ids, to: to.trim() }) : await notify({ kind: 'invoice', id: c!.id, to: to.trim(), reminder: !!reminder });
    if (!r.ok) return setMsg('Could not send: ' + (r.reason ?? 'unknown error'));
    onSent?.(); onClose();
  }
  const what = reminder ? 'reminder' : 'invoice';
  return <Dialog title={reminder ? 'Preview reminder' : 'Preview invoice'} onClose={onClose}
    footer={<><span className="small grow">{msg}</span><button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn" disabled={!/@/.test(to) || !pv?.html || msg === 'Sending…'} onClick={send}>Send {what}</button></>}>
    <div className="small">{name} · {rental ? `${rental.ids.length} date${rental.ids.length === 1 ? '' : 's'}` : c?.description} · balance {peso(rental ? rental.balance : c?.balance_php ?? 0)}</div>
    {emails && <div className="field"><label htmlFor="si-to">Send to</label>
      <input id="si-to" type="email" list="si-emails" value={to} placeholder="name@email.com" onChange={e => setTo(e.target.value)} />
      <datalist id="si-emails">{emails.map(e => <option key={e} value={e} />)}</datalist>
      {emails.length === 0 && <span className="small">No email on file. Type the email to send it to.</span>}</div>}
    {pv?.subject && <div className="small">Subject: <b>{pv.subject}</b></div>}
    {!pv ? <Loading /> : pv.err ? <div className="notice change"><p>{pv.err}</p></div> : <iframe className="emailframe" title={'Preview of the ' + what} srcDoc={pv.html} sandbox="" />}
    {!reminder && !rental && <div className="small muted">After this, SHERO sends a reminder every 2 days until it's paid.</div>}
  </Dialog>;
}
