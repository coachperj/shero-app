import Shell from '../../components/Shell';
import Overview from './sections/Overview';
import Schedule from './sections/Schedule';
import Members, { waitingCounts } from './sections/Members';
import { useLoad } from '../../lib/useQuery';
import Coaches from './sections/Coaches';
import Merch from './sections/Merch';
import FeedAdmin from './sections/Feed';
import TeamAccess from './TeamAccess';
import Settings, { SETTINGS } from './Settings';
import SubTabs, { useSubTab } from '../../components/SubTabs';

// Same sections as the old Operations Admin.
export default function AdminPortal() {
  const w = useLoad('mem-pending', waitingCounts);
  const waiting = w.data ? Object.values(w.data).reduce((a, b) => a + b, 0) : 0;
  return <Shell wide label="Admin" tabs={[
    { path: 'overview', label: 'Home', icon: 'home', element: <Overview /> },
    { path: 'feed', label: 'Feed', icon: 'feed', element: <FeedAdmin /> },
    { path: 'schedule', label: 'Schedule', icon: 'calendar', element: <Schedule /> },
    { path: 'members', label: 'Members', icon: 'users', element: <Members />, badge: waiting },
    { path: 'coaches', label: 'Coaches', icon: 'clock', element: <Coaches /> },
    { path: 'merch', label: 'Shop', icon: 'bag', element: <Merch /> },
    { path: 'access', label: 'Settings', icon: 'settings', element: <SettingsPage /> },
  ]} />;
}

function SettingsPage() {
  const [t, setT] = useSubTab(SETTINGS);
  return <>
    <div><div className="eyebrow">Settings</div><h2 className="h">{t}</h2></div>
    <SubTabs tabs={SETTINGS} cur={t} set={setT} />
    {t === 'Team access' ? <TeamAccess /> : <Settings section={t} />}
  </>;
}
