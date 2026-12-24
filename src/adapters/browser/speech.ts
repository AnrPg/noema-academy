/**
 * The browser's Speech port (src/ports/speech.ts): speechSynthesis + SpeechSynthesisUtterance, getUserMedia +
 * MediaRecorder (a recording kept in memory as an object URL), SpeechRecognition / webkitSpeechRecognition.
 *
 * Robust against the browsers' known traps (moved from engine/lang/98_speech.js say()):
 *  • speak() is called inside the caller's turn when nothing is speaking (Safari drops speech started after an await);
 *  • the utterance is kept referenced until it ends (Chrome stops firing events and goes silent when it is collected);
 *  • a paused or stuck queue is resumed; speak() never follows cancel() in the same tick (Chrome then drops it): after a
 *    cancel the attempt waits CANCEL_GAP_MS;
 *  • an attempt that never starts within START_MS fails with code '' (the caller tries the next way); one that started
 *    is taken as said after a generous time even when the engine never fires 'end'.
 * Platform objects are looked up at each call (the page's mocks and late globals are seen; the root also loads in a bare vm).
 */
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import type { Unsubscribe } from '../../ports/common.ts';
import type {
  Recording,
  RecordingClip,
  SpeechCapabilities,
  SpeechFailure,
  SpeechPort,
  Utterance,
  UtterOutcome,
  VoiceInfo,
} from '../../ports/speech.ts';

