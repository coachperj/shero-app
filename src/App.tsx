import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth, type Role } from './lib/auth';
import { useEffect, useState } from 'react';
import { cameFromEmailLink, supabase, supabaseConfigured } from './lib/supabase';
import SetPassword from './SetPassword';
import SignIn from './SignIn';
import Loading from './components/Loading';
import { notify } from './lib/notify';
import { lazy, Suspense } from 'react';
// Each portal and public page is its own download, so a phone only loads the part it opens.
const MemberPortal = lazy(() => import('./portals/member/MemberPortal'));
const CoachPortal = lazy(() => import('./portals/coach/CoachPortal'));
const AdminPortal = lazy(() => import('./portals/admin/AdminPortal'));
const FinancePortal = lazy(() => import('./portals/finance/FinancePortal'));
const Register = lazy(() => import('./public/Register'));
const Trial = lazy(() => import('./public/Trial'));
const TrialManage = lazy(() => import('./public/Trial').then(m => ({ default: m.TrialManage })));
const PublicSchedule = lazy(() => import('./public/Schedule'));
const Contact = lazy(() => import('./public/Contact'));
const PublicRent = lazy(() => import('./public/Rent'));
const PublicShop = lazy(() => import('./public/Shop'));
const ConnectClaude = lazy(() => import('./public/ConnectClaude'));
const OrderPage = lazy(() => import('./public/Shop').then(m => ({ default: m.OrderPage })));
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

// The Connect Claude request saved before signing in (ConnectClaude.tsx), if it is still fresh.
function connecting(): string | null {
  try { const c = JSON.parse(sessionStorage.getItem('shero-connect') ?? 'null'); return c && Date.now() - c.at < 10 * 60_000 ? c.search : null; } catch { return null; }
}

export default function App() {
  return <Suspense fallback={<div className="view"><Loading /></div>}><AppRoutes /></Suspense>;
}

function AppRoutes() {
  const { session, roles, loading } = useAuth();
  const [askPw, setAskPw] = useState(cameFromEmailLink);
  const { pathname: path, search } = useLocation();
  // Public pages work without signing in.
  if (path === '/register') return <Register />;
  if (path === '/trial') return <Trial />;
  if (path === '/rent') return <PublicRent />;
  if (path === '/contact') return <Contact />;
  if (path === '/schedule') return <PublicSchedule />;
  if (path.startsWith('/trial/')) return <TrialManage id={path.slice(7)} />;
  if (path === '/shop') return <PublicShop />;
  if (path.startsWith('/shop/order/')) return <Routes><Route path="/shop/order/:id" element={<OrderPage />} /></Routes>;
  if (!supabaseConfigured) return <div className="empty">The app isn't connected to its database yet. Add the Supabase keys to .env.local.</div>;
  if (path === '/oauth/authorize') return <ConnectClaude />;
  if (loading) return <div className="view"><Loading /></div>;
  // Signed in with Google halfway through connecting Claude: go back to finish it.
  const back = path === '/' && session ? connecting() : null;
  if (back) return <Navigate to={'/oauth/authorize' + back} replace />;
  if (session && askPw) return <SetPassword onDone={() => setAskPw(false)} />;
  const landing = ORDER.find(r => roles.includes(r));
  // Coming from the public schedule: after signing in, open the member page they were heading to.
  const next = new URLSearchParams(search).get('next');
  const dest = next && /^\/member\/[\w?=&-]*$/.test(next) && roles.includes('member') ? next : landing && HOME[landing];
  return (
    <Routes>
      <Route path="/" element={session ? (landing ? <Navigate to={dest!} replace /> :
        <Claim />) : <SignIn />} />
      <Route path="/member/*" element={<Guard role="member"><MemberPortal /></Guard>} />
      <Route path="/coach/*" element={<Guard role="coach"><CoachPortal /></Guard>} />
      <Route path="/admin/*" element={<Guard role="admin"><AdminPortal /></Guard>} />
      <Route path="/finance/*" element={<Guard role="finance"><FinancePortal /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
