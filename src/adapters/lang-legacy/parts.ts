/**
 * The small pieces the adapter's models hand the screens, which the older files of engine/lang made by name until their
 * ports (formerly engine/lang/20_cards.js wordsEl, conceptTile, paramsBlock, mdView, scriptRuns, contrastView, contrastL,
 * notesSections; 45_grammar.js wordsIn, WIDGETS, exItem; 70_grammar2.js toast; 80_poly.js polyEl, polyWordExtras,
 * polyFnStrip; 85_prod.js tutorRow, INTENT_LABEL; 90_script.js scriptInput; 98_speech.js the data-inline of wordsIn).
 *
 * Each makes a screen element of src/ui/screens/languages (registered by src/ui/screens/languages-activities.ts) with the
 * ports of the open course, which the adapter's index hands over late (`PortsNow`: they are made after the modules that
 * use them), or a plain node of the page.
 */
import type { ViewAct } from '../../ports/lang-screens/views.ts';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import { richIn } from './exercises.ts';
import type { LegacyLangRuntime, LegacyUiState } from './runtime.ts';

/** The ports of the open course, asked for when a piece is made (index.ts makes them after the modules that use them). */
export type PortsNow = () => LangScreenPorts;

/** A widget of an item type another group draws (the speech and script exercises, the depth items): its box. */
export type ItemWidget = (it: object, done: (ok: boolean) => void) => HTMLElement;
/** The widgets by item type (formerly 45_grammar.js WIDGETS, which other files filled in). */
export type ItemWidgets = Record<string, ItemWidget>;

/** A course text as a string (a number written in a block too; nothing else is a text). */
const textOf = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** An element of the words with the ports of the open course (the words' and the course's). */
export function wordsEl(doc: Document, P: LangScreenPorts, tag: string, props: Record<string, unknown> = {}): HTMLElement {
  const e = doc.createElement(tag);
  Object.assign(e, { words: P.words, port: P.course, ...props });
  return e;
}

/** A concept or a word as a tile. */
export const conceptTile = (doc: Document, P: LangScreenPorts, code: string, o: { cid?: string; lex?: string }): HTMLElement =>
  wordsEl(doc, P, 'noema-lang-tile', { code, cid: o.cid ?? '', lex: o.lex ?? '' });

/** The parameters of a word (compact: the first meeting with a word). */
export const paramsBlock = (
  doc: Document,
  P: LangScreenPorts,
  code: string,
  params: readonly unknown[],
  o: { compact: boolean; max: number },
): HTMLElement => wordsEl(doc, P, 'noema-lang-params', { code, params, compact: o.compact, max: o.max });

/** A text in the Markdown subset (R2). inline: one plain paragraph comes back as a span. */
export const mdView = (
  doc: Document,
  P: LangScreenPorts,
  text: unknown,
  o: { forLang?: string | null; inline?: boolean; cls?: string } = {},
): HTMLElement =>
  wordsEl(doc, P, 'noema-lang-md', {
    text: textOf(text),
    forLang: o.forLang ?? '',
    inline: !!o.inline,
    cls: o.cls ?? '',
  });

/** A mixed text: every run of another script in its language. */
export const scriptRuns = (doc: Document, P: LangScreenPorts, s: unknown, forLang: string | null = null): HTMLElement[] => [
  wordsEl(doc, P, 'noema-lang-runs', { text: textOf(s), forLang: forLang ?? '' }),
];

/** The notes of a place for the learner on screen (page: the language shown, null for a shared page such as the typology card). */
export interface NotesPlace {
  readonly place: { readonly notes: readonly unknown[]; readonly page: string | null; readonly seeAlso: readonly unknown[] };
}
export const contrastL = (
  notes: readonly unknown[] | undefined,
  page: string | null = null,
  seeAlso: readonly unknown[] = [],
): NotesPlace => ({
  place: { notes: notes ?? [], page, seeAlso },
});

/** The sections of a place's notes (contrastL), or of notes langcore's contrastFor already sorted → [element] (none when
 *  empty). o: fid (seeAlso links), compact (inside a block, a phenomenon), cls (an extra class), tail (an element at the end
 *  of “yours”: the ✨ button). Until the native language is known no comparison at all (§2.2). */
export function contrastView(
  doc: Document,
  P: LangScreenPorts,
  r: unknown,
  o: { fid?: string | null; compact?: boolean; cls?: string; tail?: Node | null } = {},
): HTMLElement[] {
  const W = P.words,
    fid = o.fid ?? null,
    place = (r as Partial<NotesPlace> | null)?.place;
  const m = place ? W.notes(place.notes, place.page, place.seeAlso, fid) : W.contrast(r ?? {}, fid);
  return m.yours.length || m.learning.length || m.others.length || o.tail
    ? [wordsEl(doc, P, 'noema-lang-notes', { model: m, compact: !!o.compact, cls: o.cls ?? '', tail: o.tail ?? null })]
    : [];
}
/** The notes of one place (a block, a phenomenon; c: the language on screen) as the sections. */
export const notesSections = (
  doc: Document,
  P: LangScreenPorts,
  notes: readonly unknown[] | undefined,
  c: string,
  o: { compact?: boolean; seeAlso?: readonly unknown[] } = {},
): HTMLElement[] => contrastView(doc, P, contrastL(notes, c, o.seeAlso ?? []), o);

/** A screen element of the polyglot and production group: its port and the course's. */
function polyEl(doc: Document, P: LangScreenPorts, tag: string, props: Record<string, unknown>): HTMLElement {
  const e = doc.createElement(tag);
  Object.assign(e, { port: P.polyprod, course: P.course, ...props });
  return e;
}
/** The word card's 🌐 across your languages, null when the word has no bridge. */
export const polyWordExtras = (doc: Document, P: LangScreenPorts, code: string, lex: string): HTMLElement | null =>
  P.polyprod.wordBridges(code, lex) ? polyEl(doc, P, 'noema-lang-polywords', { code, lex }) : null;
