/**
 * Listening and speaking for the language courses (docs/LANGUAGES.md §3.9, §6.8, §7.5): the device's voices, recordings
 * and recognizer (the Speech port) with the course's rules (the runtime's speechTag, pickVoice, speechText … of
 * src/features/languages/domain/lang-speech.ts). Moved from engine/lang/98_speech.js; the screens draw, this decides.
 *
 *  • capabilities() · voices() · loadVoices(ms) · onVoicesChanged(fn)        the device
 *  • tag(C, code) · voicesFor(C, code) · voice(C, code, prefs) · hasVoice(…)  which voice speaks a course language
 *  • caps(C, prefs, day) · pushCaps(C, prefs, day)                            what the exercises may ask (no voice, no
 *    microphone, "I can't listen / speak today"), handed to the runtime's setSpeechCaps
 *  • say(C, code, text, { slow, prefs }) → { ok } | { ok: false, reason: 'no-voice' | 'failed', code }
 *      the chosen voice, then the language only, then the text without vowel marks — each attempt given time to start
 *  • sayAll(C, code, texts, o) → how many were said (the reader's ▶ the whole text; stops at a failure or when asked)
 *  • hear(C, code) → the alternatives heard · checkSpoken(C, code, item, heard) (compared with the stored forms, never by an AI)
 *  • record() · cancel()
 * `prefs` is the course's speech settings (UI.prefs.speech of the runtime): { voice: { <code>: name }, rate, autoplay,
 * noListen: <day>, noSpeak: <day> }. `day` is the runtime's day number.
 */
import type { AsyncResult } from '../../../kernel/result.ts';
import { textOf } from '../../../kernel/text.ts';
import type { Clock } from '../../../ports/clock.ts';
import type { Unsubscribe } from '../../../ports/common.ts';
import type { Recording, SpeechCapabilities, SpeechFailure, SpeechPort, VoiceInfo } from '../../../ports/speech.ts';
import type * as LangApi from '../domain/lang-api.ts';
import type { SpeechCaps } from '../domain/lang-speech.ts';
import type { Course } from '../domain/lang-types.ts';

/** What this uses of the language runtime (window.NoemaLang: the same functions, from the TS domain or the older file). */
export type SpeechCore = Pick<
  typeof LangApi,
  'speechTag' | 'pickVoice' | 'voicesFor' | 'speechText' | 'speechPlain' | 'SPEECH_RATE' | 'SPEECH_TAGS' | 'setSpeechCaps' | 'checkSpoken'
>;

/** The course's speech settings (the runtime's UI.prefs.speech). */
export interface SpeechPrefs {
  readonly voice?: Readonly<Record<string, string | undefined>>;
  readonly rate?: string;
  readonly autoplay?: boolean;
  /** the day the learner said "I can't listen now" (only that day counts) */
  readonly noListen?: number | null;
  readonly noSpeak?: number | null;
}

export type SayResult = { readonly ok: true } | { readonly ok: false; readonly reason: 'no-voice' | 'failed'; readonly code: string };

export interface SpeechDeps {
  readonly port: SpeechPort;
  readonly clock: Pick<Clock, 'setTimeout' | 'clearTimeout'>;
  /** the language runtime, read at each call (it is loaded with the first course) */
  readonly core: () => SpeechCore;
}

export interface SpeechService {
  capabilities(): SpeechCapabilities;
  voices(): readonly VoiceInfo[];
  loadVoices(ms?: number): Promise<readonly VoiceInfo[]>;
  onVoicesChanged(listener: () => void): Unsubscribe;
  tag(C: Course | null | undefined, code: string): string;
  voicesFor(C: Course | null | undefined, code: string): VoiceInfo[];
  voice(C: Course | null | undefined, code: string, prefs?: SpeechPrefs | null): VoiceInfo | null;
  hasVoice(C: Course | null | undefined, code: string, prefs?: SpeechPrefs | null): boolean;
  /** the learner chose "no listening / speaking" today */
  offToday(prefs: SpeechPrefs | null | undefined, key: 'noListen' | 'noSpeak', day: number): boolean;
  caps(C: Course, prefs: SpeechPrefs | null | undefined, day: number): SpeechCaps;
  pushCaps(C: Course | null | undefined, prefs: SpeechPrefs | null | undefined, day: number): SpeechCaps | null;
  say(
    C: Course | null | undefined,
    code: string,
    text: unknown,
    o?: { readonly slow?: boolean; readonly prefs?: SpeechPrefs | null },
  ): Promise<SayResult>;
  sayAll(
    C: Course | null | undefined,
    code: string,
    texts: readonly string[],
    o?: { readonly prefs?: SpeechPrefs | null; readonly stopped?: () => boolean; readonly onEach?: (i: number, on: boolean) => void },
  ): Promise<number>;
  hear(C: Course | null | undefined, code: string): AsyncResult<readonly string[], SpeechFailure>;
  checkSpoken(
    C: Course,
    code: string,
    item: Parameters<SpeechCore['checkSpoken']>[2],
    heard: readonly string[],
  ): ReturnType<SpeechCore['checkSpoken']>;
  record(): AsyncResult<Recording, SpeechFailure>;
  cancel(): void;
}

