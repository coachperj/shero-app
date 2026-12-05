// Light (default), dark, or follow the phone. Saved on this device only.
export type Theme = 'system' | 'light' | 'dark';
const KEY = 'shero:theme';
export function getTheme(): Theme {
  try { const t = localStorage.getItem(KEY); return t === 'system' || t === 'dark' ? t : 'light'; } catch { return 'light'; }
}
export function applyTheme(t: Theme) {
  const el = document.documentElement;
  el.setAttribute('data-theme', t);
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#3a1f3d' : '#3f2141');
}
export function setTheme(t: Theme) {
  try { if (t === 'light') localStorage.removeItem(KEY); else localStorage.setItem(KEY, t); } catch { /* private mode */ }
  applyTheme(t);
}
export const isDarkNow = () => {
  const t = getTheme();
  return t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
};
