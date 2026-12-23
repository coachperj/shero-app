import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase } from '../../../lib/supabase';
import { notify, sendEmail } from '../../../lib/notify';
import { useLoad } from '../../../lib/useQuery';
import { manilaToday } from '../../../lib/format';
import { useLookups, slotLabel } from '../../../lib/lookups';
import Records, { Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab, useView, Views, type Alias } from '../../../components/SubTabs';
import Loading from '../../../components/Loading';
import Dialog from '../../../components/Dialog';
import Feed, { PostCard, photoUrl, type Post } from '../../../components/Feed';
import { F } from '../fields';
import FormatText, { stripMarks } from '../../../components/FormatBar';
import ScheduledList, { ScheduleLater } from '../../../components/Scheduler';
import { changeSend, checkWhen, mailPayload, scheduleSend, toIso, whenText } from '../../../lib/scheduledSends';

const TABS = ['Posts', 'Emails', 'Scheduled'];
const PV = ['Manage posts', 'How the feed looks'], EV = ['New email', 'Sent emails'];
// Old tab names still open the right place.
const ALIAS: Alias = { Feed: ['Posts', 'How the feed looks'], 'Manage posts': ['Posts', 'Manage posts'], Announcements: ['Posts', 'Manage posts'], 'Email blast': ['Emails', 'New email'], 'Email blasts': ['Emails', 'New email'], 'Sent emails': ['Emails', 'Sent emails'] };
// New posts go to the bell (and phones) of whoever the post is for.
const notifyPost = (r: Row) => notify({ kind: 'push', roles: r.audience === 'Coaches' ? ['coach'] : r.audience === 'Members' ? ['member'] : ['member', 'coach'],
  title: r.title, body: String(r.message).slice(0, 140), url: r.audience === 'Coaches' ? '/coach/feed' : '/member/feed' });

