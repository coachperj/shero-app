import Shell, { Soon } from '../../components/Shell';
import CoachToday from './CoachToday';

export default function CoachPortal() {
  return <Shell label="Coach" tabs={[
    { path: 'today', label: 'Today', icon: 'clock', element: <CoachToday /> },
    { path: 'calendar', label: 'Calendar', icon: 'calendar', element: <Soon what="Your training calendar" /> },
    { path: 'requests', label: 'Requests', icon: 'send', element: <Soon what="Leave, preference and private class requests" /> },
  ]} />;
}
