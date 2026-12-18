// Every payment screenshot customers and families uploaded (shop, invoices, registrations, trials, studio rentals), in one gallery.
// Files live in the private "proofs" storage bucket; this page only lists and downloads them.
import { useEffect, useMemo, useState } from 'react';
import { zipSync } from 'fflate';
import { supabase } from '../../lib/supabase';
import { useLoad } from '../../lib/useQuery';
import { peso, manilaToday } from '../../lib/format';
import { addDays } from '../../lib/schedule';
import Loading from '../../components/Loading';

type Shot = { key: string; path: string; when: string; kind: string; name: string; amount: number | null; ref: string; status: string };
const KINDS = ['All', 'Shop', 'Invoices', 'Registrations', 'Trials', 'Rentals'];

async function loadShots(): Promise<Shot[]> {
  const [mo, pp, rr, tb, sr, cb, st] = await Promise.all([
    supabase.from('merch_orders').select('id,name,total_php,payment_reference,created_at,proof_path,status').not('proof_path', 'is', null),
    supabase.from('payment_proofs').select('id,charge_id,amount_php,reference,submitted_at,file_path,status,submitted_by').not('file_path', 'is', null),
    supabase.from('registration_requests').select('id,first_name,last_name,price_php,payment_reference,submitted_at,proof_path,status').not('proof_path', 'is', null),
    supabase.from('trial_bookings').select('id,student_name,amount_php,payment_reference,created_at,proof_path,status').not('proof_path', 'is', null),
    supabase.from('studio_rentals').select('id,client_name,total_php,payment_reference,date,payment_date,proof_path,status').not('proof_path', 'is', null),
    supabase.from('charge_balances').select('id,student_id'),
    supabase.from('students').select('id,name'),
  ]);
  const err = [mo, pp, rr, tb, sr].find(x => x.error)?.error; if (err) throw err;
  const sname = (cid: string) => { const sid = cb.data?.find(c => c.id === cid)?.student_id; return st.data?.find(s => s.id === sid)?.name ?? ''; };
  const out: Shot[] = [];
  for (const r of mo.data ?? []) out.push({ key: 'o' + r.id, path: r.proof_path, when: r.created_at, kind: 'Shop', name: r.name, amount: r.total_php, ref: r.payment_reference ?? '', status: r.status });
  for (const r of pp.data ?? []) out.push({ key: 'p' + r.id, path: r.file_path, when: r.submitted_at, kind: 'Invoices', name: sname(r.charge_id) || r.submitted_by, amount: r.amount_php, ref: r.reference ?? '', status: r.status });
  for (const r of rr.data ?? []) out.push({ key: 'r' + r.id, path: r.proof_path, when: r.submitted_at, kind: 'Registrations', name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(), amount: r.price_php, ref: r.payment_reference ?? '', status: r.status });
  for (const r of tb.data ?? []) out.push({ key: 't' + r.id, path: r.proof_path, when: r.created_at, kind: 'Trials', name: r.student_name, amount: r.amount_php, ref: r.payment_reference ?? '', status: r.status });
  // A series of rental dates can share one screenshot: list it once.
  const seen = new Set<string>();
  for (const r of sr.data ?? []) { if (seen.has(r.proof_path)) continue; seen.add(r.proof_path);
    out.push({ key: 's' + r.id, path: r.proof_path, when: r.payment_date || r.date, kind: 'Rentals', name: r.client_name, amount: r.total_php, ref: r.payment_reference ?? '', status: r.status }); }
  return out.sort((a, b) => String(b.when).localeCompare(String(a.when)));
}

const day = (s: string) => String(s ?? '').slice(0, 10);
const isImg = (p: string) => /\.(png|jpe?g|gif|webp|heic|heif)$/i.test(p);

