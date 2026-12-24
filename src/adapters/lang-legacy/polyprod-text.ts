/**
 * What the polyglot layer's and production's adapter modules share over the older course runtime (polyprod.ts: the lanes,
 * the drills, the tutor; polyprod-ex.ts: the exercises of their items): the open course, a bank sentence word by word, a
 * text checked against the form index, the words of an AI text, runs of a course script in a text, and the in-lesson
 * Claude (NoemaCore.languages.claude, lesson-ai.ts). Moved here from engine/lang/80_poly.js and 85_prod.js as they were.
 */
import type { Mixed, PolyItem, Sentence, SentTok, WordsNote } from '../../ports/lang-screens/polyprod.ts';
import { pageLessonAi, type LessonAi } from './lesson-ai.ts';
import type { LangCore, LegacyCourse, LegacyLangData, LegacyLangRuntime, LegacyLearner, LegacySentence } from './runtime.ts';

/** A bridge between two words (N.bridges). */
export interface LegacyBridge {
  readonly kind: string;
  readonly a: { readonly lang: string; readonly lex: string };
  readonly b: { readonly lang: string; readonly lex: string };
  readonly other: { readonly lang: string; readonly lex: string };
  readonly via: readonly string[];
  readonly note?: string;
}
/** A word of a language the learner knows linked to a course word (N.knownLinks). */
export interface LegacyKnownLink {
  readonly code: string;
  readonly kind: string;
  readonly word: string;
  readonly note: string;
}
/** A text checked against the form index (N.checkText). */
export interface LegacyCheck {
  readonly tokens: readonly { readonly t: string; readonly p?: boolean }[];
  readonly words: readonly ({ readonly inCourse: boolean; readonly known: boolean; readonly l?: string } | undefined)[];
  readonly unlearned: readonly string[];
  readonly unknown: readonly string[];
}
export interface Known {
  readonly R: ReadonlySet<string>;
  readonly state: Readonly<Record<string, string>>;
}
export interface CompareFn {
  readonly title: string;
  readonly langs: readonly string[];
  readonly rows: readonly { readonly lang: string; readonly status: string; readonly first: string }[];
  readonly features: readonly {
    readonly title: string;
    readonly values: Readonly<Record<string, { readonly value?: string; readonly title: string; readonly from?: string } | undefined>>;
  }[];
  readonly seeAlso: readonly { readonly from: string; readonly lang: string; readonly fn: string; readonly note: string }[];
}
export interface ParallelGroup {
  readonly frame: string;
  readonly gloss: string;
  readonly by: Readonly<Record<string, readonly { readonly id: string }[] | undefined>>;
}

export type Opts = Record<string, unknown>;
/* What this group reads of the runtime besides the shared names (runtime.ts), typed here and not by augmenting the shared
   interfaces: the other groups' fakes of the runtime stay as they are. */
export interface PolyCore extends LangCore {
  readonly POLY_TYPES: readonly string[];
  readonly SUPPORTED_NATIVES: readonly string[];
  parallelGroups(C: LegacyCourse): readonly ParallelGroup[];
  bridges(C: LegacyCourse): { readonly list: readonly LegacyBridge[] };
  bridgesOf(C: LegacyCourse, code: string, lex: string): readonly LegacyBridge[];
  knownLinks(C: LegacyCourse, code: string, lex: string, knows: readonly unknown[]): readonly LegacyKnownLink[];
  compareFn(C: LegacyCourse, fid: string, langs: readonly string[]): CompareFn;
  polyItems(C: LegacyCourse, L: LegacyLearner, type: string, o: Opts): readonly PolyItem[];
  checkText(C: LegacyCourse, code: string, text: string, known: ReadonlySet<string>): LegacyCheck;
  readerTexts(
    C: LegacyCourse,
    L: LegacyLearner,
    code: string,
    o: Opts,
  ): readonly {
    readonly id: string;
    readonly title: string;
    readonly sentences: readonly string[];
    readonly unknown: readonly string[];
  }[];
  readerQuestions(C: LegacyCourse, L: LegacyLearner, code: string, t: unknown, o: Opts): readonly Record<string, unknown>[];
  romanize(code: string, text: string): string | null;
  translateItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  rewriteItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  composeTask(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): PolyItem | null;
  registerItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  dialogueItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  numberItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  clockItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  dateItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  /** a typed answer decided by the stored sentence, its variants and the form index */
  typedAnswer(
    C: LegacyCourse,
    code: string,
    s: LegacySentence,
    typed: string,
    refs?: readonly string[],
  ): { readonly ok: boolean; readonly how: string | null };
  /** a composition: the required words it uses (any form), its sentences, its words checked */
  composeCheck(
    C: LegacyCourse,
    code: string,
    text: string,
    it: object,
    known: ReadonlySet<string>,
  ): LegacyCheck & { readonly used: readonly string[]; readonly missing: readonly string[]; readonly sentences: number };
  joinTokens(tokens: readonly { readonly t: string }[], how: unknown): string;
  checkBuilt(C: LegacyCourse, code: string, it: object, built: readonly string[]): boolean;
}
export interface PolyRuntime extends LegacyLangRuntime {
  readonly N: PolyCore;
  wantRoman(code: string): boolean;
  romanTok(code: string, text: string, lex: string | null): string | null;
  /** (90_script.js, until its port) */
  shownMarks(code: string, text: string, lex: unknown, force?: string | null): string;
  /** (45_grammar.js, until its port) */
  readonly STATUS_LABEL: Readonly<Record<string, string | undefined>>;
}

