import Shell, { Soon } from '../../components/Shell';
import { useAuth } from '../../lib/auth';
import CoachToday from './CoachToday';

export default function CoachPortal() {
  const { session } = useAuth();
  return <Shell who={session?.user.email ?? ''} label="Coach" tabs={[
    { path: 'today', label: 'Today', element: <CoachToday /> },
    { path: 'calendar', label: 'Calendar', element: <Soon what="The training calendar" /> },
    { path: 'requests', label: 'Requests', element: <Soon what="Leave, preference and private class requests" /> },
  ]} />;
}
