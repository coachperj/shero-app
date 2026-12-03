import { Component, type ReactNode } from 'react';

// Clears the saved copy of the app (service worker and caches) and loads it fresh.
export async function resetApp() {
  try {
    for (const r of await navigator.serviceWorker?.getRegistrations?.() ?? []) await r.unregister();
    for (const k of await caches?.keys?.() ?? []) await caches.delete(k);
  } catch { /* ignore */ }
  location.replace('/');
}

const box = (msg: string) => `<div style="max-width:520px;margin:12vh auto;padding:24px;font-family:Inter,system-ui,sans-serif;background:#fff;color:#19151b;border-radius:16px;box-shadow:0 4px 24px rgba(0,0,0,.2)">
<h2 style="margin:0 0 8px;color:#3f2141">Something went wrong</h2>
<p style="margin:0 0 12px">The app hit an error while loading. Tap the button to load a fresh copy.</p>
<button id="shero-reset" style="background:#3f2141;color:#fff;border:0;border-radius:10px;padding:12px 18px;font:inherit;font-weight:600;cursor:pointer">Reload the app</button>
<pre style="white-space:pre-wrap;font-size:12px;color:#6f6873;margin:16px 0 0">${msg.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]!))}</pre></div>`;

// Shown when the page would otherwise stay blank.
export function showFatal(err: unknown) {
  const root = document.getElementById('root');
  if (!root || root.querySelector('.appbar, .signin, .view, .screen, .empty, .public')) return;
  const e = err as { message?: string; stack?: string };
  root.innerHTML = box(`${e?.message ?? String(err)}\n${(e?.stack ?? '').split('\n').slice(0, 4).join('\n')}`);
  document.getElementById('shero-reset')?.addEventListener('click', resetApp);
}

export default class ErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() {
    const e = this.state.err;
    if (!e) return this.props.children;
    return <div dangerouslySetInnerHTML={{ __html: box(`${e.message}\n${(e.stack ?? '').split('\n').slice(0, 4).join('\n')}`) }}
      onClick={ev => { if ((ev.target as HTMLElement).id === 'shero-reset') resetApp(); }} />;
  }
}
