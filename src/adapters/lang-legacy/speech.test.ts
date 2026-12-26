/* The speech group's models over a small fake of the older course runtime and a fake of the languages' speech service
   (NoemaCore.languages.speech, whose attempts and voice choice application/speech.test.ts checks) over the memory Speech
   port: what is said with the learner's settings, the one notice of a missing voice, a failure told, the settings kept in
   the preferences, the lane's sets, the session's step, what was heard and a recording released once. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { WordPort } from '../../ports/lang-screens/course.ts';
import type { TypingPort } from '../../ports/lang-screens/script.ts';
import type { SpeechCaps, SpeechItem } from '../../ports/lang-screens/speech.ts';
import type { VoiceInfo } from '../../ports/speech.ts';
import { memorySpeech, type MemorySpeech } from '../memory/speech.ts';
import type { LegacyCourse, LegacyLearner, LegacyUiState } from './runtime.ts';
import { legacySpeech, type CourseSpeech, type SpeechPrefs, type SpeechRuntime } from './speech.ts';

/** what the service was asked to say */
interface Said {
  code: string;
  text: string;
  slow: boolean;
  prefs: SpeechPrefs;
}

interface Fake {
  rt: SpeechRuntime;
  device: MemorySpeech;
  speech: CourseSpeech;
  said: Said[];
  /** how the next texts end (taken in order; when empty: said) */
  outcomes: { ok: false; reason: 'failed'; code: string }[];
  toasts: string[];
  went: string[];
  caps: (SpeechCaps | null)[];
  saves: () => number;
  ran: string[];
  /** the pick the frame's strip was given by the last lane drawn */
  pick: { fn: ((code: string) => void) | null };
}

