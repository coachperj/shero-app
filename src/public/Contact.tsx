import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { notify } from '../lib/notify';
import ImmersivePage from './Immersive';

const TOPICS = ['Classes and schedule', 'Trial class', 'Prices and packages', 'Studio rental', 'Shop and orders', 'Other'];

// "Contact us" for anyone, no account needed. The message is emailed to SHERO and listed in Admin.
export default function Contact() {
  const [v, setV] = useState<Record<string, string>>({ topic: TOPICS[0] });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setV(o => ({ ...o, [k]: e.target.value }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!v.name?.trim() || !v.email?.trim() || !v.message?.trim()) return setMsg('Please enter your name, email and message.');
    setBusy(true); setMsg('');
    const id = crypto.randomUUID();
    const { error } = await supabase.rpc('send_contact', { p_id: id, p_name: v.name, p_email: v.email, p_mobile: v.mobile ?? '', p_topic: v.topic, p_message: v.message });
    if (error) { setBusy(false); return setMsg(error.message); }
    await notify({ kind: 'contact', id }).catch(() => null);
    setBusy(false); setDone(true);
  }
  // ?embed: just the form, for putting inside another website (e.g. the Canva site).
  const embed = new URLSearchParams(location.search).has('embed');
  const body = <>
    {embed && <p className="small" style={{ margin: 0 }}>Questions about classes, trials, prices or renting the studio? Send us a message and we'll reply by email, usually within a day.</p>}
    {done ? <div className="notice ok" role="status"><b>Thank you! Your message is sent.</b><p>We emailed you a copy and will get back to you soon.</p></div> :
    <form className="card" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="field"><label htmlFor="c-name">Your name</label><input id="c-name" value={v.name ?? ''} onChange={set('name')} autoComplete="name" required /></div>
      <div className="field"><label htmlFor="c-email">Email</label><input id="c-email" type="email" value={v.email ?? ''} onChange={set('email')} autoComplete="email" required /></div>
      <div className="field"><label htmlFor="c-mobile">Viber number (optional)</label><input id="c-mobile" type="tel" value={v.mobile ?? ''} onChange={set('mobile')} autoComplete="tel" /></div>
      <div className="field"><label htmlFor="c-topic">Topic</label><select id="c-topic" value={v.topic} onChange={set('topic')}>{TOPICS.map(t => <option key={t}>{t}</option>)}</select></div>
      <div className="field"><label htmlFor="c-msg">Message</label><textarea id="c-msg" rows={5} value={v.message ?? ''} onChange={set('message')} required /></div>
      {msg && <p className="small" role="alert" style={{ margin: 0 }}>{msg}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
    </form>}
  </>;
  return embed ? <main className="view public" style={{ padding: 12 }}>{body}</main> : <ImmersivePage tab="Contact us" kicker="SHERO" title={<>Contact <em>us</em></>} lead="Questions about classes, trials, prices or renting the studio? Send us a message and we'll reply by email, usually within a day.">{body}</ImmersivePage>;
}
