import { useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { useLookups } from '../../../lib/lookups';
import { notify, sendEmail } from '../../../lib/notify';
import Loading from '../../../components/Loading';
import Dialog from '../../../components/Dialog';
import FormatText from '../../../components/FormatBar';
import ScheduledList, { ScheduleLater } from '../../../components/Scheduler';
import { mailPayload, scheduleSend, toLocal, whenText } from '../../../lib/scheduledSends';
import { ANNOUNCE_KEY, AnnouncementCard, isLive, parseAnnouncement, type Announcement } from '../../../public/ShopNotice';

const SHOP_LINK = { ctaLabel: 'Visit the shop', ctaUrl: 'https://app.shero.com.ph/shop' };
const real = (e?: string | null) => !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !/\.local$/i.test(e);

// One announcement (e.g. "The shop is on Christmas break"): post it on the shop, email it, or both.
export default function ShopAnnounce() {
  const L = useLookups();
  const { data, error, refresh } = useLoad('shop-announce', async () => {
    const [s, o] = await Promise.all([supabase.from('app_settings').select('value').eq('key', ANNOUNCE_KEY).maybeSingle(), supabase.from('merch_orders').select('email').limit(5000)]);
    if (s.error || o.error) throw new Error((s.error ?? o.error)!.message);
    return { cur: parseAnnouncement(s.data?.value), buyers: [...new Set((o.data ?? []).map(x => String(x.email ?? '').trim().toLowerCase()).filter(real))] };
  });
  const [draft, setDraft] = useState<Partial<Announcement>>({});
  const [who, setWho] = useState({ buyers: true, members: false });
  const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const [look, setLook] = useState(false); const [html, setHtml] = useState(''); const [rk, setRk] = useState(0);
  if (!data || !L.data) return <Loading error={error} />;
  const cur = data.cur, live = isLive(cur);
  const v: Announcement = { id: '', title: '', message: '', until: '', pauseDispatch: false, ...(live ? cur : {}), ...draft };
  const set = (x: Partial<Announcement>) => { setDraft(d => ({ ...d, ...x })); setNote(''); };
  const members = [...new Set(L.data.students.filter(s => s.active).flatMap(s => [...(s.guardian_emails ?? []), ...(s.student_emails ?? [])]).map(e => e.trim().toLowerCase()).filter(real))];
  const to = [...new Set([...(who.buyers ? data.buyers : []), ...(who.members ? members : [])])];

  async function save(value: string, ok: string) {
    setBusy(true); setNote('');
    const { error } = await supabase.from('app_settings').upsert({ key: ANNOUNCE_KEY, value });
    setBusy(false);
    if (error) return setNote(error.message);
    setDraft({}); setNote(ok); refresh();
  }
  const post = () => save(JSON.stringify({ ...v, title: v.title.trim(), id: String(Date.now()) }), 'Posted. Everyone who opens the shop sees it now.');
  const takeDown = () => { if (confirm('Take this announcement off the shop?')) save('', 'Taken down. The shop is back to normal.'); };
  async function email() {
    if (!confirm(`Email "${v.title.trim()}" to ${to.length} people now? This can't be undone.`)) return;
    setBusy(true); setNote('Sending…');
    const subject = v.title.trim();
    const r = await sendEmail(to, subject, v.message, { heading: subject, ...SHOP_LINK });
    if (r === 'sent') await supabase.from('email_blasts').insert({ subject, heading: subject, body: v.message, cta_label: SHOP_LINK.ctaLabel, cta_url: SHOP_LINK.ctaUrl, recipients: to, student_ids: [] });
    setBusy(false);
    setNote(r === 'sent' ? `Emailed to ${to.length} people. You'll find it in Feed → Emails → Sent emails.` : r === 'opened' ? 'Opened in your email app.' : r);
  }
  async function postLater(iso: string) {
    if (v.until && v.until < toLocal(iso).slice(0, 10)) throw new Error('The last day to show it is before that time.');
    await scheduleSend({ kind: 'shop', title: v.title.trim(), send_at: iso, payload: { announcement: { ...v, title: v.title.trim(), id: '' } } });
    setRk(k => k + 1); setNote(`The pop-up is scheduled for ${whenText(iso)}.`);
  }
  async function emailLater(iso: string) {
    const subject = v.title.trim();
    await scheduleSend({ kind: 'email', title: subject, send_at: iso, payload: { email: await mailPayload({ subject, text: v.message, ...SHOP_LINK, to }) } });
    setNote(`The email is scheduled for ${whenText(iso)}, to ${to.length} people. You can change or cancel it in Feed → Scheduled.`);
  }
  async function previewEmail() {
    setHtml('loading');
    const r = await notify({ kind: 'preview', subject: v.title, text: v.message, heading: v.title, ...SHOP_LINK }) as { html?: string; reason?: string };
    setHtml(r.html ?? 'error:' + (r.reason ?? 'Could not load the preview.'));
  }
  const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return <>
    {live && <div className="notice"><b>On the shop now: {cur!.title}</b><p>{cur!.until ? `Comes down by itself after ${day(cur!.until)}.` : 'Stays until you take it down.'}</p>
      <button className="btn ghost sm" disabled={busy} onClick={takeDown}>Take it down</button></div>}
    <ScheduledList key={rk} kind="shop" />
    <div className="card">
      <b>{live ? 'Edit the announcement' : 'New announcement'}</b>
      <div className="field"><label htmlFor="an-t">Title</label><input id="an-t" maxLength={80} value={v.title} onChange={e => set({ title: e.target.value })} placeholder="e.g. The shop is on Christmas break" /></div>
      <div className="field"><label htmlFor="an-m">Message</label><FormatText id="an-m" rows={4} value={v.message} onChange={x => set({ message: x })} /></div>
      <div className="field"><label htmlFor="an-u">Last day to show it (optional)</label><input id="an-u" type="date" value={v.until} onChange={e => set({ until: e.target.value })} /></div>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!v.pauseDispatch} onChange={e => set({ pauseDispatch: e.target.checked })} /> Hide the "We ship every Friday" notice while this is up</label>
    </div>
    <div className="card">
      <b>Post on the shop</b>
      <div className="small">It pops up once for each person who opens the shop, then stays as a banner at the top. People can still order while it is up.</div>
      <div className="btns"><button className="btn" disabled={busy || !v.title.trim()} onClick={post}>{live ? 'Post the changes' : 'Post on the shop'}</button>
        <ScheduleLater disabled={busy || !v.title.trim()} what={`"${v.title.trim()}" pops up on the shop at this time.${live ? ' It replaces the one showing now.' : ''}`} onPick={postLater} />
        <button className="btn ghost" disabled={!v.title.trim()} onClick={() => setLook(true)}>Preview pop-up</button></div>
    </div>
    <div className="card">
      <b>Email it</b>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={who.buyers} onChange={e => setWho({ ...who, buyers: e.target.checked })} /> Shop customers ({data.buyers.length})</label>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={who.members} onChange={e => setWho({ ...who, members: e.target.checked })} /> Members and families ({members.length})</label>
      <div className="btns"><button className="btn" disabled={busy || !v.title.trim() || !v.message.trim() || !to.length} onClick={email}>Send email to {to.length}</button>
        <ScheduleLater disabled={busy || !v.title.trim() || !v.message.trim() || !to.length} what={`"${v.title.trim()}" goes to the ${to.length} people on the lists now.`} onPick={emailLater} />
        <button className="btn ghost" disabled={!v.title.trim()} onClick={previewEmail}>Preview email</button></div>
      <div className="small">People don't see each other's addresses. Someone on both lists gets one email.</div>
    </div>
    {note && <div className="notice" role="status"><p>{note}</p></div>}
    {look && <div className="offer-scrim" onClick={() => setLook(false)}><AnnouncementCard a={v} onClose={() => setLook(false)} /></div>}
    {html && <Dialog title="Email preview" onClose={() => setHtml('')}>{html === 'loading' ? <Loading /> : html.startsWith('error:') ? <div className="notice change"><p>{html.slice(6)}</p></div>
      : <iframe className="emailframe" title="Email preview" srcDoc={html} sandbox="" />}</Dialog>}
  </>;
}
