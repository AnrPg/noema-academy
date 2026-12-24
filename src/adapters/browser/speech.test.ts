/// <reference types="node" />
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { manualClock } from '../memory/clock.ts';
import { speechContract } from '../../ports/contract/speech.contract.ts';
import type { VoiceInfo } from '../../ports/speech.ts';
import { browserSpeech, CANCEL_GAP_MS, START_MS, type SpeechPage } from './speech.ts';

interface FakeU {
  text: string;
  lang: string;
  rate: number;
  voice: { name: string } | null;
  onstart: ((e: unknown) => void) | null;
  onend: ((e: unknown) => void) | null;
  onerror: ((e: { error?: string } | undefined) => void) | null;
}

/** A page like tests/lang_speech.js mocks it, on a manual clock: `mode` says how the engine treats the next utterances. */
function fakePage(voices: readonly VoiceInfo[]) {
  const clock = manualClock();
  let list = voices.slice();
  const listeners: (() => void)[] = [];
  const st = {
    spoken: [] as { text: string; lang: string; voice: string | null; rate: number }[],
    cancels: 0,
    resumes: 0,
    speaking: false,
    paused: false,
    /** 'end': ends at once (async); 'silent': never starts; 'start': starts, never ends; an error code: fails */
    mode: [] as string[],
    heard: [] as (readonly string[] | { readonly error: string })[],
    recorder: { starts: 0, stops: 0 },
    revoked: [] as string[],
  };
  const synth = {
    get speaking() {
      return st.speaking;
    },
    pending: false,
    get paused() {
      return st.paused;
    },
    getVoices: () => list.slice(),
    speak(u: FakeU) {
      st.spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? null, rate: u.rate });
      const m = st.mode.shift() ?? 'end';
      if (m === 'silent') return;
      clock.setTimeout(() => {
        if (m === 'end') u.onend?.({});
        else if (m === 'start') u.onstart?.({});
        else u.onerror?.({ error: m });
      }, 5);
    },
    cancel() {
      st.cancels++;
      st.speaking = false;
    },
    resume() {
      st.resumes++; // a stuck queue would move on
      st.paused = false;
    },
    addEventListener(_t: string, f: () => void) {
      listeners.push(f);
    },
    removeEventListener(_t: string, f: () => void) {
      const i = listeners.indexOf(f);
      if (i >= 0) listeners.splice(i, 1);
    },
  };
  class Utter implements FakeU {
    lang = '';
    rate = 1;
    voice: { name: string } | null = null;
    onstart: FakeU['onstart'] = null;
    onend: FakeU['onend'] = null;
    onerror: FakeU['onerror'] = null;
    text: string;
    constructor(text: string) {
      this.text = text;
    }
  }
  class Rec {
    state = 'inactive';
    ondataavailable: ((e: { data?: { size: number; type?: string } }) => void) | null = null;
    onstop: (() => void) | null = null;
    start() {
      this.state = 'recording';
      st.recorder.starts++;
    }
    stop() {
      this.state = 'inactive';
      st.recorder.stops++;
      clock.setTimeout(() => {
        this.ondataavailable?.({ data: { size: 1, type: 'audio/ogg' } });
        this.onstop?.();
      }, 5);
    }
  }
  class Recog {
    lang = '';
    interimResults = true;
    maxAlternatives = 1;
    continuous = true;
    onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null = null;
    onerror: ((e: { error?: string }) => void) | null = null;
    onend: (() => void) | null = null;
    start() {
      const next = st.heard.shift() ?? [];
      clock.setTimeout(() => {
        if ('error' in next) this.onerror?.({ error: next.error });
        else if (next.length) this.onresult?.({ results: [next.map(t => ({ transcript: t }))] });
        this.onend?.();
      }, 5);
    }
  }
  let urls = 0;
  const page = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: Utter as unknown as SpeechPage['SpeechSynthesisUtterance'],
    MediaRecorder: Rec as unknown as SpeechPage['MediaRecorder'],
    SpeechRecognition: Recog as unknown as SpeechPage['SpeechRecognition'],
    navigator: { mediaDevices: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop: () => undefined }] }) } },
    URL: {
      createObjectURL: () => `blob:fake/${++urls}`,
      revokeObjectURL: (u: string) => {
        st.revoked.push(u);
      },
    },
    Blob: class {
      parts: readonly unknown[];
      constructor(parts: readonly unknown[]) {
        this.parts = parts;
      }
    } as unknown as SpeechPage['Blob'],
    setTimeout: (f: () => void, ms: number) => clock.setTimeout(f, ms),
    clearTimeout: (h: unknown) => {
      clock.clearTimeout(h as Parameters<typeof clock.clearTimeout>[0]);
    },
  } as unknown as SpeechPage;
  const setVoices = (v: readonly VoiceInfo[]): void => {
    list = v.slice();
    for (const f of [...listeners]) f();
  };
  /** lets time pass, a tick at a time (the promises between timers settle) */
  const pass = async (ms: number): Promise<void> => {
    for (let t = 0; t < ms; t += 5) {
      clock.advance(5);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { page, st, setVoices, pass };
}

speechContract('browser (a fake page)', voices => {
  const f = fakePage(voices);
  const port = browserSpeech(f.page);
  // the fake engine's events come on the manual clock: let it run while a call waits
  const run =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      const p = fn(...a);
      const st = { done: false };
      void p.then(() => (st.done = true));
      for (let i = 0; i < 2000 && !st.done; i++) await f.pass(5);
      return p;
    };
  return {
    port: {
      ...port,
      utter: run((u: Parameters<typeof port.utter>[0]) => port.utter(u)),
      recognize: run((o: Parameters<typeof port.recognize>[0]) => port.recognize(o)),
      record: async () => {
        const r = await port.record();
        return r.ok ? { ok: true as const, value: { stop: run(() => r.value.stop()) } } : r;
      },
    },
    hear: x => f.st.heard.push(x),
    setVoices: f.setVoices,
    noSynthesis: () => {
      (f.page as { speechSynthesis?: unknown }).speechSynthesis = undefined;
    },
    silentNext: () => void f.st.mode.push('silent'),
    denyMicrophone: () => {
      (f.page as { navigator?: unknown }).navigator = {
        mediaDevices: { getUserMedia: () => Promise.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })) },
      };
    },
  };
});

