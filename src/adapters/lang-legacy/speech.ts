/**
 * 🎧 Listening and speaking (docs/LANGUAGES.md §3.9, §6.8, §7.5) over the older course runtime and the device's speech
 * services (SpeechPort, src/ports/lang-screens/speech.ts): the voice of each language (langcore speechTag / pickVoice and the
 * learner's choice), what this device can do (handed to langcore: setSpeechCaps), the 🎧 lane's sets, the settings, and the
 * answers checked against the stored forms (checkDictation / checkSpoken) and recorded (speechRecord). What
 * engine/lang/98_speech.js did, its views now Lit screens.
 */
import type { CourseLang, WordPort } from '../../ports/lang-screens/course.ts';
import type { TypedCheck, TypingPort } from '../../ports/lang-screens/script.ts';
import type { ListenLane, SpeechCaps, SpeechItem, SpeechPort, SpeechSettings, SpokenCheck } from '../../ports/lang-screens/speech.ts';
import type { SpeechDevice, SpeechVoice } from '../../ports/speech.ts';
import type { LegacyCourse, LegacyLearner } from './runtime.ts';
import { reportError, type ScriptRuntime } from './script.ts';

/** A bank sentence (the members the adapter reads). */
interface LegacySentence {
  readonly text: string;
  readonly tokens?: readonly { readonly t: string; readonly p?: unknown }[];
}

