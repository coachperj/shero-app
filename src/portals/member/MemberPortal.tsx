import Shell, { Soon } from '../../components/Shell';
import { useAuth } from '../../lib/auth';
import MemberHome from './MemberHome';

export default function MemberPortal() {
  const { session } = useAuth();
  return <Shell who={session?.user.email ?? ''} label="Member" tabs={[
    { path: 'home', label: 'Home', element: <MemberHome /> },
    { path: 'schedule', label: 'Schedule', element: <Soon what="Schedule and sign-ups" /> },
    { path: 'payments', label: 'Payments', element: <Soon what="Payments and proof upload" /> },
    { path: 'shop', label: 'Shop', element: <Soon what="The merch shop" /> },
    { path: 'profiles', label: 'Profiles', element: <Soon what="Profiles" /> },
  ]} />;
}
