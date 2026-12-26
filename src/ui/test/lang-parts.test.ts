/* The parts of the course's screens the legacy adapter's models carry (lang-parts.ts courseParts, handed to the adapter by
   the composition root), in a DOM (happy-dom), over fake ports: each part is its element with the open course's ports and
   its properties set; an exercise part hears its answer once, before the answer bubbles on to the run. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { DeepItem, NotesModel } from '../../ports/lang-screens/words.ts';
import type { ScriptItem } from '../../ports/lang-screens/script.ts';
import type { SpeechItem } from '../../ports/lang-screens/speech.ts';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import { defineUi } from '../index.ts';
import { defineArea5 } from '../screens/languages-activities.ts';
import { courseParts } from '../screens/languages/lang-parts.ts';

defineUi();
defineArea5();
afterEach(() => {
  document.body.replaceChildren();
});

const P = {
  words: { id: 'words' },
  course: { id: 'course' },
  polyprod: { id: 'polyprod' },
  script: { id: 'script' },
  speech: { id: 'speech' },
} as unknown as LangScreenPorts;
let asked = 0;
const mk = courseParts(document, () => (asked++, P));
type Props = HTMLElement & Record<string, unknown>;
const props = (e: HTMLElement, ...keys: string[]): unknown[] => [e.localName, ...keys.map(k => (e as Props)[k])];

describe('the parts of the course’s screens', () => {
  test('the words’ parts: their element with the words’ and the course’s ports, their data set', () => {
    assert.deepEqual(props(mk.tile('de', { cid: 'veg.carrot' }), 'words', 'port', 'code', 'cid', 'lex'), [
      'noema-lang-tile',
      P.words,
      P.course,
      'de',
      'veg.carrot',
      '',
    ]);
    const rows = [{ k: 1 }];
    assert.deepEqual(props(mk.params('de', rows, { compact: true, max: 3 }), 'code', 'params', 'compact', 'max'), [
      'noema-lang-params',
      'de',
      rows,
      true,
      3,
    ]);
    assert.deepEqual(props(mk.paramLine('he', 'he.x'), 'code', 'lex'), ['noema-lang-paramline', 'he', 'he.x']);
    assert.deepEqual(props(mk.md('**a**', { forLang: 'de', inline: true, cls: 'x' }), 'text', 'forLang', 'inline', 'cls', 'words'), [
      'noema-lang-md',
      '**a**',
      'de',
      true,
      'x',
      P.words,
    ]);
    assert.deepEqual(props(mk.runs('a שלום', 'he'), 'text', 'forLang'), ['noema-lang-runs', 'a שלום', 'he']);
    const model: NotesModel = { yours: [], learning: [], others: [] },
      tail = document.createElement('button');
    assert.deepEqual(props(mk.notes(model, { compact: true, cls: 'c', tail }), 'model', 'compact', 'cls', 'tail'), [
      'noema-lang-notes',
      model,
      true,
      'c',
      tail,
    ]);
    const item = { kind: 'pick', type: 'vsort', lang: 'de', lex: 'de.x' } as DeepItem,
      done = (): void => undefined;
    assert.deepEqual(props(mk.deepItem(item, done), 'code', 'item', 'done', 'words'), ['noema-lang-deep-item', 'de', item, done, P.words]);
    assert.ok(asked > 0, 'the ports are asked for when a part is made');
  });

  test('a word of the course: the course port, its data, the text shown until it draws', () => {
    const w = mk.word({ code: 'he', text: 'שָׁלוֹם', shown: 'שלום', lex: 'he.shalom', cls: 'big', sub: false, marks: 'full', plain: true });
    assert.deepEqual(props(w, 'port', 'code', 'text', 'lex', 'cls', 'sub', 'marks', 'plain'), [
      'noema-lang-word',
      P.course,
      'he',
      'שָׁלוֹם',
      'he.shalom',
      'big',
      false,
      'full',
      true,
    ]);
    assert.equal(w.textContent, 'שלום');
  });

  test('the polyglot parts: the polyglot port and the course’s', () => {
    assert.deepEqual(props(mk.polyWords('de', 'de.x'), 'port', 'course', 'code', 'lex'), [
      'noema-lang-polywords',
      P.polyprod,
      P.course,
      'de',
      'de.x',
    ]);
    assert.deepEqual(props(mk.fnStrip('fn.past'), 'port', 'course', 'fn'), ['noema-lang-fnstrip', P.polyprod, P.course, 'fn.past']);
  });

  test('the answer field: the script port, its options, the field there at once', () => {
    const enter = (): void => undefined;
    const { el, input } = mk.typeIn('zh', { placeholder: 'type', onEnter: enter, cls: 'lx-typein' });
    assert.deepEqual(props(el, 'port', 'code', 'placeholder', 'onEnter', 'cls', 'autofocus'), [
      'noema-lang-typein',
      P.script,
      'zh',
      'type',
      enter,
      'lx-typein',
      false,
    ]);
    assert.ok(input instanceof HTMLInputElement);
  });

  test('the exercise parts: their port, their item; done hears the answer once, before it bubbles on to the run', () => {
    const heard: string[] = [];
    const host = document.createElement('div');
    host.addEventListener('lang-ex-done', () => heard.push('run'));
    const item = { type: 'transliterate', lang: 'he' } as unknown as ScriptItem;
    const ex = mk.scriptEx(item, ok => heard.push('done ' + String(ok)));
    host.append(ex);
    assert.deepEqual(props(ex, 'port', 'item'), ['noema-lang-script-ex', P.script, item]);
    for (const ok of [true, false]) ex.dispatchEvent(new CustomEvent('lang-ex-done', { detail: { ok }, bubbles: true }));
    assert.deepEqual(heard, ['done true', 'run', 'run']);
    const said: boolean[] = [];
    const intro = mk.glyphIntro('he', 'א', ok => said.push(ok));
    assert.deepEqual(props(intro, 'port', 'code', 'glyph'), ['noema-lang-glyph-intro', P.script, 'he', 'א']);
    intro.dispatchEvent(new CustomEvent('lang-ex-done', { detail: { ok: true } }));
    assert.deepEqual(said, [true]);
    const sp = { type: 'listen_pick', lang: 'de' } as unknown as SpeechItem;
    assert.deepEqual(props(mk.speechEx(sp), 'port', 'item'), ['noema-lang-speech-ex', P.speech, sp]);
    const levels = { markLevels: () => [], setMarkLevel: () => undefined };
    assert.deepEqual(props(mk.markLevels(levels), 'port'), ['noema-lang-mark-levels', levels]);
  });
});
