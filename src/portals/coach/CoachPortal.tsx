import Shell from '../../components/Shell';
import CoachToday, { CoachTodos } from './CoachToday';
import Feed from '../../components/Feed';
import Attendance from '../../components/Attendance';
import { CoachCalendar, CoachRequests } from './CoachPages';

export default function CoachPortal() {
  return <Shell wide label="Coach" tabs={[
    { path: 'today', label: 'Today', icon: 'clock', element: <CoachToday /> },
    { path: 'calendar', label: 'Calendar', icon: 'calendar', element: <CoachCalendar /> },
    { path: 'attendance', label: 'Attendance', short: 'Roll call', icon: 'users', element: <Attendance /> },
    { path: 'todo', label: 'To-do', icon: 'check', element: <CoachTodos /> },
    { path: 'feed', label: 'Feed', icon: 'feed', element: <Feed audience="Coaches" /> },
    { path: 'requests', label: 'Requests', icon: 'send', element: <CoachRequests /> },
  ]} />;
}
