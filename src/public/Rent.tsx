import RentalRequest from '../portals/member/Rental';
import ImmersivePage from './Immersive';

// "Rent a Studio" for anyone, no account needed: pick a free time, pay by QR, upload the screenshot.
export default function PublicRent() {
  return <ImmersivePage tab="Rent a Studio" kicker="SHERO Taekwondo · BGC" title="Rent the studio"
    lead="Book the SHERO mat by the hour. Pick a free time, pay by QR, and we'll confirm by email.">
    <div className="card"><RentalRequest pub /></div>
  </ImmersivePage>;
}
