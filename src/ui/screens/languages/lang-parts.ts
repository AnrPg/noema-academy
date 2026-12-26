/**
 * The parts of the course's screens that the legacy adapter's models carry (CourseParts, src/ports/lang-screens/parts.ts):
 * each is one of this folder's elements with the ports of the open course and its properties set, made here so that the
 * adapter never names an element or its properties. The composition root (src/composition/lang-activities-root.ts) hands
 * courseParts to the adapter. Formerly made by name in the adapter (parts.ts wordsEl, polyEl, scriptInput; script.ts courseEl;
 * base.ts wordsEl; base-words.ts word).
 */
import type { CourseParts, PartDone, TypeInPart, WordPart } from '../../../ports/lang-screens/parts.ts';
import type { LangScreenPorts } from '../../../ports/lang-screens/views.ts';
import type { WordsElement } from './lang-card.ts';
import type { PolyScreen } from './lang-poly.ts';

/** `done` (when given) hears the part's lang-ex-done {ok} once, before the event bubbles on to the run. */
function heard<E extends HTMLElement>(el: E, done?: PartDone): E {
  if (done)
    el.addEventListener(
      'lang-ex-done',
      e => {
        done(!!(e as CustomEvent<{ ok?: boolean } | null>).detail?.ok);
      },
      { once: true },
    );
  return el;
}

/** The parts with the ports of the open course (asked for when a part is made: the adapter makes its ports late). */
export function courseParts(doc: Document, P: () => LangScreenPorts): CourseParts {
  /** an element of the words with the words' and the course's ports (the one maker of the words' parts) */
  const wordsEl = <E extends WordsElement>(e: E, code: string): E => {
    const p = P();
    e.words = p.words;
    e.port = p.course;
    e.code = code;
    return e;
  };
  /** an element of the polyglot and production group with its port and the course's */
  const polyEl = <E extends PolyScreen>(e: E): E => {
    const p = P();
    e.port = p.polyprod;
    e.course = p.course;
    return e;
  };
  return {
    tile(code, o) {
      const e = wordsEl(doc.createElement('noema-lang-tile'), code);
      e.cid = o.cid ?? '';
      e.lex = o.lex ?? '';
      return e;
    },
    params(code, params, o) {
      const e = wordsEl(doc.createElement('noema-lang-params'), code);
      e.params = params;
      e.compact = o.compact;
      e.max = o.max;
      return e;
    },
    paramLine(code, lex) {
      const e = wordsEl(doc.createElement('noema-lang-paramline'), code);
      e.lex = lex;
      return e;
    },
    md(text, o) {
      const e = wordsEl(doc.createElement('noema-lang-md'), '');
      e.text = text;
      e.forLang = o.forLang;
      e.inline = o.inline;
      e.cls = o.cls;
      return e;
    },
    runs(text, forLang) {
      const e = wordsEl(doc.createElement('noema-lang-runs'), '');
      e.text = text;
      e.forLang = forLang;
      return e;
    },
    notes(model, o) {
      const e = wordsEl(doc.createElement('noema-lang-notes'), '');
      e.model = model;
      e.compact = o.compact;
      e.cls = o.cls;
      e.tail = o.tail;
      return e;
    },
    polyWords(code, lex) {
      const e = polyEl(doc.createElement('noema-lang-polywords'));
      e.code = code;
      e.lex = lex;
      return e;
    },
    fnStrip(fid) {
      const e = polyEl(doc.createElement('noema-lang-fnstrip'));
      e.fn = fid;
      return e;
    },
    typeIn(code, o: TypeInPart) {
      const e = doc.createElement('noema-lang-typein');
      e.port = P().script;
      e.code = code;
      e.placeholder = o.placeholder ?? '';
      e.onEnter = o.onEnter ?? null;
      e.cls = o.cls ?? '';
      e.autofocus = !!o.autofocus;
      return { el: e, input: e.input };
    },
    deepItem(item, done) {
      const e = wordsEl(doc.createElement('noema-lang-deep-item'), item.lang);
      e.item = item;
      e.done = done;
      return e;
    },
    word(w: WordPart) {
      const e = doc.createElement('noema-lang-word');
      e.port = P().course;
      e.code = w.code;
      e.text = w.text;
      e.lex = w.lex;
      e.cls = w.cls;
      e.sub = w.sub;
      e.marks = w.marks;
      e.plain = w.plain;
      e.append(w.shown); // the plain text until it is drawn
      return e;
    },
    markLevels(port) {
      const e = doc.createElement('noema-lang-mark-levels');
      e.port = port;
      return e;
    },
    glyphIntro(code, glyph, done) {
      const e = doc.createElement('noema-lang-glyph-intro');
      e.port = P().script;
      e.code = code;
      e.glyph = glyph;
      return heard(e, done);
    },
    scriptEx(item, done) {
      const e = doc.createElement('noema-lang-script-ex');
      e.port = P().script;
      e.item = item;
      return heard(e, done);
    },
    speechEx(item, done) {
      const e = doc.createElement('noema-lang-speech-ex');
      e.port = P().speech;
      e.item = item;
      return heard(e, done);
    },
  };
}