/** A native voice (SpeechSynthesisVoice) as the adapter reads it. */
interface NativeVoice {
  readonly name: string;
  readonly lang: string;
  readonly localService?: boolean;
  readonly default?: boolean;
}
interface NativeUtterance {
  text: string;
  lang: string;
  rate: number;
  voice: NativeVoice | null;
  onstart: ((e: unknown) => void) | null;
  onend: ((e: unknown) => void) | null;
  onerror: ((e: { readonly error?: string } | undefined) => void) | null;
}
interface NativeSynth {
  readonly speaking?: boolean;
  readonly pending?: boolean;
  readonly paused?: boolean;
  getVoices(): readonly NativeVoice[] | null | undefined;
  speak(u: NativeUtterance): void;
  cancel(): void;
  resume?(): void;
  addEventListener?(type: string, f: () => void, o?: unknown): void;
  removeEventListener?(type: string, f: () => void, o?: unknown): void;
}
interface NativeRecorder {
  readonly state: string;
  ondataavailable: ((e: { readonly data?: { readonly size: number; readonly type?: string } }) => void) | null;
  onstop: (() => void) | null;
  start(): void;
  stop(): void;
}
interface NativeStream {
  getTracks?(): readonly { stop(): void }[];
}
interface NativeRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { readonly results: ArrayLike<ArrayLike<{ readonly transcript: string }>> }) => void) | null;
  onerror: ((e: { readonly error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
}

/** What the adapter uses of the page (the real window, or a fake in tests). */
export interface SpeechPage {
  readonly speechSynthesis?: NativeSynth;
  readonly SpeechSynthesisUtterance?: new (text: string) => NativeUtterance;
  readonly MediaRecorder?: new (stream: NativeStream) => NativeRecorder;
  readonly SpeechRecognition?: (new () => NativeRecognition) | null;
  readonly webkitSpeechRecognition?: (new () => NativeRecognition) | null;
  readonly navigator?: { readonly mediaDevices?: { getUserMedia?(c: { audio: boolean }): Promise<NativeStream> } };
  readonly URL?: { createObjectURL(b: unknown): string; revokeObjectURL(u: string): void };
  readonly Blob?: new (parts: readonly unknown[], o?: { type?: string }) => unknown;
  setTimeout(f: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}

/** How long an attempt may take to start; the gap after a cancel; how long a started one may speak without 'end'. */
export const START_MS = 2500;
export const CANCEL_GAP_MS = 120;
const endMs = (text: string): number => 4000 + text.length * 180;

const failure = (e: unknown, code?: string): SpeechFailure => {
  const x = e as { name?: string; message?: string } | null | undefined;
  const message = x?.name || x?.message || (typeof e === 'string' ? e : '') || code || 'error';
  return { code: code ?? (x?.message || x?.name || 'error'), message };
};
/** Calls an engine method that throws on some browsers (resume, cancel, a track's stop) → whether it ran; either way the
    caller goes on (it is only a nudge, or there was nothing to stop). */
const tried = (f: () => void): boolean => {
  try {
    f();
    return true;
  } catch {
    return false;
  }
};

export function browserSpeech(page: SpeechPage = globalThis as unknown as SpeechPage): SpeechPort {
  const synth = (): NativeSynth | null => {
    try {
      return page.speechSynthesis && page.SpeechSynthesisUtterance ? page.speechSynthesis : null;
    } catch {
      return null; // a browser that throws on reading speechSynthesis (some privacy modes): no synthesis
    }
  };
  const recognizer = (): (new () => NativeRecognition) | null => page.SpeechRecognition || page.webkitSpeechRecognition || null;
  const canRecord = (): boolean => !!(page.navigator?.mediaDevices?.getUserMedia && page.MediaRecorder);
  const nativeVoices = (): readonly NativeVoice[] => {
    try {
      return synth()?.getVoices() ?? [];
    } catch {
      return []; // the list cannot be read now: none yet
    }
  };
  /** the utterance speaking now: kept referenced until it ends */
  let current: NativeUtterance | null = null;
  const busy = (s: NativeSynth): boolean => {
    try {
      return !!(s.speaking || s.pending || s.paused);
    } catch {
      return false;
    }
  };

  function utter(u: Utterance): Promise<UtterOutcome> {
    const s = synth(),
      Ctor = page.SpeechSynthesisUtterance;
    if (!s || !Ctor) return Promise.resolve({ ok: false, code: 'no-synthesis' });
    return new Promise(resolve => {
      let over = false,
        started = false,
        timer: unknown = null;
      const x = new Ctor(u.text);
      x.lang = u.tag;
      x.rate = u.rate;
      if (u.voice) x.voice = nativeVoices().find(v => v.name === u.voice) ?? null;
      const end = (r: UtterOutcome): void => {
        if (over) return;
        over = true;
        if (timer !== null) page.clearTimeout(timer);
        x.onstart = x.onend = x.onerror = null;
        if (current === x) current = null;
        resolve(r);
      };
      x.onstart = () => {
        started = true;
        if (timer !== null) page.clearTimeout(timer);
        timer = page.setTimeout(() => {
          end({ ok: true });
        }, endMs(u.text)); // some engines never fire 'end'
      };
      x.onend = () => {
        end({ ok: true });
      };
      x.onerror = e => {
        const code = e?.error ?? '';
        end(code === 'interrupted' || code === 'canceled' ? { ok: true } : { ok: false, code });
      };
      current = x;
      const go = (): void => {
        if (over) return;
        tried(() => s.resume?.()); // only a nudge for a stuck queue: an engine without it speaks anyway
        try {
          s.speak(x);
        } catch {
          end({ ok: false, code: 'speak' });
        }
      };
      if (u.cancelFirst || busy(s)) {
        tried(() => {
          s.cancel();
        }); // the new one waits the gap either way
        page.setTimeout(go, CANCEL_GAP_MS);
      } else go();
      timer = page.setTimeout(() => {
        let speaking = false;
        try {
          speaking = !!s.speaking;
        } catch {
          speaking = false;
        }
        if (!started && !speaking) end({ ok: false, code: '' }); // never started: the caller tries the next way
      }, START_MS);
    });
  }

  async function record(): AsyncResult<Recording, SpeechFailure> {
    const media = page.navigator?.mediaDevices,
      Rec = page.MediaRecorder;
    if (!media?.getUserMedia || !Rec) return err({ code: 'no-recording', message: 'no-recording' });
    let stream: NativeStream;
    try {
      stream = await media.getUserMedia({ audio: true });
    } catch (e) {
      return err(failure(e, (e as { name?: string } | null)?.name === 'NotAllowedError' ? 'not-allowed' : 'audio-capture'));
    }
    let rec: NativeRecorder;
    try {
      rec = new Rec(stream);
    } catch (e) {
      for (const t of stream.getTracks?.() ?? []) t.stop();
      return err(failure(e, 'no-recording'));
    }
    const chunks: { readonly size: number; readonly type?: string }[] = [];
    rec.ondataavailable = e => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    try {
      rec.start();
    } catch (e) {
      for (const t of stream.getTracks?.() ?? []) t.stop();
      return err(failure(e, 'no-recording'));
    }
    return ok({
      stop: () =>
        new Promise<RecordingClip>(resolve => {
          rec.onstop = () => {
            for (const t of stream.getTracks?.() ?? [])
              tried(() => {
                t.stop();
              }); // a track already gone: the microphone is off
            const type = chunks[0]?.type || 'audio/webm';
            const blob = page.Blob ? new page.Blob(chunks, { type }) : chunks;
            const url = page.URL ? page.URL.createObjectURL(blob) : '';
            resolve({
              url,
              type,
              release: () => {
                if (url) page.URL?.revokeObjectURL(url);
              },
            });
          };
          if (rec.state === 'recording') rec.stop();
          else rec.onstop();
        }),
    });
  }

  function recognize(o: { readonly tag: string; readonly alternatives: number }): AsyncResult<readonly string[], SpeechFailure> {
    const R = recognizer();
    if (!R) return Promise.resolve(err({ code: 'no-recognition', message: 'no-recognition' }));
    return new Promise(resolve => {
      let got: string[] | null = null,
        over = false;
      const fin = (r: Awaited<AsyncResult<readonly string[], SpeechFailure>>): void => {
        if (over) return;
        over = true;
        resolve(r);
      };
      let rec: NativeRecognition;
      try {
        rec = new R();
      } catch (e) {
        fin(err(failure(e, 'no-recognition')));
        return;
      }
      rec.lang = o.tag;
      rec.interimResults = false;
      rec.maxAlternatives = o.alternatives;
      rec.continuous = false;
      rec.onresult = e => {
        const r = e.results[e.results.length - 1] ?? e.results[0];
        got = [];
        for (let i = 0; i < (r?.length ?? 0); i++) {
          const a = r?.[i];
          if (a) got.push(a.transcript);
        }
      };
      rec.onerror = e => {
        const code = e.error || 'error';
        fin(err({ code, message: code }));
      };
      rec.onend = () => {
        fin(ok(got ?? []));
      };
      try {
        rec.start();
      } catch (e) {
        fin(err(failure(e)));
      }
    });
  }

  return {
    capabilities: (): SpeechCapabilities => ({ synth: !!synth(), record: canRecord(), recognize: !!recognizer() }),
    voices: (): readonly VoiceInfo[] =>
      nativeVoices().map(v => ({ name: v.name, lang: v.lang, localService: !!v.localService, default: !!v.default })),
    onVoicesChanged(listener): Unsubscribe {
      const s = synth();
      if (!s?.addEventListener) return () => undefined;
      const f = (): void => {
        listener();
      };
      try {
        s.addEventListener('voiceschanged', f);
      } catch {
        return () => undefined; // an engine without the event: the voices are read again at each use
      }
      return () => {
        tried(() => s.removeEventListener?.('voiceschanged', f)); // an engine gone with the page: nothing listens any more
      };
    },
    utter,
    cancel() {
      tried(() => synth()?.cancel()); // nothing is speaking that could be stopped
    },
    record,
    recognize,
  };
}
