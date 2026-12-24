/* An exercise of the course (noema-lang-ex) in a DOM (happy-dom): a widget drawn by the older runtime (task 'legacy') that
   reports with its own bubbling `lang-ex-done` — as noema-lang-speech-ex and noema-lang-script-ex do — is heard once by the
   run listening on noema-lang-ex, so the answer is counted and recorded once. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { ExDone, ExLegacy, ExercisePort } from '../../ports/lang-screens/exercises.ts';
import { defineUi } from '../index.ts';
import { defineArea5 } from '../screens/languages-activities.ts';
import { mount, settle } from './services.ts';

defineUi();
defineArea5();
afterEach(() => {
  document.body.replaceChildren();
});

test('a legacy widget that dispatches lang-ex-done itself: the run hears the answer once', async () => {
  let widget: HTMLElement | null = null;
  const model: ExLegacy = {
    task: 'legacy',
    kind: 'item',
    lang: 'de',
    cls: '',
    lines: [],
    make: (done: (ok: boolean) => void) => {
      const el = document.createElement('div');
      el.className = 'lx-ex';
      // the old widgets' wiring (98_speech.js speechEl): the callback first, then the event bubbles on
      el.addEventListener(
        'lang-ex-done',
        e => {
          done((e as CustomEvent<ExDone>).detail.ok);
        },
        { once: true },
      );
      widget = el;
      return el;
    },
  };
  const host = mount(),
    ex = document.createElement('noema-lang-ex'),
    heard: ExDone[] = [],
    onEx: ExDone[] = [];
  Object.assign(ex, { port: { shown: () => undefined } as unknown as ExercisePort, model });
  // the runs listen on the element itself (lang-poly.ts RunScreen, lang-run.ts) or above it
  ex.addEventListener('lang-ex-done', e => onEx.push((e as CustomEvent<ExDone>).detail));
  host.addEventListener('lang-ex-done', e => heard.push((e as CustomEvent<ExDone>).detail));
  host.append(ex);
  await settle(host);
  assert.ok(widget);
  (widget as HTMLElement).dispatchEvent(new CustomEvent<ExDone>('lang-ex-done', { detail: { ok: true }, bubbles: true, composed: true }));
  assert.deepEqual(
    heard.map(d => d.ok),
    [true],
  );
  assert.deepEqual(
    onEx.map(d => d.ok),
    [true],
  );
});
