import Shell, { Soon } from '../../components/Shell';
export default function FinancePortal() {
  return <Shell who="SHERO" label="Finance" tabs={[
    { path: 'overview', label: 'Overview', element: <Soon what="The month overview" /> },
    { path: 'proofs', label: 'Proofs', element: <Soon what="Payment proof review" /> },
    { path: 'charges', label: 'Charges', element: <Soon what="Student charges" /> },
    { path: 'more', label: 'More', element: <Soon what="The rest of Finance" /> },
  ]} />;
}
