import RichText from './RichText';
import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';
import { manilaToday } from '../lib/format';
import Loading from './Loading';

export type Post = { id: string; title: string; message: string; pinned: boolean; start_date: string; end_date: string | null; instagram_url: string | null;
  photo_path: string | null; link_url: string | null; audience: string; comments_enabled?: boolean; created_at?: string; card?: string | null; tagged_name?: string | null };
type Comment = { id: string; name: string; body: string; at: string; mine: boolean };
type Social = { reactions: Record<string, number>; mine: string | null; comments: Comment[] };

export const REACTIONS = ['👍', '❤️', '😂', '😮', '👏', '🥋'];
const LABEL: Record<string, string> = { '👍': 'Like', '❤️': 'Love', '😂': 'Haha', '😮': 'Wow', '👏': 'Clap', '🥋': 'Osu!' };

// Instagram post links become an embedded post.
export const igEmbed = (u: string | null) => { const m = u?.match(/instagram\.com\/(?:[\w.]+\/)?(p|reel|tv)\/([\w-]+)/); return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/` : ''; };
export const photoUrl = (p: string) => supabase.storage.from('merch').getPublicUrl(p).data.publicUrl;
const when = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
const ago = (t: string) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000);
  return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : new Date(t).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }); };

// One post, Facebook style: who posted, the message and photo, reactions, then comments.
export function PostCard({ n, social, onChange, showAudience, moderator, onRemoved }: { n: Post; social?: Social; onChange?: () => void; showAudience?: boolean; moderator?: boolean; onRemoved?: () => void }) {
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const s = social ?? { reactions: {}, mine: null, comments: [] };
  const total = Object.values(s.reactions).reduce((a, b) => a + b, 0);
  const top = Object.entries(s.reactions).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([e]) => e);
  const live = !!onChange;
  async function react(e: string | null) {
    setPicking(false);
    const { error } = await supabase.rpc('react_post', { p_post: n.id, p_emoji: e });
    if (error) alert(error.message); onChange?.();
  }
  async function send() {
    if (!text.trim()) return; setBusy(true);
    const { error } = await supabase.rpc('comment_post', { p_post: n.id, p_body: text });
    setBusy(false); if (error) return alert(error.message);
    setText(''); onChange?.();
  }
  async function hide(id: string) {
    if (!confirm('Remove this comment?')) return;
    const { error } = await supabase.rpc('hide_comment', { p_id: id }); if (error) alert(error.message); onChange?.();
  }
  async function remove() {
    if (!confirm('Delete this post? It disappears from the feed for everyone.')) return;
    const { error } = await supabase.from('family_announcements').update({ active: false }).eq('id', n.id);
    if (error) return alert(error.message); onRemoved?.();
  }
  const comments = open ? s.comments : s.comments.slice(-2);
  return <article className="post">
    <div className="ph-head">
      <span className="avatar" aria-hidden="true"><img src="/icon-192.png" alt="" /></span>
      <div className="grow"><b>SHERO Taekwondo</b>{n.card === 'birthday' && n.tagged_name ? <> is celebrating with <span className="tag">{n.tagged_name}</span></> : null}<div className="pm">{n.pinned ? '📌 Pinned · ' : ''}{when(n.start_date)}{showAudience ? ' · For ' + n.audience.toLowerCase() : ''}</div></div>
      {moderator && <button className="btn ghost sm" onClick={remove}>Delete</button>}
    </div>
    <div className="pb"><b className="pt">{n.title}</b><RichText text={n.message} />
      {n.link_url && /^https?:\/\//.test(n.link_url) && <a className="btn ghost sm" style={{ justifySelf: 'start' }} href={n.link_url} target="_blank" rel="noreferrer">Open link</a>}</div>
    {n.card === 'birthday' && <div className="gcard" aria-label={'Birthday card for ' + (n.tagged_name ?? '')}>
      <div className="gk">Taekwondo</div>
      <div className="gt">Happy <em>birthday</em></div>
      <div className="nm">{n.tagged_name}</div>
      <div className="gf">From your SHERO family</div></div>}
    {n.photo_path && <img className="ph" src={photoUrl(n.photo_path)} alt="" loading="lazy" />}
    {igEmbed(n.instagram_url) && <div className="pb"><iframe className="igframe" src={igEmbed(n.instagram_url)} title={'Instagram post: ' + n.title} loading="lazy" /></div>}
    {(total > 0 || s.comments.length > 0) && <div className="psum">
      <span>{total > 0 && <><span className="rx">{top.join('')}</span> {total}</>}</span>
      {s.comments.length > 0 && <button className="linkbtn" onClick={() => setOpen(!open)}>{s.comments.length} comment{s.comments.length > 1 ? 's' : ''}</button>}</div>}
    {live && <div className="pact">
      <div className="rxwrap">
        <button className={s.mine ? 'on' : ''} onClick={() => s.mine ? react(null) : setPicking(!picking)} aria-expanded={picking}>
          {s.mine ? <>{s.mine} {LABEL[s.mine]}</> : <>👍 React</>}</button>
        {picking && <div className="rxpick" role="menu">{REACTIONS.map(e =>
          <button key={e} role="menuitem" title={LABEL[e]} aria-label={LABEL[e]} onClick={() => react(e)}>{e}</button>)}</div>}
      </div>
      <button onClick={() => setOpen(true)} disabled={n.comments_enabled === false && !s.comments.length}>💬 Comment</button>
    </div>}
    {(comments.length > 0 || (open && live)) && <div className="pcom">
      {!open && s.comments.length > 2 && <button className="linkbtn" onClick={() => setOpen(true)}>View all {s.comments.length} comments</button>}
      {comments.map(c => <div key={c.id} className="cmt"><div className="bubble"><b>{c.name}</b><div>{c.body}</div></div>
        <div className="cmeta">{ago(c.at)}{(c.mine || moderator) && <button className="linkbtn" onClick={() => hide(c.id)}>Remove</button>}</div></div>)}
      {open && live && (n.comments_enabled === false ? <div className="small">Comments are turned off for this post.</div> :
        <div className="cin"><input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && send()} placeholder="Write a comment…" aria-label="Write a comment" maxLength={1000} />
          <button className="btn sm" disabled={busy || !text.trim()} onClick={send}>Post</button></div>)}
    </div>}
  </article>;
}

// The SHERO feed: posts for this portal, pinned first, newest next, with reactions and comments.
export default function Feed({ audience, moderator }: { audience: 'Members' | 'Coaches' | 'All'; moderator?: boolean }) {
  const { data, error, refresh } = useLoad('feed:' + audience, async () => {
    const today = manilaToday();
    let q = supabase.from('family_announcements').select('*').eq('active', true).lte('start_date', today);
    if (audience !== 'All') q = q.in('audience', [audience, 'Everyone']);
    const { data, error } = await q.order('pinned', { ascending: false }).order('start_date', { ascending: false }).order('created_at', { ascending: false }).limit(60);
    if (error) throw error;
    return ((data ?? []) as Post[]).filter(n => !n.end_date || n.end_date >= today);
  });
  const ids = (data ?? []).map(p => p.id);
  const social = useLoad('feed-social:' + audience + ':' + ids.join(','), async () => {
    if (!ids.length) return {} as Record<string, Social>;
    const { data, error } = await supabase.rpc('post_social', { p_ids: ids });
    if (error) throw error;
    return (data ?? {}) as Record<string, Social>;
  });
  return <>
    {audience !== 'All' && <h2 className="h">Feed</h2>}
    {!data ? <Loading error={error} /> : data.length === 0 ? <div className="empty">No posts yet. SHERO news and announcements will show here.</div> :
      <div className="feed">{data.map(n => <PostCard key={n.id} n={n} social={social.data?.[n.id]} onChange={social.refresh} moderator={moderator} onRemoved={refresh} showAudience={audience === 'All'} />)}</div>}
  </>;
}
