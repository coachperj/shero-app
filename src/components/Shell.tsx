import { useState, type ReactNode } from 'react';
import { isDarkNow, setTheme } from '../lib/theme';
import { NavLink, Route, Routes, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth, type Role } from '../lib/auth';
import Icon from './Icon';

export type Tab = { path: string; label: string; icon: string; element: ReactNode };

const NAMES: Record<Role, string> = { admin: 'Admin', finance: 'Finance', coach: 'Coach', member: 'Member' };
const SHOW: Role[] = ['admin', 'finance', 'coach', 'member'];

function PortalSwitch({ label }: { label: string }) {
  const { roles } = useAuth();
  const nav = useNavigate();
  const here = useLocation().pathname.split('/')[1] as Role;
  const mine = SHOW.filter(r => roles.includes(r));
  if (mine.length < 2) return <span className="switch" style={{ backgroundImage: 'none', paddingRight: 11 }}>{label}</span>;
  return (
    <select className="switch" aria-label="Switch portal" value={here} onChange={e => nav('/' + e.target.value)}>
      {mine.map(r => <option key={r} value={r}>{NAMES[r]}</option>)}
    </select>
  );
}

function ThemeButton() {
  const [dark, setDark] = useState(isDarkNow);
  const flip = () => { setTheme(dark ? 'light' : 'dark'); setDark(!dark); };
  return <button className="iconbtn" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'} onClick={flip}>
    <Icon name={dark ? 'sun' : 'moon'} size={17} /></button>;
}

// wide: Admin and Finance get a website layout (sidebar, wide content) on computers.
export default function Shell({ label, tabs, wide }: { who?: string; label: string; tabs: Tab[]; wide?: boolean }) {
  const { session } = useAuth();
  return (
    <div className={'screen' + (wide ? ' wide' : '')}>
      <header className="appbar">
        <img src="/logo-white.png" alt="SHERO" />
        <PortalSwitch label={label} />
        <div className="who">{session?.user.email}</div>
        <ThemeButton />
        <button className="iconbtn" aria-label="Sign out" title="Sign out" onClick={() => supabase.auth.signOut()}><Icon name="logout" size={17} /></button>
      </header>
      <main className="view">
        <Routes>
          {tabs.map(t => <Route key={t.path} path={t.path} element={t.element} />)}
          <Route path="*" element={<Navigate to={tabs[0].path} replace />} />
        </Routes>
      </main>
      <nav className="tabs" aria-label="Sections">
        {tabs.map(t => (
          <NavLink key={t.path} to={t.path} className={({ isActive }) => isActive ? 'on' : ''}>
            <Icon name={t.icon} />{t.label}</NavLink>
        ))}
      </nav>
    </div>
  );
}

export const Soon = ({ what }: { what: string }) => <div className="empty">{what} is coming soon.</div>;
