/* The elements the script and speech groups hand the older runtime and the runs (in a DOM: happy-dom): the widgets of
   their item types (the exercises' legacy task draws them), a step of the session's letters, ⚙️ the vowel-mark levels, the session's speech step. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ScriptPort } from '../../ports/lang-screens/script.ts';
import type { SpeechItem, SpeechPort } from '../../ports/lang-screens/speech.ts';
import type { ItemWidgets } from './parts.ts';
import type { LegacyLangRuntime } from './runtime.ts';
import { courseEl, markLevelsEl, registerScriptWidgets, SCRIPT_TYPES, scriptStepEl } from './script.ts';
import { registerSpeechWidgets, sessionSpeechSteps, SPEECH_TYPES } from './speech.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

const scriptPort = { name: 'script' } as unknown as ScriptPort;
const speechPort = {
  name: 'speech',
  sessionItems: (day: number) => [{ type: 'listen_pick', lang: 'de', day } as unknown as SpeechItem],
} as unknown as SpeechPort;
type Made = HTMLElement & { port?: unknown; item?: unknown; code?: string; glyph?: string };
const answer = (el: Element, ok: boolean): void => {
  el.dispatchEvent(new CustomEvent('lang-ex-done', { detail: { ok }, bubbles: true }));
};

describe('the script and speech elements', () => {
  test('courseEl: the properties set, done heard once, before the event bubbles on', () => {
    const heard: string[] = [];
    const host = document.createElement('div');
    host.addEventListener('lang-ex-done', () => heard.push('run'));
    const el = courseEl(document, 'noema-x-test', { foo: 1 }, ok => heard.push('done ' + String(ok))) as Made & { foo?: number };
    host.append(el);
    assert.equal(el.foo, 1);
    answer(el, true);
    answer(el, false);
    assert.deepEqual(heard, ['done true', 'run', 'run']);
  });

  test('a step of the letters: a new letter introduced, else its exercise', () => {
    const intro = scriptStepEl(document, scriptPort, { lang: 'he', intro: 'א' }, () => undefined) as Made;
    assert.equal(intro.localName, 'noema-lang-glyph-intro');
    assert.deepEqual([intro.port, intro.code, intro.glyph], [scriptPort, 'he', 'א']);
    const it = { type: 'transliterate', lang: 'he' };
    let got: boolean | null = null;
    const ex = scriptStepEl(document, scriptPort, { lang: 'he', intro: null, it }, ok => (got = ok)) as Made;
    assert.equal(ex.localName, 'noema-lang-script-ex');
    assert.equal(ex.item, it);
    answer(ex, true);
    assert.equal(got, true);
  });

  test('the widgets of every script and speech type, beside the other groups’ ones', () => {
    const kept = (): HTMLElement => document.createElement('div');
    const W: ItemWidgets = { vpick: kept };
    registerScriptWidgets(W, document, scriptPort);
    registerSpeechWidgets(W, document, speechPort);
    assert.equal(W['vpick'], kept, "another group's widget stays");
    const make = (t: string): Made => W[t]?.({ type: t }, () => undefined) ?? assert.fail('no widget for ' + t);
    for (const t of SCRIPT_TYPES) assert.deepEqual([make(t).localName, make(t).port], ['noema-lang-script-ex', scriptPort], t);
    for (const t of SPEECH_TYPES) assert.deepEqual([make(t).localName, make(t).port], ['noema-lang-speech-ex', speechPort], t);
  });

  test('the session speech step: each item of the day as a run item', () => {
    assert.deepEqual(sessionSpeechSteps(speechPort, 7), [{ kind: 'item', it: { type: 'listen_pick', lang: 'de', day: 7 }, lang: 'de' }]);
  });

  test('⚙️ the vowel marks: none without a language that has them; else the element, its levels stored', () => {
    const saves: string[] = [];
    const rt = (marks: boolean) =>
      ({
        UI: { C: { languages: ['ar', 'de'] }, prefs: { markLevel: { ar: 'fading' } } },
        LX: (c: string) => ({ language: { vowelMarks: marks && c === 'ar' } }),
        info: (c: string) => ({ flag: c === 'ar' ? '🇸🇦' : '🇩🇪', label: c.toUpperCase(), name: c + '-name' }),
        save: () => saves.push('save'),
      }) as unknown as LegacyLangRuntime;
    assert.equal(markLevelsEl(rt(false), document), null);
    const R = rt(true),
      el = markLevelsEl(R, document) as (Made & { port: ScriptPort }) | null;
    assert.equal(el?.localName, 'noema-lang-mark-levels');
    assert.deepEqual(el.port.markLevels(), [{ code: 'ar', flag: '🇸🇦', label: 'AR', name: 'ar-name', level: 'fading' }]);
    el.port.setMarkLevel('ar', 'none');
    assert.deepEqual(R.UI.prefs['markLevel'], { ar: 'none' });
    assert.deepEqual(saves, ['save']);
  });
});
