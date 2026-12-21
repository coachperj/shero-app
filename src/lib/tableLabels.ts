// On phones, tables become one card per row (see .tbl in styles.css). Each cell needs its column's
// name to show beside the value, so copy every header's text onto its cells as data-label.
function label() {
  document.querySelectorAll<HTMLTableElement>('table.tbl').forEach(t => {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent?.trim() ?? '');
    t.querySelectorAll('tbody tr').forEach(tr => {
      let i = 0;
      for (const td of tr.children as unknown as HTMLElement[]) {
        const l = heads[i] ?? '';
        if (td.dataset.label !== l) td.dataset.label = l;
        i += Number(td.getAttribute('colspan') ?? 1);
      }
    });
  });
}
let queued = false;
new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; label(); }); })
  .observe(document.documentElement, { childList: true, subtree: true });
