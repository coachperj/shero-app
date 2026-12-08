import RentalRequest from '../portals/member/Rental';
import ImmersivePage from './Immersive';

// "Rent a Studio" for anyone, no account needed: pick a free time, pay by QR, upload the screenshot.
export default function PublicRent() {
  return <ImmersivePage tab="Rent a Studio" kicker="SHERO Studio · BGC, Taguig" title="Rent the SHERO Studio"
    lead="A matted studio for your class, team training, workshop or shoot. See the free times, book by the hour, and pay ahead by QR."
    facts={[['Booking', 'By the hour'], ['Repeat', 'Weekly option'], ['Confirmation', 'By email']]}
    steps={['Pick a date and a free time (classes are blocked out).', 'Repeat it weekly if you need to.', 'Enter your name, email and Viber number.', 'Pay by QR and upload the screenshot.', 'SHERO confirms by email, usually within a day.']}>
    <div className="card"><RentalRequest pub /></div>
  </ImmersivePage>;
}
