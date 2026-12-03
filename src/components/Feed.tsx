import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday } from '../lib/format';
import Loading from './Loading';

export type Post = { id: string; title: string; message: string; pinned: boolean; start_date: string; end_date: string | null; instagram_url: string | null;
  photo_path: string | null; link_url: string | null; audience: string };

// Instagram post links become an embedded post.
export const igEmbed = (u: string | null) => { const m = u?.match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|tv)\/([\w-]+)/); return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/` : ''; };
export const photoUrl = (p: string) => supabase.storage.from('merch').getPublicUrl(p).data.publicUrl;
const when = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });

export function PostCard({ n, showAudience }: { n: Post; showAudience?: boolean }) {
  return <article className="post">
    {n.photo_path && <img className="ph" src={photoUrl(n.photo_path)} alt="" loading="lazy" />}
    <div className="pb">
      <div className="pm">{n.pinned ? '📌 Pinned · ' : ''}{when(n.start_date)}{showAudience ? ' · For ' + n.audience.toLowerCase() : ''}</div>
      <b>{n.title}</b>
      <p>{n.message}</p>
      {n.link_url && /^https?:\/\//.test(n.link_url) && <a className="btn ghost sm" style={{ justifySelf: 'start' }} href={n.link_url} target="_blank" rel="noreferrer">Open link</a>}
      {igEmbed(n.instagram_url) && <iframe className="igframe" src={igEmbed(n.instagram_url)} title={'Instagram post: ' + n.title} loading="lazy" />}
    </div>
  </article>;
}

// The SHERO feed: announcements for this portal, pinned first, newest next.
export default function Feed({ audience }: { audience: 'Members' | 'Coaches' }) {
  const { data, error } = useLoad('feed:' + audience, async () => {
    const today = manilaToday();
    const { data, error } = await supabase.from('family_announcements').select('*').eq('active', true).in('audience', [audience, 'Everyone'])
      .lte('start_date', today).order('pinned', { ascending: false }).order('start_date', { ascending: false }).limit(60);
    if (error) throw error;
    return ((data ?? []) as Post[]).filter(n => !n.end_date || n.end_date >= today);
  });
  return <>
    <h2 className="h">Feed</h2>
    {!data ? <Loading error={error} /> : data.length === 0 ? <div className="empty">No posts yet. SHERO news and announcements will show here.</div> :
      <div className="feed">{data.map(n => <PostCard key={n.id} n={n} />)}</div>}
  </>;
}