export interface WinAi {
  readonly NoemaConvos?: { newId(): string; put(acc: string | null, rec: Record<string, unknown>): Promise<unknown> };
  readonly Noema?: { readonly idb?: unknown; readonly geminiKey?: { set(acc: string | null, v: string): void } };
  readonly NoemaCore?: {
    readonly storage: { readonly kv: { set(k: string, v: string): void } };
    readonly errors?: { report(e: unknown, o: Record<string, unknown>): void };
  };
  readonly NoemaThemes?: { tutor(): { readonly n: string }; current(): unknown };
  readonly NoemaArt?: { mascot(theme: unknown): string };
  readonly NoemaI18n?: { readonly locale?: string; err(e: unknown): string; readonly fmt?: { list(items: readonly string[]): string } };
}

export type LangData = LegacyLangData & { readonly sentenceById: Readonly<Record<string, LegacySentence | undefined>> };

const RTL = /^(ar|he|fa|ur|yi|ps|sd|ug|dv)$/;
export const NO_SPACE = /^[.,!?;:،؟。，！？、)」]/;
/* runs of Hebrew, Arabic or Chinese script inside a text of the explanation language (engine/lang/45_grammar.js wordsIn) */
const HE = '\u0590-\u05FF\uFB1D-\uFB4F',
  AR = '\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF',
  ZH = '\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF';
const RUNS = new RegExp(`([${HE}]+(?:[\\s${HE}]*[${HE}])?|[${AR}]+(?:[\\s${AR}]*[${AR}])?|[${ZH}]+)`, 'g');
const IS_HE = new RegExp(`[${HE}]`),
  IS_AR = new RegExp(`[${AR}]`);

export type PolyText = ReturnType<typeof polyText>;