export default function Screenshots() {
  const { data, error } = useLoad('fin-shots-v1', loadShots);
  const [kind, setKind] = useState('All');
  const [from, setFrom] = useState(manilaToday().slice(0, 7) + '-01');
  const [to, setTo] = useState(manilaToday());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const list = useMemo(() => (data ?? []).filter(s => (kind === 'All' || s.kind === kind) && day(s.when) >= from && day(s.when) <= to
    && (!q || `${s.name} ${s.ref}`.toLowerCase().includes(q.toLowerCase()))), [data, kind, from, to, q]);
  // Signed links for the thumbnails (not cached: they expire).
  const [urls, setUrls] = useState<Record<string, string>>({});
  const paths = list.map(s => s.path).filter(p => !urls[p]).slice(0, 200);
  const need = paths.join('|');
  useEffect(() => { if (!paths.length) return; let live = true;
    supabase.storage.from('proofs').createSignedUrls(paths, 3600).then(({ data: u }) => { if (!live) return;
      setUrls(m => { const n = { ...m }; (u ?? []).forEach((x, i) => { if (x.signedUrl) n[paths[i]] = x.signedUrl; }); return n; }); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [need]);

  async function zipAll() {
    if (!list.length) return;
    setBusy('Preparing…');
    const { data: u, error } = await supabase.storage.from('proofs').createSignedUrls(list.map(s => s.path), 600);
    if (error) { setBusy(''); return alert(error.message); }
    const files: Record<string, Uint8Array> = {}; let n = 0, failed = 0;
    for (const [i, s] of list.entries()) {
      setBusy(`Downloading ${i + 1} of ${list.length}…`);
      try { const res = await fetch(u![i].signedUrl!); if (!res.ok) throw 0;
        const ext = (s.path.match(/\.\w+$/)?.[0] ?? '.jpg').toLowerCase();
        let f = `${day(s.when)} ${s.kind} - ${s.name || 'Unknown'}${s.amount ? ' - P' + Number(s.amount) : ''}`.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
        while (files[f + ext]) f += '_';
        files[f + ext] = new Uint8Array(await res.arrayBuffer()); n++;
      } catch { failed++; }
    }
    setBusy('Zipping…');
    const blob = new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `SHERO payment screenshots ${from} to ${to}.zip`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setBusy(''); if (failed) alert(`${n} saved. ${failed} could not be downloaded.`);
  }

  if (!data) return <Loading error={error} />;
  return <>
    <p className="small">Every payment screenshot sent through the app, newest first. Tap one to open it full size.</p>
    <div className="row wrap" style={{ gap: 8 }}>
      <select className="search" value={kind} onChange={e => setKind(e.target.value)} aria-label="Type">{KINDS.map(k => <option key={k}>{k}</option>)}</select>
      <input type="date" className="search" value={from} max={to} onChange={e => e.target.value && setFrom(e.target.value)} aria-label="From" />
      <input type="date" className="search" value={to} min={from} onChange={e => e.target.value && setTo(e.target.value)} aria-label="To" />
      <input className="search" placeholder="Search name or reference" value={q} onChange={e => setQ(e.target.value)} />
      <button className="btn ghost sm" onClick={() => { setFrom(addDays(manilaToday(), -3650)); setTo(manilaToday()); }}>All dates</button>
      <span className="grow" />
      <button className="btn sm" disabled={!list.length || !!busy} onClick={zipAll}>{busy || `Download all (${list.length}) as ZIP`}</button>
    </div>
    {!list.length ? <div className="card"><div className="empty">No screenshots for these filters.</div></div> :
      <div className="shots">{list.map(s => { const url = urls[s.path];
        return <a key={s.key} className="shot card flush" href={url} target="_blank" rel="noopener noreferrer" onClick={e => { if (!url) e.preventDefault(); }}>
          <div className="shot-img">{url && isImg(s.path) ? <img src={url} alt="" loading="lazy" /> : <span className="muted">{url ? 'PDF / file' : '…'}</span>}</div>
          <div className="shot-meta"><b>{s.name || 'Unknown'}</b>
            <div className="small">{s.amount ? peso(s.amount) : ''}{s.amount && s.ref ? ' · ' : ''}{s.ref}</div>
            <div className="muted small">{day(s.when)} · {s.kind} · {s.status}</div></div>
        </a>; })}</div>}
  </>;
}
