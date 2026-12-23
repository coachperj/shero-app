import { useEffect, useState } from 'react';
// An optional way to create a SHERO app account. Shown on public pages (trial, rental, shop) and after a booking.
export default function AccountOffer({ email = '', compact, popup }: { email?: string; compact?: boolean; popup?: boolean }) {
  const e = email.trim();
  const q = `/?new=1${e ? '&email=' + encodeURIComponent(e.toLowerCase()) : ''}`;
  if (popup) return <OfferPopup href={q} />;
  if (compact) return <div className="offer">
    <img className="offer-logo" src="/icon-192.png" alt="" />
    <div className="offer-txt"><div className="offer-k">Free · optional</div><b>Get the SHERO app</b>
      <span>Schedule, bookings, shop and payments in one place. No account needed for this page.</span></div>
    <div className="offer-btns"><a className="offer-b fill" href={q}>Sign up</a><a className="offer-b line" href="/">Sign in</a></div>
  </div>;
  return <div className="card" style={{ marginTop: 12 }}>
    <b>Want a SHERO app account? (optional)</b>
    <p className="small" style={{ margin: '4px 0 10px' }}>Create one{e ? ` with ${e}` : ''} to see SHERO's schedule, news and shop, and to register for classes faster. You don't need one for this booking.</p>
    <a className="btn sm" href={q}>Create an account</a>
  </div>;
}

// A gentle pop-up a few seconds after a guest opens the shop: join the SHERO app, or close it.
// Closed once, it stays away on this device for a week.
const KEY = 'shero-offer-closed';
function OfferPopup({ href }: { href: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let closed = 0; try { closed = Number(localStorage.getItem(KEY) ?? 0); } catch { /* blocked */ }
    if (Date.now() - closed < 7 * 864e5) return;
    // Wait while a shop announcement is open, so two pop-ups never stack.
    const t = setInterval(() => { if (document.querySelector('.ann-scrim')) return; clearInterval(t); setOpen(true); }, 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!open) return;
    const k = (ev: KeyboardEvent) => { if (ev.key === 'Escape') close(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });
  function close() { setOpen(false); try { localStorage.setItem(KEY, String(Date.now())); } catch { /* blocked */ } }
  if (!open) return null;
  return <div className="offer-scrim" onClick={close}>
    <div className="offer-pop" role="dialog" aria-modal="true" aria-label="Join the SHERO app" onClick={ev => ev.stopPropagation()}>
      <button className="offer-x" aria-label="Close" onClick={close}>×</button>
      <img className="offer-logo" src="/icon-192.png" alt="" />
      <div className="offer-k">Join the SHERO family</div>
      <b className="offer-h">Fight like a girl. <em>Shop like a SHERO.</em></b>
      <p>Make a free account to track your orders, be first to know about new drops, and see the class schedule in one place.</p>
      <div className="offer-btns"><a className="offer-b fill" href={href}>Create free account</a><a className="offer-b line" href="/">Sign in</a></div>
      <button className="offer-skip" onClick={close}>Maybe later, keep shopping</button>
    </div>
  </div>;
}
