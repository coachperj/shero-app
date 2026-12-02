import type { ReactNode } from 'react';
import { NavLink, Route, Routes, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth, type Role } from '../lib/auth';
import { supabase } from '../lib/supabase';

export type Tab = { path: string; label: string; element: ReactNode };

const NAMES: Record<Role, string> = { admin: 'Admin', finance: 'Finance', coach: 'Coach', member: 'Member' };
const SHOW: Role[] = ['admin', 'finance', 'coach', 'member'];

function PortalSwitch() {
  const { roles } = useAuth();
  const nav = useNavigate();
  const here = useLocation().pathname.split('/')[1] as Role;
  const mine = SHOW.filter(r => roles.includes(r));
  if (mine.length < 2) return null;
  return (
    <select className="switch" aria-label="Switch portal" value={here} onChange={e => nav('/' + e.target.value)}>
      {mine.map(r => <option key={r} value={r}>{NAMES[r]}</option>)}
    </select>
  );
}

export default function Shell({ who, label, tabs }: { who: string; label: string; tabs: Tab[] }) {
  return (
    <div className="screen">
      <header className="appbar">
        <img src="/logo-white.png" alt="SHERO" />
        <PortalSwitch />
        <div className="who">{who}<br /><span style={{ opacity: .8 }}>{label}</span></div>
        <button className="bell" aria-label="Sign out" onClick={() => supabase.auth.signOut()}>⎋</button>
      </header>
      <main className="view">
        <Routes>
          {tabs.map(t => <Route key={t.path} path={t.path} element={t.element} />)}
          <Route path="*" element={<Navigate to={tabs[0].path} replace />} />
        </Routes>
      </main>
      <nav className="tabs" aria-label="Sections">
        {tabs.map(t => (
          <NavLink key={t.path} to={t.path} className={({ isActive }) => isActive ? 'on' : ''}
            aria-current={undefined}>{t.label}</NavLink>
        ))}
      </nav>
    </div>
  );
}

export const Soon = ({ what }: { what: string }) => <div className="empty">{what} is being built next.</div>;
