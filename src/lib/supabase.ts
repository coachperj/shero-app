import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Read before the client consumes the URL: did they arrive from an emailed link?
const linkType = typeof location !== 'undefined' ? new URLSearchParams(location.hash.slice(1)).get('type') : null;
export const cameFromEmailLink = linkType === 'magiclink' || linkType === 'recovery' || linkType === 'signup';

export const supabaseConfigured = Boolean(url && key);

// persistSession keeps people signed in on their phone (the old portal used
// sessionStorage, which signed parents out whenever the tab closed).
export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});
