// Shown after a booking made without an account: an optional way to create a SHERO app account with the same email.
export default function AccountOffer({ email }: { email: string }) {
  const q = `/?new=1&email=${encodeURIComponent(email.trim().toLowerCase())}`;
  return <div className="card" style={{ marginTop: 12 }}>
    <b>Want a SHERO app account? (optional)</b>
    <p className="small" style={{ margin: '4px 0 10px' }}>Create one with {email.trim()} to see SHERO's schedule, news and shop, and to register for classes faster. You don't need one for this booking.</p>
    <a className="btn sm" href={q}>Create an account</a>
  </div>;
}
