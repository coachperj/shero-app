import Shell, { Soon } from '../../components/Shell';
import AdminDashboard from './AdminDashboard';
import AdminCalendar from './AdminCalendar';
import TeamAccess from './TeamAccess';
export default function AdminPortal() {
  return <Shell wide label="Admin" tabs={[
    { path: 'dashboard', label: 'Today', icon: 'home', element: <AdminDashboard /> },
    { path: 'calendar', label: 'Calendar', icon: 'calendar', element: <AdminCalendar /> },
    { path: 'approvals', label: 'Approvals', icon: 'inbox', element: <Soon what="The approvals inbox" /> },
    { path: 'members', label: 'Members', icon: 'users', element: <Soon what="Members" /> },
    { path: 'access', label: 'Access', icon: 'shield', element: <TeamAccess /> },
  ]} />;
}
