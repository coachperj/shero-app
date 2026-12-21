import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import App from './App';
import './styles.css';
import './components/Install';
import './lib/tableLabels'; // phone card layout for tables // catch the install prompt as early as possible
import { applyTheme, getTheme } from './lib/theme';
import { registerSW } from 'virtual:pwa-register';
import ErrorBoundary, { showFatal } from './components/ErrorBoundary';

addEventListener('error', e => showFatal(e.error ?? e.message));
// A new version replaced the file for a screen that wasn't opened yet: load the new version once instead of failing.
addEventListener('vite:preloadError', e => {
  if (sessionStorage.getItem('shero-chunk-reload')) return;
  e.preventDefault(); sessionStorage.setItem('shero-chunk-reload', '1'); location.reload();
});
setTimeout(() => sessionStorage.removeItem('shero-chunk-reload'), 15_000);
addEventListener('unhandledrejection', e => { if (String(e.reason?.message ?? e.reason).includes('Failed to fetch dynamically imported module')) showFatal(e.reason); });

// Pick up new versions right away: check for an update every minute and when the app comes back to the front,
// then reload into the new version.
registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    setInterval(() => reg.update(), 60_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update(); });
  },
});

applyTheme(getTheme());
// The page loaded fine: allow another fresh-copy reload later, and tidy the address bar after one.
setTimeout(() => sessionStorage.removeItem('shero-fresh'), 10_000);
// If the page's styles didn't load (an update was half-way out), load a fresh copy once.
addEventListener('load', () => {
  if (getComputedStyle(document.documentElement).getPropertyValue('--plum').trim() || sessionStorage.getItem('shero-css')) return;
  sessionStorage.setItem('shero-css', '1');
  const u = new URL(location.href); u.searchParams.set('fresh', String(Date.now()));
  const go = () => location.replace(u.toString());
  if (navigator.serviceWorker) navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))).then(go, go); else go();
});
setTimeout(() => sessionStorage.removeItem('shero-css'), 30_000);
{ const u = new URL(location.href); if (u.searchParams.has('fresh')) { u.searchParams.delete('fresh'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
);
