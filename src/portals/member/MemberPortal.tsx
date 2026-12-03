import Shell from '../../components/Shell';
import MemberHome from './MemberHome';
import { MemberPayments, MemberProfiles, MemberSchedule, MemberShop } from './MemberPages';

export default function MemberPortal() {
  return <Shell label="Member" tabs={[
    { path: 'home', label: 'Home', icon: 'home', element: <MemberHome /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <MemberSchedule /> },
    { path: 'payments', label: 'Payments', icon: 'wallet', element: <MemberPayments /> },
    { path: 'shop/*', label: 'Shop', icon: 'bag', element: <MemberShop /> },
    { path: 'profiles', label: 'Profiles', icon: 'user', element: <MemberProfiles /> },
  ]} />;
}
