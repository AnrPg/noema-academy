/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { manualClock } from '../adapters/memory/clock.ts';
import { memorySpeech } from '../adapters/memory/speech.ts';
import { LANG, miniCourse } from '../features/languages/application/lang-test-kit.ts';
import { speechService } from '../features/languages/application/speech.ts';

const VOICES = [
  { name: 'Anna', lang: 'de-DE' },
  { name: 'Markus', lang: 'de-DE' },
  { name: 'Maged', lang: 'ar-SA' },
  { name: 'Sin-ji', lang: 'zh-HK' },
  { name: 'Ting-Ting', lang: 'zh-CN' },
]; // no Hebrew voice

const setup = (voices = VOICES, caps = {}) => {
  const port = memorySpeech(voices, caps),
    clock = manualClock();
  return { port, clock, svc: speechService({ port, clock, core: () => LANG }), C: miniCourse() };
};

describe('speech service: voices', () => {
  test('the voice of a language: the learner’s choice, else the first that speaks it (no Cantonese for Mandarin)', () => {
    const { svc, C } = setup();
    assert.equal(svc.voice(C, 'de')?.name, 'Anna');
    assert.equal(svc.voice(C, 'de', { voice: { de: 'Markus' } })?.name, 'Markus');
    assert.equal(svc.voice(C, 'zh')?.name, 'Ting-Ting');
    assert.deepEqual(
      svc.voicesFor(C, 'zh').map(v => v.name),
      ['Ting-Ting'],
    );
    assert.equal(svc.voice(C, 'he'), null);
    assert.equal(svc.hasVoice(C, 'he'), false);
    assert.equal(svc.tag(C, 'ar'), 'ar-SA');
    assert.equal(svc.tag(null, 'fr'), 'fr-FR', 'a language outside the course: the default tag');
  });

  test('loadVoices waits for the list (or gives up after the time), then answers at once', async () => {
    const { svc, port, clock } = setup([]);
    const p = svc.loadVoices(1000);
    port.setVoices(VOICES);
    assert.equal((await p).length, 5);
    assert.equal((await svc.loadVoices()).length, 5);
    port.setVoices([]);
    const q = svc.loadVoices(1000);
    clock.advance(1000);
    assert.deepEqual(await q, []);
  });

  test('loadVoices over a port that calls its listener at once: no error, the list it has (P1-R1-14)', async () => {
    const { port, clock } = setup([]);
    const eager = { ...port, onVoicesChanged: (f: () => void) => (f(), () => undefined) };
    const svc = speechService({ port: eager, clock, core: () => LANG });
    assert.deepEqual(await svc.loadVoices(1000), []);
  });

  test('caps: a voice per language, recognizer, microphone, “not today”', () => {
    const { svc, C } = setup(VOICES, { recognize: false });
    const caps = svc.caps(C, { noListen: 7 }, 7);
    assert.deepEqual(caps, {
      listen: { ar: true, he: false, zh: true, de: true },
      recognize: false,
      record: true,
      noListen: true,
      noSpeak: false,
    });
    assert.equal(svc.caps(C, { noListen: 6 }, 7).noListen, false, 'only the day it was chosen');
    assert.deepEqual(svc.pushCaps(C, null, 7), LANG.getSpeechCaps());
    LANG.setSpeechCaps(null);
  });
});

