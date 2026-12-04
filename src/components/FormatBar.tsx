import { useRef, type ReactNode } from 'react';

// A message box with formatting buttons. Formatting is stored as simple marks the email understands:
// **bold**, *italic*, __underline__, "- " bullets and "1. " numbered lines.
export const stripMarks = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1$2');

export default function FormatText({ id, value, onChange, rows = 8, after }: { id: string; value: string; onChange: (v: string) => void; rows?: number; after?: ReactNode }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  function wrap(mark: string) {
    const el = ref.current!; const a = el.selectionStart, b = el.selectionEnd;
    const sel = value.slice(a, b) || 'text';
    const next = value.slice(0, a) + mark + sel + mark + value.slice(b);
    onChange(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + mark.length, a + mark.length + sel.length); });
  }
  function list(kind: 'bullet' | 'number') {
    const el = ref.current!; let a = el.selectionStart, b = el.selectionEnd;
    a = value.lastIndexOf('\n', a - 1) + 1; const e = value.indexOf('\n', b); b = e < 0 ? value.length : e;
    const lines = value.slice(a, b).split('\n');
    const clean = lines.map(l => l.replace(/^\s*([-•]|\d+[.)])\s+/, ''));
    const already = lines.every(l => kind === 'bullet' ? /^\s*[-•]\s+/.test(l) : /^\s*\d+[.)]\s+/.test(l));
    const out = already ? clean : clean.map((l, i) => (kind === 'bullet' ? '- ' : `${i + 1}. `) + l);
    onChange(value.slice(0, a) + out.join('\n') + value.slice(b));
    requestAnimationFrame(() => el.focus());
  }
  const B = (label: ReactNode, title: string, fn: () => void) =>
    <button type="button" className="fmtbtn" title={title} aria-label={title} onMouseDown={e => e.preventDefault()} onClick={fn}>{label}</button>;
  return <div className="fmtbox">
    <div className="fmtbar" role="toolbar" aria-label="Formatting">
      {B(<b>B</b>, 'Bold', () => wrap('**'))}{B(<i>I</i>, 'Italic', () => wrap('*'))}{B(<u>U</u>, 'Underline', () => wrap('__'))}
      <span className="fmtsep" />{B('• List', 'Bulleted list', () => list('bullet'))}{B('1. List', 'Numbered list', () => list('number'))}
      {after && <><span className="grow" />{after}</>}
    </div>
    <textarea id={id} ref={ref} rows={rows} value={value} onChange={e => onChange(e.target.value)} />
    <div className="small">Select words, then tap B, I or U. For a list, put each item on its own line, select them and tap a list button.</div>
  </div>;
}
