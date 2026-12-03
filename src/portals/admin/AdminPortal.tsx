import Shell from '../../components/Shell';
import Overview from './sections/Overview';
import Schedule from './sections/Schedule';
import Members from './sections/Members';
import Coaches from './sections/Coaches';
import Merch from './sections/Merch';
import TeamAccess from './TeamAccess';
import Settings from './Settings';

// Same sections as the old Operations Admin.
export default function AdminPortal() {
  return <Shell wide label="Admin" tabs={[
    { path: 'overview', label: 'Overview', icon: 'home', element: <Overview /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <Schedule /> },
    { path: 'members', label: 'Members', icon: 'users', element: <Members /> },
    { path: 'coaches', label: 'Coaches', icon: 'clock', element: <Coaches /> },
    { path: 'merch', label: 'Shop', icon: 'bag', element: <Merch /> },
    { path: 'access', label: 'Access', icon: 'shield', element: <><TeamAccess /><Settings /></> },
  ]} />;
}
