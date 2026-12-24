/**
 * The browser's speech services as the SpeechDevice port (src/ports/speech.ts): speechSynthesis, SpeechRecognition (or its
 * webkit name) and getUserMedia + MediaRecorder. Every global is read when it is used (a page may get them late, a test
 * replaces them), and the engines' known traps are handled here:
 *   · speak() is called inside the click when it can (Safari drops speech started after an await);
 *   · the utterance stays referenced until it ends (Chrome goes silent when it is garbage-collected);
 *   · a paused or stuck queue is resumed, and speak() never follows cancel() in the same tick (Chrome drops the new one);
 *   · an attempt that never starts (nothing fires) is tried again with the next one; an engine that never says it ended is
 *     taken as done after maxMs.
 */
import type { SpeakAttempt, SpeakOptions, SpeakResult, SpeechDevice, SpeechRecording, SpeechVoice } from '../../ports/speech.ts';

/** What the adapter uses of a window (the browser's own names). */
export interface SpeechWindow {
  readonly speechSynthesis?: SpeechSynthesis;
  readonly SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
  readonly SpeechRecognition?: RecognizerCtor;
  readonly webkitSpeechRecognition?: RecognizerCtor;
  readonly MediaRecorder?: typeof MediaRecorder;
  readonly navigator?: { readonly mediaDevices?: { getUserMedia?(c: MediaStreamConstraints): Promise<MediaStream> } };
  readonly URL?: { createObjectURL(b: Blob): string; revokeObjectURL(u: string): void };
  setTimeout(fn: () => void, ms: number): number;
  clearTimeout(id: number | undefined): void;
}