/** The shared helpers of this group over the runtime of a page. */
export function polyText(base: LegacyLangRuntime, win: Window) {
  const rt = base as PolyRuntime;
  const W = win as Window & WinAi;
  const course = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const learner = (): LegacyLearner => {
    if (!rt.UI.L) throw new Error('no course is open');
    return rt.UI.L;
  };
  const known = (c: string): Known => rt.N.known(course(), learner(), c) as unknown as Known;
  const X = (c: string): LangData => rt.LX(c) as LangData;
  const dirOf = (c: string): 'ltr' | 'rtl' =>
    course().lang[c] ? (rt.LX(c).language['dir'] === 'rtl' ? 'rtl' : 'ltr') : RTL.test(c) ? 'rtl' : 'ltr';
  const flag = (c: string): string => rt.info(c).flag;
  const lemma = (c: string, lex: string): string => rt.LX(c).lex[lex]?.lemma ?? lex;
  const spaced = (c: string): boolean => rt.LX(c).language['tokenJoin'] !== 'none';
  const err = (e: unknown): string => (W.NoemaI18n ? W.NoemaI18n.err(e) : e instanceof Error ? e.message : String(e));
  const report = (e: unknown, where: string): void => {
    W.NoemaCore?.errors?.report(e, { where, severity: 'warning' });
  };
  const chatLang = (): string => (rt.UI.prefs['chatLang'] as string | undefined) || course().explainLang;
  const aiReady = (): boolean => !!pageLessonAi(win)?.provider(rt.UI.acc ?? '');
  const ai = (): LessonAi<LegacyCheck> => {
    const a = pageLessonAi<LegacyCheck>(win);
    if (!a) throw new Error('this build has no NoemaCore.languages.claude');
    return a;
  };
  const saveKey = (v: string): void => {
    if (W.Noema?.geminiKey) W.Noema.geminiKey.set(rt.UI.acc, v);
    else W.NoemaCore?.storage.kv.set('noema-device:geminiKey:' + (rt.UI.acc ?? ''), v);
  };

  /** A bank sentence, word by word (engine/lang/00_base.js sentenceView). */
  const sentence = (c: string, s: LegacySentence | undefined, unknown: readonly string[] = []): Sentence => {
    const XL = X(c),
      un = new Set(unknown),
      roman = rt.wantRoman(c),
      out: SentTok[] = [];
    const toks = s?.tokens ?? [{ t: s?.text ?? '' }];
    let i = 0;
    for (const k of toks) {
      const space = i++ > 0 && spaced(c) && !NO_SPACE.test(k.t);
      const l =
        k.l ??
        (k.parts ?? [])
          .map(p => p.l)
          .filter((x): x is string => !!x && !!XL.lex[x])
          .slice(-1)[0];
      if (k.p || !l || !XL.lex[l]) {
        const r = !k.p && roman && /\p{M}/u.test(k.t) ? rt.N.romanize(c, rt.N.nfc(k.t)) : null;
        out.push({ text: k.t, kind: 'plain', space, ...(r ? { reading: r } : {}) });
        continue;
      }
      const isNew = un.has(l),
        r = roman ? rt.romanTok(c, k.t, l) : null;
      out.push({
        text: rt.shownMarks(c, k.t, XL.lex[l]),
        kind: 'word',
        lex: l,
        fresh: isNew,
        title: (isNew ? '🆕 ' : '') + rt.gloss(c, l),
        space,
        ...(r ? { reading: r } : {}),
      });
    }
    return { lang: c, dir: dirOf(c), tokens: out, checked: false, ...(s?.text ? { say: s.text } : {}) };
  };

  /** A text checked against the form index (85_prod.js checkedText): course words link, the others are marked. */
  const checked = (c: string, r: LegacyCheck): Sentence => {
    const out: SentTok[] = [];
    let wi = 0,
      prev = '';
    for (const k of r.tokens) {
      const space = out.length > 0 && spaced(c) && !NO_SPACE.test(k.t) && !/^[(«„“]$/.test(prev);
      prev = k.t;
      if (k.p) {
        out.push({ text: k.t, kind: 'plain', space });
        continue;
      }
      const w = r.words[wi++];
      if (!w?.inCourse) {
        out.push({ text: k.t, kind: 'notin', space, title: rt.LT('lang.prod.notInCourseTitle') });
        continue;
      }
      out.push({
        text: k.t,
        kind: 'word',
        space,
        fresh: !w.known,
        title: (w.known ? '' : '🆕 ') + (w.l ? rt.gloss(c, w.l) : ''),
        ...(w.l ? { lex: w.l } : {}),
      });
    }
    return { lang: c, dir: dirOf(c), tokens: out, checked: true };
  };
  /** The words of an AI text not learned yet (noted for the list at the end of a run) and the words not in the course. */
  const note = (c: string, r: Pick<LegacyCheck, 'unlearned' | 'unknown'>): WordsNote => {
    rt.noteNew(c, r.unlearned);
    return {
      unlearned: r.unlearned.map(l => ({ lex: l, lemma: lemma(c, l), gloss: rt.gloss(c, l) })),
      unknown: rt.uniq(r.unknown),
    };
  };
  /** A text of the explanation language with its runs of a course script (45_grammar.js wordsIn). */
  const mixed = (_c: string, text: unknown): Mixed => {
    const s = typeof text === 'string' ? text : typeof text === 'number' ? String(text) : '',
      out: (string | { code: string; text: string; course: boolean })[] = [];
    let last = 0;
    for (const m of s.matchAll(RUNS)) {
      const run = m[0],
        at = m.index;
      if (at > last) out.push(s.slice(last, at));
      const code = IS_HE.test(run) ? 'he' : IS_AR.test(run) ? 'ar' : 'zh';
      out.push({ code, text: run, course: !!course().lang[code] });
      last = at + run.length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };
  /** “A and B” (English as the course always wrote it: “A and B and C”), a conjunction list in the UI locale otherwise. */
  const land = (items: readonly string[]): string =>
    W.NoemaI18n?.fmt && W.NoemaI18n.locale !== 'en' ? W.NoemaI18n.fmt.list(items) : items.join(' and '); // i18n-ignore (English as before)

  return {
    rt,
    W,
    course,
    learner,
    known,
    X,
    dirOf,
    flag,
    lemma,
    spaced,
    err,
    report,
    chatLang,
    aiReady,
    ai,
    saveKey,
    sentence,
    checked,
    note,
    mixed,
    land,
  };
}