/** How many alternatives the recognizer is asked for. */
export const HEAR_ALTERNATIVES = 5;

export function speechService(d: SpeechDeps): SpeechService {
  const { port } = d;
  const tag = (C: Course | null | undefined, code: string): string => {
    const N = d.core();
    return C?.lang[code] ? N.speechTag(C, code) : N.SPEECH_TAGS[code] || code;
  };
  const voice = (C: Course | null | undefined, code: string, prefs?: SpeechPrefs | null): VoiceInfo | null =>
    d.core().pickVoice(port.voices(), tag(C, code), prefs?.voice?.[code]);
  const offToday = (prefs: SpeechPrefs | null | undefined, key: 'noListen' | 'noSpeak', day: number): boolean => prefs?.[key] === day;

  function caps(C: Course, prefs: SpeechPrefs | null | undefined, day: number): SpeechCaps {
    const can = port.capabilities();
    return {
      listen: Object.fromEntries(C.languages.map(c => [c, !!voice(C, c, prefs)])),
      recognize: can.recognize,
      record: can.record,
      noListen: offToday(prefs, 'noListen', day),
      noSpeak: offToday(prefs, 'noSpeak', day),
    };
  }

  function loadVoices(ms = 1200): Promise<readonly VoiceInfo[]> {
    const now = port.voices();
    if (now.length || !port.capabilities().synth) return Promise.resolve(now);
    return new Promise(resolve => {
      // declared before the listener is added: a port may call it at once (P1-R1-14)
      const st: { over: boolean; off: (() => void) | null; timer: ReturnType<typeof d.clock.setTimeout> | null } = {
        over: false,
        off: null,
        timer: null,
      };
      const end = (): void => {
        if (st.over) return;
        st.over = true;
        st.off?.();
        if (st.timer !== null) d.clock.clearTimeout(st.timer);
        resolve(port.voices());
      };
      st.off = port.onVoicesChanged(end);
      if (st.over) st.off();
      else st.timer = d.clock.setTimeout(end, ms);
    });
  }

  async function say(
    C: Course | null | undefined,
    code: string,
    text: unknown,
    o: { readonly slow?: boolean; readonly prefs?: SpeechPrefs | null } = {},
  ): Promise<SayResult> {
    const s = text == null ? '' : textOf(text);
    if (!port.capabilities().synth || !s) return { ok: false, reason: 'no-voice', code: '' };
    const N = d.core();
    const listed = port.voices().length > 0,
      v = listed ? voice(C, code, o.prefs) : null;
    if (listed && !v) return { ok: false, reason: 'no-voice', code: '' };
    // voices not listed yet (the first click on some browsers): the engine picks one for the language
    const known = !!C?.lang[code],
      rate = o.slow || o.prefs?.rate === 'slow' ? N.SPEECH_RATE.slow : N.SPEECH_RATE.normal;
    const t1 = known ? N.speechText(C, code, s) : s,
      t2 = known ? N.speechPlain(C, code, s) : s;
    const tries: [string, string | null][] = [
      [t1, v?.name ?? null],
      [t1, null],
      [t2, null],
    ].filter((x, i, a) => i === 0 || x[0] !== a[i - 1]?.[0] || x[1] !== a[i - 1]?.[1]) as [string, string | null][];
    const T = tag(C, code);
    let last = '';
    for (const [k, [txt, name]] of tries.entries()) {
      const r = await port.utter({ text: txt, tag: T, voice: name, rate, cancelFirst: k > 0 });
      if (r.ok) return { ok: true };
      last = r.code;
    }
    return { ok: false, reason: 'failed', code: last || 'no-start' };
  }

  return {
    capabilities: () => port.capabilities(),
    voices: () => port.voices(),
    loadVoices,
    onVoicesChanged: f => port.onVoicesChanged(f),
    tag,
    voicesFor: (C, code) => d.core().voicesFor(port.voices(), tag(C, code)),
    voice,
    hasVoice: (C, code, prefs) => !!voice(C, code, prefs),
    offToday,
    caps,
    pushCaps: (C, prefs, day) => (C ? d.core().setSpeechCaps(caps(C, prefs, day)) : null),
    say,
    async sayAll(C, code, texts, o = {}) {
      let n = 0;
      for (const [i, t] of texts.entries()) {
        if (o.stopped?.()) break;
        o.onEach?.(i, true);
        const r = await say(C, code, t, { prefs: o.prefs ?? null });
        o.onEach?.(i, false);
        if (!r.ok) break;
        n++;
      }
      return n;
    },
    hear: (C, code) => port.recognize({ tag: tag(C, code), alternatives: HEAR_ALTERNATIVES }),
    checkSpoken: (C, code, item, heard) => d.core().checkSpoken(C, code, item, heard),
    record: () => port.record(),
    cancel: () => {
      port.cancel();
    },
  };
}
