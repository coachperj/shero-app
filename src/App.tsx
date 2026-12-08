import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, type Role } from './lib/auth';
import { useEffect, useState } from 'react';
import { cameFromEmailLink, supabase, supabaseConfigured } from './lib/supabase';
import SetPassword from './SetPassword';
import SignIn from './SignIn';
import Loading from './components/Loading';
import { notify } from './lib/notify';
import MemberPortal from './portals/member/MemberPortal';
import CoachPortal from './portals/coach/CoachPortal';
import AdminPortal from './portals/admin/AdminPortal';
import FinancePortal from './portals/finance/FinancePortal';
import Register from './public/Register';
import Trial, { TrialManage } from './public/Trial';
import Contact from './public/Contact';
import PublicRent from './public/Rent';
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

// A new account (no portal yet) gets the Member portal, then opens it.
function Claim() {
  const [msg, setMsg] = useState('Setting up your account…');
  useEffect(() => {
    supabase.rpc('claim_member').then(({ data, error }) => {
      if (error || !data) return setMsg("This account is switched off. Message SHERO at info@shero.com.ph if that's a mistake.");
      notify({ kind: 'welcome' }).finally(() => location.replace('/member/home'));
    });
  }, []);
  return <div className="empty">{msg}</div>;
}

export default function App() {
  const { session, roles, loading } = useAuth();
  const [askPw, setAskPw] = useState(cameFromEmailLink);
  const path = useLocation().pathname;
  // Public pages work without signing in.
  if (path === '/register') return <Register />;
  if (path === '/trial') return <Trial />;
  if (path === '/rent') return <PublicRent />;
  if (path === '/contact') return <Contact />;
  if (path.startsWith('/trial/')) return <TrialManage id={path.slice(7)} />;
  if (path === '/shop') return <PublicShop />;
  if (path.startsWith('/shop/order/')) return <Routes><Route path="/shop/order/:id" element={<OrderPage />} /></Routes>;
  if (!supabaseConfigured) return <div className="empty">The app isn't connected to its database yet. Add the Supabase keys to .env.local.</div>;
  if (loading) return <div className="view"><Loading /></div>;
  if (session && askPw) return <SetPassword onDone={() => setAskPw(false)} />;
  const landing = ORDER.find(r => roles.includes(r));
  return (
    <Routes>
      <Route path="/" element={session ? (landing ? <Navigate to={HOME[landing]} replace /> :
        <Claim />) : <SignIn />} />
      <Route path="/member/*" element={<Guard role="member"><MemberPortal /></Guard>} />
      <Route path="/coach/*" element={<Guard role="coach"><CoachPortal /></Guard>} />
      <Route path="/admin/*" element={<Guard role="admin"><AdminPortal /></Guard>} />
      <Route path="/finance/*" element={<Guard role="finance"><FinancePortal /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
