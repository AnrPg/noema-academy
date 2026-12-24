/**
 * The polyglot layer and production (src/ports/lang-screens/polyprod.ts) over the older course runtime: the ⇄ compare lane,
 * the polyglot drills, the ✍️ writing and 📖 reading lanes and the 🎓 language tutor, moved here from engine/lang/80_poly.js
 * and 85_prod.js as they were (the rules stay in langcore, N). The AI calls go through the learner's own key on this device
 * (window.NoemaLLM, engine/llm.js); every text it writes is tokenized and checked against the course's form index.
 */
import type { CourseLang, RailModel } from '../../ports/lang-screens/course.ts';
import type {
  AiReadText,
  BridgeWord,
  CmpFn,
  CmpFrame,
  CmpLane,
  CmpStrip,
  ConceptBridges,
  LangChip,
  Mixed,
  PolyDrill,
  PolyItem,
  PolyProdPort,
  ProdRunModel,
  ReadLane,
  ReadText,
  Sentence,
  SentTok,
  TutorCtx,
  TutorModel,
  TutorMsg,
  WordsNote,
  WriteLane,
} from '../../ports/lang-screens/polyprod.ts';
import type { LangCore, LegacyCourse, LegacyLangData, LegacyLangRuntime, LegacyLearner } from './runtime.ts';

/** A bank sentence (langcore's shape). */
export interface LegacySentence {
  readonly id: string;
  readonly text: string;
  readonly gloss: string;
  readonly req: readonly string[];
  readonly functions?: readonly string[];
  readonly tokens?: readonly {
    readonly t: string;
    readonly p?: boolean;
    readonly l?: string;
    readonly parts?: readonly { readonly l?: string }[];
  }[];
}
/** A bridge between two words (N.bridges). */
export interface LegacyBridge {
  readonly kind: string;
  readonly a: { readonly lang: string; readonly lex: string };
  readonly b: { readonly lang: string; readonly lex: string };
  readonly other: { readonly lang: string; readonly lex: string };
  readonly via: readonly string[];
}
/** A text checked against the form index (N.checkText). */
export interface LegacyCheck {
  readonly tokens: readonly { readonly t: string; readonly p?: boolean }[];
  readonly words: readonly ({ readonly inCourse: boolean; readonly known: boolean; readonly l?: string } | undefined)[];
  readonly unlearned: readonly string[];
  readonly unknown: readonly string[];
}
interface Known {
  readonly R: ReadonlySet<string>;
  readonly state: Readonly<Record<string, string>>;
}
interface CompareFn {
  readonly title: string;
  readonly langs: readonly string[];
  readonly rows: readonly { readonly lang: string; readonly status: string; readonly first: string }[];
  readonly features: readonly {
    readonly title: string;
    readonly values: Readonly<Record<string, { readonly value?: string; readonly title: string; readonly from?: string } | undefined>>;
  }[];
  readonly seeAlso: readonly { readonly from: string; readonly lang: string; readonly fn: string; readonly note: string }[];
}
interface ParallelGroup {
  readonly frame: string;
  readonly gloss: string;
  readonly by: Readonly<Record<string, readonly { readonly id: string }[] | undefined>>;
}
interface AiTask {
  readonly system: string;
  readonly prompt: string;
  readonly schema: unknown;
  readonly name: string;
  readonly validate?: unknown;
}
interface Llm {
  pick(acc: string | null): unknown;
  json(o: Record<string, unknown>): Promise<{ readonly data: Record<string, unknown>; readonly provider?: string }>;
}
interface Convos {
  newId(): string;
  put(acc: string | null, rec: Record<string, unknown>): Promise<unknown>;
}

type Opts = Record<string, unknown>;
/* What this group reads of the runtime besides the shared names (runtime.ts), typed here and not by augmenting the shared
   interfaces: the other groups' fakes of the runtime stay as they are. */
