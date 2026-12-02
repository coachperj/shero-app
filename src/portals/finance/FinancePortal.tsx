import Shell, { Soon } from '../../components/Shell';
export default function FinancePortal() {
  return <Shell wide label="Finance" tabs={[
    { path: 'overview', label: 'Overview', icon: 'chart', element: <Soon what="The month overview" /> },
    { path: 'proofs', label: 'Proofs', icon: 'inbox', element: <Soon what="Payment proof review" /> },
    { path: 'charges', label: 'Charges', icon: 'receipt', element: <Soon what="Student charges" /> },
    { path: 'more', label: 'More', icon: 'more', element: <Soon what="The rest of Finance" /> },
  ]} />;
}
