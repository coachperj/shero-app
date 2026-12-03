import { useMemo, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { notify, sendEmail } from '../../../lib/notify';
import { useLoad } from '../../../lib/useQuery';
import { beltColor, manilaToday, peso } from '../../../lib/format';
import { useLookups, slotLabel } from '../../../lib/lookups';
import Records, { studentName, Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab } from '../../../components/SubTabs';
import Loading from '../../../components/Loading';
import { F } from '../fields';

const TABS = ['Students', 'Registrations', 'Family requests', 'Announcements', 'Roster', 'Attendance', 'Notes', 'Email blasts', 'Packages', 'Bookings'];

export default function Members() {
  const [t, setT] = useSubTab(TABS);
  return <>
    <div><div className="eyebrow">Members</div><h2 className="h">{t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} />
    {t === 'Students' && <Records table="students" title="Student profiles" fields={F.students} addLabel="Student" cacheKey="rec:students"
      defaults={{ active: true, guardian_emails: [], student_emails: [] }} order={[{ col: 'name' }]}
      search={r => r.name + (r.guardian_emails ?? []).join(' ')}
      columns={[
        { label: 'Student', render: r => <b>{r.name}</b> },
        { label: 'Belt', render: r => r.belt ? <span className={'belt ' + beltColor(r.belt)}>{r.belt}</span> : '' },
        { label: 'Guardian emails', render: r => <span className="muted">{(r.guardian_emails ?? []).join(', ')}</span> },
        { label: 'Active', render: r => r.active ? <Status s="Yes" /> : <Status s="No" /> },
      ]} />}
    {t === 'Registrations' && <Records table="registration_requests" title="Registrations" fields={F.registration_requests} noAdd
      order={[{ col: 'submitted_at', asc: false }]} empty="No registrations yet. New sign-ups from the registration form land here."
      search={r => [r.first_name, r.last_name, r.email, r.package, r.status].join(' ')}
      actions={(r, reload) => r.status === 'Pending' || r.status === 'Processing' ? <>
        <button className="btn sm" onClick={() => approveRegistration(r).then(reload)}>Approve</button>
        <button className="btn ghost sm" onClick={() => setStatus('registration_requests', r.id, 'Declined').then(reload)}>Decline</button></> : null}
      columns={[
        { label: 'Submitted', render: r => String(r.submitted_at).slice(0, 10), className: 'nowrap' },
        { label: 'Name', render: r => <b>{[r.first_name, r.last_name].filter(Boolean).join(' ') || r.athlete}</b> },
        { label: 'Email', render: r => r.email },
        { label: 'Package', render: r => r.package },
        { label: 'Classes', render: r => <span className="muted">{(r.preferred_class_labels ?? []).join(', ')}</span> },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Family requests' && <FamilyRequests />}
    {t === 'Announcements' && <Records table="family_announcements" title="Announcements to families" fields={F.family_announcements} addLabel="Announcement"
      defaults={{ active: true, pinned: false, start_date: manilaToday() }} order={[{ col: 'pinned', asc: false }, { col: 'start_date', asc: false }]}
      actions={r => r.active ? <button className="btn ghost sm" onClick={async () => {
        const x = await notify({ kind: 'push', roles: ['member'], title: r.title, body: String(r.message).slice(0, 140), url: '/member/home' });
        alert(x.pushed != null ? `Sent to ${x.pushed} phones with notifications on.` : (x.reason ?? 'Could not send.'));
      }}>Notify families</button> : null}
      columns={[
        { label: 'From', render: r => r.start_date, className: 'nowrap' },
        { label: 'Title', render: r => <b>{r.pinned ? '📌 ' : ''}{r.title}</b> },
        { label: 'Message', render: r => <span className="muted">{String(r.message).slice(0, 90)}</span> },
        { label: 'Until', render: r => r.end_date ?? '', className: 'nowrap' },
        { label: 'Status', render: r => r.active ? <Status s="Active" /> : <Status s="No" /> },
      ]} />}
    {t === 'Roster' && <Records table="student_roster" title="Class roster" fields={F.student_roster} addLabel="Add to class"
      defaults={{ start_date: manilaToday() }} order={[{ col: 'start_date', asc: false }]}
      search={(r, L) => studentName(L, r.student_id) + slotLabel(L.slots.find(s => s.id === r.slot_id))}
      columns={[
        { label: 'Student', render: (r, L) => <b>{studentName(L, r.student_id)}</b> },
        { label: 'Class', render: (r, L) => slotLabel(L.slots.find(s => s.id === r.slot_id)) },
        { label: 'From', render: r => r.start_date, className: 'nowrap' },
        { label: 'Until', render: r => r.end_date ?? 'Ongoing', className: 'nowrap' },
      ]} />}
    {t === 'Attendance' && <StudentAttendance />}
    {t === 'Notes' && <Records table="student_notes" title="Student and class notes" fields={F.student_notes} addLabel="Note"
      defaults={{ target_type: 'Student', date: manilaToday() }} order={[{ col: 'date', asc: false }]}
      search={(r, L) => r.note + studentName(L, r.target_id)}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'About', render: (r, L) => r.target_type === 'Student' ? studentName(L, r.target_id) || r.target_id : slotLabel(L.slots.find(s => s.id === r.target_id)) || r.target_id },
        { label: 'Note', render: r => r.note },
        { label: 'By', render: r => <span className="muted">{r.author}</span> },
      ]} beforeSave={async (r, isNew) => isNew ? { ...r, author: (await supabase.auth.getUser()).data.user?.email } : r} />}
    {t === 'Email blasts' && <EmailBlasts />}
    {t === 'Bookings' && <Records table="class_bookings" title="Class bookings" noAdd cacheKey="rec:bookings" order={[{ col: 'date', asc: false }]}
      fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Booked', 'Cancelled', 'No-show'] }]}
      empty="No class bookings yet. Families book from the calendar in the Member portal."
      search={r => [r.student_id, r.status, r.date].join(' ')}
      columns={[
        { label: 'Class date', render: r => r.date, className: 'nowrap' },
        { label: 'Student', render: (r, L) => studentName(L, r.student_id) },
        { label: 'Class', render: (r, L) => slotLabel(L.slots.find(s => s.id === r.slot_id)) },
        { label: 'Paid by', render: r => r.covered_by ? 'Package' : r.charge_id ? 'Invoice' : '' },
        { label: 'Booked by', render: r => <span className="muted">{r.booked_by}</span> },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Packages' && <Records table="packages" idKey="id" title="Packages" addLabel="Package" cacheKey="rec:packages" defaults={{ active: true }}
      order={[{ col: 'name' }]} search={r => [r.id, r.name, r.cadence].join(' ')}
      fields={[
        { key: 'id', label: 'Short code (no spaces, cannot change later)', required: true },
        { key: 'name', label: 'Name', required: true, full: true },
        { key: 'price_php', label: 'Price (₱)', type: 'number', required: true },
        { key: 'cadence', label: 'Billing (e.g. Monthly, Per session)' },
        { key: 'sessions_included', label: 'Sessions included (for the 3, 1 and 0 sessions-left emails)', type: 'number' },
        { key: 'details', label: 'Details shown on the registration form', type: 'textarea', full: true },
        { key: 'active', label: 'Offered', type: 'bool' },
      ]}
      columns={[
        { label: 'Package', render: r => <b>{r.name}</b> },
        { label: 'Price', render: r => peso(r.price_php), className: 'num' },
        { label: 'Billing', render: r => r.cadence },
        { label: 'Sessions', render: r => r.sessions_included ?? '', className: 'num' },
        { label: 'Offered', render: r => <Status s={r.active ? 'Yes' : 'No'} /> },
      ]} />}
  </>;
}

async function setStatus(table: string, id: string, status: string, col = 'status') {
  const { error } = await supabase.from(table).update({ [col]: status }).eq('id', id);
  if (error) alert(error.message);
}

// Approving a registration creates the student profile (as the old "Enroll" step did) and links the parent's email.
async function approveRegistration(r: Row) {
  const name = [r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' ') || r.athlete || r.email;
  let sid = r.student_id;
  if (!sid) {
    const { data, error } = await supabase.from('students').insert({ name, belt: r.belt, birth_date: r.birth_date, guardian_emails: [String(r.email).toLowerCase()],
      contact_name: r.contact, contact_mobile: r.mobile, emergency_name: r.emergency_name, emergency_mobile: r.emergency_mobile,
      emergency_relation: r.emergency_relation, active: true }).select('id').single();
    if (error) return alert(error.message);
    sid = data.id;
  }
  const start = r.preferred_start || manilaToday();
  if (r.preferred_class_ids?.length) await supabase.from('student_roster').insert(r.preferred_class_ids.map((slot_id: string) => ({ student_id: sid, slot_id, start_date: start })));
  await supabase.from('portal_access').upsert({ email: String(r.email).toLowerCase(), role: 'member', active: true }, { onConflict: 'email,role' });
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('registration_requests').update({ status: 'Enrolled', student_id: sid, reviewed_by: u.user?.email, reviewed_at: new Date().toISOString() }).eq('id', r.id);
}

function FamilyRequests() {
  return <>
    <Records table="family_link_requests" title="Parents asking to link a student" noAdd fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Pending', 'Approved', 'Declined'] }]}
      order={[{ col: 'submitted_at', asc: false }]} empty="No link requests."
      actions={(r, reload) => r.status === 'Pending' ? <>
        <button className="btn sm" disabled={!r.student_id} title={r.student_id ? '' : 'Edit the student first to match a profile'} onClick={async () => {
          const { data: s } = await supabase.from('students').select('guardian_emails').eq('id', r.student_id).single();
          const emails = [...new Set([...(s?.guardian_emails ?? []), String(r.email).toLowerCase()])];
          await supabase.from('students').update({ guardian_emails: emails }).eq('id', r.student_id);
          await supabase.from('portal_access').upsert({ email: String(r.email).toLowerCase(), role: 'member', active: true }, { onConflict: 'email,role' });
          await setStatus('family_link_requests', r.id, 'Approved'); reload();
        }}>Approve</button>
        <button className="btn ghost sm" onClick={() => setStatus('family_link_requests', r.id, 'Declined').then(reload)}>Decline</button></> : null}
      columns={[
        { label: 'Sent', render: r => String(r.submitted_at).slice(0, 10), className: 'nowrap' },
        { label: 'Parent email', render: r => r.email },
        { label: 'Student', render: (r, L) => studentName(L, r.student_id) || r.student_name },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />
    <Records table="family_class_requests" title="Class sign-ups" noAdd cacheKey="rec:fcr" fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Pending', 'Approved', 'Declined'] }]}
      order={[{ col: 'requested_at', asc: false }]} empty="No class sign-up requests."
      actions={(r, reload) => r.status === 'Pending' ? <>
        <button className="btn sm" onClick={async () => {
          if (r.slot_id) await supabase.from('student_roster').insert({ student_id: r.student_id, slot_id: r.slot_id, start_date: r.date || manilaToday(), end_date: r.date || null });
          await supabase.from('family_class_requests').update({ status: 'Approved', reviewed_at: new Date().toISOString() }).eq('id', r.id); reload();
        }}>Approve</button>
        <button className="btn ghost sm" onClick={() => setStatus('family_class_requests', r.id, 'Declined').then(reload)}>Decline</button></> : null}
      columns={[
        { label: 'Sent', render: r => String(r.requested_at).slice(0, 10), className: 'nowrap' },
        { label: 'Student', render: (r, L) => studentName(L, r.student_id) },
        { label: 'Class', render: (r, L) => r.class_name || slotLabel(L.slots.find(s => s.id === r.slot_id)) },
        { label: 'Date', render: r => r.date ?? 'Regular', className: 'nowrap' },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />
    <Records table="family_package_requests" title="Package requests" noAdd cacheKey="rec:fpr" fields={[{ key: 'status', label: 'Status', type: 'select', options: ['Pending', 'Approved', 'Declined'] }]}
      order={[{ col: 'requested_at', asc: false }]} empty="No package requests."
      actions={(r, reload) => r.status === 'Pending' ? <>
        <button className="btn sm" onClick={() => setStatus('family_package_requests', r.id, 'Approved').then(reload)}>Approve</button>
        <button className="btn ghost sm" onClick={() => setStatus('family_package_requests', r.id, 'Declined').then(reload)}>Decline</button></> : null}
      columns={[
        { label: 'Sent', render: r => String(r.requested_at).slice(0, 10), className: 'nowrap' },
        { label: 'Student', render: (r, L) => studentName(L, r.student_id) },
        { label: 'Package', render: (r, L) => L.packages.find(p => p.id === r.package_id)?.name ?? r.package_id },
        { label: 'Starts', render: r => r.effective_date ?? '', className: 'nowrap' },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />
    <div className="small">Approving a package request marks it approved; Finance then sets up the billing plan.</div>
  </>;
}

// Admin marks student attendance per class and date (coaches don't, for now).
function StudentAttendance() {
  const L = useLookups();
  const [date, setDate] = useState(manilaToday());
  const wd = new Date(date + 'T00:00:00Z').getUTCDay();
  const slots = (L.data?.slots ?? []).filter(s => s.active && s.day_of_week === wd);
  const [slot, setSlot] = useState('');
  const sid = slots.some(s => s.id === slot) ? slot : slots[0]?.id ?? '';
  const { data, refresh } = useLoad(`att:${date}:${sid}`, async () => {
    if (!sid) return { roster: [] as Row[], marks: [] as Row[] };
    const [r, m] = await Promise.all([
      supabase.from('student_roster').select('student_id,start_date,end_date').eq('slot_id', sid).lte('start_date', date),
      supabase.from('student_attendance').select('student_id,status').eq('slot_id', sid).eq('date', date),
    ]);
    return { roster: (r.data ?? []).filter(x => !x.end_date || x.end_date >= date), marks: m.data ?? [] };
  });
  if (!L.data) return <Loading />;
  async function mark(student_id: string, status: string) {
    const { error } = await supabase.from('student_attendance').upsert({ student_id, slot_id: sid, date, status }, { onConflict: 'student_id,slot_id,date' });
    if (error) alert(error.message); refresh();
  }
  return <>
    <div className="toolbar">
      <input type="date" className="search" value={date} onChange={e => setDate(e.target.value)} aria-label="Date" />
      <select className="search" value={sid} onChange={e => setSlot(e.target.value)} aria-label="Class">
        {slots.length ? slots.map(s => <option key={s.id} value={s.id}>{slotLabel(s)}</option>) : <option>No classes this day</option>}</select>
    </div>
    <div className="card flush">{!data ? <Loading /> : data.roster.length === 0 ? <div className="empty">No students on this class's roster yet. Add them under Roster.</div> :
      <div className="list">{data.roster.map(r => {
        const cur = data.marks.find(m => m.student_id === r.student_id)?.status;
        return <div className="item" key={r.student_id} style={{ flexWrap: 'wrap' }}>
          <div className="grow title">{studentName(L.data!, r.student_id)}</div>
          <div className="chips">{['Present', 'Late', 'Absent', 'Excused'].map(s =>
            <button key={s} className="chip" aria-pressed={cur === s} onClick={() => mark(r.student_id, s)}>{s}</button>)}</div>
        </div>;
      })}</div>}</div>
  </>;
}

// Pick families by class or package, then open an email to all of them (BCC) in your own mail app.
function EmailBlasts() {
  const L = useLookups();
  const { data } = useLoad('blast', async () => {
    const [r, b] = await Promise.all([supabase.from('student_roster').select('student_id,slot_id,end_date'), supabase.from('billing_plans').select('student_id,package_id,active')]);
    return { roster: r.data ?? [], plans: b.data ?? [] };
  });
  const [cls, setCls] = useState(''); const [pkg, setPkg] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [subject, setSubject] = useState(''); const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const [heading, setHeading] = useState(''); const [ctaLabel, setCtaLabel] = useState(''); const [ctaUrl, setCtaUrl] = useState('');
  const today = manilaToday();
  const rows = useMemo(() => {
    if (!L.data || !data) return [];
    return L.data.students.filter(s => s.active).map(s => ({
      s, classes: data.roster.filter(r => r.student_id === s.id && (!r.end_date || r.end_date >= today)).map(r => r.slot_id),
      pkgs: data.plans.filter(p => p.student_id === s.id && p.active).map(p => p.package_id),
    })).filter(x => (!cls || x.classes.includes(cls)) && (!pkg || x.pkgs.includes(pkg)));
  }, [L.data, data, cls, pkg, today]);
  if (!L.data || !data) return <Loading />;
  const emails = [...new Set(rows.filter(x => sel.includes(x.s.id)).flatMap(x => [...x.s.guardian_emails, ...x.s.student_emails]).map(e => e.toLowerCase()))];
  const send = async () => { setNote('Sending…'); const r = await sendEmail(emails, subject, body, { heading: heading || subject, ...(ctaLabel && /^https?:\/\//.test(ctaUrl) ? { ctaLabel, ctaUrl } : {}) }); setNote(r === 'sent' ? `Sent to ${emails.length} contacts.` : r === 'opened' ? 'Opened in your email app.' : r); };
  const open = () => { location.href = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; };
  return <>
    <div className="card">
      <b>Recipients</b>
      <div className="toolbar">
        <select className="search" value={cls} onChange={e => setCls(e.target.value)} aria-label="Class"><option value="">All classes</option>
          {L.data.slots.filter(s => s.active).map(s => <option key={s.id} value={s.id}>{slotLabel(s)}</option>)}</select>
        <select className="search" value={pkg} onChange={e => setPkg(e.target.value)} aria-label="Package"><option value="">All packages</option>
          {L.data.packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button className="btn ghost sm" onClick={() => setSel(rows.map(x => x.s.id))}>Select all matching</button>
        <button className="btn ghost sm" onClick={() => setSel([])}>Clear</button>
      </div>
      <div className="small">{sel.length} students selected · {emails.length} unique email contacts</div>
      <div className="tblwrap"><table className="tbl"><thead><tr><th /><th>Student</th><th>Classes</th><th>Emails</th></tr></thead><tbody>
        {rows.map(x => <tr key={x.s.id}><td><input type="checkbox" checked={sel.includes(x.s.id)} aria-label={'Select ' + x.s.name}
          onChange={e => setSel(e.target.checked ? [...sel, x.s.id] : sel.filter(i => i !== x.s.id))} /></td>
          <td>{x.s.name}</td><td className="muted">{x.classes.map(c => L.data!.slots.find(s => s.id === c)?.class_name).filter(Boolean).join(', ')}</td>
          <td className="muted">{[...x.s.guardian_emails, ...x.s.student_emails].join(', ')}</td></tr>)}
      </tbody></table></div>
    </div>
    <div className="card">
      <b>Message</b>
      <div className="field"><label htmlFor="bs">Subject</label><input id="bs" value={subject} onChange={e => setSubject(e.target.value)} /></div>
      <div className="field"><label htmlFor="bh">Headline in the email (optional, the subject is used if blank)</label><input id="bh" value={heading} onChange={e => setHeading(e.target.value)} placeholder="e.g. Belt testing is on Dec 14!" /></div>
      <div className="field"><label htmlFor="bb">Message</label><textarea id="bb" rows={6} value={body} onChange={e => setBody(e.target.value)} /></div>
      <div className="form">
        <div className="field"><label htmlFor="bcl">Button text (optional)</label><input id="bcl" value={ctaLabel} onChange={e => setCtaLabel(e.target.value)} placeholder="e.g. Sign up now" /></div>
        <div className="field"><label htmlFor="bcu">Button link</label><input id="bcu" type="url" value={ctaUrl} onChange={e => setCtaUrl(e.target.value)} placeholder="https://…" /></div>
      </div>
      <div className="small">"Send from SHERO" sends the branded email: SHERO header and logo, your headline, message and button, and the studio footer.</div>
      <div className="btns"><button className="btn" disabled={!emails.length || !subject} onClick={send}>Send from SHERO</button><button className="btn ghost" disabled={!emails.length} onClick={open}>Open in my email app</button>{note && <span className="small" role="status">{note}</span>}
        <button className="btn ghost" disabled={!emails.length} onClick={() => navigator.clipboard.writeText(emails.join(', '))}>Copy emails</button></div>
      <div className="small">Everyone is sent as BCC, so families don't see each other's addresses.</div>
    </div>
  </>;
}