export interface PolyCore extends LangCore {
  readonly POLY_TYPES: readonly string[];
  readonly SUPPORTED_NATIVES: readonly string[];
  parallelGroups(C: LegacyCourse): readonly ParallelGroup[];
  bridges(C: LegacyCourse): { readonly list: readonly LegacyBridge[] };
  bridgesOf(C: LegacyCourse, code: string, lex: string): readonly LegacyBridge[];
  compareFn(C: LegacyCourse, fid: string, langs: readonly string[]): CompareFn;
  selectSentences(C: LegacyCourse, code: string, o: Opts): readonly LegacySentence[];
  polyItems(C: LegacyCourse, L: LegacyLearner, type: string, o: Opts): readonly PolyItem[];
  practiceFunction(C: LegacyCourse, L: LegacyLearner, code: string, fn: string, right: number, n: number, day: number): void;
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
  readerTask(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): AiTask;
  tutorTask(C: LegacyCourse, L: LegacyLearner, code: string, ctx: Opts, o: Opts): AiTask;
  romanize(code: string, text: string): string | null;
  nfc(text: string): string;
  translateItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  rewriteItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  composeTask(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): PolyItem | null;
  registerItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  dialogueItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  numberItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  clockItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
  dateItems(C: LegacyCourse, L: LegacyLearner, code: string, o: Opts): readonly PolyItem[];
}
export interface PolyRuntime extends LegacyLangRuntime {
  readonly N: PolyCore;
  readonly metNew: { clear(): void };
  noteNew(code: string, ids: readonly string[] | undefined): void;
  newWordsList(title?: string): Node | null;
  conceptPic(cid: string, cls?: string): Node;
  knowsL(): readonly unknown[];
  nativeL(): { readonly code?: string } | null;
  langName(code: string): string;
  capFirst(s: string): string;
  LLIST(items: readonly string[]): string;
  LNUM(n: number): string;
  uniq<T>(a: readonly T[]): T[];
  courseTitle(): string;
  wantRoman(code: string): boolean;
  romanTok(code: string, text: string, lex: string | null): string | null;
  /** (90_script.js, until its port) */
  shownMarks(code: string, text: string, lex: unknown, force?: string | null): string;
  /** (98_speech.js, until its port) reads the reader's text aloud; the button says ⏹ while it reads */
  readAloud(btn: HTMLElement, code: string): Promise<void>;
  /** (45_grammar.js, until its port) */
  readonly STATUS_LABEL: Readonly<Record<string, string | undefined>>;
  /** (45_grammar.js, until the exercises' port) an exercise item drawn by the older runtime */
  exItem(it: PolyItem, done: (ok: boolean) => void): HTMLElement;
  courseLang(code: string): CourseLang;
  railModel(concept: string | null, current: string, onPick: (code: string) => void): RailModel | null;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const RTL = /^(ar|he|fa|ur|yi|ps|sd|ug|dv)$/;
const NO_SPACE = /^[.,!?;:،؟。，！？、)」]/;
const BRIDGE_SIGN: Readonly<Record<string, string>> = { cognate: '🌉', loan: '🔁', falseFriend: '⚠️' };
const VIA = ['root', 'etymology', 'source', 'pitfall'];
const POLY_SIGN: Readonly<Record<string, string>> = {
  which_language: '🔤',
  cognate_bridge: '🌉',
  parallel_translate: '🔀',
  parallel_align: '🧷',
  compare_rule: '⚖️',
};
const STATUS_MARK: Readonly<Record<string, string>> = { realized: '✓', periphrastic: '≈', absent: '—' };
const TUTOR_INTENTS = ['explain', 'compare', 'quiz', 'chat'];
const INTENT_SIGN: Readonly<Record<string, string>> = { explain: '📘', compare: '⇄', quiz: '❓', chat: '💬' };
/* runs of Hebrew, Arabic or Chinese script inside a text of the explanation language (engine/lang/45_grammar.js wordsIn) */
const HE = '\u0590-\u05FF\uFB1D-\uFB4F',
  AR = '\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF',
  ZH = '\u3400-\u9FFF\uF900-\uFAFF\u3000-\u303F\uFF00-\uFFEF';
const RUNS = new RegExp(`([${HE}]+(?:[\\s${HE}]*[${HE}])?|[${AR}]+(?:[\\s${AR}]*[${AR}])?|[${ZH}]+)`, 'g');

/** Writing sets (✍️): their id, sign and how to make their items. */
interface WriteSet {
  readonly id: string;
  readonly icon: string;
  make(C: LegacyCourse, L: LegacyLearner, c: string, k: Known): readonly PolyItem[];
}

interface WinAi {
  readonly NoemaLLM?: Llm;
  readonly NoemaConvos?: Convos;
  readonly Noema?: { readonly idb?: unknown; readonly geminiKey?: { set(acc: string | null, v: string): void } };
  readonly NoemaCore?: {
    readonly storage: { readonly kv: { set(k: string, v: string): void } };
    readonly errors?: { report(e: unknown, o: Record<string, unknown>): void };
  };
  readonly NoemaThemes?: { tutor(): { readonly n: string }; current(): unknown };
  readonly NoemaArt?: { mascot(theme: unknown): string };
  readonly NoemaI18n?: { readonly locale?: string; err(e: unknown): string };
}

interface Shell {
  menuButton(items: readonly { label: string; icon: string; run(): void }[], o: { cls: string; label: string; content: Node }): HTMLElement;
}

interface TutorState {
  open: boolean;
  ctx: Required<Pick<TutorCtx, 'intent'>> & { lang: string; fn: string | null; node: string | null };
  busy: boolean;
}

