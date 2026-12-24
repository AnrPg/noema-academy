/**
 * 🎧 Listening and speaking (docs/LANGUAGES.md §3.9, §6.8, §7.5) over the older course runtime and the languages' speech
 * service (NoemaCore.languages.speech: src/features/languages/application/speech.ts over the device's Speech port,
 * src/adapters/browser/speech.ts, ADR 058): the screens' SpeechPort (src/ports/lang-screens/speech.ts) — the voice of each
 * language and the learner's choice, what this device can do (handed to the runtime: setSpeechCaps), the 🎧 lane's sets,
 * the settings, and the answers checked against the stored forms (checkDictation / checkSpoken) and recorded
 * (speechRecord). What engine/lang/98_speech.js did, its views now Lit screens.
 */
import type { CourseLang, WordPort } from '../../ports/lang-screens/course.ts';
import type { TypedCheck, TypingPort } from '../../ports/lang-screens/script.ts';
import type { ListenLane, SpeechCaps, SpeechItem, SpeechPort, SpeechSettings, SpokenCheck } from '../../ports/lang-screens/speech.ts';
import type { AsyncResult } from '../../kernel/result.ts';
import type { Unsubscribe } from '../../ports/common.ts';
import type { Recording, RecordingClip, SpeechCapabilities, SpeechFailure, VoiceInfo } from '../../ports/speech.ts';
import type { LegacyCourse, LegacyLearner } from './runtime.ts';
import { courseEl, reportError, type ScriptRuntime } from './script.ts';

/** A bank sentence (the members the adapter reads). */
interface LegacySentence {
  readonly text: string;
  readonly tokens?: readonly { readonly t: string; readonly p?: unknown }[];
}

/** The runtime as this group reads it (script.ts ScriptRuntime and the names of its own). */
export interface SpeechRuntime extends ScriptRuntime {
  readonly N: ScriptRuntime['N'] & SpeechCore;
  word(code: string, text: string, o?: { lex?: unknown; sub?: boolean; marks?: string | null }): Node;
  /** a run of exercises with its bar and result (85_prod.js, until its port) */
  runProd(items: readonly unknown[], o: { title: string; back: string; lang: string }): void;
}
/** What the group uses of the language runtime (window.NoemaLang) for speech. */
export interface SpeechCore {
  readonly SPEECH_TAGS: Readonly<Record<string, string | undefined>>;
  speechItems(
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    type: string,
    o: { k: unknown; max: number; caps: SpeechCaps | null },
  ): SpeechItem[];
  speechPlan(C: LegacyCourse, L: LegacyLearner, o: { day: number; languages: readonly string[]; n: number }): SpeechItem[];
  speechRecord(C: LegacyCourse, L: LegacyLearner, item: SpeechItem, ok: boolean, day: number): unknown;
  checkDictation(C: LegacyCourse, code: string, item: SpeechItem, text: string): TypedCheck;
  checkSpoken(C: LegacyCourse, code: string, item: SpeechItem, alternatives: readonly string[]): SpokenCheck;
}

/** What the group uses of the languages' speech service (NoemaCore.languages.speech); `prefs` is UI.prefs.speech. */
export interface CourseSpeech {
  capabilities(): SpeechCapabilities;
  voices(): readonly VoiceInfo[];
  loadVoices(ms?: number): Promise<readonly VoiceInfo[]>;
  onVoicesChanged(listener: () => void): Unsubscribe;
  tag(C: LegacyCourse | null | undefined, code: string): string;
  voicesFor(C: LegacyCourse | null | undefined, code: string): VoiceInfo[];
  voice(C: LegacyCourse | null | undefined, code: string, prefs?: SpeechPrefs | null): VoiceInfo | null;
  caps(C: LegacyCourse, prefs: SpeechPrefs | null | undefined, day: number): SpeechCaps;
  pushCaps(C: LegacyCourse | null | undefined, prefs: SpeechPrefs | null | undefined, day: number): SpeechCaps | null;
  say(
    C: LegacyCourse | null | undefined,
    code: string,
    text: unknown,
    o?: { readonly slow?: boolean; readonly prefs?: SpeechPrefs | null },
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: 'no-voice' | 'failed'; readonly code: string }>;
  hear(C: LegacyCourse | null | undefined, code: string): AsyncResult<readonly string[], SpeechFailure>;
  record(): AsyncResult<Recording, SpeechFailure>;
  cancel(): void;
}