/** Under a function page: its comparison strip, folded; null when fewer than two languages have it. */
export const polyFnStrip = (doc: Document, P: LangScreenPorts, fid: string): HTMLElement | null =>
  P.polyprod.fnStrip(fid) ? polyEl(doc, P, 'noema-lang-fnstrip', { fn: fid }) : null;

/** The tutor's page: the language, and the grammar point or lesson the learner is on. */
export interface TutorPlace {
  readonly lang: string;
  readonly fn?: string;
  readonly node?: string;
}
/** The language tutor's intents for a page as a row of buttons (outside the frame: under a lesson's head). */
export const tutorRow = (doc: Document, P: LangScreenPorts, ctx: TutorPlace, intents: readonly string[]): HTMLElement =>
  polyEl(doc, P, 'noema-lang-tutorrow', { ctx, intents });

const INTENT_SIGN: Readonly<Record<string, string>> = { explain: '📘', compare: '⇄', quiz: '❓', chat: '💬' };
/** The language tutor's intents for a page as the frame's ⋮ actions: each opens the tutor's drawer with its intent. */
export const tutorActs = (rt: Pick<LegacyLangRuntime, 'LT'>, P: PortsNow, ctx: TutorPlace, intents: readonly string[]): ViewAct[] =>
  intents.map(x => ({
    label: ((INTENT_SIGN[x] ?? '') + ' ' + rt.LT('lang.tutor.intent.' + x))
      .replace(/\p{Extended_Pictographic}\uFE0F?\s*/gu, '')
      .replace(/^\s*[\u2190-\u21FF]\s*/, '') // ⇄ compare: the frame's words without the arrow (99z_frame.js framePlain)
      .trim(),
    icon: 'chat',
    sub: rt.LT('lang.frame.tutor'),
    run: () => {
      tutorDrawer(document, P());
      P().polyprod.openTutor({ ...ctx, intent: x });
    },
  }));

/** An answer field for language c (noema-lang-typein: the field exists at once; its keyboard draws with the element). */
export function scriptInput(
  doc: Document,
  P: LangScreenPorts,
  code: string,
  o: { placeholder?: string; onEnter?: ((v: string) => void) | null; cls?: string; autofocus?: boolean } = {},
): { el: HTMLElement; input: HTMLInputElement } {
  const el = doc.createElement('noema-lang-typein') as HTMLElement & { readonly input: HTMLInputElement };
  Object.assign(el, {
    port: P.script,
    code,
    placeholder: o.placeholder ?? '',
    onEnter: o.onEnter ?? null,
    cls: o.cls ?? '',
    autofocus: !!o.autofocus,
  });
  return { el, input: el.input };
}

/** What wordsIn needs of the runtime: the open course and its words as the course draws them. */
export interface WordsInRuntime {
  readonly UI: Pick<LegacyUiState, 'C'>;
  word(code: string, text: string, o?: { sub?: boolean }): Node;
}
/** Prose with its runs of Arabic, Hebrew or Chinese script: a word of the course (its 🔊 and card), or a span with the
 *  run's font and direction. Each run is inline: the speakers add no button to it (noema-lang-speakers). */
export function wordsIn(rt: WordsInRuntime, doc: Document, text: unknown): (string | Node)[] {
  return richIn(code => !!rt.UI.C?.lang[code], text).map(p => {
    if (typeof p === 'string' || p instanceof Node) return p;
    let e: Node | null = null;
    if ('w' in p) e = rt.word(p.lang, p.w, { sub: false });
    else if ('span' in p) {
      const s = doc.createElement('span');
      s.lang = p.lang;
      s.dir = p.dir;
      s.textContent = p.span;
      e = s;
    }
    if (!e) return '';
    if (e instanceof HTMLElement) e.dataset['inline'] = '1';
    return e;
  });
}

/** A short notice at the foot of the page (one at a time, 3.5 s). */
export function toast(doc: Document, msg: string): void {
  doc.querySelector('.lx-toast')?.remove();
  const t = doc.createElement('div');
  t.className = 'lx-toast';
  t.setAttribute('role', 'status');
  t.textContent = msg;
  doc.body.append(t);
  setTimeout(() => {
    t.remove();
  }, 3500);
}

/** The depth items of the daily session (vpick, vsort, vorder, vsteps): noema-lang-deep-item answers through the runner's
 *  done (a sorting item: each word's own result, kept on the item for langcore deepRecord). Formerly engine/lang/75_vocab2.js. */
export function registerDeepWidgets(widgets: ItemWidgets, doc: Document, P: PortsNow): void {
  for (const type of ['vpick', 'vsort', 'vorder', 'vsteps'])
    widgets[type] = (it: object, done: (ok: boolean) => void): HTMLElement => {
      const item = it as { lang?: string; perLex?: Readonly<Record<string, boolean>> };
      return wordsEl(doc, P(), 'noema-lang-deep-item', {
        code: item.lang ?? '',
        item,
        done: (ok: boolean, perLex?: Readonly<Record<string, boolean>>) => {
          if (perLex) item.perLex = perLex;
          done(ok);
        },
      });
    };
}

/** The tutor's drawer on the page (one, made the first time the tutor opens: noema-lang-tutor) with the open course's ports. */
export function tutorDrawer(doc: Document, P: LangScreenPorts): void {
  let el = doc.querySelector('noema-lang-tutor');
  if (!el) {
    el = doc.createElement('noema-lang-tutor');
    doc.body.append(el);
  }
  Object.assign(el, { port: P.polyprod, course: P.course });
}
