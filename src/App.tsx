import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, type Role } from './lib/auth';
import { useState } from 'react';
import { cameFromEmailLink, supabaseConfigured } from './lib/supabase';
import SetPassword from './SetPassword';
import SignIn from './SignIn';
import Loading from './components/Loading';
import MemberPortal from './portals/member/MemberPortal';
import CoachPortal from './portals/coach/CoachPortal';
import AdminPortal from './portals/admin/AdminPortal';
import FinancePortal from './portals/finance/FinancePortal';
import Register from './public/Register';
import PublicShop, { OrderPage } from './public/Shop';
import { useLocation } from 'react-router-dom';

const HOME: Record<Role, string> = { member: '/member', coach: '/coach', admin: '/admin', finance: '/finance' };
// When someone has more than one role, open the highest one; the switcher in the top bar moves between them.
const ORDER: Role[] = ['admin', 'finance', 'coach', 'member'];

function Guard({ role, children }: { role: Role; children: JSX.Element }) {
  const { session, roles, loading } = useAuth();
  if (loading) return <Loading />;
  if (!session) return <Navigate to="/" replace />;
  if (!roles.includes(role)) return <div className="empty">Your account doesn't have access to this portal. Ask SHERO admin to add it.</div>;
  return children;
}

export default function App() {
  const { session, roles, loading } = useAuth();
  const [askPw, setAskPw] = useState(cameFromEmailLink);
  const path = useLocation().pathname;
  // Public pages work without signing in.
  if (path === '/register') return <Register />;
  if (path === '/shop') return <PublicShop />;
  if (path.startsWith('/shop/order/')) return <Routes><Route path="/shop/order/:id" element={<OrderPage />} /></Routes>;
  if (!supabaseConfigured) return <div className="empty">The app isn't connected to its database yet. Add the Supabase keys to .env.local.</div>;
  if (loading) return <div className="view"><Loading /></div>;
  if (session && askPw) return <SetPassword onDone={() => setAskPw(false)} />;
  const landing = ORDER.find(r => roles.includes(r));
  return (
    <Routes>
      <Route path="/" element={session ? (landing ? <Navigate to={HOME[landing]} replace /> :
        <div className="empty">You're signed in, but no portal is linked to this email yet. Ask SHERO admin.</div>) : <SignIn />} />
      <Route path="/member/*" element={<Guard role="member"><MemberPortal /></Guard>} />
      <Route path="/coach/*" element={<Guard role="coach"><CoachPortal /></Guard>} />
      <Route path="/admin/*" element={<Guard role="admin"><AdminPortal /></Guard>} />
      <Route path="/finance/*" element={<Guard role="finance"><FinancePortal /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
