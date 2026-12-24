/* =====================================================================================
   noema-academy — word linking: the one place that finds a dictionary's words in a page's text (docs/BRIDGE.md §4).
   A dictionary is a list of entries { k, forms: [...], case? } (forms may be several words: "data skew"); the text is
   cut into words (letters, marks and digits; ' and - inside a word belong to it), every word is compared folded
   (NoemaCore.search.fold, src/features/search/domain/fold.ts: accents, case, final sigma … do not matter; Arabic clitics too: readings()), the longest
   entry that starts at a word wins.
     · tokenize(text) → [{ t, i, j }] · index(entries) → idx · find(text, idx) → [{ i, j, entry, form }]
     · decorate(root, idx, { pick }) wraps the matches of every text node in root (never inside code, maths, buttons,
       links, inputs, ASCII diagrams, an exercise or a formula KaTeX has not drawn yet) in <span class="nw"> — with a gloss <span class="nw nw-g">word<span class="nw-rt">…</span></span>
       (the gloss sits under the word without widening it, as a <ruby> would) — and
       undecorate(root) puts the plain text back. pick(entry, ctx) decides per match: null = leave it, else
       { sense, gloss?, glossLang?, cls? }; ctx = { block, blockText, offset (in blockText), text (of the node), form }.
   No DOM in tokenize / index / find: they run in Node too (tests/bridge_core.js). Modelled on the language courses'
   linkRuns (engine/lang/00_base.js), which may move onto this core later (docs/LANGUAGE_RULES.md process).
   ===================================================================================== */
