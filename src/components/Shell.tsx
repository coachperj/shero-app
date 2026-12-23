import InstallBanner from './Install';
import { lazy, Suspense, useState, type ReactNode } from 'react';
const GlobalSearch = lazy(() => import('./GlobalSearch'));
import { isDarkNow, setTheme } from '../lib/theme';
import Tour, { tourSeen } from './Tour';
import { NavLink, Route, Routes, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth, type Role } from '../lib/auth';
import Icon from './Icon';
import { enablePush, pushIsOn, pushSupported } from '../lib/notify';
import { setBadge } from '../lib/badge';
import { useEffect } from 'react';

export type Tab = { path: string; label: string; icon: string; element: ReactNode; hidden?: boolean; short?: string; badge?: number };

const NAMES: Record<Role, string> = { admin: 'Admin', finance: 'Finance', coach: 'Coach', member: 'Member' };
const SHOW: Role[] = ['admin', 'finance', 'coach', 'member'];

// One menu for everything that isn't used every minute: portal switch, tour, dark mode, sign out.
function AppMenu({ label, onTour }: { label: string; onTour: () => void }) {
  const { roles, session } = useAuth();
  const nav = useNavigate();
  const here = useLocation().pathname.split('/')[1] as Role;
  const mine = SHOW.filter(r => roles.includes(r));
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(isDarkNow);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open]);
  const run = (f: () => void) => () => { setOpen(false); f(); };
  return <div className="menuwrap">
    <button className="iconbtn menubtn" aria-label="Menu" aria-expanded={open} title="Menu" onClick={() => setOpen(o => !o)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
    {open && <><div className="bellscrim" onClick={() => setOpen(false)} />
      <div className="menupop" role="menu" aria-label="Menu">
        <div className="menuwho"><b>{NAMES[here] ?? label} portal</b><span>{session?.user.email}</span></div>
        {mine.length > 1 && <div className="menugroup">{mine.map(r => <button key={r} role="menuitemradio" aria-checked={r === here} className={'menuitem' + (r === here ? ' on' : '')} onClick={run(() => nav('/' + r))}>
          <span className="grow">{NAMES[r]}</span>{r === here && <Icon name="check" size={16} />}</button>)}</div>}
        <div className="menugroup">
          <button role="menuitem" className="menuitem" onClick={run(onTour)}><span className="menuico">?</span><span className="grow">Guided tour</span></button>
          <button role="menuitem" className="menuitem" onClick={() => { setTheme(dark ? 'light' : 'dark'); setDark(!dark); }}><Icon name={dark ? 'sun' : 'moon'} size={17} /><span className="grow">{dark ? 'Light mode' : 'Dark mode'}</span></button>
          <button role="menuitem" className="menuitem" onClick={run(() => { setBadge(0); supabase.auth.signOut(); })}><Icon name="logout" size={17} /><span className="grow">Sign out</span></button>
        </div>
      </div></>}
  </div>;
}

type Note = { id: string; title: string; body: string | null; url: string | null; created_at: string; read_at: string | null };
const ago = (t: string) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  return m < 1 ? 'Just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : new Date(t).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }); };

// Bell: every notification (announcements, payments due, sessions left, birthdays, requests) in one pop-up.
function Bell() {
  const { session } = useAuth();
  const nav = useNavigate();
  const email = session?.user.email?.toLowerCase() ?? '';
  const [notes, setNotes] = useState<Note[]>([]);
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(true);
  const load = async () => { if (!email) return; const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(40); if (!data) return;
    setNotes(data as Note[]); setBadge((data as Note[]).filter(n => !n.read_at).length); };
  useEffect(() => { load(); pushIsOn().then(setOn); const t = setInterval(load, 60000); const v = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', v); return () => { clearInterval(t); document.removeEventListener('visibilitychange', v); }; }, [email]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [open]);
  const unread = notes.filter(n => !n.read_at).length;
  async function toggle() {
    const next = !open; setOpen(next);
    if (next && unread) {
      setBadge(0);
      await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).eq('email', email);
      setTimeout(load, 4000);
    }
  }
  async function phone() {
    try { await enablePush(email); setOn(true); } catch (e) { alert(e instanceof Error ? e.message : 'Could not turn on notifications.'); }
  }
  // Links point at one portal; open the same page in the portal you are using when it has it.
  const go = (u: string | null) => { setOpen(false); if (u) nav(u); };
  return <div className="bellwrap">
    <button className="iconbtn" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} aria-expanded={open} onClick={toggle}>
      <Icon name="bell" size={17} />{unread > 0 && <i className="bellcount" aria-hidden="true">{unread > 9 ? '9+' : unread}</i>}</button>
    {open && <><div className="bellscrim" onClick={() => setOpen(false)} />
      <div className="bellpop" role="dialog" aria-label="Notifications">
        <div className="bellh"><b>Notifications</b></div>
        {!on && (pushSupported() || /iPhone|iPad/.test(navigator.userAgent)) && <button className="bellphone" onClick={phone}>🔔 Also get these on this phone. <u>Turn on</u></button>}
        {notes.length === 0 ? <div className="empty" style={{ padding: '28px 12px' }}>No notifications yet.</div> :
          <div className="belllist">{notes.map(n => <button key={n.id} className={'bellitem' + (n.read_at ? '' : ' new')} onClick={() => go(n.url)}>
            <b>{n.title}</b>{n.body && <span>{n.body}</span>}<small>{ago(n.created_at)}</small></button>)}</div>}
      </div></>}
  </div>;
}

