/**
 * 文A word linking on the page (docs/BRIDGE.md §4; formerly engine/wordlink.js): decorate(root, idx, { pick }) wraps the
 * matches of every text node in root (never inside code, maths, buttons, links, inputs, ASCII diagrams, an exercise or a
 * formula KaTeX has not drawn yet: domain/words.ts SKIP and mathRanges) in <span class="nw"> — with a gloss
 * <span class="nw nw-g">word<span class="nw-rt">…</span></span> (the gloss sits under the word without widening it, as a
 * <ruby> would) — and undecorate(root) puts the plain text back. pick(entry, ctx) decides per match: null = leave it, else
 * { sense, gloss?, glossLang?, cls? }; ctx = { block, blockText, offset (in blockText), text (of the node), form }.
 */
import { find, fold, index, mathRanges, SKIP, type WordEntry, type WordIndex, type WordMatch } from '../domain/words.ts';

export interface WordPick {
  readonly sense?: string | null;
  readonly gloss?: string | null;
  readonly glossLang?: string | null;
  readonly cls?: string | null;
}
export interface PickContext {
  readonly block: Element;
  readonly blockText?: string;
  readonly offset: number;
  readonly text: string;
  readonly form: string;
}
export interface DecorateOptions<E extends WordEntry> {
  readonly pick?: (entry: E, ctx: PickContext) => WordPick | null;
  /** more places never to link (a CSS selector list) */
  readonly skip?: string;
  /** the element whose text an offset counts in */
  readonly blockSel?: string;
}

function wordEl<E extends WordEntry>(doc: Document, m: WordMatch<E>, p: WordPick): HTMLElement {
  const gl = p.gloss != null && p.gloss !== '';
  const w = doc.createElement('span');
  w.className = 'nw' + (gl ? ' nw-g' : '') + (p.cls ? ' ' + p.cls : '');
  w.dataset['k'] = m.entry.k;
  if (p.sense) w.dataset['s'] = p.sense;
  w.tabIndex = 0;
  w.setAttribute('role', 'button');
  w.append(m.form);
  if (gl) {
    const rt = doc.createElement('span');
    rt.className = 'nw-rt';
    rt.textContent = p.gloss ?? '';
    if (p.glossLang) {
      rt.lang = p.glossLang;
      rt.dir = 'auto';
    }
    w.append(rt);
  }
  return w;
}

/** Wraps the matches inside root → how many words were wrapped. */
export function decorate<E extends WordEntry>(
  root: Element | null | undefined,
  idx: WordIndex<E> | null | undefined,
  { pick, skip = '', blockSel = '[data-bid]' }: DecorateOptions<E> = {},
): number {
  if (!root || !idx?.size) return 0;
  const doc = root.ownerDocument,
    sel = skip ? SKIP + ', ' + skip : SKIP,
    offsets = new Map<Element, number>(),
    texts = new Map<Element, string>();
  let n = 0;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */),
    nodes: Text[] = [];
  for (let t = walker.nextNode(); t; t = walker.nextNode()) nodes.push(t as Text);
  for (const t of nodes) {
    const par = t.parentElement,
      block = par?.closest(blockSel) ?? root,
      at = offsets.get(block) ?? 0;
    offsets.set(block, at + t.data.length);
    if (!texts.has(block)) texts.set(block, block.textContent); // the block's text before any gloss went in
    if (!par || par.closest(sel) || !t.data.trim()) continue;
    const math = mathRanges(t.data);
    const hits = find(t.data, idx).filter(m => !math.some(([a, b]) => m.i < b && m.j > a));
    if (!hits.length) continue;
    const frag = doc.createDocumentFragment();
    let pos = 0,
      used = 0;
    for (const m of hits) {
      const p = pick
        ? pick(m.entry, { block, blockText: texts.get(block) ?? '', offset: at + m.i, text: t.data, form: m.form })
        : { sense: null };
      if (!p) continue;
      if (m.i > pos) frag.append(t.data.slice(pos, m.i));
      frag.append(wordEl(doc, m, p));
      pos = m.j;
      used++;
    }
    if (!used) continue;
    if (pos < t.data.length) frag.append(t.data.slice(pos));
    t.replaceWith(frag);
    n += used;
  }
  return n;
}

/** Back to plain text (a level changed, the help was turned off). */
export function undecorate(root: Element | null | undefined): void {
  if (!root) return;
  for (const w of root.querySelectorAll('.nw')) {
    w.querySelector('.nw-rt')?.remove();
    w.replaceWith(root.ownerDocument.createTextNode(w.textContent));
  }
  root.normalize();
}

/** The word-linking core as the help's screens use it (help.ts WordLinker). */
export const wordLinker = Object.freeze({ index, decorate, undecorate, fold });
