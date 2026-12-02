import Shell, { Soon } from '../../components/Shell';
import AdminDashboard from './AdminDashboard';
import AdminCalendar from './AdminCalendar';
export default function AdminPortal() {
  return <Shell label="Admin" tabs={[
    { path: 'dashboard', label: 'Today', icon: 'home', element: <AdminDashboard /> },
    { path: 'calendar', label: 'Calendar', icon: 'calendar', element: <AdminCalendar /> },
    { path: 'approvals', label: 'Approvals', icon: 'inbox', element: <Soon what="The approvals inbox" /> },
    { path: 'members', label: 'Members', icon: 'users', element: <Soon what="Members" /> },
    { path: 'more', label: 'More', icon: 'more', element: <Soon what="The rest of Admin" /> },
  ]} />;
}
