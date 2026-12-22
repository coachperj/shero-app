import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

// Student profile pictures (v68): private bucket "avatars", <student_id>/<random>.jpg, saved through RPC set_student_photo.
export const initials = (n: string) => (n ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const HUES = ['#e8a33d', '#c76b8f', '#6b8fd6', '#5aa27c', '#9a6bd6', '#d6705a', '#4aa3a8'];
export const hue = (id: string) => HUES[[...(id ?? '')].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

// Signed links are fetched in batches (one request for a whole list) and kept for the session.
const cache = new Map<string, Promise<string | null>>();
let queue: { path: string; done: (u: string | null) => void }[] = [];
function signed(path: string) {
  let p = cache.get(path);
  if (!p) {
    p = new Promise(done => {
      queue.push({ path, done });
      if (queue.length === 1) setTimeout(async () => {
        const batch = queue; queue = [];
        const { data } = await supabase.storage.from('avatars').createSignedUrls(batch.map(b => b.path), 60 * 60 * 12);
        batch.forEach((b, i) => b.done(data?.[i]?.signedUrl ?? null));
      }, 30);
    });
    cache.set(path, p);
  }
  return p;
}

async function squareJpeg(file: File, px = 480): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const c = document.createElement('canvas'); c.width = c.height = Math.min(px, side);
  c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Could not read the picture')), 'image/jpeg', 0.85));
}

export default function Avatar({ id, name, path, size = 40, edit, onChange }: { id: string; name: string; path?: string | null; size?: number; edit?: boolean; onChange?: (path: string | null) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [cur, setCur] = useState(path ?? null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setCur(path ?? null), [path]);
  useEffect(() => { let on = true; setUrl(null); if (cur) signed(cur).then(u => on && setUrl(u)); return () => { on = false; }; }, [cur]);
  async function pick(f: File) {
    setBusy(true);
    try {
      const blob = await squareJpeg(f);
      const p = `${id}/${crypto.randomUUID()}.jpg`;
      const up = await supabase.storage.from('avatars').upload(p, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const r = await supabase.rpc('set_student_photo', { p_student: id, p_path: p });
      if (r.error) throw r.error;
      cache.set(p, Promise.resolve(URL.createObjectURL(blob)));
      setCur(p); onChange?.(p);
    } catch (e: any) { alert('Photo not saved: ' + (e.message ?? e)); }
    setBusy(false);
  }
  const face = <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36, background: url ? 'var(--soft)' : hue(id) }}>
    {url ? <img src={url} alt="" /> : initials(name)}</span>;
  if (!edit) return face;
  return <button type="button" className="avatar-edit" title={cur ? 'Change photo' : 'Add a photo'} aria-label={cur ? 'Change photo of ' + name : 'Add a photo of ' + name} disabled={busy} onClick={() => file.current?.click()}>
    {face}<span className="avatar-cam" aria-hidden>{busy ? '…' : '📷'}</span>
    <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ''; }} />
  </button>;
}
