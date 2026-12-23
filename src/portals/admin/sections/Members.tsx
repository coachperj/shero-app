import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Avatar from '../../../components/Avatar';
import { titleCase } from '../ClassList';
import { supabase } from '../../../lib/supabase';
import { useLoad } from '../../../lib/useQuery';
import { beltColor, manilaToday, peso } from '../../../lib/format';
import { notify } from '../../../lib/notify';
import { useLookups, slotLabel } from '../../../lib/lookups';
import Records, { studentName, Status, type Row } from '../../../components/Records';
import SubTabs, { useSubTab, useView, Views, type Alias } from '../../../components/SubTabs';
import Loading from '../../../components/Loading';
import { F } from '../fields';
import { readZip } from '../../../lib/unzip';
import Attendance from '../../../components/Attendance';
import MemberProfile from '../MemberProfile';
import { viewProof } from '../../../lib/viewProof';

const TABS = ['Members', 'Requests', 'Attendance'];
const MV = ['Students', 'Notes', 'Packages'];
const RVIEWS = ['Waiting', 'Registrations', 'Trials', 'Family requests', 'Messages'];
// Old tab names still open the right place (links in notifications and the overview).
const ALIAS: Alias = { Students: ['Members', 'Students'], Notes: ['Members', 'Notes'], Packages: ['Members', 'Packages'], Registrations: ['Requests', 'Registrations'], 'Family requests': ['Requests', 'Family requests'], Trials: ['Requests', 'Trials'], Messages: ['Requests', 'Messages'] };

// Everything waiting on SHERO, from every kind of request, with a count for the menu.
export async function waitingCounts() {
  const c = (tb: string, col: string, v: string[]) => supabase.from(tb).select('*', { count: 'exact', head: true }).in(col, v).then(r => r.count ?? 0);
  const [a, b, c2, d, tr, ms, pv, rn] = await Promise.all([c('registration_requests', 'status', ['Pending', 'Processing']), c('family_link_requests', 'status', ['Pending']), c('family_class_requests', 'status', ['Pending']), c('family_package_requests', 'status', ['Pending']), c('trial_bookings', 'status', ['For verification']), c('contact_messages', 'status', ['New']), c('private_classes', 'status', ['Pending']), c('studio_rentals', 'status', ['Pending', 'For verification'])]);
  return { Registrations: a, Trials: tr, 'Family requests': b + c2 + d, Messages: ms, 'Private classes': pv, 'Studio rentals': rn };
}
const WAIT: { k: string; label: string; to?: string }[] = [
  { k: 'Registrations', label: 'registrations to approve' }, { k: 'Trials', label: 'trial classes to confirm' },
  { k: 'Family requests', label: 'family requests' }, { k: 'Messages', label: 'new website messages' },
  { k: 'Private classes', label: 'private class requests', to: '/admin/schedule?t=Bookings&v=Private+classes' },
  { k: 'Studio rentals', label: 'studio rentals to confirm', to: '/admin/schedule?t=Bookings&v=Studio+rentals' },
];
function Waiting({ counts, open }: { counts?: Record<string, number>; open: (v: string) => void }) {
  const nav = useNavigate();
  if (!counts) return <Loading />;
  const list = WAIT.filter(w => counts[w.k] > 0);
  if (!list.length) return <div className="empty">Nothing waiting. All requests are handled.</div>;
  return <div className="list">{list.map(w => <div className="item" key={w.k}><div className="grow"><div className="title"><b>{counts[w.k]}</b> {w.label}</div></div>
    <button className="btn sm" onClick={() => w.to ? nav(w.to) : open(w.k)}>Open</button></div>)}</div>;
}

