import Shell, { Soon } from '../../components/Shell';
import AdminDashboard from './AdminDashboard';
import AdminCalendar from './AdminCalendar';
export default function AdminPortal() {
  return <Shell who="SHERO" label="Admin" tabs={[
    { path: 'dashboard', label: 'Dashboard', element: <AdminDashboard /> },
    { path: 'calendar', label: 'Calendar', element: <AdminCalendar /> },
    { path: 'approvals', label: 'Approvals', element: <Soon what="The approvals inbox" /> },
    { path: 'members', label: 'Members', element: <Soon what="Members" /> },
    { path: 'more', label: 'More', element: <Soon what="The rest of Admin" /> },
  ]} />;
}