describe('browser speech: the engines’ traps', () => {
  test('the voice is looked up by name; tag and rate are set', async () => {
    const f = fakePage([{ name: 'Anna', lang: 'de-DE' }]);
    const p = browserSpeech(f.page).utter({ text: 'Brot', tag: 'de-DE', voice: 'Anna', rate: 0.7 });
    await f.pass(10);
    assert.deepEqual(await p, { ok: true });
    assert.deepEqual(f.st.spoken, [{ text: 'Brot', lang: 'de-DE', voice: 'Anna', rate: 0.7 }]);
  });

  test('while speaking: cancel first, speak only after the gap', async () => {
    const f = fakePage([]);
    f.st.speaking = true;
    const p = browserSpeech(f.page).utter({ text: 'a', tag: 'de-DE', voice: null, rate: 1 });
    assert.equal(f.st.cancels, 1);
    await f.pass(CANCEL_GAP_MS - 10);
    assert.equal(f.st.spoken.length, 0);
    await f.pass(30);
    assert.equal(f.st.spoken.length, 1);
    assert.deepEqual(await p, { ok: true });
  });

  test('a paused queue: cancelled, then resumed and spoken after the gap', async () => {
    const f = fakePage([]);
    f.st.paused = true;
    const p = browserSpeech(f.page).utter({ text: 'a', tag: 'de-DE', voice: null, rate: 1 });
    assert.equal(f.st.cancels, 1, 'cancel() first');
    assert.equal(f.st.spoken.length, 0, 'never speak() in the same tick as cancel() (Chrome drops it)');
    await f.pass(CANCEL_GAP_MS + 10);
    assert.equal(f.st.resumes, 1, 'the queue is resumed before speaking');
    assert.equal(f.st.spoken.length, 1);
    assert.deepEqual(await p, { ok: true });
  });

  test('an engine that throws on resume still speaks', async () => {
    const f = fakePage([]);
    (f.page.speechSynthesis as unknown as { resume(): void }).resume = () => {
      throw new Error('no resume here');
    };
    const p = browserSpeech(f.page).utter({ text: 'a', tag: 'de-DE', voice: null, rate: 1 });
    assert.equal(f.st.spoken.length, 1);
    await f.pass(10);
    assert.deepEqual(await p, { ok: true });
  });

  test('a retry (cancelFirst) while nothing speaks: still cancelled first, spoken after the gap', async () => {
    const f = fakePage([]);
    const p = browserSpeech(f.page).utter({ text: 'a', tag: 'de-DE', voice: null, rate: 1, cancelFirst: true });
    assert.equal(f.st.cancels, 1);
    assert.equal(f.st.spoken.length, 0);
    await f.pass(CANCEL_GAP_MS + 10);
    assert.equal(f.st.spoken.length, 1);
    assert.deepEqual(await p, { ok: true });
  });

  test('canceled counts as said; an engine that never ends is done after the time the text may take', async () => {
    const f = fakePage([]),
      port = browserSpeech(f.page);
    f.st.mode.push('canceled', 'start');
    const a = port.utter({ text: 'a', tag: 'x', voice: null, rate: 1 });
    await f.pass(10);
    assert.deepEqual(await a, { ok: true });
    const text = 'x'.repeat(20),
      b = port.utter({ text, tag: 'x', voice: null, rate: 1 });
    let settled = false;
    void b.then(() => (settled = true));
    await f.pass(4000 + 20 * 180 - 100);
    assert.equal(settled, false, 'not before 4 s + 180 ms a letter');
    await f.pass(200);
    assert.deepEqual(await b, { ok: true });
  });

  test('nothing speaking: spoken in the same turn (Safari)', () => {
    const f = fakePage([]);
    void browserSpeech(f.page).utter({ text: 'a', tag: 'de-DE', voice: null, rate: 1 });
    assert.equal(f.st.spoken.length, 1);
  });

  test('never started → code ""; started but no end → said after a while; interrupted → said; an error → its code', async () => {
    const f = fakePage([]),
      port = browserSpeech(f.page);
    f.st.mode.push('silent', 'start', 'interrupted', 'synthesis-failed');
    const a = port.utter({ text: 'a', tag: 'x', voice: null, rate: 1 });
    await f.pass(START_MS + 10);
    assert.deepEqual(await a, { ok: false, code: '' });
    const b = port.utter({ text: 'b', tag: 'x', voice: null, rate: 1 });
    let settled = false;
    void b.then(() => (settled = true));
    await f.pass(START_MS + 100);
    assert.equal(settled, false, 'a started utterance is not given up at the start timeout');
    await f.pass(4000);
    assert.deepEqual(await b, { ok: true });
    const c = port.utter({ text: 'c', tag: 'x', voice: null, rate: 1 });
    await f.pass(10);
    assert.deepEqual(await c, { ok: true });
    const d = port.utter({ text: 'd', tag: 'x', voice: null, rate: 1 });
    await f.pass(10);
    assert.deepEqual(await d, { ok: false, code: 'synthesis-failed' });
  });

  test('no synthesis, no microphone, no recognizer', async () => {
    const port = browserSpeech({ setTimeout: () => 0, clearTimeout: () => undefined });
    assert.deepEqual(port.capabilities(), { synth: false, record: false, recognize: false });
    assert.deepEqual(port.voices(), []);
    assert.deepEqual(await port.utter({ text: 'a', tag: 'x', voice: null, rate: 1 }), { ok: false, code: 'no-synthesis' });
    const r = await port.record();
    assert.ok(!r.ok && r.error.code === 'no-recording');
    const h = await port.recognize({ tag: 'x', alternatives: 5 });
    assert.ok(!h.ok && h.error.code === 'no-recognition');
  });

  test('the microphone refused → not-allowed', async () => {
    const f = fakePage([]);
    const page = {
      ...f.page,
      navigator: { mediaDevices: { getUserMedia: () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })) } },
    } as SpeechPage;
    const r = await browserSpeech(page).record();
    assert.ok(!r.ok);
    assert.equal(r.error.code, 'not-allowed');
    assert.equal(r.error.message, 'NotAllowedError');
  });

  test('a recording: the clip’s type is the data’s; released once', async () => {
    const f = fakePage([]);
    const r = await browserSpeech(f.page).record();
    assert.ok(r.ok);
    const p = r.value.stop();
    await f.pass(10);
    const clip = await p;
    assert.equal(clip.type, 'audio/ogg');
    clip.release();
    assert.deepEqual(f.st.revoked, [clip.url]);
    assert.deepEqual(f.st.recorder, { starts: 1, stops: 1 });
  });
});
