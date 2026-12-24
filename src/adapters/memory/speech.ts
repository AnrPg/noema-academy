/**
 * A Speech port for tests (src/ports/speech.ts): voices set by the test, every utterance recorded, outcomes and heard
 * phrases scripted, recordings as fake URLs.
 */
import { err, ok } from '../../kernel/result.ts';
import type { Recording, SpeechCapabilities, SpeechFailure, SpeechPort, Utterance, UtterOutcome, VoiceInfo } from '../../ports/speech.ts';

export interface MemorySpeech extends SpeechPort {
  /** every attempt, in order */
  readonly said: Utterance[];
  /** how the next attempts end (taken in order; when empty: said) */
  readonly outcomes: UtterOutcome[];
  /** what the recognizer hears next (alternatives, or a failure) */
  readonly heard: (readonly string[] | SpeechFailure)[];
  /** recordings started, stopped, released */
  readonly recordings: { started: number; stopped: number; released: number };
  /** how the next recordings fail before they start (taken in order; when empty: they start) — e.g. not-allowed */
  readonly recordFailures: SpeechFailure[];
  cancels: number;
  setVoices(v: readonly VoiceInfo[]): void;
  setCapabilities(c: Partial<SpeechCapabilities>): void;
}

export function memorySpeech(voices: readonly VoiceInfo[] = [], caps: Partial<SpeechCapabilities> = {}): MemorySpeech {
  let list = voices.slice(),
    can: SpeechCapabilities = { synth: true, record: true, recognize: true, ...caps };
  const listeners = new Set<() => void>();
  const m: MemorySpeech = {
    said: [],
    outcomes: [],
    heard: [],
    recordings: { started: 0, stopped: 0, released: 0 },
    recordFailures: [],
    cancels: 0,
    setVoices(v) {
      list = v.slice();
      for (const f of [...listeners]) f();
    },
    setCapabilities(c) {
      can = { ...can, ...c };
    },
    capabilities: () => can,
    voices: () => list.slice(),
    onVoicesChanged(f) {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    utter(u) {
      if (!can.synth) return Promise.resolve({ ok: false, code: 'no-synthesis' });
      m.said.push(u);
      if (u.cancelFirst) m.cancels++;
      return Promise.resolve(m.outcomes.shift() ?? { ok: true });
    },
    cancel() {
      m.cancels++;
    },
    record() {
      if (!can.record) return Promise.resolve(err({ code: 'no-recording', message: 'no-recording' }));
      const refused = m.recordFailures.shift();
      if (refused) return Promise.resolve(err(refused));
      m.recordings.started++;
      const n = m.recordings.started;
      const rec: Recording = {
        stop: () => {
          m.recordings.stopped++;
          return Promise.resolve({
            url: `blob:memory/${n}`,
            type: 'audio/webm',
            release: () => {
              m.recordings.released++;
            },
          });
        },
      };
      return Promise.resolve(ok(rec));
    },
    recognize() {
      if (!can.recognize) return Promise.resolve(err({ code: 'no-recognition', message: 'no-recognition' }));
      const next = m.heard.shift() ?? [];
      return Promise.resolve(Array.isArray(next) ? ok(next as readonly string[]) : err(next as SpeechFailure));
    },
  };
  return m;
}
