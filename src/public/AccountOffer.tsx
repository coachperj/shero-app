// An optional way to create a SHERO app account. Shown on public pages (trial, rental, shop) and after a booking.
export default function AccountOffer({ email = '', compact }: { email?: string; compact?: boolean }) {
  const e = email.trim();
  const q = `/?new=1${e ? '&email=' + encodeURIComponent(e.toLowerCase()) : ''}`;
  if (compact) return <div className="card" style={{ margin: '0 0 12px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
    <div className="grow" style={{ minWidth: 200 }}><b>Get the SHERO app (free, optional)</b>
      <div className="small">See the schedule, book classes, shop and pay in one place. You don't need an account for this page.</div></div>
    <a className="btn sm" href={q}>Sign up</a><a className="btn ghost sm" href="/">Sign in</a>
  </div>;
  return <div className="card" style={{ marginTop: 12 }}>
    <b>Want a SHERO app account? (optional)</b>
    <p className="small" style={{ margin: '4px 0 10px' }}>Create one{e ? ` with ${e}` : ''} to see SHERO's schedule, news and shop, and to register for classes faster. You don't need one for this booking.</p>
    <a className="btn sm" href={q}>Create an account</a>
  </div>;
}
