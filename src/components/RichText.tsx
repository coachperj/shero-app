import { Fragment, type ReactNode } from 'react';

// Shows the simple formatting typed in posts: **bold**, *italic*, __underline__, links,
// and lines starting with "- ", "* " or "• " (bullets) or "1. " (numbered). Forgiving about stray spaces,
// e.g. "**NO CLASSES **on" still shows bold with the space kept.
const TOKEN = /\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)|(https?:\/\/[^\s<]+)/g;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []; let last = 0, k = 0;
  const wrap = (s: string, el: (t: string) => ReactNode) => {
    const lead = /^\s/.test(s), trail = /\s$/.test(s);
    out.push(<Fragment key={k++}>{lead ? ' ' : ''}{el(s.trim())}{trail ? ' ' : ''}</Fragment>);
  };
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    const pre = m[3] ?? '';
    out.push(text.slice(last, at) + pre);
    if (m[1] != null) wrap(m[1], t => <b>{t}</b>);
    else if (m[2] != null) wrap(m[2], t => <u>{t}</u>);
    else if (m[4] != null) wrap(m[4], t => <i>{t}</i>);
    else if (m[5]) out.push(<a key={k++} href={m[5]} target="_blank" rel="noreferrer">{m[5]}</a>);
    last = at + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

export default function RichText({ text, className }: { text: string; className?: string }) {
  const blocks: ReactNode[] = []; let para: string[] = []; let list: { ol: boolean; items: string[] } | null = null;
  const flushP = () => { if (para.length) blocks.push(<p key={blocks.length}>{para.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>)}</p>); para = []; };
  const flushL = () => { if (list) { const items = list.items.map((t, i) => <li key={i}>{inline(t)}</li>); blocks.push(list.ol ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>); } list = null; };
  for (const raw of String(text ?? '').split('\n')) {
    const b = raw.match(/^\s*[-*•]\s+(.*)$/), n = raw.match(/^\s*\d+[.)]\s+(.*)$/);
    if (b || n) { flushP(); const ol = !b; if (list && list.ol !== ol) flushL(); (list ??= { ol, items: [] }).items.push((b ?? n)![1]); }
    else if (!raw.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(raw); }
  }
  flushP(); flushL();
  return <div className={'rich ' + (className ?? '')}>{blocks}</div>;
}
