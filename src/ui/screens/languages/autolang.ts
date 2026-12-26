/**
 * Foreign script marked in every view of a language course (docs/LANGUAGES.md §13 QA; LANGUAGE_RULES: every foreign span
 * gets lang + dir): each run of Hebrew, Arabic or Chinese script in a text the app writes (explanations, notes, glosses,
 * buttons) gets its own span with lang + dir wherever the view forgot it — one observer of the page for every view, old and
 * Lit. Formerly engine/lang/99_qa.js (deleted); it stays until every view writes its lang + dir itself.
 *
 *   watchScripts(document, course)   course() → the open course's languages (has(code)), or null when none is open
 */

/** The open course as this needs it: does it teach the language `code`? */
export interface ScriptCourse {
  has(code: string): boolean;
}
export type ScriptName = 'Hebr' | 'Arab' | 'Hani';

const HEBR = '\\u0590-\\u05ff\\ufb1d-\\ufb4f',
  ARAB = '\\u0600-\\u06ff\\u0750-\\u077f\\ufb50-\\ufdff\\ufe70-\\ufeff',
  ARAB_MARKS = '\\u064b-\\u065f',
  HANI = '\\u3400-\\u9fff\\uf900-\\ufaff';
/** A run of one script: letters, with spaces (and Arabic vowel marks) inside it, never at its ends. */
const RUN = new RegExp(`[${HEBR}]+(?:[\\s${HEBR}]*[${HEBR}])?|[${ARAB}]+(?:[\\s${ARAB}${ARAB_MARKS}]*[${ARAB}])?|[${HANI}]+`, 'g');
const IS_HEBR = new RegExp(`[${HEBR}]`),
  IS_HANI = new RegExp(`[${HANI}]`);
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'OPTION', 'SELECT', 'TITLE', 'svg', 'SVG', 'text', 'CANVAS']);
/** The other languages written in each script (a comparison note about Persian, Yiddish, Japanese … says data-for). */
const OTHER: Readonly<Record<ScriptName, readonly string[]>> = {
  Arab: ['fa', 'ur', 'ps', 'ku', 'sd', 'ug'],
  Hebr: ['yi', 'lad'],
  Hani: ['ja', 'ko', 'yue', 'vi'],
};
const BASE: Readonly<Record<ScriptName, string>> = { Hebr: 'he', Arab: 'ar', Hani: 'zh' };
const MARKED: Readonly<Record<ScriptName, RegExp>> = {
  Hebr: /^(he|yi|lad|und-hebr)/,
  Arab: /^(ar|fa|ur|ps|ku|sd|ug|und-arab)/,
  Hani: /^(zh|ja|ko|yue|vi|und-hani)/,
};
/** Where the views draw: the course's page, its pop-ups, the tutor, the top bar, the overlays, a letter's card. */
const ROOTS = '.lx-main, .lx-pop, .lx-tutor, .lx-top, .lj-box, .lx-glyphcard';

/** The runs of foreign script in a text, in order. */
export const scriptRuns = (text: string): { readonly run: string; readonly at: number }[] =>
  [...text.matchAll(RUN)].map(m => ({ run: m[0], at: m.index }));

export const scriptOf = (run: string): ScriptName => (IS_HEBR.test(run) ? 'Hebr' : IS_HANI.test(run) ? 'Hani' : 'Arab');

/** The language and direction of a run: the language a note is about (data-for), the course's language of that script, or
    the script alone (und-Hebr …). */
export function langOfRun(run: string, forCode: string | null | undefined, course: ScriptCourse): { lang: string; dir: 'ltr' | 'rtl' } {
  const sc = scriptOf(run),
    dir = sc === 'Hani' ? 'ltr' : 'rtl';
  if (forCode && OTHER[sc].includes(forCode)) return { lang: forCode, dir };
  const base = BASE[sc];
  return { lang: course.has(base) ? base : 'und-' + sc, dir };
}

/** Does this element already sit in a span of a language written in that script? */
export function isMarked(el: Element, sc: ScriptName): boolean {
  const l = el.closest('[lang]')?.getAttribute('lang')?.toLowerCase();
  return !!l && MARKED[sc].test(l);
}

/** Every unmarked run of foreign script under `root` in its own span (lx-autolang, lang, dir). */
export function markScripts(root: Element, course: ScriptCourse): void {
  const doc = root.ownerDocument;
  const tw = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */, {
    acceptNode: (t: Node): number => {
      const p = t.parentElement;
      if (!p || SKIP.has(p.tagName) || p.closest('svg, textarea, select, [contenteditable], .lx-autolang')) return 2; // FILTER_REJECT
      return scriptRuns((t as Text).data).length ? 1 : 2; // FILTER_ACCEPT
    },
  });
  const todo: Text[] = [];
  while (tw.nextNode()) todo.push(tw.currentNode as Text);
  for (const t of todo) {
    const p = t.parentElement,
      s = t.data;
    if (!p) continue;
    const parts: Node[] = [];
    let last = 0;
    for (const { run, at } of scriptRuns(s)) {
      if (isMarked(p, scriptOf(run))) continue;
      if (at > last) parts.push(doc.createTextNode(s.slice(last, at)));
      const { lang, dir } = langOfRun(run, p.closest<HTMLElement>('[data-for]')?.dataset['for'], course);
      const span = doc.createElement('span');
      span.className = 'lx-autolang';
      span.lang = lang;
      span.dir = dir;
      span.textContent = run;
      parts.push(span);
      last = at + run.length;
    }
    if (!parts.length) continue;
    if (last < s.length) parts.push(doc.createTextNode(s.slice(last)));
    t.replaceWith(...parts);
  }
}

/** The outermost of these elements (a root inside another is marked with it). */
export function outermost(roots: ReadonlySet<Element>): Element[] {
  return [...roots].filter(r => {
    for (let up = r.parentElement; up; up = up.parentElement) if (roots.has(up)) return false;
    return true;
  });
}

const watched = new WeakSet<Document>();

/** One observer of the page (once per document): what the views add is marked in the observer's own microtask, before
    anything else runs (a timer may wait behind long tasks); what is already drawn is marked at once. */
export function watchScripts(doc: Document, course: () => ScriptCourse | null): void {
  if (watched.has(doc)) return;
  watched.add(doc);
  const mark = (roots: ReadonlySet<Element>): void => {
    const C = course();
    if (C) for (const r of outermost(roots)) markScripts(r, C);
  };
  mark(new Set(doc.querySelectorAll(ROOTS)));
  new MutationObserver(list => {
    const roots = new Set<Element>();
    for (const mu of list)
      for (const n of mu.addedNodes) {
        const el = n.nodeType === 1 ? (n as Element) : n.parentElement;
        if (el?.isConnected && !el.classList.contains('lx-autolang') && el.closest(ROOTS)) roots.add(el);
      }
    if (roots.size) mark(roots);
  }).observe(doc.documentElement, { childList: true, subtree: true });
}
