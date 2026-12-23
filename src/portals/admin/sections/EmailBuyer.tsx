import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { notify, sendEmail } from '../../../lib/notify';
import Dialog from '../../../components/Dialog';
import FormatText from '../../../components/FormatBar';
import { ScheduleLater } from '../../../components/Scheduler';
import { mailPayload, scheduleSend, whenText } from '../../../lib/scheduledSends';
import Loading from '../../../components/Loading';
import type { Row } from '../../../components/Records';

// Walk-in sales are saved with a made-up ".local" address, which can't get email.
export const canEmail = (r: Row) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email ?? '') && !/\.local$/i.test(r.email);

// Write to the person who placed one order. Replies go to SHERO's inbox.
export default function EmailBuyer({ r, items, onClose }: { r: Row; items: string; onClose: () => void }) {
  const start = `Hi ${String(r.name ?? '').trim().split(' ')[0] || 'there'},\n\n\n\nThank you,\nSHERO`;
  const [subject, setSubject] = useState('About your SHERO order');
  const [text, setText] = useState(start);
  const [link, setLink] = useState(true);
  const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [sent, setSent] = useState(false);
  const [html, setHtml] = useState('');
  const cta = link ? { ctaLabel: 'View your order', ctaUrl: `${location.origin}/shop/order/${r.id}` } : {};
  const ready = !!subject.trim() && !!text.trim() && text.trim() !== start.trim();
  const close = () => { if (busy || (!sent && text !== start && !confirm('Close without sending? Your message will be lost.'))) return; onClose(); };

  async function send() {
    setBusy(true); setNote('');
    const s = subject.trim();
    const x = await sendEmail([r.email], s, text, { heading: s, ...cta });
    if (x === 'sent') await supabase.from('email_blasts').insert({ subject: s, heading: s, body: text, cta_label: cta.ctaLabel ?? null, cta_url: cta.ctaUrl ?? null, recipients: [r.email], student_ids: [] });
    setBusy(false);
    if (x === 'sent' || x === 'opened') { setSent(true); setNote(x === 'sent' ? `Sent to ${r.email}. You'll find it in Feed → Emails → Sent emails.` : 'Opened in your email app. Send it from there.'); }
    else setNote('Not sent: ' + x);
  }
  async function later(iso: string) {
    const s = subject.trim();
    await scheduleSend({ kind: 'email', title: `${s} (${r.name})`, send_at: iso, payload: { email: await mailPayload({ subject: s, text, ...cta, to: [r.email] }) } });
    setSent(true); setNote(`Scheduled for ${whenText(iso)}, to ${r.email}. You can change or cancel it in Feed → Scheduled.`);
  }
  async function preview() {
    setHtml('loading');
    const x = await notify({ kind: 'preview', subject, text, heading: subject, ...cta }) as { html?: string; reason?: string };
    if (x.html) setHtml(x.html); else { setHtml(''); setNote(x.reason ?? 'Could not load the preview.'); }
  }
  if (html) return <Dialog title="Email preview" onClose={() => setHtml('')} footer={<button className="btn" onClick={() => setHtml('')}>Back to the message</button>}>
    {html === 'loading' ? <Loading /> : <iframe className="emailframe" title="Email preview" srcDoc={html} sandbox="" />}</Dialog>;
  return <Dialog title={`Email ${r.name}`} onClose={close}
    footer={sent ? <button className="btn" onClick={onClose}>Done</button> : <><button className="btn ghost" disabled={!ready || busy} onClick={preview}>Preview</button>
      <ScheduleLater disabled={!ready || busy} what={`This email goes to ${r.email}.`} onPick={later} />
      <button className="btn" disabled={!ready || busy} onClick={send}>{busy ? 'Sending…' : 'Send email'}</button></>}>
    <div className="form">
      <div className="small full">To <b>{r.email}</b>{items && <> · {items}</>}</div>
      {!sent && <>
        <div className="field full"><label htmlFor="eb-s">Subject</label><input id="eb-s" maxLength={120} value={subject} onChange={e => setSubject(e.target.value)} /></div>
        <div className="field full"><label htmlFor="eb-m">Message</label><FormatText id="eb-m" rows={8} value={text} onChange={setText} /></div>
        <label className="row full" style={{ gap: 8 }}><input type="checkbox" checked={link} onChange={e => setLink(e.target.checked)} /> Add a "View your order" button</label></>}
      {note && <div className="notice full" role="status"><p>{note}</p></div>}
    </div>
  </Dialog>;
}