// wide: Admin and Finance get a website layout (sidebar, wide content) on computers.
export default function Shell({ label, tabs, wide, fab }: { who?: string; label: string; tabs: Tab[]; wide?: boolean; fab?: ReactNode }) {
  const [tour, setTour] = useState(false);
  useEffect(() => { const t = setTimeout(async () => { if (!await tourSeen(label)) setTour(true); }, 1200); return () => clearTimeout(t); }, [label]);
  return (
    <div className={'screen' + (wide ? ' wide' : '')}>
      <header className="appbar">
        <picture><source media="(max-width:640px)" srcSet="/logo-mark-white.png" /><img src="/logo-white.png" alt="SHERO" /></picture>
        {wide ? <Suspense fallback={<span className="grow" />}><GlobalSearch admin={label === 'Admin'} /></Suspense> : <span className="grow" />}
        <Bell />
        <AppMenu label={label} onTour={() => setTour(true)} />
      </header>
      <main className="view">
        <InstallBanner />
        <Routes>
          {tabs.map(t => <Route key={t.path} path={t.path} element={t.element} />)}
          <Route path="*" element={<Navigate to={tabs[0].path} replace />} />
        </Routes>
      </main>
      {fab}
      <Tabs tabs={tabs.filter(t => !t.hidden)} />
      <Tour label={label} open={tour} onClose={() => setTour(false)} paths={tabs.filter(t => !t.hidden).map(t => ({ path: t.path.replace('/*', ''), label: t.label }))} />
    </div>
  );
}

// Phones show at most 5 tab buttons: the first 4 plus "More", which opens a list of the rest.
// Wide screens (sidebar) always show every tab.
function Tabs({ tabs }: { tabs: Tab[] }) {
  const [more, setMore] = useState(false);
  const loc = useLocation();
  useEffect(() => setMore(false), [loc.pathname]);
  const many = tabs.length > 5;
  const to = (t: Tab) => t.path.replace('/*', '');
  const extra = many ? tabs.slice(4) : [];
  const extraOn = extra.some(t => loc.pathname.split('/')[2] === to(t).split('/')[0]);
  return <>
    <nav className="tabs" aria-label="Sections">
      {tabs.map((t, i) => (
        <NavLink key={t.path} to={to(t)} className={({ isActive }) => (isActive ? 'on' : '') + (many && i >= 4 ? ' extra' : '')}>
          <Icon name={t.icon} />{t.short ? <><span className="tl-full">{t.label}</span><span className="tl-short">{t.short}</span></> : t.label}{t.badge ? <i className="navbadge" aria-label={`${t.badge} waiting`}>{t.badge > 99 ? '99+' : t.badge}</i> : null}</NavLink>
      ))}
      {many && <button type="button" className={'moretab' + (extraOn || more ? ' on' : '')} aria-expanded={more} onClick={() => setMore(m => !m)}><Icon name="more" />More</button>}
    </nav>
    {more && <div className="moresheet-bg" onClick={() => setMore(false)}>
      <div className="moresheet" role="menu" onClick={e => e.stopPropagation()}>
        {extra.map(t => <NavLink key={t.path} to={to(t)} role="menuitem" className={({ isActive }) => isActive ? 'on' : ''}><Icon name={t.icon} />{t.label}{t.badge ? <i className="navbadge">{t.badge}</i> : null}</NavLink>)}
      </div>
    </div>}
  </>;
}

export const Soon = ({ what }: { what: string }) => <div className="empty">{what} is coming soon.</div>;
