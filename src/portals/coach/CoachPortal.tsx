import Shell from '../../components/Shell';
import CoachToday from './CoachToday';
import { CoachCalendar, CoachRequests } from './CoachPages';

export default function CoachPortal() {
  return <Shell label="Coach" tabs={[
    { path: 'today', label: 'Today', icon: 'clock', element: <CoachToday /> },
    { path: 'calendar', label: 'Calendar', icon: 'calendar', element: <CoachCalendar /> },
    { path: 'requests', label: 'Requests', icon: 'send', element: <CoachRequests /> },
  ]} />;
}