(function (root) {
  'use strict';
  const fold = s => (root.NoemaCore?.search ? root.NoemaCore.search.fold(s) : String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase());
  /* i18n-ignore-start */   // patterns and CSS selectors
  const WORD = /[\p{L}\p{M}\p{N}]+(?:['’\-‐][\p{L}\p{M}\p{N}]+)*/gu;
  const GAP = /^[ \t ]+$/;   // between the words of one entry: spaces only (never across a line or punctuation)
  /** Where words are never linked: code, maths, controls, links (but a glossary term's link, docs/GLOSSARY.md: its words keep their language help), the learner's own input, exercises (no answer may leak). */
  const SKIP = 'code, pre, kbd, samp, .pre, .katex, .katex-display, svg, math, button, a:not(.glink), input, textarea, select, option, label, '
    + '.diagram, .nw, .nw-rt, [data-nowl], .quickzone, .excard, .ex, .opts, .opt, .fb, .sectools, .secnav, .continue';
  /* i18n-ignore-end */

  /** A word with the clitics Arabic writes onto it (و ف, then ب ل ك, then the article ال; لل = ل + ال) → the word, then
      each shorter reading: "والجدول" → والجدول, الجدول, جدول; an English possessive → also without 's; a French elision
      (l' d' j' m' n' s' t' c' qu' …) → also without it. Other words: the
      word alone. Entries are written without them. */
  const AR = /^[\u0600-\u06FF]/;
  function readings(f) {
    if (/'s$/.test(f) && f.length > 3) return [f, f.slice(0, -2)];   // an English possessive: "today's" is a form of "today"
    const el = /^(?:l|d|j|m|n|s|t|c|qu|jusqu|lorsqu|puisqu)['’](.{2,})$/.exec(f);   // a French elision: "l'hélicase" → hélicase
    if (el) return [f, el[1]];
    if (!AR.test(f)) return [f];
    const out = [f], add = w => { if (w.length >= 2 && !out.includes(w)) out.push(w); };
    for (const a of [f, ...(/^[وف]/.test(f) ? [f.slice(1)] : [])]) {
      add(a);
      for (const b of [a, ...(/^[بلك]/.test(a) ? [a.slice(1)] : [])]) {
        add(b);
        if (b.startsWith('ال')) add(b.slice(2));
        if (b.startsWith('لل')) add(b.slice(2));
      }
    }
    return out;
  }

  /** The formulas still written as TeX in a text, exactly as KaTeX's auto-render will find them (the delimiters of
      engine/src/80_math.js in its order: $$…$$, \\[…\\], \\(…\\), $…$; the closing one outside every {…}, a \\x skipped;
      an unclosed one leaves the rest as text; mathRanges in src/features/study/ui/text.ts is the same) → [[start, end)…].
      KaTeX draws them a moment after the page: a word wrapped before that would cut the formula in two and the learner
      would see its TeX, so no word inside one is ever linked. */
  const PAGE_MATH = [['$$', '$$'], ['\\[', '\\]'], ['\\(', '\\)'], ['$', '$']];
  function endOfMath(right, s, from) {
    let depth = 0;
    for (let i = from; i < s.length; i++) {
      const c = s[i];
      if (depth <= 0 && s.startsWith(right, i)) return i;
      if (c === '\\') i++; else if (c === '{') depth++; else if (c === '}') depth--;
    }
    return -1;
  }
  function mathRanges(text) {
    const s = String(text ?? ''), out = [];
    for (let at = 0; ;) {
      let open = -1, pair = null;
      for (const d of PAGE_MATH) { const i = s.indexOf(d[0], at); if (i >= 0 && (open < 0 || i < open)) { open = i; pair = d; } }
      if (!pair) return out;
      const close = endOfMath(pair[1], s, open + pair[0].length);
      if (close < 0) return out;
      out.push([open, close + pair[1].length]); at = close + pair[1].length;
    }
  }

  function tokenize(text) {
    const s = String(text ?? ''), out = []; let m; WORD.lastIndex = 0;
    while ((m = WORD.exec(s))) out.push({ t: m[0], i: m.index, j: m.index + m[0].length });
    return out;
  }
  /** entries → { first: Map(folded first word → [{ toks, entry, form }] longest first), size } */
  function index(entries) {
    const first = new Map(); let size = 0;
    for (const entry of entries || []) {
      const forms = [...new Set([entry.k, ...(entry.forms || [])].filter(f => typeof f === 'string' && f.trim()))];
      for (const form of forms) {
        const toks = tokenize(form).map(x => entry.case ? x.t : fold(x.t)); if (!toks.length) continue;
        const key = entry.case ? fold(toks[0]) : toks[0];
        if (!first.has(key)) first.set(key, []);
        first.get(key).push({ toks, entry, form }); size++;
      }
    }
    for (const list of first.values()) list.sort((a, b) => b.toks.length - a.toks.length);
    return { first, size };
  }
  /** Every match in text, left to right, never overlapping; the longest entry that starts at a word wins. */
  function find(text, idx) {
    const s = String(text ?? ''), toks = tokenize(s), out = [];
    if (!idx || !idx.size) return out;
    for (let n = 0; n < toks.length; n++) {
      let hit = null;
      for (const r of readings(fold(toks[n].t))) {   // the word as written first, then without its clitics (Arabic)
        const cands = idx.first.get(r); if (!cands) continue;
        for (const c of cands) {
          if (n + c.toks.length > toks.length) continue;
          let ok = true;
          for (let q = 0; q < c.toks.length && ok; q++) {
            const tk = toks[n + q];
            ok = q === 0 ? (c.entry.case ? tk.t === c.toks[0] : r === c.toks[0]) : (c.entry.case ? tk.t === c.toks[q] : fold(tk.t) === c.toks[q]) && GAP.test(s.slice(toks[n + q - 1].j, tk.i));
          }
          if (ok) { hit = c; break; }
        }
        if (hit) break;
      }
      if (!hit) continue;
      const last = toks[n + hit.toks.length - 1];
      out.push({ i: toks[n].i, j: last.j, entry: hit.entry, form: s.slice(toks[n].i, last.j) });
      n += hit.toks.length - 1;
    }
    return out;
  }

  /* ---------- the DOM ---------- */
  /** Wrap the matches inside root. → how many words were wrapped. */
  function decorate(rootEl, idx, { pick, skip = '', blockSel = '[data-bid]' } = {}) {
    if (!rootEl || !idx || !idx.size || typeof document === 'undefined') return 0;
    const sel = skip ? SKIP + ', ' + skip : SKIP, offsets = new Map(), texts = new Map(); let n = 0;
    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT), nodes = [];
    for (let t = walker.nextNode(); t; t = walker.nextNode()) nodes.push(t);
    for (const t of nodes) {
      const par = t.parentElement, block = par?.closest(blockSel) || rootEl, at = offsets.get(block) || 0;
      offsets.set(block, at + t.data.length);
      if (!texts.has(block)) texts.set(block, block.textContent);   // the block's text before any gloss went in
      if (!par || par.closest(sel) || !t.data.trim()) continue;
      const math = mathRanges(t.data);
      const hits = find(t.data, idx).filter(m => !math.some(([a, b]) => m.i < b && m.j > a)); if (!hits.length) continue;
      const frag = document.createDocumentFragment(); let pos = 0, used = 0;
      for (const m of hits) {
        const p = pick ? pick(m.entry, { block, blockText: texts.get(block), offset: at + m.i, text: t.data, form: m.form }) : { sense: null };
        if (!p) continue;
        if (m.i > pos) frag.append(t.data.slice(pos, m.i));
        frag.append(wordEl(m, p)); pos = m.j; used++;
      }
      if (!used) continue;
      if (pos < t.data.length) frag.append(t.data.slice(pos));
      t.replaceWith(frag); n += used;
    }
    return n;
  }
  function wordEl(m, p) {
    const gl = p.gloss != null && p.gloss !== '';
    const w = document.createElement('span');
    w.className = 'nw' + (gl ? ' nw-g' : '') + (p.cls ? ' ' + p.cls : '');
    w.dataset.k = m.entry.k; if (p.sense) w.dataset.s = p.sense;
    w.tabIndex = 0; w.setAttribute('role', 'button');
    w.append(m.form);
    if (gl) {
      const rt = document.createElement('span'); rt.className = 'nw-rt'; rt.textContent = p.gloss;
      if (p.glossLang) { rt.lang = p.glossLang; rt.dir = 'auto'; }
      w.append(rt);
    }
    return w;
  }
  /** Back to plain text (a level changed, the help was turned off). */
  function undecorate(rootEl) {
    if (!rootEl) return;
    for (const w of rootEl.querySelectorAll('.nw')) { w.querySelector('.nw-rt')?.remove(); w.replaceWith(document.createTextNode(w.textContent)); }
    rootEl.normalize();
  }

  root.NoemaWordlink = { SKIP, fold, readings, tokenize, mathRanges, index, find, decorate, undecorate };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.NoemaWordlink;
})(typeof window !== 'undefined' ? window : globalThis);
