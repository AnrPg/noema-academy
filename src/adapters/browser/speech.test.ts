/* The browser's speech services over a fake window: the attempts of a spoken text (one that never starts is replaced by
   the next, an error goes on to the next, an interruption is a success), the engine that never says it ended, the voices
   that come late, the recognizer's alternatives and a device without any of it. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { browserSpeech, type Recognizer, type SpeechWindow } from './speech.ts';

/** Timers run by hand: `run(ms)` fires every timer due within the next ms. */
function clock(): { setTimeout: SpeechWindow['setTimeout']; clearTimeout: SpeechWindow['clearTimeout']; run(ms: number): void } {
  let now = 0,
    id = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout: (fn, ms) => {
      due.set(++id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: i => {
      if (i !== undefined) due.delete(i);
    },
    run(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        due.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}

class Utterance {
  lang = '';
  rate = 1;
  voice: unknown = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

/** A speech engine that answers each spoken utterance by `how` (start+end, an error, nothing). */
/** how: 'ok' (start and end), 'silent' (nothing fires), 'start' (never ends) or the error code to fire */
function engine(how: (u: Utterance, i: number) => string) {
  const said: Utterance[] = [];
  const listeners: (() => void)[] = [];
  let list: { name: string; lang: string }[] = [];
  const S = {
    speaking: false,
    pending: false,
    paused: false,
    speak(u: Utterance) {
      const i = said.push(u) - 1,
        r = how(u, i);
      if (r === 'ok') {
        u.onstart?.();
        u.onend?.();
      } else if (r === 'start') u.onstart?.();
      else if (r !== 'silent') u.onerror?.({ error: r });
    },
    cancel() {},
    resume() {},
    getVoices: () => list,
    addEventListener: (_: string, fn: () => void) => {
      listeners.push(fn);
    },
    removeEventListener() {},
  };
  return {
    S,
    said,
    setVoices(v: { name: string; lang: string }[]) {
      list = v;
      for (const fn of listeners.splice(0)) fn();
    },
  };
}

function win(S: unknown, c: ReturnType<typeof clock>, extra: Partial<SpeechWindow> = {}): SpeechWindow {
  return {
    speechSynthesis: S as SpeechSynthesis,
    SpeechSynthesisUtterance: Utterance as unknown as typeof SpeechSynthesisUtterance,
    setTimeout: c.setTimeout,
    clearTimeout: c.clearTimeout,
    ...extra,
  };
}

const O = { lang: 'de-DE', rate: 1, maxMs: 5000 };

describe('browserSpeech', () => {
  test('the first attempt said: ok, with its language and rate', async () => {
    const c = clock(),
      E = engine(() => 'ok');
    const r = await browserSpeech(win(E.S, c)).speak([{ text: 'Hallo', voice: null }], { ...O, rate: 0.7 });
    assert.deepEqual(r, { ok: true, code: '' });
    assert.equal(E.said[0]?.lang, 'de-DE');
    assert.equal(E.said[0].rate, 0.7);
  });

  test('an attempt that never starts is replaced by the next; an error goes on too; the last one fails with its code', async () => {
    const c = clock(),
      E = engine((_u, i) => (i === 0 ? 'silent' : 'synthesis-failed'));
    const p = browserSpeech(win(E.S, c)).speak(
      [
        { text: 'a', voice: null },
        { text: 'b', voice: null },
      ],
      O,
    );
    c.run(2500); // the first never started
    c.run(200); // the second is spoken after the pause that follows cancel()
    assert.deepEqual(await p, { ok: false, code: 'synthesis-failed' });
    assert.deepEqual(
      E.said.map(u => u.text),
      ['a', 'b'],
    );
  });

  test('an interruption counts as said; an engine that never ends is done after maxMs', async () => {
    const c = clock();
    const r1 = await browserSpeech(win(engine(() => 'interrupted').S, c)).speak([{ text: 'x', voice: null }], O);
    assert.equal(r1.ok, true);
    const p = browserSpeech(win(engine(() => 'start').S, c)).speak([{ text: 'y', voice: null }], O);
    c.run(5000);
    assert.equal((await p).ok, true);
  });

  test('the chosen voice is used when the engine lists it; voices that come late are waited for', async () => {
    const c = clock(),
      E = engine(() => 'ok');
    const D = browserSpeech(win(E.S, c));
    const late = D.loadVoices(1000);
    E.setVoices([{ name: 'Markus', lang: 'de-DE' }]);
    assert.deepEqual(
      (await late).map(v => v.name),
      ['Markus'],
    );
    await D.speak([{ text: 'Hallo', voice: 'Markus' }], O);
    assert.deepEqual(E.said[0]?.voice, { name: 'Markus', lang: 'de-DE' });
  });

  test('the recognizer: its alternatives, its error codes', async () => {
    let mode: 'heard' | 'error' = 'heard';
    let made: { lang: string; max: number } | null = null;
    class Rec implements Recognizer {
      lang = '';
      interimResults = true;
      maxAlternatives = 1;
      continuous = true;
      onresult: Recognizer['onresult'] = null;
      onerror: Recognizer['onerror'] = null;
      onend: Recognizer['onend'] = null;
      start() {
        made = { lang: this.lang, max: this.maxAlternatives };
        if (mode === 'heard') {
          this.onresult?.({ results: { length: 1, 0: [{ transcript: 'hallo' }, { transcript: 'halo' }] } });
          this.onend?.();
        } else this.onerror?.({ error: 'not-allowed' });
      }
    }
    const D = browserSpeech(win(undefined, clock(), { webkitSpeechRecognition: Rec }));
    assert.equal(D.canRecognize(), true);
    assert.deepEqual(await D.hear('de-DE'), ['hallo', 'halo']);
    assert.equal((made as { lang: string } | null)?.lang, 'de-DE');
    assert.equal((made as { max: number } | null)?.max, 5);
    mode = 'error';
    await assert.rejects(D.hear('de-DE'), /not-allowed/);
  });

  test('a browser without speech: nothing to say, hear or record', async () => {
    const D = browserSpeech({ setTimeout: () => 0, clearTimeout: () => undefined });
    assert.equal(D.canSpeak(), false);
    assert.equal(D.canRecognize(), false);
    assert.equal(D.canRecord(), false);
    assert.deepEqual(await D.speak([{ text: 'x', voice: null }], O), { ok: false, code: 'no-synthesis' });
    await assert.rejects(D.hear('de-DE'), /no-recognition/);
    await assert.rejects(D.record(), /no-recording/);
  });

  test('an engine that throws on cancel is reported, and speech goes on', () => {
    const reported: string[] = [];
    const S = {
      cancel() {
        throw new Error('broken');
      },
    };
    browserSpeech(win(S, clock()), (_e, where) => {
      reported.push(where);
    }).cancel();
    assert.deepEqual(reported, ['speech.cancel']);
  });
});
