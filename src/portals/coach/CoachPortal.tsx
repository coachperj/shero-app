import Shell from '../../components/Shell';
import CoachToday, { CoachTodos } from './CoachToday';
import Feed from '../../components/Feed';
import { CoachCalendar, CoachRequests } from './CoachPages';

export default function CoachPortal() {
  return <Shell wide label="Coach" tabs={[
    { path: 'today', label: 'Today', icon: 'clock', element: <CoachToday /> },
    { path: 'calendar', label: 'Calendar', icon: 'calendar', element: <CoachCalendar /> },
    // Attendance is done by admins for now (Perj, 2026-12-19).
    { path: 'todo', label: 'To-do', icon: 'check', element: <CoachTodos /> },
    { path: 'feed', label: 'Feed', icon: 'feed', element: <Feed audience="Coaches" /> },
    { path: 'requests', label: 'Requests', icon: 'send', element: <CoachRequests /> },
  ]} />;
}
