/* The elements the script and speech groups hand the older runtime and the runs (in a DOM: happy-dom): the widgets of
   their item types (the exercises' legacy task draws them), a step of the session's letters, ⚙️ the vowel-mark levels, the session's speech step. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { CourseParts } from '../../ports/lang-screens/parts.ts';
import type { ScriptPort } from '../../ports/lang-screens/script.ts';
import type { SpeechItem, SpeechPort } from '../../ports/lang-screens/speech.ts';
import type { ItemWidgets } from './parts.ts';
import type { LegacyLangRuntime } from './runtime.ts';
import { markLevelsEl, registerScriptWidgets, SCRIPT_TYPES, scriptStepEl } from './script.ts';
import { registerSpeechWidgets, sessionSpeechSteps, SPEECH_TYPES } from './speech.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

const speechPort = {
  name: 'speech',
  sessionItems: (day: number) => [{ type: 'listen_pick', lang: 'de', day } as unknown as SpeechItem],
} as unknown as SpeechPort;
/** The screens' parts as the composition root hands them, recorded: each part a div with the name and the arguments it got. */
type Made = HTMLElement & { part: string; args: unknown[] };
const mk = new Proxy({} as CourseParts, {
  get:
    (_, k) =>
    (...args: unknown[]) =>
      Object.assign(document.createElement('div'), { part: String(k), args }),
});

describe('the script and speech elements', () => {
  test('a step of the letters: a new letter introduced, else its exercise', () => {
    const said = (): void => undefined;
    const intro = scriptStepEl(mk, { lang: 'he', intro: 'א' }, said) as Made;
    assert.deepEqual([intro.part, intro.args], ['glyphIntro', ['he', 'א', said]]);
    const it = { type: 'transliterate', lang: 'he' };
    const ex = scriptStepEl(mk, { lang: 'he', intro: null, it }, said) as Made;
    assert.deepEqual([ex.part, ex.args], ['scriptEx', [it, said]]);
  });

  test('the widgets of every script and speech type, beside the other groups’ ones', () => {
    const kept = (): HTMLElement => document.createElement('div');
    const W: ItemWidgets = { vpick: kept };
    registerScriptWidgets(W, mk);
    registerSpeechWidgets(W, mk);
    assert.equal(W['vpick'], kept, "another group's widget stays");
    const make = (t: string): Made => (W[t]?.({ type: t }, () => undefined) as Made | undefined) ?? assert.fail('no widget for ' + t);
    for (const t of SCRIPT_TYPES) assert.deepEqual([make(t).part, make(t).args[0]], ['scriptEx', { type: t }], t);
    for (const t of SPEECH_TYPES) assert.deepEqual([make(t).part, make(t).args[0]], ['speechEx', { type: t }], t);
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
        parts: () => mk,
      }) as unknown as LegacyLangRuntime;
    assert.equal(markLevelsEl(rt(false)), null);
    const R = rt(true),
      el = markLevelsEl(R) as Made | null,
      port = el?.args[0] as ScriptPort;
    assert.equal(el?.part, 'markLevels');
    assert.deepEqual(port.markLevels(), [{ code: 'ar', flag: '🇸🇦', label: 'AR', name: 'ar-name', level: 'fading' }]);
    port.setMarkLevel('ar', 'none');
    assert.deepEqual(R.UI.prefs['markLevel'], { ar: 'none' });
    assert.deepEqual(saves, ['save']);
  });
});
