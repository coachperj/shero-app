import RentalRequest from './Rental';
import { RentalPayments } from './MemberPages';
import { useAuth } from '../../lib/auth';
import { useFamily } from './family';

// "Rent a Studio": book the studio for your own group, then pay to confirm. Your rentals and their payment show below.
export default function RentStudio() {
  const { session } = useAuth(); const fam = useFamily();
  return <>
    <h2 className="h">Rent a Studio</h2>
    <p className="small" style={{ marginTop: -6 }}>Book the SHERO studio for your own group. Pick a free time, then pay within 24 hours to confirm it. Taken times can't be picked.</p>
    <div className="card"><RentalRequest /></div>
    {session && <RentalPayments uid={session.user.id} email={fam.email} />}
  </>;
}