describe('speech service: say', () => {
  test('the stored text, the chosen voice, the rate', async () => {
    const { svc, port, C } = setup();
    const lemma = C.lang['de']?.lex['de:hallo']?.lemma;
    assert.deepEqual(await svc.say(C, 'de', lemma, { prefs: { voice: { de: 'Markus' }, rate: 'slow' } }), { ok: true });
    assert.deepEqual(port.said, [{ text: 'hallo', tag: 'de-DE', voice: 'Markus', rate: 0.7, cancelFirst: false }]);
    await svc.say(C, 'de', 'hallo', { slow: true });
    assert.equal(port.said[1]?.rate, 0.7);
  });

  test('Hebrew is given to the voice without niqqud; no Hebrew voice → no-voice, nothing said', async () => {
    const { svc, port, C } = setup([...VOICES, { name: 'Carmit', lang: 'he-IL' }]);
    await svc.say(C, 'he', 'שָׁלוֹם');
    assert.equal(port.said[0]?.text, 'שלום');
    const s2 = setup();
    assert.deepEqual(await s2.svc.say(s2.C, 'he', 'שָׁלוֹם'), { ok: false, reason: 'no-voice', code: '' });
    assert.equal(s2.port.said.length, 0);
  });

  test('a failing voice: the language only, then the text without vowel marks; then failed with the last code', async () => {
    const { svc, port, C } = setup();
    port.outcomes.push({ ok: false, code: '' }, { ok: false, code: '' });
    assert.deepEqual(await svc.say(C, 'ar', 'مَرْحَبًا'), { ok: true });
    assert.deepEqual(
      port.said.map(u => [u.text, u.voice, u.cancelFirst]),
      [
        ['مَرْحَبًا', 'Maged', false],
        ['مَرْحَبًا', null, true],
        ['مرحبا', null, true],
      ],
    );
    port.outcomes.push({ ok: false, code: 'x' }, { ok: false, code: 'y' }, { ok: false, code: '' });
    assert.deepEqual(await svc.say(C, 'ar', 'مَرْحَبًا'), { ok: false, reason: 'failed', code: 'no-start' });
    port.outcomes.push({ ok: false, code: 'x' }, { ok: false, code: 'synthesis-failed' });
    assert.deepEqual(
      await svc.say(C, 'de', 'hallo'),
      { ok: false, reason: 'failed', code: 'synthesis-failed' },
      'German has no plain form: two attempts',
    );
  });

  test('voices not listed yet: the engine picks one for the language', async () => {
    const { svc, port, C } = setup([]);
    assert.deepEqual(await svc.say(C, 'he', 'שָׁלוֹם'), { ok: true });
    assert.equal(port.said[0]?.voice, null);
  });

  test('no synthesis or no text → no-voice', async () => {
    const { svc, C } = setup(VOICES, { synth: false });
    assert.equal((await svc.say(C, 'de', 'hallo')).ok, false);
    const s = setup();
    assert.equal((await s.svc.say(s.C, 'de', '')).ok, false);
  });

  test('sayAll: in order, stops when asked or at a failure', async () => {
    const { svc, port, C } = setup();
    const marks: string[] = [];
    assert.equal(await svc.sayAll(C, 'de', ['a', 'b', 'c'], { onEach: (i, on) => marks.push(`${i}${on ? '+' : '-'}`) }), 3);
    assert.deepEqual(marks, ['0+', '0-', '1+', '1-', '2+', '2-']);
    let n = 0;
    assert.equal(await svc.sayAll(C, 'de', ['a', 'b', 'c'], { stopped: () => n++ >= 1 }), 1);
    port.outcomes.push({ ok: true }, { ok: false, code: 'x' }, { ok: false, code: 'x' });
    assert.equal(await svc.sayAll(C, 'de', ['a', 'b', 'c']), 1);
  });
});

describe('speech service: hear, record', () => {
  test('hear asks the recognizer in the language’s tag for 5 alternatives; checkSpoken compares with the stored forms', async () => {
    const { svc, port, C } = setup();
    port.heard.push(['hallo', 'halo']);
    const r = await svc.hear(C, 'de');
    assert.ok(r.ok);
    assert.deepEqual(r.value, ['hallo', 'halo']);
    port.heard.push({ code: 'no-speech', message: 'no-speech' });
    const e = await svc.hear(C, 'de');
    assert.ok(!e.ok && e.error.code === 'no-speech');
    const item = { type: 'speak', lang: 'de', lex: 'de:hallo', mode: 'read' };
    assert.equal(svc.checkSpoken(C, 'de', item, ['Hallo!']).ok, true);
    assert.equal(svc.checkSpoken(C, 'de', item, ['Tschüss']).ok, false);
  });

  test('record: a clip in memory; cancel stops the voice', async () => {
    const { svc, port } = setup();
    const r = await svc.record();
    assert.ok(r.ok);
    const clip = await r.value.stop();
    clip.release();
    assert.deepEqual(port.recordings, { started: 1, stopped: 1, released: 1 });
    svc.cancel();
    assert.equal(port.cancels, 1);
  });
});