/** The runtime as this group reads it (script.ts ScriptRuntime and the names of its own). */
export interface SpeechRuntime extends ScriptRuntime {
  readonly N: ScriptRuntime['N'] & SpeechCore;
  word(code: string, text: string, o?: { lex?: unknown; sub?: boolean; marks?: string | null }): Node;
  sentenceView(code: string, s: unknown, unknown?: readonly string[]): Node;
  noteNew(code: string, ids: readonly string[]): void;
  langName(code: string): string;
  /** today's languages (80_poly.js, until its port) */
  todayLangs(): string[];
  /** a run of exercises with its bar and result (85_prod.js, until its port) */
  runProd(items: readonly unknown[], o: { title: string; back: string; lang: string }): void;
}
/** What the group uses of engine/langcore.js for speech. */
export interface SpeechCore {
  readonly SPEECH_TAGS: Readonly<Record<string, string | undefined>>;
  readonly SPEECH_RATE: { readonly normal: number; readonly slow: number };
  speechTag(C: LegacyCourse, code: string): string;
  voicesFor<V extends SpeechVoice>(voices: readonly V[], tag: string): V[];
  pickVoice<V extends SpeechVoice>(voices: readonly V[], tag: string, name?: string): V | null;
  speechText(C: LegacyCourse, code: string, text: string): string;
  speechPlain(C: LegacyCourse, code: string, text: string): string;
  setSpeechCaps(caps: SpeechCaps | null): SpeechCaps | null;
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
interface SpeechPrefs {
  voice?: Record<string, string | undefined>;
  rate?: 'normal' | 'slow';
  autoplay?: boolean;
  noListen?: number | null;
  noSpeak?: number | null;
}

export function legacySpeech(rt: SpeechRuntime, words: WordPort, typing: TypingPort, device: SpeechDevice, win: Window): SpeechPort {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const L = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  let voices: readonly SpeechVoice[] = [],
    capsSet = false;
  const warned = new Set<string>();
  const prefs = (): SpeechPrefs => (rt.UI.prefs['speech'] as SpeechPrefs | undefined) ?? {};
  const todayIs = (key: 'noListen' | 'noSpeak'): boolean => prefs()[key] === rt.today();
  const inCourse = (c: string): boolean => !!rt.UI.C?.lang[c];
  const tagOf = (c: string): string => (inCourse(c) ? rt.N.speechTag(C(), c) : (rt.N.SPEECH_TAGS[c] ?? c));
  const voiceOf = (c: string): SpeechVoice | null => rt.N.pickVoice(voices, tagOf(c), prefs().voice?.[c]);
  const hasVoice = (c: string): boolean => !!voiceOf(c);
  const label = (c: string): string => (inCourse(c) ? rt.info(c).name : rt.langName(c));
  const caps = (): SpeechCaps => ({
    listen: Object.fromEntries(C().languages.map(c => [c, hasVoice(c)])),
    recognize: device.canRecognize(),
    record: device.canRecord(),
    noListen: todayIs('noListen'),
    noSpeak: todayIs('noSpeak'),
  });
  const pushCaps = (): SpeechCaps | null => (rt.UI.C ? rt.N.setSpeechCaps(caps()) : null);
  const refresh = (): void => {
    voices = device.voices();
    pushCaps();
  };
  const setSp = (patch: Partial<SpeechPrefs>): void => {
    rt.UI.prefs['speech'] = { ...prefs(), ...patch };
    rt.save();
    pushCaps();
  };
  const load = async (): Promise<void> => {
    voices = await device.loadVoices();
    pushCaps();
  };
  /** No voice for a language: said once (a notice, not an error). */
  const noVoice = (c: string): void => {
    if (warned.has(c)) return;
    warned.add(c);
    rt.toast('🔇 ' + rt.LT('lang.speech.noVoiceToast', { lang: label(c) }));
  };
  const say = (c: string, text: string, slow = false): Promise<boolean> => {
    if (!device.canSpeak() || !text) {
      noVoice(c);
      return Promise.resolve(false);
    }
    if (!voices.length) refresh();
    const v = voices.length ? voiceOf(c) : null;
    if (voices.length && !v) {
      noVoice(c);
      return Promise.resolve(false);
    }
    const known = inCourse(c),
      rate = slow || prefs().rate === 'slow' ? rt.N.SPEECH_RATE.slow : rt.N.SPEECH_RATE.normal;
    const t1 = known ? rt.N.speechText(C(), c, text) : text,
      t2 = known ? rt.N.speechPlain(C(), c, text) : text;
    // the chosen voice, then the language only (voices not listed yet: the engine picks), then the text without vowel marks
    const tries = [
      { text: t1, voice: v?.name ?? null },
      { text: t1, voice: null },
      { text: t2, voice: null },
    ].filter((x, i, a) => i === 0 || x.text !== a[i - 1]?.text || x.voice !== a[i - 1]?.voice);
    const done = device.speak(tries, { lang: tagOf(c), rate, maxMs: 4000 + text.length * 180 }).then(r => {
      if (!r.ok) rt.toast(rt.LT('lang.speech.failed', { lang: label(c), code: r.code || 'no-start' }));
      return r.ok;
    });
    if (!voices.length) void load(); // for the next time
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
        recognize: device.canRecognize(),
        record: device.canRecord(),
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
      if (!voices.length) refresh(); // a list the engine has already filled
      const sp = prefs();
      return {
        synth: device.canSpeak(),
        langs: C().languages.map(c => {
          const i = rt.info(c);
          return {
            code: c,
            flag: i.flag,
            label: i.label,
            name: i.name,
            tag: tagOf(c),
            voices: rt.N.voicesFor(voices, tagOf(c)).map(v => ({ name: v.name, lang: v.lang })),
            voice: sp.voice?.[c] ?? '',
          };
        }),
        rate: sp.rate ?? 'normal',
        autoplay: !!sp.autoplay,
        noListen: todayIs('noListen'),
        noSpeak: todayIs('noSpeak'),
        recognize: device.canRecognize(),
        record: device.canRecord(),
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
      device.onVoicesChanged(() => {
        refresh();
        fn();
      }),
    say,
    hasVoice: c => {
      if (!voices.length) refresh();
      return hasVoice(c);
    },
    cancel() {
      device.cancel();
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
    hear: c => device.hear(tagOf(c)),
    canRecognize: () => device.canRecognize(),
    canRecord: () => device.canRecord(),
    startRecording: () => device.record(),
    release(url) {
      device.release(url);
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
