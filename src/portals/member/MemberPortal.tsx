import Shell from '../../components/Shell';
import MemberHome from './MemberHome';
import Feed from '../../components/Feed';
import { RegisterForm } from '../../public/Register';
import { MemberPayments, MemberProfiles, MemberSchedule, MemberShop } from './MemberPages';

import { useFamily } from './family';
import RentStudio from './RentStudio';
import { TrialForm } from '../../public/Trial';

export default function MemberPortal() {
  // The Feed is for SHERO families: it shows once a student is on the account.
  const fam = useFamily();
  const member = !fam.data || fam.data.students.length > 0;
  return <Shell wide label="Member" tabs={[
    { path: 'home', label: 'Home', icon: 'home', element: <MemberHome /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <MemberSchedule /> },
    // Accounts with no student yet get "Join SHERO Classes" and "Rent a Studio" in the menu.
    { path: 'join', label: 'Join SHERO Classes', short: 'Join', icon: 'belt', element: <RegisterForm inApp />, hidden: member },
    { path: 'trial', label: 'Book a Trial Class', short: 'Trial', icon: 'star', element: <TrialForm inApp />, hidden: member },
    { path: 'rent', label: 'Rent a Studio', short: 'Rent', icon: 'studio', element: <RentStudio />, hidden: member },
    ...(member ? [{ path: 'feed', label: 'Feed', icon: 'feed', element: <Feed audience="Members" /> }] : []),
    { path: 'payments', label: 'Payments', icon: 'wallet', element: <MemberPayments /> },
    { path: 'shop/*', label: 'Shop', icon: 'bag', element: <MemberShop /> },
    { path: 'profiles', label: 'Profiles', icon: 'user', element: <MemberProfiles /> },
  ]} />;
}