/** The sets of the 🎧 lane (lang.listen.<id> names them, lang.listen.<id>What says what they are). */
export const LISTEN_SETS = [
  { id: 'hear', g: 'listen', type: 'listen_pick', icon: '🔊' },
  { id: 'sentences', g: 'listen', type: 'listen_meaning', icon: '👂' },
  { id: 'dictation', g: 'listen', type: 'dictation', icon: '✍️' },
  { id: 'shadow', g: 'speak', type: 'shadowing', icon: '🗣️' },
  { id: 'speak', g: 'speak', type: 'speak', icon: '🎤' },
  { id: 'tones', g: 'listen', type: 'listen_tone', icon: '🎵', pinyin: true },
] as const;

/** The learner's speech settings (UI.prefs.speech). */
export interface SpeechPrefs {
  voice?: Record<string, string | undefined>;
  rate?: 'normal' | 'slow';
  autoplay?: boolean;
  noListen?: number | null;
  noSpeak?: number | null;
}

export function legacySpeech(rt: SpeechRuntime, words: WordPort, typing: TypingPort, speech: CourseSpeech, win: Window): SpeechPort {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  let capsSet = false;
  const warned = new Set<string>();
  /** the recordings made here, by their address (released once) */
  const clips = new Map<string, RecordingClip>();
  const prefs = (): SpeechPrefs => (rt.UI.prefs['speech'] as SpeechPrefs | undefined) ?? {};
  const todayIs = (key: 'noListen' | 'noSpeak'): boolean => prefs()[key] === rt.today();
  const inCourse = (c: string): boolean => !!rt.UI.C?.lang[c];
  const tagOf = (c: string): string => speech.tag(rt.UI.C, c);
  const voiceOf = (c: string): VoiceInfo | null => speech.voice(rt.UI.C, c, prefs());
  const hasVoice = (c: string): boolean => !!voiceOf(c);
  const label = (c: string): string => (inCourse(c) ? rt.info(c).name : rt.langName(c));
  const can = (): SpeechCapabilities => speech.capabilities();
  const caps = (): SpeechCaps => speech.caps(C(), prefs(), rt.today());
  const pushCaps = (): SpeechCaps | null => speech.pushCaps(rt.UI.C, prefs(), rt.today());
  const setSp = (patch: Partial<SpeechPrefs>): void => {
    rt.UI.prefs['speech'] = { ...prefs(), ...patch };
    rt.save();
    pushCaps();
  };
  const load = async (): Promise<void> => {
    await speech.loadVoices();
    pushCaps();
  };
  /** No voice for a language: said once (a notice, not an error). */
  const noVoice = (c: string): void => {
    if (warned.has(c)) return;
    warned.add(c);
    rt.toast('🔇 ' + rt.LT('lang.speech.noVoiceToast', { lang: label(c) }));
  };
  /** The service says it inside the click (Safari), then with the language only, then without vowel marks; here: what
      the learner is told. */
  const say = (c: string, text: string, slow = false): Promise<boolean> => {
    const listed = speech.voices().length > 0;
    const done = speech.say(rt.UI.C, c, text, { slow, prefs: prefs() }).then(r => {
      if (r.ok) return true;
      if (r.reason === 'no-voice') noVoice(c);
      else rt.toast(rt.LT('lang.speech.failed', { lang: label(c), code: r.code || 'no-start' }));
      return false;
    });
    if (!listed && can().synth) void load(); // for the next time
    return done;
  };
  const sentenceOf = (it: SpeechItem): LegacySentence | null =>
    it.sentence ? ((rt.LX(it.lang)['sentenceById'] as Record<string, LegacySentence | undefined>)[it.sentence] ?? null) : null;
  const lang = (c: string): CourseLang => rt.courseLang(c);
  const setLang = (x: string): void => {
    rt.UI.lang = x;
    rt.UI.prefs['lang'] = x;
    rt.save();
    rt.go('#/listen/' + x);
  };

  return {
    ...words,
    ...typing,
    ready: load,
    lane(code, aspect): ListenLane | null {
      const c = rt.UI.C?.lang[code] ? code : rt.UI.lang;
      if (!c || !rt.UI.C?.lang[c]) return null;
      const rail = rt.railModel(null, c, x => {
        setLang(x);
      });
      const k = rt.N.known(C(), L(), c),
        X = rt.LX(c),
        v0 = voiceOf(c),
        cp = pushCaps();
      const pinyin = c === 'zh' || X.language['romanization'] === 'pinyin';
      const sets = LISTEN_SETS.filter(s => !('pinyin' in s) || pinyin)
        .filter(s => !(aspect === 'listening' && s.g !== 'listen') && !(aspect === 'speaking' && s.g !== 'speak'))
        .map(s => {
          const n = rt.N.speechItems(C(), L(), c, s.type, { k, max: 8, caps: cp }).length;
          return {
            id: s.id,
            icon: s.icon,
            title: rt.LT('lang.listen.' + s.id),
            what: rt.LT('lang.listen.' + s.id + 'What'),
            n,
            needsVoice: !n && !v0 && s.type !== 'speak',
          };
        });
      return {
        lang: lang(c),
        aspect: aspect === 'listening' || aspect === 'speaking' ? aspect : null,
        rail,
        voice: v0 ? { name: v0.name, tag: v0.lang } : null,
        recognize: can().recognize,
        record: can().record,
        noListen: todayIs('noListen'),
        noSpeak: todayIs('noSpeak'),
        sets,
      };
    },
    setLang,
    go: hash => {
      rt.go(hash);
    },
    runSet(code, id) {
      const set = LISTEN_SETS.find(s => s.id === id);
      if (!set) return;
      const k = rt.N.known(C(), L(), code),
        i = rt.info(code);
      rt.runProd(rt.N.speechItems(C(), L(), code, set.type, { k, max: 8, caps: pushCaps() }), {
        title: `${set.icon} ${rt.LT('lang.listen.' + set.id)} · ${i.flag} ${i.label}`,
        back: '#/listen/' + code,
        lang: code,
      });
    },
    settings(): SpeechSettings {
      const sp = prefs(),
        cap = can();
      return {
        synth: cap.synth,
        langs: C().languages.map(c => {
          const i = rt.info(c);
          return {
            code: c,
            flag: i.flag,
            label: i.label,
            name: i.name,
            tag: tagOf(c),
            voices: speech.voicesFor(C(), c).map(v => ({ name: v.name, lang: v.lang })),
            voice: sp.voice?.[c] ?? '',
          };
        }),
        rate: sp.rate ?? 'normal',
        autoplay: !!sp.autoplay,
        noListen: todayIs('noListen'),
        noSpeak: todayIs('noSpeak'),
        recognize: cap.recognize,
        record: cap.record,
      };
    },
    setVoice(code, voice) {
      setSp({ voice: { ...(prefs().voice ?? {}), [code]: voice || undefined } });
    },
    setRate(rate) {
      setSp({ rate });
    },
    setAutoplay(on) {
      setSp({ autoplay: on });
    },
    setNoListen(on) {
      setSp({ noListen: on ? rt.today() : null });
    },
    setNoSpeak(on) {
      setSp({ noSpeak: on ? rt.today() : null });
    },
    onVoices: fn =>
      speech.onVoicesChanged(() => {
        pushCaps();
        fn();
      }),
    say,
    hasVoice,
    cancel() {
      speech.cancel();
    },
    speakable(l) {
      if (!rt.UI.C) return null;
      if (!capsSet) {
        capsSet = true;
        pushCaps();
      }
      const c = rt.UI.C.lang[l] ? l : (l.split('-')[0] ?? l);
      return rt.UI.C.lang[c] || rt.N.SPEECH_TAGS[c] ? { code: c, label: label(c) } : null;
    },
    introduced(code, lex, el) {
      if (!prefs().autoplay || todayIs('noListen')) return;
      win.setTimeout(() => {
        const x = rt.LX(code).lex[lex];
        if (el.isConnected && x && hasVoice(code)) void say(code, x.lemma);
      }, 150);
    },
    sessionItems(day) {
      pushCaps();
      try {
        return rt.N.speechPlan(C(), L(), { day, languages: rt.todayLangs(), n: 2 });
      } catch (e) {
        reportError(win, e, 'lang.speech.session');
        return [];
      }
    },
    caps,
    async hear(c) {
      const r = await speech.hear(rt.UI.C, c);
      if (!r.ok) throw new Error(r.error.code); // the screen reads the recognizer's code (no-speech, not-allowed, …)
      return r.value.slice();
    },
    canRecognize: () => can().recognize,
    canRecord: () => can().record,
    async startRecording() {
      const r = await speech.record();
      if (!r.ok) throw new Error(r.error.message);
      const rec = r.value;
      return {
        async stop() {
          const clip = await rec.stop();
          clips.set(clip.url, clip);
          return clip.url;
        },
      };
    },
    release(url) {
      const clip = clips.get(url);
      clips.delete(url);
      clip?.release();
    },
    answered(it, ok) {
      try {
        rt.N.speechRecord(C(), L(), it, ok, rt.today());
        rt.save();
      } catch (e) {
        reportError(win, e, 'lang.speech.record');
      }
    },
    checkDictation: (c, it, typed) => rt.N.checkDictation(C(), c, it, typed),
    checkSpoken: (c, it, alts) => rt.N.checkSpoken(C(), c, it, alts),
    text(it) {
      const c = it.lang,
        X = rt.LX(c);
      if (it.sentence) return rt.sentenceView(c, sentenceOf(it), it.unknown ?? []);
      const x = X.lex[it.lex ?? ''];
      return rt.word(c, x?.lemma ?? '', { lex: x });
    },
    heardTokens(it) {
      const s = sentenceOf(it);
      if (s) return (s.tokens ?? []).filter(k => !k.p).map(k => k.t);
      return [rt.LX(it.lang).lex[it.lex ?? '']?.lemma ?? ''];
    },
    newWords(it) {
      const c = it.lang,
        ids = it.unknown ?? [];
      rt.noteNew(c, ids);
      return ids.map(l => ({ lex: l, lemma: rt.LX(c).lex[l]?.lemma ?? l, gloss: rt.gloss(c, l) }));
    },
    lexOf(c, lex) {
      const x = rt.LX(c).lex[lex];
      const senses = (x?.['senses'] as readonly string[] | undefined) ?? [];
      return { lemma: x?.lemma ?? lex, gloss: rt.gloss(c, lex), concept: senses[0] ?? null };
    },
    inline(code, text) {
      const f = win.document.createDocumentFragment();
      f.append(...rt.wordsIn(code, text));
      return f;
    },
    picture: (concept, cls) => rt.conceptPic(concept, cls),
    langOf: lang,
    inputDir: c => (rt.LX(c).language['dir'] as string | undefined) ?? 'ltr',
    toast(text) {
      rt.toast(text);
    },
  };
}

/** The item types of the speech exercises (§6.8): noema-lang-speech-ex draws and records them. */
export const SPEECH_TYPES = ['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak'] as const;

/** The speech exercises as widgets of the older runtime (45_grammar.js exItem → WIDGETS[type]: the 🎧 lane's sets run by
    85_prod.js runProd and the exercises' legacy task draw them, until those have their ports). Formerly registered by
    engine/lang/98_speech.js. */
export function registerSpeechWidgets(widgets: Record<string, unknown>, doc: Document, port: SpeechPort): void {
  for (const type of SPEECH_TYPES)
    widgets[type] = (it: unknown, done: (ok: boolean) => void): HTMLElement =>
      courseEl(doc, 'noema-lang-speech-ex', { port, item: it }, done);
}

/** The session's listening and speaking step (§7.5 step 6): up to two items, in today's languages that have a voice.
    Formerly engine/lang/98_speech.js sessionSpeechItems. */
export const sessionSpeechSteps = (port: SpeechPort, day: number): { kind: 'item'; it: SpeechItem; lang: string }[] =>
  port.sessionItems(day).map(it => ({ kind: 'item', it, lang: it.lang }));
