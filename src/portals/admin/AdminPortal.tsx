import Shell from '../../components/Shell';
import Overview from './sections/Overview';
import Schedule from './sections/Schedule';
import Members from './sections/Members';
import Coaches from './sections/Coaches';
import Merch from './sections/Merch';
import FeedAdmin from './sections/Feed';
import TeamAccess from './TeamAccess';
import Settings from './Settings';

// Same sections as the old Operations Admin.
export default function AdminPortal() {
  return <Shell wide label="Admin" tabs={[
    { path: 'overview', label: 'Home', icon: 'home', element: <Overview /> },
    { path: 'feed', label: 'Feed', icon: 'feed', element: <FeedAdmin /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <Schedule /> },
    { path: 'members', label: 'Members', icon: 'users', element: <Members /> },
    { path: 'coaches', label: 'Coaches', icon: 'clock', element: <Coaches /> },
    { path: 'merch', label: 'Shop', icon: 'bag', element: <Merch /> },
    { path: 'access', label: 'Settings', icon: 'settings', element: <><TeamAccess /><Settings /></> },
  ]} />;
}
