import Shell, { Soon } from '../../components/Shell';
import MemberHome from './MemberHome';

export default function MemberPortal() {
  return <Shell label="Member" tabs={[
    { path: 'home', label: 'Home', icon: 'home', element: <MemberHome /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <Soon what="Schedule and sign-ups" /> },
    { path: 'payments', label: 'Payments', icon: 'wallet', element: <Soon what="Payments and proof upload" /> },
    { path: 'shop', label: 'Shop', icon: 'bag', element: <Soon what="The merch shop" /> },
    { path: 'profiles', label: 'Profiles', icon: 'user', element: <Soon what="Profiles" /> },
  ]} />;
}
