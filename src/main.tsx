import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './lib/auth';
import App from './App';
import './styles.css';
import './components/Install'; // catch the install prompt as early as possible
import { applyTheme, getTheme } from './lib/theme';
import { registerSW } from 'virtual:pwa-register';
import ErrorBoundary, { showFatal } from './components/ErrorBoundary';

addEventListener('error', e => showFatal(e.error ?? e.message));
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
