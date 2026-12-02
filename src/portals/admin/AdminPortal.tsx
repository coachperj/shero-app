import Shell, { Soon } from '../../components/Shell';
export default function AdminPortal() {
  return <Shell who="SHERO" label="Admin" tabs={[
    { path: 'dashboard', label: 'Dashboard', element: <Soon what="The operations dashboard" /> },
    { path: 'calendar', label: 'Calendar', element: <Soon what="The master calendar" /> },
    { path: 'approvals', label: 'Approvals', element: <Soon what="The approvals inbox" /> },
    { path: 'members', label: 'Members', element: <Soon what="Members" /> },
    { path: 'more', label: 'More', element: <Soon what="The rest of Admin" /> },
  ]} />;
}
