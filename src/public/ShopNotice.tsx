import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { manilaToday } from '../lib/format';
import RichText from '../components/RichText';

// The shop announcement (Admin → Shop → Announcements), kept as JSON in app_settings 'shop_announcement'.
// A new id shows the pop-up again to people who closed the last one.
export type Announcement = { id: string; title: string; message: string; until: string; pauseDispatch?: boolean };
export const ANNOUNCE_KEY = 'shop_announcement';
export const parseAnnouncement = (v?: string | null): Announcement | null => { try { const a = JSON.parse(v ?? ''); return a?.id && a.title ? a : null; } catch { return null; } };
export const isLive = (a: Announcement | null) => !!a && (!a.until || a.until >= manilaToday());

// Read fresh every time (no saved copy), so an announcement that was taken down doesn't flash up again.
export function useAnnouncement() {
  const [s, setS] = useState<{ ready: boolean; a: Announcement | null }>({ ready: false, a: null });
  useEffect(() => {
    let on = true;
    supabase.from('app_settings').select('value').eq('key', ANNOUNCE_KEY).maybeSingle().then(({ data }) => {
      const a = parseAnnouncement(data?.value); if (on) setS({ ready: true, a: isLive(a) ? a : null });
    });
    return () => { on = false; };
  }, []);
  return s;
}

// Weekly dispatch (Perj): orders must be paid BEFORE Thursday (the cutoff) to go out that Friday. Hidden during a break if the announcement says so.
export function DispatchNote({ strip }: { strip?: boolean }) {
  const { ready, a } = useAnnouncement();
  if (!ready || a?.pauseDispatch) return null;
  if (strip) return <div className="dispatch"><b>We ship every Friday</b>
    <span>Pay <strong>before Thursday</strong> and your order goes out this week.</span>
    <small>Paid on Thursday or later? It ships on Friday of the next week. Pre-order items take a little longer.</small></div>;
  return <div className="small"><b>We ship every Friday.</b> Pay before Thursday to make this week's dispatch. Orders paid on Thursday or later ship on Friday of the next week.</div>;
}

export function AnnouncementCard({ a, onClose }: { a: Announcement; onClose: () => void }) {
  return <div className="offer-pop ann-pop" role="dialog" aria-modal="true" aria-label={a.title} onClick={ev => ev.stopPropagation()}>
    <button className="offer-x" aria-label="Close" onClick={onClose}>×</button>
    <img className="offer-logo" src="/icon-192.png" alt="" />
    <div className="offer-k">Shop announcement</div>
    <b className="offer-h">{a.title}</b>
    {a.message.trim() && <RichText text={a.message} />}
    <div className="offer-btns"><button className="offer-b fill" onClick={onClose}>Got it</button></div>
  </div>;
}

// Pops up once per device for each announcement, and stays as a banner on top of the shop while it is live.
const SEEN = 'shero-announce-seen';
export function ShopAnnouncement() {
  const { a } = useAnnouncement();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!a) return;
    let seen = ''; try { seen = localStorage.getItem(SEEN) ?? ''; } catch { /* blocked */ }
    if (seen !== a.id) setOpen(true);
  }, [a]);
  function close() { setOpen(false); try { localStorage.setItem(SEEN, a?.id ?? ''); } catch { /* blocked */ } }
  useEffect(() => {
    if (!open) return;
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') close(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  if (!a) return null;
  return <>
    <section className="annbar"><b>{a.title}</b>{a.message.trim() && <RichText text={a.message} />}</section>
    {open && <div className="offer-scrim ann-scrim" onClick={close}><AnnouncementCard a={a} onClose={close} /></div>}
  </>;
}
