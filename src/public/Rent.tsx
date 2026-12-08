import RentalRequest from '../portals/member/Rental';
import ImmersivePage from './Immersive';

// "Rent a Studio" for anyone, no account needed: pick a free time, pay by QR, upload the screenshot.
export default function PublicRent() {
  return <ImmersivePage tab="Rent a Studio" kicker="Studio hire" title={<>SHERO <em>Studio</em></>}
    lead="A 50 sqm multipurpose space at Bonifacio Stopover, BGC. For dance, Muay Thai, yoga, acting and more. Pick a free time, pay by QR, and we'll confirm by email.">
    <div className="card"><RentalRequest pub /></div>
  </ImmersivePage>;
}
