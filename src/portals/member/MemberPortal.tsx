import Shell from '../../components/Shell';
import MemberHome from './MemberHome';
import Feed from '../../components/Feed';
import { RegisterForm } from '../../public/Register';
import { MemberPayments, MemberProfiles, MemberSchedule, MemberShop } from './MemberPages';

export default function MemberPortal() {
  return <Shell wide label="Member" tabs={[
    { path: 'home', label: 'Home', icon: 'home', element: <MemberHome /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <MemberSchedule /> },
    { path: 'feed', label: 'Feed', icon: 'feed', element: <Feed audience="Members" /> },
    { path: 'payments', label: 'Payments', icon: 'wallet', element: <MemberPayments /> },
    { path: 'shop/*', label: 'Shop', icon: 'bag', element: <MemberShop /> },
    { path: 'profiles', label: 'Profiles', icon: 'user', element: <MemberProfiles /> },
    { path: 'join', label: 'Join classes', icon: 'user', element: <RegisterForm inApp />, hidden: true },
  ]} />;
}