interface RecognitionResultList {
  readonly length: number;
  readonly [i: number]: ArrayLike<{ readonly transcript: string }> | undefined;
}
/** The members of SpeechRecognition the adapter uses (the DOM library does not type it). */
export interface Recognizer {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: { readonly results: RecognitionResultList }) => void) | null;
  onerror: ((e: { readonly error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
}
export type RecognizerCtor = new () => Recognizer;

/** How long an attempt may take to start before the next one is tried. */
const START_MS = 2500;

/** Where an engine's unexpected throw goes (the ErrorReporter at the composition root); the device carries on without it. */
export type SpeechReport = (e: unknown, where: string) => void;

export function browserSpeech(win: SpeechWindow, report: SpeechReport = () => undefined): SpeechDevice {
  const synth = (): SpeechSynthesis | null => {
    try {
      return win.speechSynthesis && win.SpeechSynthesisUtterance ? win.speechSynthesis : null;
    } catch {
      return null; // a browser that throws on reading it has none
    }
  };
  const recognizer = (): RecognizerCtor | null => win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
  let list: SpeechSynthesisVoice[] = [];
  /** the utterance being said: kept alive until it ends */
  let held: SpeechSynthesisUtterance | null = null;
  const refresh = (): readonly SpeechSynthesisVoice[] => {
    try {
      list = synth()?.getVoices().slice() ?? [];
    } catch {
      list = []; // an engine that cannot list its voices has none to offer
    }
    return list;
  };
  const voices = (): readonly SpeechVoice[] => refresh();

  const utterance = (a: SpeakAttempt, o: SpeakOptions, Ctor: typeof SpeechSynthesisUtterance): SpeechSynthesisUtterance => {
    const u = new Ctor(a.text);
    u.lang = o.lang;
    if (!list.length) refresh();
    const v = a.voice ? list.find(x => x.name === a.voice) : undefined;
    if (v) u.voice = v;
    u.rate = o.rate;
    return u;
  };

  return {
    canSpeak: () => synth() !== null,
    canRecognize: () => recognizer() !== null,
    canRecord: () => !!(win.navigator?.mediaDevices?.getUserMedia && win.MediaRecorder),
    voices,
    loadVoices(ms = 1200): Promise<readonly SpeechVoice[]> {
      refresh();
      const S = synth();
      if (list.length || !S) return Promise.resolve(list);
      return new Promise(res => {
        let over = false;
        const end = (): void => {
          if (over) return;
          over = true;
          res(refresh());
        };
        try {
          S.addEventListener('voiceschanged', end, { once: true });
        } catch (e) {
          report(e, 'speech.voiceschanged'); // an engine without the event: the timer below ends the wait
        }
        win.setTimeout(end, ms);
      });
    },
    onVoicesChanged(fn: () => void): () => void {
      const S = synth();
      if (!S) return () => undefined;
      const on = (): void => {
        refresh();
        fn();
      };
      try {
        S.addEventListener('voiceschanged', on);
        S.getVoices(); // some engines start filling the list only when asked
      } catch {
        return () => undefined; // no event: the list is read again when it is needed
      }
      return () => {
        S.removeEventListener('voiceschanged', on);
      };
    },
    speak(attempts: readonly SpeakAttempt[], o: SpeakOptions): Promise<SpeakResult> {
      const S = synth(),
        Ctor = win.SpeechSynthesisUtterance;
      if (!S || !Ctor || !attempts.length) return Promise.resolve({ ok: false, code: 'no-synthesis' });
      if (!list.length) refresh();
      return new Promise(res => {
        let over = false,
          k = -1,
          timer: number | undefined,
          cur: SpeechSynthesisUtterance | null = null;
        const end = (ok: boolean, code = ''): void => {
          if (over) return;
          over = true;
          win.clearTimeout(timer);
          if (held === cur) held = null;
          res({ ok, code });
        };
        const next = (code: string): void => {
          win.clearTimeout(timer);
          k++;
          const a = attempts[k];
          if (!a) {
            end(false, code || 'no-start');
            return;
          }
          const u = utterance(a, o, Ctor);
          cur = u;
          let started = false;
          u.onstart = () => {
            started = true;
            win.clearTimeout(timer);
            timer = win.setTimeout(() => {
              end(true);
            }, o.maxMs);
          };
          u.onend = () => {
            end(true);
          };
          u.onerror = e => {
            const er = e.error;
            if (er === 'interrupted' || er === 'canceled') {
              end(true);
              return;
            }
            u.onerror = u.onend = null;
            next(er);
          };
          held = u;
          const go = (): void => {
            if (over || cur !== u) return;
            try {
              S.resume();
            } catch (e) {
              report(e, 'speech.resume'); // nothing to resume: speak anyway
            }
            try {
              S.speak(u);
            } catch {
              next('speak');
            }
          };
          let busy = false;
          try {
            busy = S.speaking || S.pending || S.paused;
          } catch {
            busy = false;
          }
          if (busy || k) {
            try {
              S.cancel();
            } catch (e) {
              report(e, 'speech.cancel'); // nothing queued: go on
            }
            win.setTimeout(go, 120);
          } else go();
          timer = win.setTimeout(() => {
            let sp = false;
            try {
              sp = S.speaking;
            } catch {
              sp = false;
            }
            if (!started && !sp && !over && cur === u) {
              u.onerror = u.onend = null;
              next('');
            }
          }, START_MS);
        };
        next('');
      });
    },
    cancel(): void {
      try {
        synth()?.cancel();
      } catch (e) {
        report(e, 'speech.cancel');
      }
    },
    hear(lang: string): Promise<string[]> {
      return new Promise((res, rej) => {
        const R = recognizer();
        if (!R) {
          rej(new Error('no-recognition'));
          return;
        }
        const rec = new R();
        let got: string[] | null = null;
        rec.lang = lang;
        rec.interimResults = false;
        rec.maxAlternatives = 5;
        rec.continuous = false;
        rec.onresult = e => {
          const r = e.results[e.results.length - 1] ?? e.results[0];
          got = [];
          for (let i = 0; i < (r?.length ?? 0); i++) {
            const t = r?.[i]?.transcript;
            if (t !== undefined) got.push(t);
          }
        };
        rec.onerror = e => {
          rej(new Error(e.error ?? 'error'));
        };
        rec.onend = () => {
          res(got ?? []);
        };
        try {
          rec.start();
        } catch (e) {
          rej(e instanceof Error ? e : new Error(String(e)));
        }
      });
    },
    async record(): Promise<SpeechRecording> {
      const get = win.navigator?.mediaDevices?.getUserMedia?.bind(win.navigator.mediaDevices),
        MR = win.MediaRecorder,
        U = win.URL;
      if (!get || !MR || !U) throw new Error('no-recording');
      const stream = await get({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MR(stream);
      rec.ondataavailable = e => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.start();
      return {
        stop: () =>
          new Promise<string>(res => {
            rec.onstop = () => {
              for (const t of stream.getTracks()) t.stop();
              res(U.createObjectURL(new Blob(chunks, { type: chunks[0]?.type ?? 'audio/webm' })));
            };
            rec.stop();
          }),
      };
    },
    release(url: string): void {
      win.URL?.revokeObjectURL(url);
    },
  };
}