function fake(voices: VoiceInfo[] = [{ name: 'Markus', lang: 'de-DE' }]): Fake {
  const C = { languages: ['de', 'he'], lang: { de: { lex: {}, language: {} }, he: { lex: {}, language: {} } } } as unknown as LegacyCourse;
  const L = { settings: {} } as unknown as LegacyLearner;
  const UI = { acc: 'a', id: 'poly', C, L, lang: 'de', scope: null, view: 'listen', prefs: {} } as unknown as LegacyUiState;
  const pick: Fake['pick'] = { fn: null };
  const toasts: string[] = [],
    went: string[] = [],
    caps: (SpeechCaps | null)[] = [],
    ran: string[] = [];
  let saves = 0;
  const device = memorySpeech(voices, { recognize: false });
  const TAGS: Record<string, string> = { de: 'de-DE', he: 'he-IL' };
  const N = {
    SPEECH_TAGS: TAGS,
    SPEECH_RATE: { normal: 1, slow: 0.7 },
    speechTag: (_C: LegacyCourse, c: string) => TAGS[c] ?? c,
    voicesFor: <V extends VoiceInfo>(vs: readonly V[], tag: string) => vs.filter(v => v.lang === tag),
    pickVoice: <V extends VoiceInfo>(vs: readonly V[], tag: string, name?: string) =>
      vs.find(v => v.lang === tag && (!name || v.name === name)) ?? null,
    speechText: (_C: LegacyCourse, _c: string, t: string) => t,
    speechPlain: (_C: LegacyCourse, _c: string, t: string) => t.replace(/[\u0591-\u05c7]/g, ''),
    setSpeechCaps: (c: SpeechCaps | null) => {
      caps.push(c);
      return c;
    },
    checkSpoken: (_C: LegacyCourse, _c: string, _it: SpeechItem, heard: readonly string[]) => ({ ok: heard.includes('hallo') }),
    known: () => ({}),
    speechItems: (_C: LegacyCourse, _L: LegacyLearner, c: string, type: string) =>
      type === 'speak' ? [] : [{ type, lang: c } as unknown as SpeechItem],
    speechPlan: (_C: LegacyCourse, _L: LegacyLearner, o: { languages: readonly string[] }) =>
      o.languages.map(c => ({ type: 'listen_pick', lang: c }) as unknown as SpeechItem),
  };
  const rt = {
    UI,
    N,
    FR: { on: true, base: '#/lang/poly', viewActs: [] },
    LX: (c: string) => (C.lang as Record<string, unknown>)[c],
    info: (c: string) => ({ flag: '', label: c.toUpperCase(), name: c === 'he' ? 'Hebrew' : 'German' }),
    courseLang: (c: string) => ({ code: c, flag: '', label: c, name: c, known: 0, total: 0 }),
    stripPick: (_c: string, onPick: (code: string) => void) => {
      pick.fn = onPick;
    },
    langName: (c: string) => c,
    LT: (k: string, p?: Record<string, unknown>) => k + (p ? JSON.stringify(p) : ''),
    today: () => 100,
    todayLangs: () => ['de'],
    runProd: (items: readonly unknown[], o: { title: string; back: string }) => {
      ran.push(`${String(items.length)} ${o.back}`);
    },
    save: () => {
      saves++;
    },
    go: (h: string) => {
      went.push(h);
    },
  } as unknown as SpeechRuntime;
  const said: Said[] = [],
    outcomes: Fake['outcomes'] = [];
  const tag = (c: string): string => TAGS[c] ?? c;
  const voice = (c: string, prefs?: SpeechPrefs | null): VoiceInfo | null => N.pickVoice(device.voices(), tag(c), prefs?.voice?.[c]);
  const capsOf = (prefs: SpeechPrefs | null | undefined, day: number): SpeechCaps => ({
    listen: Object.fromEntries(C.languages.map(c => [c, !!voice(c, prefs)])),
    recognize: device.capabilities().recognize,
    record: device.capabilities().record,
    noListen: prefs?.noListen === day,
    noSpeak: prefs?.noSpeak === day,
  });
  const speech: CourseSpeech = {
    capabilities: () => device.capabilities(),
    voices: () => device.voices(),
    loadVoices: () => Promise.resolve(device.voices()),
    onVoicesChanged: f => device.onVoicesChanged(f),
    tag: (_C, c) => tag(c),
    voicesFor: (_C, c) => N.voicesFor(device.voices(), tag(c)),
    voice: (_C, c, prefs) => voice(c, prefs),
    caps: (_C, prefs, day) => capsOf(prefs, day),
    pushCaps: (_C, prefs, day) => N.setSpeechCaps(capsOf(prefs, day)),
    say(_C, c, text, o = {}) {
      if (!voice(c, o.prefs)) return Promise.resolve({ ok: false, reason: 'no-voice', code: '' });
      said.push({ code: c, text: String(text), slow: !!o.slow, prefs: o.prefs ?? {} });
      return Promise.resolve(outcomes.shift() ?? { ok: true });
    },
    hear: (_C, c) => device.recognize({ tag: tag(c), alternatives: 5 }),
    record: () => device.record(),
    cancel: () => {
      device.cancel();
    },
  };
  return { rt, device, speech, said, outcomes, toasts, went, caps, saves: () => saves, ran, pick };
}

/** A page that keeps the text of each notice (the toast at the foot of the page). */
const pageOf = (f: Fake): Window => {
  const el = { textContent: '', setAttribute: () => undefined, remove: () => undefined, className: '' };
  const document = {
    querySelector: () => null,
    createElement: () => ({ ...el }),
    body: { append: (t: { textContent: string }) => f.toasts.push(t.textContent) },
  };
  return { document } as unknown as Window;
};
const port = (f: Fake) => legacySpeech(f.rt, {} as WordPort, {} as TypingPort, f.speech, pageOf(f));