export default function Members() {
  const [t, setT] = useSubTab(TABS, ALIAS);
  const [rv, setRv] = useView(RVIEWS, ALIAS);
  const [mv, setMv] = useView(MV, ALIAS);
  const pend = useLoad('mem-pending', waitingCounts);
  const waiting = pend.data ? Object.values(pend.data).reduce((a, b) => a + b, 0) : 0;
  return <>
    <div><div className="eyebrow">Members</div><h2 className="h">{t === 'Requests' ? rv === 'Waiting' ? 'Requests' : rv : t === 'Members' && mv !== 'Students' ? mv : t}</h2></div>
    <SubTabs tabs={TABS} cur={t} set={setT} counts={{ Requests: waiting }} />
    {t === 'Requests' && <Views views={RVIEWS} cur={rv} set={setRv} counts={pend.data ? { ...pend.data, Waiting: waiting } : undefined} />}
    {t === 'Requests' && rv === 'Waiting' && <Waiting counts={pend.data ?? undefined} open={setRv} />}
    {t === 'Members' && <Views views={MV} cur={mv} set={setMv} />}
    {t === 'Members' && mv === 'Students' && <MemberList />}
    {t === 'Requests' && rv === 'Messages' && <Records table="contact_messages" title="Messages" fields={F.contact_messages} noAdd
      order={[{ col: 'created_at', asc: false }]} empty="No messages yet. People write in at app.shero.com.ph/contact."
      search={r => [r.name, r.email, r.mobile, r.topic, r.message, r.status].join(' ')}
      actions={(r, reload) => <>{r.status === 'New' && <button className="btn ghost sm" onClick={async () => { await supabase.from('contact_messages').update({ status: 'Replied' }).eq('id', r.id); reload(); pend.refresh(); }}>Mark replied</button>}
        <a className="btn ghost sm" href={`mailto:${r.email}?subject=${encodeURIComponent('Re: your message to SHERO')}`}>Reply</a></>}
      columns={[
        { label: 'Received', render: r => new Date(r.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }), className: 'nowrap' },
        { label: 'From', render: r => <><b>{r.name}</b><div className="muted">{r.email}{r.mobile ? ' · ' + r.mobile : ''}</div></> },
        { label: 'Message', render: r => <>{r.topic && <b>{r.topic}</b>}<div style={{ whiteSpace: 'pre-line' }}>{r.message}</div></> },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Requests' && rv === 'Trials' && <Records table="trial_bookings" title="Trial classes" fields={F.trial_bookings} noAdd
      order={[{ col: 'class_date', asc: false }]} empty="No trial bookings yet. Families book at app.shero.com.ph/trial."
      search={r => [r.student_name, r.guardian_name, r.email, r.mobile, r.status].join(' ')}
      actions={(r, reload) => <TrialActions r={r} done={() => { reload(); pend.refresh(); }} />}
      columns={[
        { label: 'Class', render: r => <><b>{r.class_date}</b><div className="muted">{r.class_label}</div></>, className: 'nowrap' },
        { label: 'Student', render: r => <><b>{r.student_name}</b>{r.birth_date && <div className="muted">Born {r.birth_date}</div>}</> },
        { label: 'Contact', render: r => <>{r.guardian_name && <div>{r.guardian_name}</div>}<div className="muted">{r.email} · {r.mobile}</div></> },
        { label: 'Paid', render: r => peso(r.amount_php), className: 'num' },
        { label: 'Status', render: r => <><Status s={r.status} />{r.needs_new_date && <div className="muted">Class cancelled · waiting for a new date</div>}{r.rescheduled_from && <div className="muted">Moved from {r.rescheduled_from}</div>}</> },
      ]} />}
    {t === 'Requests' && rv === 'Registrations' && <Records table="registration_requests" title="Registrations" fields={F.registration_requests} noAdd
      order={[{ col: 'submitted_at', asc: false }]} empty="No registrations yet. New sign-ups from the registration form land here."
      search={r => [r.first_name, r.last_name, r.email, r.package, r.status].join(' ')}
      actions={(r, reload) => <>{r.proof_path && <button className="btn ghost sm" onClick={() => viewProof(r.proof_path)}>Screenshot</button>}
      {r.status === 'Pending' || r.status === 'Processing' ? <>
        <button className="btn sm" onClick={() => confirm(r.proof_path ? `Confirm the ${peso(r.price_php ?? 0)} payment${r.payment_reference ? ' (ref ' + r.payment_reference + ')' : ''} and enroll? Check the screenshot first.` : r.package_id && Number(r.price_php) !== 0 ? `Enroll and email the first invoice${r.package ? ' for ' + r.package : ''}${r.price_php ? ' (' + peso(r.price_php) + ')' : ''} to ${r.email}?` : `Enroll ${r.email}'s student? No package was picked, so no invoice goes out.`) && approveRegistration(r).then(reload)}>Approve</button>
        <button className="btn ghost sm" onClick={() => setStatus('registration_requests', r.id, 'Declined').then(reload)}>Decline</button></> : null}</>}
      columns={[
        { label: 'Submitted', render: r => String(r.submitted_at).slice(0, 10), className: 'nowrap' },
        { label: 'Name', render: r => <b>{[r.first_name, r.last_name].filter(Boolean).join(' ') || r.athlete}</b> },
        { label: 'Email', render: r => r.email },
        { label: 'Package', render: r => <>{r.package}{r.proof_path && <div className="muted">Paid {r.price_php ? peso(r.price_php) : ''}{r.payment_date ? ' on ' + r.payment_date : ''}{r.payment_reference ? ' · ref ' + r.payment_reference : ''}</div>}</> },
        { label: 'Status', render: r => <Status s={r.status} /> },
      ]} />}
    {t === 'Requests' && rv === 'Family requests' && <FamilyRequests />}
    {t === 'Attendance' && <Attendance />}
    {t === 'Members' && mv === 'Notes' && <Records table="student_notes" title="Student and class notes" fields={F.student_notes} addLabel="Note"
      defaults={{ target_type: 'Student', date: manilaToday() }} order={[{ col: 'date', asc: false }]}
      search={(r, L) => r.note + studentName(L, r.target_id)}
      columns={[
        { label: 'Date', render: r => r.date, className: 'nowrap' },
        { label: 'About', render: (r, L) => r.target_type === 'Student' ? studentName(L, r.target_id) || r.target_id : slotLabel(L.slots.find(s => s.id === r.target_id)) || r.target_id },
        { label: 'Note', render: r => r.note },
        { label: 'By', render: r => <span className="muted">{r.author}</span> },
      ]} beforeSave={async (r, isNew) => isNew ? { ...r, author: (await supabase.auth.getUser()).data.user?.email } : r} />}
    {t === 'Members' && mv === 'Packages' && <Records table="packages" idKey="id" title="Packages" addLabel="Package" cacheKey="rec:packages" defaults={{ active: true }}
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

async function openDocs(paths: string[]) {
  await viewProof(paths, 'documents');
}

// One-time import of the Gymdesk documents export (documents.zip): each folder is a Gymdesk member ID.
function GymdeskDocs() {
  const [msg, setMsg] = useState('');
  async function run(file: File) {
    try {
      setMsg('Reading zip…');
      const entries = (await readZip(file)).filter(e => /\.pdf$/i.test(e.name));
      const { data: st, error } = await supabase.from('students').select('id,docs,merged_ids');
      if (error) throw new Error(error.message);
      const byGd = new Map<string, any>();
      (st ?? []).forEach(s => { byGd.set(s.id, s); (s.merged_ids ?? []).forEach((m: string) => byGd.set(m, s)); });
      let done = 0; const missing: string[] = []; const changed = new Map<string, Set<string>>();
      for (const e of entries) {
        const [folder, ...rest] = e.name.split('/');
        const s = byGd.get('gd-' + folder);
        if (!s) { missing.push(e.name); continue; }
        const path = `${s.id}/${rest.join('_').replace(/[^\w.\- ]+/g, '-')}`;
        const up = await supabase.storage.from('documents').upload(path, await e.data(), { contentType: 'application/pdf', upsert: true });
        if (up.error) throw new Error(e.name + ': ' + up.error.message);
        const set = changed.get(s.id) ?? new Set<string>(s.docs ?? []); set.add(path); changed.set(s.id, set);
        setMsg(`Uploaded ${++done} of ${entries.length}…`);
      }
      for (const [id, set] of changed) {
        const r = await supabase.from('students').update({ docs: [...set] }).eq('id', id);
        if (r.error) throw new Error(r.error.message);
      }
      setMsg(`Done: ${done} waivers attached to ${changed.size} students.` + (missing.length ? ` Not matched: ${missing.join(', ')}` : ''));
    } catch (err: any) { setMsg('Import stopped: ' + err.message); }
  }
  return <label className="btn ghost sm" title={msg || 'Attach the waivers from the Gymdesk documents export'}>
    {msg || 'Import Gymdesk waivers'}
    <input type="file" accept=".zip" hidden onChange={e => { const f = e.target.files?.[0]; if (f) run(f); e.target.value = ''; }} />
  </label>;
}

async function setStatus(table: string, id: string, status: string, col = 'status') {
  const { error } = await supabase.from(table).update({ [col]: status }).eq('id', id);
  if (error) alert(error.message);
}

// Approving a registration creates the student profile (as the old "Enroll" step did) and links the parent's email.
// An app sign-up's Lead (made automatically, inactive) folds into the real student once they're enrolled or linked.
async function mergeLead(email: string, sid: string) {
  await supabase.from('students').update({ merged_into: sid }).eq('member_status', 'Lead').eq('active', false).contains('guardian_emails', [email]).neq('id', sid).is('merged_into', null);
}

async function approveRegistration(r: Row) {
  const name = [r.first_name, r.middle_name, r.last_name].filter(Boolean).join(' ') || r.athlete || r.email;
  let sid = r.student_id;
  if (!sid) {
    const { data, error } = await supabase.from('students').insert({ name, belt: r.belt, birth_date: r.birth_date, guardian_emails: [String(r.email).toLowerCase()],
      contact_name: r.contact, contact_mobile: r.mobile, emergency_name: r.emergency_name, emergency_mobile: r.emergency_mobile,
      emergency_relation: r.emergency_relation, active: true, waiver_name: r.waiver_name ?? null, waiver_signed_at: r.waiver_signed_at ?? null }).select('id').single();
    if (error) return alert(error.message);
    sid = data.id;
  }
  const start = r.preferred_start || manilaToday();
  if (r.preferred_class_ids?.length) await supabase.from('student_roster').insert(r.preferred_class_ids.map((slot_id: string) => ({ student_id: sid, slot_id, start_date: start })));
  const email = String(r.email).toLowerCase();
  await supabase.from('portal_access').upsert({ email, role: 'member', active: true }, { onConflict: 'email,role' });
  await mergeLead(email, sid);
  // First invoice from the package they picked. Monthly packages also get a billing plan, keyed so next month's "Generate" won't bill this month twice.
  let charge_id = r.charge_id ?? null, billed = '';
  if (!charge_id && r.package_id) {
    const { data: pkg } = await supabase.from('packages').select('id,name,price_php,cadence').eq('id', r.package_id).maybeSingle();
    const amount = Number(r.price_php ?? pkg?.price_php ?? 0), desc = pkg?.name ?? r.package ?? 'SHERO package';
    if (amount > 0) {
      let plan: string | null = null, legacy = `reg-${r.id}`;
      if (/monthly/i.test(pkg?.cadence ?? '')) {
        const { data: bp } = await supabase.from('billing_plans').insert({ student_id: sid, package_id: r.package_id, description: desc, amount_php: amount,
          first_due: start, renewal_day: Number(start.slice(8, 10)), invoice_email: email, active: true }).select('id').single();
        plan = bp?.id ?? null; legacy = `monthly-${sid}-${start.slice(0, 7)}`;
      }
      const { data: ch, error } = await supabase.from('student_charges').insert({ legacy_id: legacy, student_id: sid, billing_plan_id: plan,
        description: plan ? `${desc} · ${start.slice(0, 7)}` : desc, due_date: start, amount_php: amount }).select('id').single();
      if (error) alert('Enrolled, but the first invoice could not be made: ' + error.message);
      else if (r.proof_path) {
        // Paid up front with the form: record the payment, so the charge shows as paid (no invoice email).
        charge_id = ch.id;
        const { error: le } = await supabase.from('finance_ledger').insert({ type: 'Student payment', charge_id: ch.id, date: r.payment_date || manilaToday(),
          category: 'Tuition', description: `${desc} · registration`, amount_php: amount, reference: r.payment_reference || `reg-${r.id}` });
        billed = le ? '' : `paid ${peso(amount)} for ${desc}`;
        if (le) alert('Enrolled, but the payment could not be recorded: ' + le.message);
      }
      else { charge_id = ch.id; billed = `${peso(amount)} for ${desc}`; await notify({ kind: 'invoice', id: ch.id, to: email }); }
    }
  }
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('registration_requests').update({ status: 'Enrolled', student_id: sid, charge_id, reviewed_by: u.user?.email, reviewed_at: new Date().toISOString() }).eq('id', r.id);
  if (r.student_id && r.waiver_name) await supabase.from('students').update({ waiver_name: r.waiver_name, waiver_signed_at: r.waiver_signed_at }).eq('id', sid);
  await notify({ kind: 'enrolled', id: r.id });
  alert(billed.startsWith('paid') ? `Enrolled and payment recorded (${billed.slice(5)}). ${email} was emailed.` : billed ? `Enrolled. The first invoice (${billed}) was emailed to ${email}.` : 'Enrolled. No package price was picked, so no invoice was sent.');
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
          await mergeLead(String(r.email).toLowerCase(), r.student_id);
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


// Class roster, one class at a time (or all), with a count of who is currently enrolled.
export function Roster() {
  const L = useLookups();
  const [slot, setSlot] = useState(() => { try { return localStorage.getItem('shero:roster-slot') ?? ''; } catch { return ''; } });
  const pick = (x: string) => { setSlot(x); try { localStorage.setItem('shero:roster-slot', x); } catch { /* blocked */ } };
  const counts = useLoad('roster-counts', async () => {
    const t = manilaToday();
    const { data } = await supabase.from('student_roster').select('slot_id,end_date').lte('start_date', t);
    const m: Record<string, number> = {};
    (data ?? []).filter(r => !r.end_date || r.end_date >= t).forEach(r => { m[r.slot_id] = (m[r.slot_id] ?? 0) + 1; });
    return m;
  });
  const slots = (L.data?.slots ?? []).filter(s => s.active || s.id === slot).sort((a, b) => ((a.day_of_week + 6) % 7) - ((b.day_of_week + 6) % 7) || a.start_time.localeCompare(b.start_time));
  const cur = slots.find(s => s.id === slot);
  const picker = <select className="search rosterpick" value={slot} onChange={e => pick(e.target.value)} aria-label="Class">
    <option value="">All classes</option>
    {slots.map(s => <option key={s.id} value={s.id}>{slotLabel(s)} ({counts.data?.[s.id] ?? 0})</option>)}
  </select>;
  return <Records key={slot || 'all'} table="student_roster" title={cur ? slotLabel(cur) : 'Class roster'} fields={F.student_roster} addLabel="Add to class"
    cacheKey={'rec:roster:' + (slot || 'all')} toolbar={picker}
    filter={slot ? q => q.eq('slot_id', slot) : undefined}
    defaults={{ start_date: manilaToday(), ...(slot ? { slot_id: slot } : {}) }} order={[{ col: 'start_date', asc: false }]}
    afterSave={() => counts.refresh()}
    search={(r, L) => studentName(L, r.student_id) + slotLabel(L.slots.find(s => s.id === r.slot_id))}
    empty={slot ? 'No students in this class yet. Tap Add to class.' : 'No students on any class roster yet.'}
    columns={[
      { label: 'Student', render: (r, L) => <b>{studentName(L, r.student_id)}</b> },
      ...(slot ? [] : [{ label: 'Class', render: (r: Row, L: any) => slotLabel(L.slots.find((s: any) => s.id === r.slot_id)) }]),
      { label: 'From', render: r => r.start_date, className: 'nowrap' },
      { label: 'Until', render: r => r.end_date ?? 'Ongoing', className: 'nowrap' },
    ]} />;
}

// Trial class: check the payment screenshot, confirm (records ₱ in the ledger and emails the family), then mark how it went.
function TrialActions({ r, done }: { r: Row; done: () => void }) {
  const [busy, setBusy] = useState(false);
  async function view() {
    return viewProof(r.proof_path);
  }
  async function to(status: string) {
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from('trial_bookings').update({ status, reviewed_by: u.user?.email, reviewed_at: new Date().toISOString() }).eq('id', r.id);
    if (error) { setBusy(false); return alert(error.message); }
    if (status === 'Confirmed' || status === 'Rejected') await notify({ kind: 'trial', id: r.id });
    if (status === 'Confirmed') await supabase.from('finance_ledger').insert({ type: 'Other income', category: 'Trial class', date: r.payment_date || manilaToday(),
      description: `Trial class · ${r.student_name} · ${r.class_date}`, amount_php: r.amount_php, reference: r.payment_reference || r.id });
    if (status === 'Invited') await notify({ kind: 'trial', id: r.id });
    setBusy(false); done();
  }
  return <>
    {r.proof_path && <button className="btn ghost sm" onClick={view}>Screenshot</button>}
    {r.status === 'For verification' && <><button className="btn sm" disabled={busy} onClick={() => to('Confirmed')}>Confirm paid</button>
      <button className="btn ghost sm" disabled={busy} onClick={() => confirm('Reject this payment? The family is emailed to contact SHERO.') && to('Rejected')}>Reject</button></>}
    {r.status === 'Confirmed' && <><button className="btn sm" disabled={busy} onClick={() => to('Attended')}>Attended</button>
      <button className="btn ghost sm" disabled={busy} onClick={() => to('No-show')}>No-show</button></>}
    {r.status === 'Attended' && <button className="btn sm" disabled={busy} onClick={() => confirm(`Email ${r.email} an invitation to register for regular classes?`) && to('Invited')}>Invite to register</button>}
  </>;
}

// Members list like Gymdesk: status tabs with counts, initials, contact, age, belt and membership.
export const MSTATUS = ['Member', 'Visitor', 'Frozen', 'Canceled', 'Lead'] as const;
const MLABEL: Record<string, string> = { Member: 'Members', Visitor: 'Visitors', Frozen: 'Frozen', Canceled: 'Canceled', Lead: 'Leads' };
const ageOf = (b?: string | null) => { if (!b) return null; const d = new Date(b + 'T00:00:00'), n = new Date(); let a = n.getFullYear() - d.getFullYear(); if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--; return a; };
// Admin edits members; Finance sees the same list read-only.
// Class groups for the Members filter (Perj, 2026-12-23). A student is in a class if they trained in it in the last 6 months or are on its class list.
const CLASS_GROUPS: Record<string, (c: string) => boolean> = {
  'Adult class': c => /ADULT/.test(c),
  'Beginner class': c => /BEGINNER|WHITE BELT/.test(c),
  'Colored belts class': c => /INTERMEDIATE/.test(c),
};
export function MemberList({ readOnly }: { readOnly?: boolean } = {}) {
  const [tab, setTab] = useState<string>('Member');
  const [cls, setCls] = useState('');
  const classes = useLoad('member-classes', async () => {
    const since = new Date(Date.now() - 183 * 86400000).toISOString().slice(0, 10);
    const { data } = await supabase.rpc('member_classes', { p_since: since });
    const m: Record<string, string[]> = {}; for (const r of (data ?? []) as { student_id: string; class_name: string }[]) (m[r.student_id] ??= []).push(r.class_name);
    return m;
  });
  const classNames = [...new Set(Object.values(classes.data ?? {}).flat())].sort();
  const isIn = (id: string, k: string) => { if (!k) return true; const mine = classes.data?.[id] ?? []; const g = CLASS_GROUPS[k]; return g ? mine.some(g) : mine.includes(k); };
  const inClass = (id: string) => isIn(id, cls);
  // Everyone's status, to count each class group per tab (same students as the list: no merged or test profiles).
  const status = useLoad('member-status-list', async () => ((await supabase.from('students').select('id,member_status').is('merged_into', null).not('id', 'like', 'test-%').limit(5000)).data ?? []) as { id: string; member_status: string | null }[]);
  const countIn = (k: string, st = tab) => (status.data ?? []).filter(r => (r.member_status ?? 'Member') === st && isIn(r.id, k)).length;
  const [open, setOpen] = useState<Row | null>(null);
  const counts = useLoad('member-counts', async () => Object.fromEntries(((await supabase.rpc('member_status_counts')).data ?? []).map((r: { status: string; n: number }) => [r.status, Number(r.n)])) as Record<string, number>);
  const plans = useLoad('member-plans', async () => {
    const { data } = await supabase.from('billing_plans').select('student_id,description').eq('active', true);
    const m: Record<string, string> = {}; for (const p of data ?? []) m[p.student_id] = m[p.student_id] ? m[p.student_id] + ', ' + p.description : p.description; return m;
  });
  return <>
    <div className="mtabs" role="tablist">{MSTATUS.map(k => <button key={k} role="tab" aria-selected={tab === k} className={'mtab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
      {MLABEL[k]} <span className="mcount">{cls ? (status.data && classes.data ? countIn(cls, k) : '…') : counts.data?.[k] ?? '…'}</span></button>)}</div>
    {cls && <div className="classnote"><span className="mcount">{status.data && classes.data ? countIn(cls) : '…'}</span> {MLABEL[tab].toLowerCase()} in <b>{CLASS_GROUPS[cls] ? cls : titleCase(cls)}</b><button className="linkbtn small" onClick={() => setCls('')}>Show all</button></div>}
    <Records table="students" fields={F.students} addLabel="Member" cacheKey="rec:students" noAdd={readOnly} noEdit={readOnly}
      defaults={{ active: true, member_status: 'Member', guardian_emails: [], student_emails: [] }} order={[{ col: 'name' }]}
      filter={q => q.is('merged_into', null).not('id', 'like', 'test-%')}
      only={r => (r.member_status ?? 'Member') === tab && inClass(r.id)}
      search={r => [r.name, ...(r.guardian_emails ?? []), ...(r.student_emails ?? []), r.contact_mobile, r.contact_name].join(' ')}
      afterSave={() => { counts.refresh(); status.refresh(); }}
      columns={[
        { label: 'Member', render: r => <div className="mrow"><Avatar id={r.id} name={r.name} path={r.photo_path} size={34} />
          <div className="mname"><button className="linkbtn" style={{ fontWeight: 700, textAlign: 'left' }} onClick={() => setOpen(r)}>{r.name}</button><div><span className={'mbadge ' + String(r.member_status ?? 'Member').toLowerCase()}>{r.member_status ?? 'Member'}</span>{r.last_visit && <span className="muted small lastvisit"> Last visit {r.last_visit}</span>}</div></div></div> },
        { label: 'Contact', render: r => <div className="small">{[...(r.guardian_emails ?? []), ...(r.student_emails ?? [])][0] ?? <span className="muted">No email</span>}<div className="muted">{r.contact_mobile ?? ''}</div></div> },
        { label: 'Age', render: r => { const a = ageOf(r.birth_date); return a == null ? <span className="muted">—</span> : <><b>{a}</b><div className="muted small">{r.birth_date}</div></>; }, className: 'nowrap' },
        { label: 'Belt', render: r => r.belt ? <span className={'belt ' + beltColor(r.belt)}>{r.belt}</span> : <span className="muted small">No ranking</span> },
        { label: 'Membership', render: r => plans.data?.[r.id] ? <span className="small">{plans.data[r.id]}</span> : <span className="muted small">{r.gymdesk_package || 'No active membership'}</span> },
      ]}
      actions={r => <><button className="btn sm" onClick={() => setOpen(r)}>Profile</button>{(r.docs ?? []).length ? <button className="btn ghost sm" onClick={() => openDocs(r.docs)}>Waiver</button> : null}</>}
      toolbar={<><select className="search classpick" value={cls} onChange={e => setCls(e.target.value)} aria-label="Filter by class">
        <option value="">All classes</option>
        <optgroup label="Groups">{Object.keys(CLASS_GROUPS).map(k => <option key={k} value={k}>{k} ({countIn(k)})</option>)}</optgroup>
        <optgroup label="One class">{classNames.map(c => <option key={c} value={c}>{titleCase(c)} ({countIn(c)})</option>)}</optgroup>
      </select>{!readOnly && <GymdeskDocs />}</>} />
    {open && <MemberProfile key={open.id} s={open} onClose={() => setOpen(null)} onOpen={setOpen} />}
  </>;
}
