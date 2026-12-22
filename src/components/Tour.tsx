import { useEffect, useLayoutEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// A short guided tour for each portal. It points at the menu, one section at a time.
// It starts by itself the first time someone opens a portal on a device, and the "?" button replays it.
type Step = { at?: string; title: string; text: string };
const T: Record<string, { intro: string; tabs: Record<string, string>; extra?: Step[] }> = {
  Member: {
    intro: 'Here is a quick look at everything you can do in the SHERO app. It takes less than a minute.',
    tabs: {
      home: 'Your next class, payments due and studio news, all on one screen.',
      schedule: 'The class calendar. Tap a day to see classes, book an extra class, or request a private class or studio rental.',
      join: 'Sign up a student for taekwondo classes. Pick a package, then read and sign the SHERO agreement.',
      trial: 'Try one class first. Pick a date that fits the student\'s belt and age, pay ₱700 by QR, and you\'re booked.',
      rent: 'Book the studio for your own group. Pick a free time, then pay within 24 hours to confirm it.',
      feed: 'Announcements, photos and birthday greetings from SHERO. React and leave comments.',
      payments: 'See what is due, scan the GCash or bank QR code, and upload your payment screenshot. Studio rentals are paid here too.',
      shop: 'Order SHERO shirts, uniforms and gear, for pickup or delivery. Track your orders under My orders.',
      profiles: "Each child's belt, package and classes. Ask to join a class, change packages, or register another student here.",
    },
  },
  Coach: {
    intro: 'Here is a quick look at the coach app. It takes less than a minute.',
    tabs: {
      today: 'Clock in and out at the studio here (location needs to be on), and see your classes for today.',
      calendar: 'Your classes, private classes and events. Tap a day for details.',
      todo: 'Tasks from the admin. Tick them off when done.',
      feed: 'News and announcements for coaches.',
      requests: 'Ask for leave, set your availability, or request a private class. Private classes for you to accept also show up here.',
    },
  },
  Admin: {
    intro: 'Here is a quick look at the admin portal, one section at a time.',
    tabs: {
      overview: 'What needs you today: new requests, classes without a coach, and items to approve.',
      feed: 'Post announcements to families or coaches, and send email blasts.',
      schedule: 'The studio calendar, weekly classes, bookings, private classes, rentals and events.',
      members: 'Students, families, registrations and family requests.',
      coaches: 'Coaches, attendance, time logs, requests, substitutes and payroll.',
      merch: 'Shop products, stock and orders.',
      access: 'Who can sign in to which portal, plus studio settings like hours, payment details, rental rate, delivery fees and the agreement families sign.',
    },
  },
  Finance: {
    intro: 'Here is a quick look at the finance portal, one section at a time.',
    tabs: {
      summary: 'Money in and out, and what is still owed, at a glance.',
      charges: 'Every bill per student. Send invoices and record payments here.',
      plans: 'Monthly billing plans. New charges are created from these automatically.',
      proofs: 'Payment screenshots from families, waiting for you to check and approve.',
      ledger: 'All income and expenses.',
      more: 'Payroll, reports and other finance tools.',
    },
  },
};

const seenKey = (label: string) => 'tour1:' + label;
// Seen is saved on the person's account, so the tour only starts by itself once, on their first sign-in, on any device.
export async function tourSeen(label: string) {
  try { if (localStorage.getItem(seenKey(label))) return true; } catch { /* private mode */ }
  const { data } = await supabase.auth.getUser();
  if (!data.user) return true;
  const seen = ((data.user.user_metadata?.tours_seen ?? []) as string[]).includes(label);
  if (seen) try { localStorage.setItem(seenKey(label), '1'); } catch { /* private mode */ }
  return seen;
}
async function markSeen(label: string) {
  try { localStorage.setItem(seenKey(label), '1'); } catch { /* private mode */ }
  const { data } = await supabase.auth.getUser();
  const list = (data.user?.user_metadata?.tours_seen ?? []) as string[];
  if (data.user && !list.includes(label)) await supabase.auth.updateUser({ data: { tours_seen: [...list, label] } });
}

export default function Tour({ label, paths, open, onClose }: { label: string; paths: { path: string; label: string }[]; open: boolean; onClose: () => void }) {
  const cfg = T[label];
  const steps: Step[] = cfg ? [
    { title: `Welcome to SHERO`, text: cfg.intro },
    ...paths.filter(p => cfg.tabs[p.path]).map(p => ({ at: `nav.tabs a[href$="/${p.path}"]`, title: p.label, text: cfg.tabs[p.path] })),
    { at: '.appbar .bellwrap', title: 'Notifications', text: 'New messages land here. Tap "Turn on" to also get them on your phone.' },
    { at: '.appbar .menubtn', title: 'That is it!', text: 'This menu has the tour, dark mode, sign out and (if you have more than one) your other portals.' },
  ] : [];
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const s = steps[i];
  useEffect(() => { if (open) setI(0); }, [open]);
  useLayoutEffect(() => {
    if (!open || !s) return;
    const place = () => { const el = s.at ? document.querySelector(s.at) : null; setBox(el && (el as HTMLElement).offsetParent !== null ? el.getBoundingClientRect() : null); };
    place(); addEventListener('resize', place); return () => removeEventListener('resize', place);
  }, [open, i]);
  if (!open || !s) return null;
  const done = () => { markSeen(label); onClose(); };
  const last = i === steps.length - 1;
  const pad = 6, vw = innerWidth, vh = innerHeight, W = Math.min(320, vw - 32);
  let card: React.CSSProperties = { width: W, left: (vw - W) / 2, top: vh / 2 - 90 };
  if (box) {
    const below = box.bottom + 12 + 180 < vh;
    const left = Math.max(16, Math.min(vw - W - 16, box.left + box.width / 2 - W / 2));
    card = below ? { width: W, left, top: box.bottom + 12 } : { width: W, left, bottom: vh - box.top + 12 };
    if (box.right + 12 + W < vw && box.width < 260 && box.height < 80 && box.left < 260) card = { width: W, left: box.right + 14, top: Math.max(16, Math.min(vh - 200, box.top - 10)) };
  }
  return <div className="tour" role="dialog" aria-modal="true" aria-label="Guided tour">
    {box ? <div className="tourhole" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 }} /> : <div className="tourdim" />}
    <div className="tourcard" style={card}>
      <div className="small">{i + 1} of {steps.length}</div>
      <h3>{s.title}</h3><p>{s.text}</p>
      <div className="btns">
        <button className="linkbtn" onClick={done}>Skip</button><span className="grow" />
        {i > 0 && <button className="btn ghost sm" onClick={() => setI(i - 1)}>Back</button>}
        <button className="btn sm" autoFocus onClick={() => last ? done() : setI(i + 1)}>{last ? 'Done' : 'Next'}</button>
      </div>
    </div>
  </div>;
}
