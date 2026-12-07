import RentalRequest from '../portals/member/Rental';
import { PublicFrame } from './Register';

// "Rent a Studio" for anyone, no account needed: pick a free time, pay by QR, upload the screenshot.
export default function PublicRent() {
  return <PublicFrame title="Rent a Studio">
    <div><div className="eyebrow">SHERO Taekwondo</div><h2 className="h">Rent a Studio</h2></div>
    <p className="small" style={{ marginTop: -6 }}>Book the SHERO studio in BGC for your own group. Pick a free time, pay by QR, and upload the screenshot. SHERO confirms by email, usually within a day.</p>
    <div className="card"><RentalRequest pub /></div>
  </PublicFrame>;
}