export function legacyPolyProd(base: LegacyLangRuntime, win: Window): PolyProdPort {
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
  const X = (c: string): LegacyLangData & { readonly sentenceById: Readonly<Record<string, LegacySentence | undefined>> } =>
    rt.LX(c) as LegacyLangData & { readonly sentenceById: Readonly<Record<string, LegacySentence | undefined>> };
  const dirOf = (c: string): 'ltr' | 'rtl' =>
    course().lang[c] ? (rt.LX(c).language['dir'] === 'rtl' ? 'rtl' : 'ltr') : RTL.test(c) ? 'rtl' : 'ltr';
  const flag = (c: string): string => rt.info(c).flag;
  const lemma = (c: string, lex: string): string => rt.LX(c).lex[lex]?.lemma ?? lex;
  const word = (c: string, lex: string): BridgeWord => ({ code: c, flag: flag(c), lex, lemma: lemma(c, lex), gloss: rt.gloss(c, lex) });
  const bridgeLabel = (k: string): string => (BRIDGE_SIGN[k] ? BRIDGE_SIGN[k] + ' ' + rt.LT('lang.poly.bridge.' + k) : k);
  const viaLabel = (v: string): string => (VIA.includes(v) ? rt.LT('lang.poly.via.' + v) : v);
  const spaced = (c: string): boolean => rt.LX(c).language['tokenJoin'] !== 'none';
  const err = (e: unknown): string => (W.NoemaI18n ? W.NoemaI18n.err(e) : e instanceof Error ? e.message : String(e));
  const report = (e: unknown, where: string): void => {
    W.NoemaCore?.errors?.report(e, { where, severity: 'warning' });
  };
  const chatLang = (): string => (rt.UI.prefs['chatLang'] as string | undefined) || course().explainLang;
  const aiReady = (): boolean => {
    try {
      return !!W.NoemaLLM?.pick(rt.UI.acc);
    } catch (e) {
      report(e, 'lang.ai.pick');
      return false;
    }
  };
  const llm = (): Llm => {
    if (!W.NoemaLLM) throw new Error('no AI on this page (engine/llm.js)');
    return W.NoemaLLM;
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
  const note = (c: string, r: Pick<LegacyCheck, 'unlearned' | 'unknown'>): WordsNote => {
    rt.noteNew(c, r.unlearned);
    return {
      unlearned: r.unlearned.map(l => ({ lex: l, lemma: lemma(c, l), gloss: rt.gloss(c, l) })),
      unknown: rt.uniq(r.unknown),
    };
  };

  const chips = (cur: readonly string[]): LangChip[] =>
    rt.activeLangs().map(c => ({ code: c, flag: flag(c), label: rt.info(c).label, on: cur.includes(c) }));
  const cmpLangs = (): string[] => {
    const act = rt.activeLangs(),
      p = ((rt.UI.prefs['cmpLangs'] as string[] | undefined) ?? []).filter(c => act.includes(c));
    return p.length >= 2 ? p : [...act];
  };
  const drills = () =>
    Object.keys(POLY_SIGN).map(t => ({
      type: t,
      label: rt.LT('lang.poly.drill.' + t),
      icon: t === 'parallel_translate' ? 'edit' : 'globe',
    }));
  const fnOrder = (): string[] => {
    const C = course(),
      at: Record<string, number> = {};
    C.order.forEach((nid, i) => {
      const f = C.nodes[nid]?.['functions'] as readonly string[] | Readonly<Record<string, readonly string[]>> | undefined;
      const list: readonly string[] = Array.isArray(f) ? (f as readonly string[]) : Object.values(f ?? {}).flat();
      for (const x of list) if (!(x in at)) at[x] = i;
    });
    return Object.keys(C.functions)
      .filter(f => f !== 'fn.overview')
      .sort((a, b) => (at[a] ?? 1e9) - (at[b] ?? 1e9));
  };
  const strip = (cf: CompareFn): CmpStrip => ({
    langs: cf.langs.map(c => ({ code: c, flag: flag(c), label: rt.info(c).label })),
    status: cf.rows.map(r => (r.status === 'realized' ? '✓ ' + rt.LT('lang.poly.ownForm') : (rt.STATUS_LABEL[r.status] ?? r.status))),
    features: cf.features.map(f => {
      const vals = cf.langs.map(c => f.values[c]?.value ?? null);
      return {
        title: f.title,
        differ: new Set(vals.filter(Boolean)).size > 1,
        cells: cf.langs.map(c => ({ text: f.values[c]?.title ?? null, fromProfile: f.values[c]?.from === 'profile' })),
      };
    }),
  });
  const mixed = (_c: string, text: string): Mixed => {
    const s = text,
      out: (string | { code: string; text: string; course: boolean })[] = [];
    let last = 0;
    for (const m of s.matchAll(RUNS)) {
      const run = m[0],
        at = m.index;
      if (at > last) out.push(s.slice(last, at));
      const code = new RegExp(`[${HE}]`).test(run) ? 'he' : new RegExp(`[${AR}]`).test(run) ? 'ar' : 'zh';
      out.push({ code, text: run, course: !!course().lang[code] });
      last = at + run.length;
    }
    if (last < s.length) out.push(s.slice(last));
    return out;
  };

  const writeSets: readonly WriteSet[] = [
    { id: 'translate', icon: '🔤', make: (C, L, c, k) => rt.N.translateItems(C, L, c, { k, max: 8 }) },
    { id: 'rewrite', icon: '🔁', make: (C, L, c, k) => rt.N.rewriteItems(C, L, c, { k, max: 6 }) },
    {
      id: 'compose',
      icon: '📝',
      make: (C, L, c, k) => {
        const t = rt.N.composeTask(C, L, c, { k });
        return t ? [t] : [];
      },
    },
    {
      id: 'register',
      icon: '🎭',
      make: (C, L, c, k) => rt.shuffle([...rt.N.registerItems(C, L, c, { k, max: 4 }), ...rt.N.dialogueItems(C, L, c, { k, max: 4 })]),
    },
    { id: 'numbers', icon: '🔢', make: (C, L, c, k) => rt.N.numberItems(C, L, c, { k, max: 10 }) },
    { id: 'clock', icon: '🕒', make: (C, L, c, k) => rt.N.clockItems(C, L, c, { k, max: 6 }) },
    { id: 'date', icon: '📅', make: (C, L, c, k) => rt.N.dateItems(C, L, c, { k, max: 8 }) },
  ];
  const laneLang = (code: string | null): string => (code && course().lang[code] ? code : (rt.UI.lang ?? rt.activeLangs()[0] ?? ''));
  const pickLang = (x: string, then: string): void => {
    rt.UI.lang = x;
    rt.UI.prefs['lang'] = x;
    rt.save();
    rt.go(then + x);
  };

  /* ---------- 🎓 the tutor ---------- */
  const TT: TutorState & { hist: Record<string, TutorMsg[]>; ids: Record<string, string>; times: Record<string, number[]> } = {
    open: false,
    ctx: { lang: '', fn: null, node: null, intent: 'chat' },
    busy: false,
    hist: {},
    ids: {},
    times: {},
  };
  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const fn of listeners) fn();
  };
  const tutorKey = (x: TutorState['ctx']): string => [x.lang, x.fn ?? x.node ?? 'course', x.intent].join('|');
  const intentMsg = (x: string): string => rt.LT('lang.tutor.msg.' + x);
  const tutorName = (): string => {
    try {
      return W.NoemaThemes ? W.NoemaThemes.tutor().n : '';
    } catch (e) {
      report(e, 'lang.tutor.name');
      return '';
    }
  };
  const ctxLabel = (x: TutorState['ctx']): string => {
    const C = course(),
      fn = x.fn ? C.functions[x.fn] : undefined,
      n = x.node ? C.nodes[x.node] : undefined;
    return `${flag(x.lang)} ${rt.info(x.lang).label}` + (fn ? ' · ' + fn.title : n ? ' · ' + n.title : '');
  };
  const persist = (key: string, x: TutorState['ctx'], hist: readonly TutorMsg[], provider: string | undefined): void => {
    const Cv = W.NoemaConvos;
    if (!Cv || !W.Noema?.idb) return;
    const id = (TT.ids[key] ??= Cv.newId()),
      at = TT.times[key] ?? [];
    Cv.put(rt.UI.acc, {
      id,
      kind: 'tutor',
      mode: 'lang-' + x.intent,
      subject: { id: 'lang:' + (rt.UI.id ?? ''), title: rt.courseTitle() },
      context: {
        type: x.fn ? 'function' : x.node ? 'node' : 'course',
        id: x.fn || x.node ? `${x.lang}:${x.fn ?? x.node ?? ''}` : null,
        label: ctxLabel(x),
      },
      model: { provider: provider === 'claude' ? 'anthropic' : 'google', name: null },
      messages: hist
        .map((m, i) => ({ m, t: at[i] ?? Date.now() }))
        .filter(({ m }) => m.role !== 'error')
        .map(({ m, t }) => ({ role: m.role, content: m.text, t })),
    }).catch((e: unknown) => {
      report(e, 'lang.tutor.keep');
    });
  };
  const sendTutor = async (text: string): Promise<void> => {
    if (TT.busy || !TT.open) return;
    const x = TT.ctx,
      key = tutorKey(x),
      c = x.lang,
      hist = (TT.hist[key] ??= []),
      at = (TT.times[key] ??= []);
    hist.push({ role: 'user', text, target: [], checks: [], note: null });
    at.push(Date.now());
    TT.busy = true;
    tell();
    try {
      const k = known(c),
        task = rt.N.tutorTask(course(), learner(), c, { ...x }, { k, chatLang: chatLang(), tutorName: tutorName(), native: rt.nativeL() });
      /* i18n-ignore-start (the prompt for the AI stays English; the reply language is chatLang, set in langcore.tutorTask) */
      const convo = hist
        .filter(m => m.role !== 'error')
        .map(m => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.text}`)
        .join('\n\n');
      const r = await llm().json({
        acc: rt.UI.acc,
        system: task.system,
        prompt: `The conversation so far:\n\n${convo}\n\nWrite the tutor's next message.`,
        schema: task.schema,
        name: task.name,
        repairs: 1,
        maxTokens: 6000,
      });
      /* i18n-ignore-end */
      const target = ((r.data['target'] as unknown[] | undefined) ?? []).filter((t): t is string => typeof t === 'string' && !!t.trim());
      const checks = target.map(t => rt.N.checkText(course(), c, t, k.R));
      hist.push({
        role: 'assistant',
        text: str(r.data['reply']),
        target,
        checks: checks.map(ch => checked(c, ch)),
        note: target.length
          ? note(c, { unknown: checks.flatMap(ch => ch.unknown), unlearned: rt.uniq(checks.flatMap(ch => ch.unlearned)) })
          : null,
      });
      at.push(Date.now());
      persist(key, x, hist, r.provider);
    } catch (e) {
      hist.push({ role: 'error', text: err(e) || String(e), target: [], checks: [], note: null });
      at.push(Date.now());
    } finally {
      TT.busy = false;
      tell();
    }
  };

  return {
    mixed,
    langLabel: c => `${flag(c)} ${rt.info(c).label}`,
    explainLang: () => course().explainLang,
    aiReady,
    saveKey(v) {
      if (W.Noema?.geminiKey) W.Noema.geminiKey.set(rt.UI.acc, v);
      else W.NoemaCore?.storage.kv.set('noema-device:geminiKey:' + (rt.UI.acc ?? ''), v);
    },
    async aiReadText(c) {
      const C = course(),
        L = learner(),
        k = known(c),
        t = rt.N.readerTask(C, L, c, { k, chatLang: chatLang(), native: rt.nativeL() });
      const res = await llm().json({
        acc: rt.UI.acc,
        system: t.system,
        prompt: t.prompt,
        schema: t.schema,
        name: t.name,
        validate: t.validate,
        repairs: 2,
        maxTokens: 8000,
      });
      const sents = (res.data['sentences'] as { text: string; gloss: string }[] | undefined) ?? [];
      const rows = sents.map(x => ({ x, ch: rt.N.checkText(C, c, x.text, k.R) }));
      const ok = rows.filter(r => !r.ch.unknown.length && r.ch.unlearned.length <= 1);
      rt.metNew.clear();
      for (const r of ok) rt.noteNew(c, r.ch.unlearned);
      const out: AiReadText = {
        title: str(res.data['title']),
        rows: ok.map(r => ({ sentence: checked(c, r.ch), gloss: r.x.gloss })),
        kept: ok.length,
        n: rows.length,
      };
      return out;
    },

    cmpLane() {
      const C = course(),
        langs = cmpLangs(),
        enough = rt.activeLangs().length >= 2;
      const fns = fnOrder().filter(f => langs.filter(c => rt.LX(c).grammar[f]).length >= 2);
      const byFrame: Record<string, number> = {};
      for (const G of rt.N.parallelGroups(C)) if (langs.filter(c => G.by[c]).length >= 2) byFrame[G.frame] = (byFrame[G.frame] ?? 0) + 1;
      const frames = Object.keys(byFrame).sort((a, b) => (byFrame[b] ?? 0) - (byFrame[a] ?? 0));
      const B = rt.N.bridges(C).list.filter(b => langs.includes(b.a.lang) && langs.includes(b.b.lang));
      const lane: CmpLane = {
        enough,
        langs: chips(langs),
        drills: drills(),
        fns: fns.map(f => ({
          id: f,
          title: C.functions[f]?.title ?? f,
          marks: langs.map(c => {
            const g = rt.LX(c).grammar[f],
              st = g?.status ?? '';
            return {
              code: c,
              flag: flag(c),
              mark: g ? (STATUS_MARK[st] ?? '?') : '⏳',
              title: `${rt.info(c).label}: ${
                g
                  ? rt.LT('lang.poly.st.' + (['realized', 'periphrastic', 'absent'].includes(st) ? st : 'other'), { status: st })
                  : rt.LT('lang.state.unprepared')
              }`,
            };
          }),
        })),
        frames: frames.map(f => ({
          id: f,
          meaning: ((C['frames'] as Record<string, { meaning?: string } | undefined>)[f]?.meaning ?? '') || f,
          n: byFrame[f] ?? 0,
        })),
        bridges: ['falseFriend', 'loan', 'cognate']
          .map(kd => {
            const list = B.filter(b => b.kind === kd);
            return {
              kind: kd,
              label: bridgeLabel(kd),
              n: list.length,
              items: list.slice(0, 300).map(b => ({
                words: [word(b.a.lang, b.a.lex), word(b.b.lang, b.b.lex)] as const,
                via: b.via.map(viaLabel),
              })),
            };
          })
          .filter(x => x.n),
      };
      return lane;
    },
    cmpFn(fid) {
      const C = course();
      if (!C.functions[fid]) return null;
      const langs = cmpLangs(),
        cf = rt.N.compareFn(C, fid, langs);
      let best: ParallelGroup | null = null,
        bestN = 0;
      for (const G of rt.N.parallelGroups(C)) {
        const n = cf.langs.filter(c => (G.by[c] ?? []).some(x => (X(c).sentenceById[x.id]?.functions ?? []).includes(fid))).length;
        if (n > bestN) {
          best = G;
          bestN = n;
        }
      }
      const same = best && bestN >= 2 ? best : null;
      const example = (c: string): CmpFn['rows'][number]['example'] => {
        const k = known(c),
          id = same?.by[c]?.[0]?.id;
        const s = id ? X(c).sentenceById[id] : rt.N.selectSentences(C, c, { known: k.R, functions: [fid], maxUnknown: 'auto' })[0];
        if (!s) return null;
        const un = s.req.filter(l => !k.R.has(l));
        rt.noteNew(c, un);
        return { sentence: sentence(c, s, un), gloss: id ? null : s.gloss };
      };
      const out: CmpFn = {
        id: fid,
        title: cf.title,
        langs: chips(langs),
        same: same?.gloss ?? null,
        rows: cf.rows.map(r => ({
          code: r.lang,
          flag: flag(r.lang),
          label: rt.info(r.lang).label,
          status: r.status !== 'realized' ? (rt.STATUS_LABEL[r.status] ?? r.status) : null,
          first: mixed(r.lang, r.first),
          example: example(r.lang),
        })),
        missing: rt.LLIST(langs.filter(c => !cf.langs.includes(c)).map(c => rt.info(c).name)),
        strip: cf.features.length ? strip(cf) : null,
        seeAlso: cf.seeAlso.map(x => ({
          fromFlag: flag(x.from),
          flag: flag(x.lang),
          lang: x.lang,
          fn: x.fn !== fid ? x.fn : null,
          fnTitle: C.functions[x.fn]?.title ?? x.fn,
          note: mixed(x.lang, x.note),
        })),
      };
      return out;
    },
    cmpFrame(fid) {
      const C = course(),
        fr = (C['frames'] as Record<string, { meaning?: string } | undefined>)[fid];
      if (!fr) return null;
      const langs = cmpLangs(),
        kn = Object.fromEntries(langs.map(c => [c, known(c).R]));
      const groups = rt.N.parallelGroups(C).filter(G => G.frame === fid && langs.filter(c => G.by[c]).length >= 2);
      const out: CmpFrame = {
        id: fid,
        meaning: fr.meaning || fid,
        langs: chips(langs),
        n: groups.length,
        groups: groups.slice(0, 40).map(G => ({
          gloss: G.gloss,
          rows: langs.flatMap(c => {
            const s = X(c).sentenceById[G.by[c]?.[0]?.id ?? ''];
            if (!s) return [];
            const un = s.req.filter(l => !kn[c]?.has(l));
            rt.noteNew(c, un);
            return [{ code: c, flag: flag(c), sentence: sentence(c, s, un) }];
          }),
        })),
      };
      return out;
    },
    cmpConcept(cid) {
      const con = course().concepts[cid];
      return con ? { gloss: con.gloss, pic: rt.conceptPic(cid, 'lx-bigemoji') } : null;
    },
    conceptBridges(cid) {
      const C = course(),
        seen = new Set<string>(),
        rows: ConceptBridges['rows'][number][] = [];
      for (const c of C.languages)
        for (const lex of rt.LX(c).byConcept[cid] ?? [])
          for (const b of rt.N.bridgesOf(C, c, lex)) {
            const k = [b.a.lang + b.a.lex, b.b.lang + b.b.lex].sort().join('|');
            if (seen.has(k)) continue;
            seen.add(k);
            const senses = (rt.LX(b.other.lang).lex[b.other.lex]?.['senses'] as readonly string[] | undefined) ?? [];
            rows.push({
              kind: b.kind,
              label: bridgeLabel(b.kind),
              from: word(c, lex),
              to: word(b.other.lang, b.other.lex),
              gloss: senses.includes(cid) ? null : rt.gloss(b.other.lang, b.other.lex),
            });
          }
      return { rows };
    },
    toggleCmpLang(code) {
      const act = rt.activeLangs(),
        s = new Set(cmpLangs());
      if (s.has(code)) s.delete(code);
      else s.add(code);
      if (s.size < 2) return;
      rt.UI.prefs['cmpLangs'] = act.filter(x => s.has(x));
      rt.save();
      rt.render();
    },

    polyTypes: () => rt.N.POLY_TYPES,
    polyDrill(type, arg) {
      const C = course(),
        langs = cmpLangs(),
        label = POLY_SIGN[type] ? POLY_SIGN[type] + ' ' + rt.LT('lang.poly.drill.' + type) : type;
      const frames = C['frames'] as Record<string, { meaning?: string } | undefined>;
      const fn = arg && C.functions[arg] ? arg : null,
        frame = arg && frames[arg] ? arg : null;
      const opts: Opts = {
        langs,
        k: Object.fromEntries(langs.map(c => [c, rt.N.known(C, learner(), c)])),
        knows: rt.knowsL(),
        max: 8,
      };
      if (fn) opts['fn'] = fn;
      if (frame) opts['frame'] = frame;
      const items = langs.length >= 2 || type === 'cognate_bridge' ? rt.N.polyItems(C, learner(), type, opts) : [];
      const out: PolyDrill = {
        type,
        label,
        title: label + (fn ? ' · ' + (C.functions[fn]?.title ?? fn) : frame ? ' · ' + ((frames[frame]?.meaning ?? '') || frame) : ''),
        back: fn ? '#/cmp/fn/' + encodeURIComponent(fn) : frame ? '#/cmp/frame/' + encodeURIComponent(frame) : '#/cmp',
        empty: items.length ? null : langs.length < 2 ? 'lang.poly.needsTwoDrill' : 'lang.poly.nothingYet',
        items,
      };
      return out;
    },
    polyRecord(it, ok) {
      if (it.fn && rt.LX(it.lang).grammar[it.fn]) rt.N.practiceFunction(course(), learner(), it.lang, it.fn, ok ? 1 : 0, 1, rt.today());
      rt.save();
    },
    itemFlags(it) {
      const C = course(),
        list = ((it['langs'] as string[] | undefined) ?? (it['options'] as string[] | undefined) ?? [it['from'] as string, it.lang]).filter(
          (c, j, a) => typeof c === 'string' && !!C.lang[c] && a.indexOf(c) === j,
        );
      return list.map(flag).join(' ');
    },
    exercise: (it, done) => rt.exItem(it, done),
    current(it, wrap) {
      (rt.UI as unknown as { current: unknown }).current = it && wrap ? { kind: 'item', it } : it;
    },
    clearNew() {
      rt.metNew.clear();
    },
    newWords: title => rt.newWordsList(title),
    save(now) {
      rt.save(now);
    },

    writeLane(code) {
      const C = course(),
        L = learner(),
        c = laneLang(code),
        k = known(c);
      return {
        lang: rt.courseLang(c),
        known: k.R.size,
        sets: writeSets.map(s => ({
          id: s.id,
          icon: s.icon,
          title: rt.LT('lang.write.' + s.id),
          what: rt.LT('lang.write.' + s.id + 'What'),
          n: s.make(C, L, c, k).length,
        })),
      } satisfies WriteLane;
    },
    writeSet(code, id) {
      const set = writeSets.find(s => s.id === id);
      if (!set) return null;
      const c = laneLang(code);
      return {
        title: `${set.icon} ${rt.LT('lang.write.' + set.id)} · ${flag(c)} ${rt.info(c).label}`,
        back: '#/write/' + c,
        lang: c,
        items: set.make(course(), learner(), c, known(c)),
      } satisfies ProdRunModel;
    },
    prodRecord(it, ok) {
      const day = rt.today(),
        lex = it['lex'] as readonly string[] | undefined;
      if (it.fn) rt.N.practiceFunction(course(), learner(), it.lang, it.fn, ok ? 1 : 0, 1, day);
      if (lex?.length && lex[0] && rt.LX(it.lang).lex[lex[0]])
        rt.N.review(course(), learner(), it.lang, lex[0], 'r', ok ? 'good' : 'again', day); // the number / month word asked
      rt.save();
    },

    readLane(code) {
      const c = laneLang(code),
        texts = rt.N.readerTexts(course(), learner(), c, { k: known(c) });
      return {
        lang: rt.courseLang(c),
        texts: texts.slice(0, 40).map(t => ({ id: t.id, title: t.title, n: t.sentences.length, unknown: t.unknown.length })),
      } satisfies ReadLane;
    },
    readText(code, id) {
      const c = laneLang(code),
        k = known(c),
        t = rt.N.readerTexts(course(), learner(), c, { k }).find(x => x.id === id);
      if (!t) return null;
      rt.metNew.clear();
      return {
        id: t.id,
        title: t.title,
        rows: t.sentences.flatMap(sid => {
          const s = X(c).sentenceById[sid];
          if (!s) return [];
          const un = s.req.filter(l => !k.R.has(l));
          rt.noteNew(c, un);
          return [{ sentence: sentence(c, s, un), gloss: s.gloss }];
        }),
      } satisfies ReadText;
    },
    readQuestions(code, id) {
      const c = laneLang(code),
        k = known(c),
        t = rt.N.readerTexts(course(), learner(), c, { k }).find(x => x.id === id);
      if (!t) return null;
      return {
        title: '📖 ' + rt.LT('lang.read.questionsTitle', { title: t.title }),
        back: `#/read/${c}/${encodeURIComponent(t.id)}`,
        lang: c,
        items: rt.N.readerQuestions(course(), learner(), c, t, { n: 3 }).map((q): PolyItem => ({
          ...q,
          type: 'readq',
          lang: c,
          text: t.sentences,
        })),
      } satisfies ProdRunModel;
    },
    readAloud(code, btn) {
      rt.readAloud(btn, code).catch((e: unknown) => {
        report(e, 'lang.read.aloud');
      });
    },
    pickLang,
    laneRail: (code, then) =>
      rt.railModel(null, code, x => {
        pickLang(x, then);
      }),
    laneLang,
    dropdown(items, label) {
      const S = (win as Window & { NoemaShell?: Shell }).NoemaShell;
      const content = win.document.createElement('span');
      content.textContent = label + ' ▾';
      if (!S) throw new Error('no frame on this page (NoemaShell)');
      return S.menuButton(
        items.map(a => ({
          label: a.label,
          icon: a.icon ?? 'globe',
          run: () => {
            a.run();
          },
        })),
        { cls: 'btn ns-dropbtn', label, content },
      );
    },

    openTutor(x) {
      const lang = x.lang || rt.UI.lang || rt.activeLangs()[0] || '';
      TT.ctx = { lang, fn: x.fn ?? null, node: x.node ?? null, intent: x.intent ?? 'chat' };
      TT.open = true;
      tell();
      if (x.auto !== false && !(TT.hist[tutorKey(TT.ctx)] ?? []).length && aiReady()) void sendTutor(intentMsg(TT.ctx.intent));
    },
    closeTutor() {
      TT.open = false;
      tell();
    },
    tutor() {
      if (!TT.open) return null;
      const C = course(),
        x = TT.ctx,
        c = x.lang;
      const intents = TUTOR_INTENTS.filter(i =>
        i === 'chat' ? true : i === 'quiz' ? !!(x.node ?? x.fn) : i === 'compare' ? !!x.fn && C.languages.length > 1 : !!x.fn,
      ); // D21: comparing needs two languages studied
      const codes = rt.uniq(
        [
          C.explainLang,
          C['masterLang'] as string | undefined,
          rt.nativeL()?.code,
          (W.NoemaI18n?.locale ?? '').split('-')[0],
          ...rt.N.SUPPORTED_NATIVES,
        ].filter((v): v is string => !!v),
      );
      const m: TutorModel = {
        lang: c,
        intent: x.intent,
        label: ctxLabel(x),
        intents,
        known: known(c).R.size,
        langName: rt.info(c).name,
        chatLangs: codes.map(v => ({ code: v, label: '🗣 ' + rt.capFirst(rt.langName(v)) })),
        chatLang: chatLang(),
        msgs: TT.hist[tutorKey(x)] ?? [],
        busy: TT.busy,
      };
      return m;
    },
    tutorIntent(intent) {
      TT.ctx = { ...TT.ctx, intent };
      tell();
      if (!(TT.hist[tutorKey(TT.ctx)] ?? []).length) void sendTutor(intentMsg(intent));
    },
    setChatLang(code) {
      rt.UI.prefs['chatLang'] = code;
      rt.save();
    },
    sendTutor,
    tutorName,
    tutorFace() {
      try {
        if (!W.NoemaArt || !W.NoemaThemes) return null;
        const s = win.document.createElement('span');
        s.className = 'lx-tface';
        s.setAttribute('aria-hidden', 'true');
        s.innerHTML = W.NoemaArt.mascot(W.NoemaThemes.current());
        return s;
      } catch (e) {
        report(e, 'lang.tutor.face');
        return null;
      }
    },
    onTutor(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** The labels of the tutor's intents (with their sign). */
export const intentSign = (x: string): string => INTENT_SIGN[x] ?? '';