describe('legacySpeech', () => {
  test('a text goes to the speech service with the learner’s settings; said: nothing to tell', async () => {
    const f = fake([{ name: 'Avri', lang: 'he-IL' }]);
    const P = port(f);
    P.setVoice('he', 'Avri');
    assert.equal(await P.say('he', 'שָׁלוֹם'), true);
    assert.deepEqual(f.said, [{ code: 'he', text: 'שָׁלוֹם', slow: false, prefs: { voice: { he: 'Avri' } } }]);
    assert.deepEqual(f.toasts, []);
  });

  test('slowly, or slow by the setting', async () => {
    const f = fake();
    const P = port(f);
    await P.say('de', 'Hallo', true);
    P.setRate('slow');
    await P.say('de', 'Hallo');
    assert.deepEqual(
      f.said.map(s => [s.slow, s.prefs.rate ?? 'normal']),
      [
        [true, 'normal'],
        [false, 'slow'],
      ],
    );
    assert.equal(P.settings().rate, 'slow');
  });

  test('no voice for a language: nothing said, one notice only', async () => {
    const f = fake();
    const P = port(f);
    assert.equal(await P.say('he', 'שלום'), false);
    assert.equal(await P.say('he', 'שלום'), false);
    assert.equal(f.said.length, 0);
    assert.deepEqual(f.toasts, ['🔇 lang.speech.noVoiceToast{"lang":"Hebrew"}']);
    assert.equal(P.hasVoice('de'), true);
    assert.equal(P.hasVoice('he'), false);
  });

  test('a text the engine could not say is told', async () => {
    const f = fake();
    f.outcomes.push({ ok: false, reason: 'failed', code: 'synthesis-failed' });
    assert.equal(await port(f).say('de', 'Hallo'), false);
    assert.deepEqual(f.toasts, ['lang.speech.failed{"lang":"German","code":"synthesis-failed"}']);
  });

  test('the settings: a voice per language, auto-play, “I can’t listen today” — kept and pushed to langcore', () => {
    const f = fake();
    const P = port(f);
    P.setVoice('de', 'Markus');
    P.setAutoplay(true);
    P.setNoListen(true);
    const s = P.settings();
    assert.equal(s.langs.find(l => l.code === 'de')?.voice, 'Markus');
    assert.deepEqual(
      s.langs.find(l => l.code === 'de')?.voices.map(v => v.name),
      ['Markus'],
    );
    assert.equal(s.autoplay, true);
    assert.equal(s.noListen, true);
    assert.equal(f.saves(), 3);
    assert.equal(f.caps.at(-1)?.noListen, true);
    P.setNoListen(false);
    assert.equal(P.settings().noListen, false);
  });

  test('the lane: its sets (tones only for pinyin), the aspect’s own, the device', async () => {
    const f = fake();
    const P = port(f);
    await P.ready();
    const m = P.lane('de', '');
    assert.ok(m);
    assert.deepEqual(
      m.sets.map(s => s.id),
      ['hear', 'sentences', 'dictation', 'shadow', 'speak'],
    );
    assert.deepEqual(m.voice, { name: 'Markus', tag: 'de-DE' });
    assert.equal(m.recognize, false);
    assert.deepEqual(
      P.lane('de', 'speaking')?.sets.map(s => s.id),
      ['shadow', 'speak'],
    );
    P.runSet('de', 'hear');
    assert.deepEqual(f.ran, ['1 #/listen/de']);
    f.pick.fn?.('he'); // a pick of the frame's strip
    assert.deepEqual(f.went, ['#/listen/he']);
    assert.equal(f.rt.UI.lang, 'he');
  });

  test('the session’s step: today’s languages', () => {
    const f = fake();
    assert.deepEqual(
      port(f)
        .sessionItems(100)
        .map(x => x.lang),
      ['de'],
    );
  });

  test('what the recognizer heard (its code when it failed), a recording released once', async () => {
    const f = fake();
    f.device.setCapabilities({ recognize: true });
    const P = port(f);
    f.device.heard.push(['hallo', 'halo'], { code: 'no-speech', message: 'no-speech' });
    assert.deepEqual(await P.hear('de'), ['hallo', 'halo']);
    await assert.rejects(P.hear('de'), /^Error: no-speech$/);
    assert.equal(P.canRecord(), true);
    const rec = await P.startRecording();
    const url = await rec.stop();
    P.release(url);
    P.release(url);
    assert.deepEqual(f.device.recordings, { started: 1, stopped: 1, released: 1 });
    f.device.setCapabilities({ record: false });
    await assert.rejects(P.startRecording(), /no-recording/);
  });
});