// Emails a post to everyone it is for (members' families, coaches, or both).
const emailPost = (r: Row) => notify({ kind: 'post-email', id: r.id }) as Promise<{ ok?: boolean; sent?: number; reason?: string }>;
let wantEmail = false, when = '';
// The email of a post, with the same button "Email everyone" uses.
const postMail = (r: Row) => mailPayload({ subject: r.title, text: r.message, photo: r.photo_path || undefined,
  ...(/^https?:\/\//.test(r.link_url ?? '') ? { ctaLabel: 'Open link', ctaUrl: r.link_url } : { ctaLabel: 'See it in the app', ctaUrl: `${location.origin}/${r.audience === 'Coaches' ? 'coach' : 'member'}/feed` }) });

// One place for news: posts show in the Feed of the members, coaches or everyone; email blasts go to the families you tick.
export default function FeedAdmin() {
  const [t, setT] = useSubTab(TABS, ALIAS);
  const [pv, setPv] = useView(PV, ALIAS);
  const [ev, setEv] = useView(EV, ALIAS);
  const [preview, setPreview] = useState<Post | null>(null);
  // Posts waiting for their time: post id → the scheduled row.
  const waiting = useLoad('sched-posts', async () => {
    const { data } = await supabase.from('scheduled_sends').select('id,ref_id,send_at,mail:payload->email->>subject').eq('kind', 'post').eq('status', 'Scheduled');
    return Object.fromEntries((data ?? []).map(x => [x.ref_id as string, { id: x.id as string, at: x.send_at as string, mail: !!x.mail }]));
  });
  return <>
    <div><div className="eyebrow">Feed</div><h2 className="h">{t === 'Posts' ? pv : t === 'Emails' ? ev : t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} />
    {t === 'Posts' && <Views views={PV} cur={pv} set={setPv} />}
    {t === 'Emails' && <Views views={EV} cur={ev} set={setEv} />}
    {t === 'Scheduled' && <ScheduledList onChange={waiting.refresh} />}
    {t === 'Posts' && pv === 'How the feed looks' && <><div className="small">How everyone sees the feed. You can react, reply and remove any comment. Add or edit posts in Manage posts.</div><Feed audience="All" moderator /></>}
    {t === 'Posts' && pv === 'Manage posts' && <>
      <Records table="family_announcements" title="Posts" fields={F.family_announcements} addLabel="New post" cacheKey="rec:posts"
        defaults={{ active: true, pinned: false, comments_enabled: true, audience: 'Everyone', start_date: manilaToday() }} order={[{ col: 'pinned', asc: false }, { col: 'start_date', asc: false }, { col: 'created_at', asc: false }]}
        search={r => [r.title, r.message, r.audience].join(' ')}
        beforeSave={async (r, isNew) => { const { _email, _when, ...rest } = r; wantEmail = isNew && !!_email; when = isNew && _when ? String(_when) : '';
          if (when) { const bad = checkWhen(when); if (bad) throw new Error('Schedule for later: ' + bad); if (rest.end_date && rest.end_date < when.slice(0, 10)) throw new Error('"Show until" is before the scheduled time.'); Object.assign(rest, { active: false, start_date: when.slice(0, 10) }); }
          return isNew ? { ...rest, created_by: (await supabase.auth.getUser()).data.user?.email } : rest; }}
        afterSave={async (r, isNew) => {
          if (isNew && when) {
            const at = toIso(when), mail = wantEmail; when = ''; wantEmail = false;
            try { await scheduleSend({ kind: 'post', title: r.title, send_at: at, ref_id: r.id, payload: mail ? { email: await postMail(r) } : {} }); alert(`Scheduled for ${whenText(at)}${mail ? ', with an email' : ''}.`); }
            catch (e) { alert(`The post is saved but hidden, and it was NOT scheduled: ${e instanceof Error ? e.message : e}`); }
            return waiting.refresh();
          }
          // A waiting post was edited: its email changes too.
          const w = isNew ? undefined : waiting.data?.[r.id];
          if (w) try { await changeSend(w.id, { title: r.title, ...(w.mail ? { payload: { email: await postMail(r) } } : {}) }); } catch (e) { alert(`The post is saved, but its scheduled email was not updated: ${e instanceof Error ? e.message : e}`); }
          if (isNew && r.active && r.start_date <= manilaToday()) notifyPost(r);
          if (isNew && wantEmail) { wantEmail = false; const x = await emailPost(r); alert(x.ok ? `Posted, and emailed to ${x.sent} people.` : `Posted, but the email did not send: ${x.reason ?? 'unknown error'}`); }
        }}
        actions={r => r.active ? <>
          <button className="btn ghost sm" onClick={() => setPreview(r as Post)}>Preview</button>
          <button className="btn ghost sm" onClick={async () => { const x = await notifyPost(r); alert(x.pushed != null ? `Sent. It's in everyone's notifications, and ${x.pushed} phones got an alert.` : (x.reason ?? 'Could not send.')); }}>Notify again</button>
          <button className="btn ghost sm" onClick={async () => { if (!confirm(`Email "${r.title}" to everyone it is for (${r.audience})?`)) return; const x = await emailPost(r); alert(x.ok ? `Emailed to ${x.sent} people.` : (x.reason ?? 'Could not send.')); }}>Email everyone</button>
          {r.audience !== 'Coaches' && <Link className="btn ghost sm" to={`?t=Emails&v=New+email&subject=${encodeURIComponent(r.title)}&body=${encodeURIComponent(r.message)}`}>Email some families</Link>}</> : null}
        columns={[
          { label: 'Date', render: r => r.start_date, className: 'nowrap' },
          { label: 'Post', render: r => <div style={{ minWidth: 220 }}><b>{r.pinned ? '📌 ' : ''}{r.title}</b><div className="muted">{String(r.message).slice(0, 90)}</div></div> },
          { label: 'For', render: r => r.audience },
          { label: 'Comments', render: r => r.comments_enabled === false ? 'Off' : 'On' },
          { label: 'Status', render: r => r.active ? <Status s={r.end_date && r.end_date < manilaToday() ? 'Ended' : 'Active'} /> : waiting.data?.[r.id] ? <><Status s="Scheduled" /><div className="muted small">{whenText(waiting.data[r.id].at)}</div></> : <Status s="Hidden" /> },
        ]} />
      {preview && <Dialog title="How it looks in the Feed" onClose={() => setPreview(null)}><PostCard n={preview} showAudience /></Dialog>}
    </>}
    {t === 'Emails' && ev === 'New email' && <EmailBlasts />}
    {t === 'Emails' && ev === 'Sent emails' && <SentBlasts />}
  </>;
}

// Search or filter students, tick who gets it, then send the branded email (everyone BCC).
function EmailBlasts() {
  const [sp] = useSearchParams();
  const L = useLookups();
  const { data } = useLoad('blast', async () => {
    const [r, b] = await Promise.all([supabase.from('student_roster').select('student_id,slot_id,end_date'), supabase.from('billing_plans').select('student_id,package_id,active')]);
    return { roster: r.data ?? [], plans: b.data ?? [] };
  });
  const [cls, setCls] = useState(''); const [pkg, setPkg] = useState(''); const [find, setFind] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [subject, setSubject] = useState(sp.get('subject') ?? ''); const [body, setBody] = useState(sp.get('body') ?? '');
  const [note, setNote] = useState('');
  const [pv, setPv] = useState('');
  const [photo, setPhoto] = useState('');
  const [upl, setUpl] = useState(false);
  const [toFeed, setToFeed] = useState(false);
  const [heading, setHeading] = useState(''); const [ctaLabel, setCtaLabel] = useState(''); const [ctaUrl, setCtaUrl] = useState('');
  const today = manilaToday();
  const rows = useMemo(() => {
    if (!L.data || !data) return [];
    return L.data.students.filter(s => s.active).map(s => ({
      s, classes: data.roster.filter(r => r.student_id === s.id && (!r.end_date || r.end_date >= today)).map(r => r.slot_id),
      pkgs: data.plans.filter(p => p.student_id === s.id && p.active).map(p => p.package_id),
    })).filter(x => (!cls || x.classes.includes(cls)) && (!pkg || x.pkgs.includes(pkg))
      && (!find.trim() || (x.s.name + ' ' + [...x.s.guardian_emails, ...x.s.student_emails].join(' ')).toLowerCase().includes(find.trim().toLowerCase())));
  }, [L.data, data, cls, pkg, today, find]);
  if (!L.data || !data) return <Loading />;
  const emails = [...new Set(L.data.students.filter(s => sel.includes(s.id)).flatMap(s => [...s.guardian_emails, ...s.student_emails]).map(e => e.toLowerCase()))];
  const send = async () => {
    setNote('Sending…');
    const cta = ctaLabel && /^https?:\/\//.test(ctaUrl) ? { ctaLabel, ctaUrl } : {};
    const r = await sendEmail(emails, subject, body, { heading: heading || subject, ...(photo ? { photo } : {}), ...cta });
    if (r === 'sent') await supabase.from('email_blasts').insert({ subject, heading: heading || null, body, photo: photo || null, cta_label: 'ctaLabel' in cta ? ctaLabel : null, cta_url: 'ctaUrl' in cta ? ctaUrl : null, recipients: emails, student_ids: sel });
    let posted = '';
    if (r === 'sent' && toFeed) {
      const { error } = await supabase.from('family_announcements').insert({ title: heading || subject, message: body, photo_path: photo || null, link_url: 'ctaUrl' in cta ? ctaUrl : null,
        audience: 'Members', start_date: manilaToday(), active: true, pinned: false, comments_enabled: true, created_by: (await supabase.auth.getUser()).data.user?.email ?? 'SHERO' });
      posted = error ? ` It was not posted in the Feed: ${error.message}` : ' Also posted in the Feed.';
    }
    setNote((r === 'sent' ? `Sent to ${emails.length} contacts. You'll find it under Sent emails.` : r === 'opened' ? 'Opened in your email app.' : r) + posted);
  };
  const schedule = async (iso: string) => {
    const cta = ctaLabel && /^https?:\/\//.test(ctaUrl) ? { ctaLabel, ctaUrl } : {};
    const email = await mailPayload({ subject, heading: heading || subject, text: body, photo: photo || undefined, ...cta, to: emails, student_ids: sel });
    await scheduleSend({ kind: 'email', title: subject, send_at: iso, payload: { email, ...(toFeed ? { post: { title: heading || subject, message: body, photo_path: photo || null, link_url: 'ctaUrl' in cta ? ctaUrl : null, audience: 'Members', active: true, pinned: false, comments_enabled: true } } : {}) } });
    setNote(`Scheduled for ${whenText(iso)}, to ${emails.length} email contact${emails.length === 1 ? "" : "s"}. You can change or cancel it under Scheduled.`);
  };
  const preview = async () => {
    setPv('loading');
    const r = await notify({ kind: 'preview', subject, text: body, heading: heading || subject, ...(photo ? { photo } : {}), ...(ctaLabel && /^https?:\/\//.test(ctaUrl) ? { ctaLabel, ctaUrl } : {}) }) as { ok?: boolean; html?: string; reason?: string };
    setPv(r.html ?? 'error:' + (r.reason ?? 'Could not load the preview.'));
  };
  const open = () => { location.href = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(stripMarks(body))}`; };
  return <>
    <div className="card">
      <b>Message</b>
      <div className="field"><label htmlFor="bs">Subject</label><input id="bs" value={subject} onChange={e => setSubject(e.target.value)} /></div>
      <div className="field"><label htmlFor="bh">Headline in the email (optional, the subject is used if blank)</label><input id="bh" value={heading} onChange={e => setHeading(e.target.value)} placeholder="e.g. Belt testing is on Dec 14!" /></div>
      <div className="field"><label htmlFor="bp">Photo (optional, shows at the top of the email)</label>
        <div className="row">{photo ? <img src={photoUrl(photo)} alt="" className="thumb lg" /> : <div className="thumb lg" />}
          <input id="bp" type="file" accept="image/png,image/jpeg,image/webp" disabled={upl} onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
            if (file.size > 5 * 1024 * 1024) return alert('Use a photo under 5 MB.');
            setUpl(true);
            const path = `email/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
            const { error } = await supabase.storage.from('merch').upload(path, file, { contentType: file.type });
            setUpl(false); if (error) return alert(error.message); setPhoto(path);
          }} />{upl && <span className="small">Uploading…</span>}{photo && <button className="btn ghost sm" onClick={() => setPhoto('')}>Remove photo</button>}</div></div>
      <div className="field"><label htmlFor="bb">Message</label><FormatText id="bb" value={body} onChange={setBody} /></div>
      <div className="form">
        <div className="field"><label htmlFor="bcl">Button text (optional)</label><input id="bcl" value={ctaLabel} onChange={e => setCtaLabel(e.target.value)} placeholder="e.g. Sign up now" /></div>
        <div className="field"><label htmlFor="bcu">Button link</label><input id="bcu" type="url" value={ctaUrl} onChange={e => setCtaUrl(e.target.value)} placeholder="https://…" /></div>
      </div>
      <div className="small">"Send from SHERO" sends the branded email: SHERO header and logo, your headline, message and button, and the studio footer.</div>
      <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={toFeed} onChange={e => setToFeed(e.target.checked)} /> Also post this in the Feed for members (title, message, photo and link)</label>
      <div className="btns"><button className="btn ghost" disabled={!subject && !body} onClick={preview}>Preview email</button></div>
    </div>
    <div className="card">
      <b>Recipients</b>
      <div className="toolbar">
        <input className="search" type="search" placeholder="Search students or emails" value={find} onChange={e => setFind(e.target.value)} aria-label="Search students" />
        <select className="search" value={cls} onChange={e => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>
          {L.data.slots.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{slotLabel(s)}</option>)}</select>
        <select className="search" value={pkg} onChange={e => setPkg(e.target.value)} aria-label="Package"><option value="">All packages</option>
          {L.data.packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button className="btn ghost sm" onClick={() => setSel([...new Set([...sel, ...rows.map(x => x.s.id)])])}>Tick all shown</button>
        <button className="btn ghost sm" onClick={() => setSel([])}>Clear</button>
      </div>
      <div className="small">{sel.length} students ticked · {emails.length} email contacts{sel.length ? ' · ticked students stay ticked when you search' : ''}</div>
      <div className="tblwrap"><table className="tbl"><thead><tr><th /><th>Student</th><th>Classes</th><th>Emails</th></tr></thead><tbody>
        {rows.length === 0 && <tr><td colSpan={4} className="muted">No students match.</td></tr>}
        {rows.map(x => <tr key={x.s.id}><td><input type="checkbox" checked={sel.includes(x.s.id)} aria-label={'Select ' + x.s.name}
          onChange={e => setSel(e.target.checked ? [...sel, x.s.id] : sel.filter(i => i !== x.s.id))} /></td>
          <td>{x.s.name}</td><td className="muted">{x.classes.map(c => L.data!.slots.find(s => s.id === c)?.class_name).filter(Boolean).join(', ')}</td>
          <td className="muted">{[...x.s.guardian_emails, ...x.s.student_emails].join(', ')}</td></tr>)}
      </tbody></table></div>
      <div className="btns"><button className="btn" disabled={!emails.length || !subject} onClick={send}>Send from SHERO</button><ScheduleLater disabled={!emails.length || !subject || !body} what={`"${subject}" goes to the ${emails.length} email contact${emails.length === 1 ? "" : "s"} ticked now.${toFeed ? ' It is also posted in the Feed then.' : ''}`} onPick={schedule} /><button className="btn ghost" disabled={!emails.length} onClick={open}>Open in my email app</button>{note && <span className="small" role="status">{note}</span>}
        <button className="btn ghost" disabled={!emails.length} onClick={() => navigator.clipboard.writeText(emails.join(', '))}>Copy emails</button></div>
      <div className="small">Everyone is sent as BCC, so families don't see each other's addresses.</div>
    </div>
    {pv && <Dialog title={'Preview · ' + (subject || 'No subject')} onClose={() => setPv('')}
      footer={<><span className="small grow">{emails.length ? `Will go to ${emails.length} contacts.` : 'Tick some students first.'}</span><button className="btn ghost" onClick={() => setPv('')}>Keep editing</button>
        <button className="btn" disabled={!emails.length || !subject} onClick={() => { setPv(''); send(); }}>Send now</button></>}>
      {pv === 'loading' ? <Loading /> : pv.startsWith('error:') ? <div className="notice change"><p>{pv.slice(6)}</p></div>
        : <iframe className="emailframe" title="Email preview" srcDoc={pv} sandbox="" />}
    </Dialog>}
  </>;
}

type Blast = { id: string; sent_at: string; sent_by: string | null; subject: string | null; heading: string | null; body: string | null; cta_label: string | null; cta_url: string | null; photo: string | null; recipients: string[]; student_ids: string[] };

// Every email blast sent from the app, newest first. Open one to see the email and who it went to.
function SentBlasts() {
  const L = useLookups();
  const { data, error } = useLoad('blasts-sent', async () => {
    const r = await supabase.from('email_blasts').select('*').order('sent_at', { ascending: false }).limit(200);
    if (r.error) throw r.error; return (r.data ?? []) as Blast[];
  });
  const [open, setOpen] = useState<Blast | null>(null);
  const [html, setHtml] = useState('');
  const [q, setQ] = useState('');
  async function view(b: Blast) {
    setOpen(b); setHtml('loading');
    const r = await notify({ kind: 'preview', subject: b.subject ?? '', text: b.body ?? '', heading: b.heading || b.subject || '', ...(b.photo ? { photo: b.photo } : {}), ...(b.cta_label && b.cta_url ? { ctaLabel: b.cta_label, ctaUrl: b.cta_url } : {}) }) as { html?: string; reason?: string };
    setHtml(r.html ?? 'error:' + (r.reason ?? 'Could not load the email.'));
  }
  if (!data) return <Loading error={error} />;
  const when = (d: string) => new Date(d).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
  const list = data.filter(b => !q.trim() || ((b.subject ?? '') + ' ' + b.recipients.join(' ')).toLowerCase().includes(q.trim().toLowerCase()));
  return <>
    <div className="toolbar"><input className="search" type="search" placeholder="Search subject or email" value={q} onChange={e => setQ(e.target.value)} aria-label="Search sent emails" /></div>
    <div className="card flush">{list.length === 0 ? <div className="empty">{data.length ? 'No sent email matches.' : 'No email blasts sent yet. Blasts sent with "Send from SHERO" show here.'}</div> :
      <div className="list">{list.map(b => <button key={b.id} className="item" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0, font: 'inherit', cursor: 'pointer' }} onClick={() => view(b)}>
        <div className="grow"><div className="title wrap">{b.subject || '(no subject)'}</div><div className="sub">{when(b.sent_at)}{b.sent_by ? ' · by ' + b.sent_by : ''}</div></div>
        <span className="pill">{b.recipients.length} sent</span><span className="chev">›</span></button>)}</div>}</div>
    {open && <Dialog title={open.subject || 'Sent email'} onClose={() => setOpen(null)} footer={<><span className="grow" /><button className="btn" onClick={() => setOpen(null)}>Done</button></>}>
      <div className="small">Sent {when(open.sent_at)}{open.sent_by ? ' by ' + open.sent_by : ''} to {open.recipients.length} contacts (BCC).</div>
      {html === 'loading' ? <Loading /> : html.startsWith('error:') ? <div className="notice change"><p>{html.slice(6)}</p></div> : <iframe className="emailframe" title="Sent email" srcDoc={html} sandbox="" />}
      <details><summary className="small">Recipients ({open.recipients.length})</summary>
        {open.student_ids.length > 0 && L.data && <div className="small" style={{ marginTop: 6 }}><b>Students:</b> {open.student_ids.map(id => L.data!.students.find(s => s.id === id)?.name ?? id).join(', ')}</div>}
        <div className="small muted" style={{ marginTop: 6, wordBreak: 'break-word' }}>{open.recipients.join(', ')}</div></details>
    </Dialog>}
  </>;
}
