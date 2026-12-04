import { useEffect, useState } from 'react';
import Dialog from './Dialog';

// "Add to home screen": on Android and computers (Chrome, Edge, Samsung Internet) one tap installs the app
// straight onto the home screen. iPhones don't allow that, so we show the two Safari steps instead.
type Prompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: Prompt | null = null;
const subs = new Set<() => void>();
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as Prompt; subs.forEach(f => f()); });
addEventListener('appinstalled', () => { deferred = null; subs.forEach(f => f()); });

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const KEY = 'shero-install-hidden';
const hiddenRecently = () => { try { return Date.now() - Number(localStorage.getItem(KEY) ?? 0) < 7 * 864e5; } catch { return false; } };

export default function InstallBanner({ dismissible = true }: { dismissible?: boolean }) {
  const [, tick] = useState(0); const [help, setHelp] = useState(false);
  const [hidden, setHidden] = useState(() => standalone() || (dismissible && hiddenRecently()));
  useEffect(() => { const f = () => tick(n => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  if (hidden || standalone()) return null;
  async function install() {
    if (!deferred) return setHelp(true);
    await deferred.prompt();
    const { outcome } = await deferred.userChoice; deferred = null;
    if (outcome === 'accepted') setHidden(true);
  }
  const apple = ios();
  return <>
    <div className="install" role="region" aria-label="Install the SHERO app">
      <img src="/icon-192.png" alt="" />
      <div><b>Get the SHERO app</b><span>Add it to your home screen. It opens like a normal app.</span></div>
      <button className="btn sm" onClick={install}>{apple ? 'How to add' : 'Install'}</button>
      {dismissible && <button className="linkbtn" aria-label="Hide for now" onClick={() => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ } setHidden(true); }}>Not now</button>}
    </div>
    {help && <Dialog title="Add SHERO to your home screen" onClose={() => setHelp(false)}>
      {apple ? <ol className="steps">
        <li>Open this page in <b>Safari</b>.</li>
        <li>Tap the <b>Share</b> button <span aria-hidden="true">(the square with an arrow ⬆︎)</span> at the bottom of the screen.</li>
        <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
        <li>Open SHERO from your home screen.</li>
      </ol> : <ol className="steps">
        <li>Open the browser menu <span aria-hidden="true">(⋮ at the top right)</span>.</li>
        <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
        <li>Tap <b>Install</b>. SHERO appears on your home screen.</li>
      </ol>}
    </Dialog>}
  </>;
}
