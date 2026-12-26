/**
 * Main's calm style inside the frame (docs/LANGUAGES.md §8 *Style inside the frame*): the chrome of a course — its titles,
 * buttons, summaries, notes — drops its pictographs like the rest of the frame (the frame uses line icons); flags, lesson
 * text, foreign words, exercise pictures, what the learner types and the step signs stay. The course's views draw their
 * chrome plain themselves; this keeps a course drawn into the frame plain while it redraws itself (a run, a card drawn
 * again, a word's card over the page). Moved from engine/lang/99z_frame.js (framePlainTree, frameWatch).
 *
 *   const stop = watchFramePlain(host)   the course drawn into host (and its word cards over the page) kept plain
 */

/** Pictographs as the frame drops them from chrome text (arrows, ©®™, geometric shapes, ✓ and ✕ stay). */
export const FRAME_EMO =
  /(?![\u00A9\u00AE\u2122\u2190-\u21FF\u25A0-\u25FF\u2713\u2715])\p{Extended_Pictographic}(?:\uFE0F|\u20E3|[\u{1F3FB}-\u{1F3FF}]|\u200D\p{Extended_Pictographic})*\uFE0F?[ \u00A0]?/gu;
/** The chrome: what loses its pictographs. */
const FRAME_TEXT = 'h1, h2, h3, h4, summary, button.btn, .lx-note, .lx-sub';
/** What keeps them inside the chrome: words, tiles, options, prompts, exercises, state signs, flags, foreign text, fields. */
const FRAME_KEEP =
  '.lx-w, .lx-tile, .lx-temoji, .lx-opt, .lx-prompt, .lx-glyphs, .lx-stage .lx-ex, .lx-ns, .lx-flag, .lx-laneicon, .lx-new, [lang]:not([lang|="en"]), textarea, input, select, .ns-ico';

/** Chrome text without pictographs, and without the ▶ that leads a button's words. */
export function framePlainTree(root: Node): void {
  const el = root.nodeType === 1 ? (root as Element) : root.parentElement;
  if (!el) return;
  const doc = el.ownerDocument,
    w = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */),
    list: Text[] = [];
  let n: Node | null;
  while ((n = w.nextNode())) list.push(n as Text);
  for (const t of list) {
    const p = t.parentElement,
      v0 = t.nodeValue ?? '';
    if (!p?.closest(FRAME_TEXT) || p.closest(FRAME_KEEP)) continue;
    FRAME_EMO.lastIndex = 0;
    if (!FRAME_EMO.test(v0) && !/^\s*\u25B6/.test(v0)) continue;
    FRAME_EMO.lastIndex = 0;
    const v = v0
      .replace(FRAME_EMO, '')
      .replace(/^(\s*)\u25B6\s*/, '$1')
      .replace(/^[ \u00A0]+(?=\S)/, '');
    if (v !== v0) t.nodeValue = v;
  }
}

/** Keeps the course drawn into `host` plain while it redraws itself, and a word's card over the page (.lx-pop) too. */
export function watchFramePlain(host: HTMLElement): () => void {
  const doc = host.ownerDocument;
  framePlainTree(host);
  const inHost = new MutationObserver(ms => {
    for (const m of ms) m.addedNodes.forEach(framePlainTree);
  });
  inHost.observe(host, { childList: true, subtree: true });
  const pops = new MutationObserver(ms => {
    for (const m of ms)
      m.addedNodes.forEach(x => {
        if (x.nodeType === 1 && (x as Element).classList.contains('lx-pop')) framePlainTree(x);
      });
  });
  pops.observe(doc.body, { childList: true });
  return () => {
    inHost.disconnect();
    pops.disconnect();
  };
}
