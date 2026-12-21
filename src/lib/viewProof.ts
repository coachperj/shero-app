import { supabase } from './supabase';

// Shows a private screenshot in a full-screen overlay inside the app.
// (Opening a new tab after an await is blocked on phones and in the installed app.)
// Several files (e.g. waivers) are stacked and scroll.
export async function viewProof(path?: string | string[] | null, bucket = 'proofs') {
  const paths = (Array.isArray(path) ? path : [path]).filter(Boolean) as string[];
  if (!paths.length) return alert('No screenshot attached.');
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, 600);
  if (error || !data) return alert(error?.message ?? 'Could not open the file.');
  const urls = data.map(d => d.signedUrl).filter(Boolean) as string[];
  if (!urls.length) return alert('Could not open the file.');
  const url = urls[0];
  const wrap = document.createElement('div');
  wrap.className = 'proofview';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', 'Screenshot');
  const bar = document.createElement('div');
  bar.className = 'proofview-bar';
  const open = document.createElement('a');
  open.href = url; open.target = '_blank'; open.rel = 'noopener'; open.textContent = 'Open full size';
  const close = document.createElement('button');
  close.type = 'button'; close.textContent = 'Close';
  bar.append(open, close);
  const body = document.createElement('div');
  body.className = 'proofview-body';
  urls.forEach((u, i) => body.append(/\.pdf($|\?)/i.test(paths[i] ?? '')
    ? Object.assign(document.createElement('iframe'), { src: u, title: 'Document' })
    : Object.assign(document.createElement('img'), { src: u, alt: 'Screenshot' })));
  if (urls.length > 1) open.textContent = 'Open first full size';
  wrap.append(bar, body);
  const done = () => { wrap.remove(); document.removeEventListener('keydown', key); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') done(); };
  close.onclick = done;
  wrap.onclick = e => { if (e.target === wrap) done(); };
  document.addEventListener('keydown', key);
  document.body.append(wrap);
}
