// An optional way to create a SHERO app account. Shown on public pages (trial, rental, shop) and after a booking.
export default function AccountOffer({ email = '', compact }: { email?: string; compact?: boolean }) {
  const e = email.trim();
  const q = `/?new=1${e ? '&email=' + encodeURIComponent(e.toLowerCase()) : ''}`;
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
