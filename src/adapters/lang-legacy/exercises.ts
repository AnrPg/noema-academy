/**
 * The exercises of the course (src/ports/lang-screens/exercises.ts) over the older course runtime: the models of the four
 * exercises of a word (intro, recognise, the picture, produce — formerly engine/lang/40_ex.js) and of the items langcore
 * makes (choose, build — formerly 45_grammar.js — and the grammar widgets slots, table, proofread, contrast, morph, combine
 * — formerly 70_grammar2.js), their checks, and the widgets of the item types other groups draw (ExLegacy, ExerciseParts.widgets).
 */
import type {
  ExAnswer,
  ExChoice,
  ExFollow,
  ExIntro,
  ExLine,
  ExModel,
  ExOption,
  ExPiece,
  ExProofread,
  ExSelect,
  ExSlots,
  ExSlotUnit,
  ExSpec,
  ExTable,
  ExText,
  ExTiles,
  ExVerdict,
  ExercisePort,
  ExWord,
} from '../../ports/lang-screens/exercises.ts';
import type { WordPort } from '../../ports/lang-screens/course.ts';
import type { ItemWidgets } from './parts.ts';
import type { LegacyCourse, LegacyLangRuntime, LegacyLexeme } from './runtime.ts';

/** An item langcore made (langcore.exercises): the members the widgets read. */
export interface LegacyItem {
  readonly type?: string;
  readonly kind: string;
  readonly lang: string;
  readonly fn?: string;
  readonly lex?: string;
  readonly sentence?: string;
  readonly sentences?: readonly string[];
  readonly prompt?: string;
  readonly options?: readonly string[];
  readonly answer?: string;
  readonly answers?: readonly string[];
  readonly why?: string;
  readonly ask?: string;
  readonly unknown?: readonly string[];
  readonly tiles?: readonly string[];
  readonly size?: number;
  readonly punct?: string;
  readonly join?: string;
  readonly gloss?: string;
  readonly change?: string;
  readonly source?: string;
  readonly sourceGloss?: string;
  readonly sources?: readonly string[];
  readonly sourceGlosses?: readonly string[];
  readonly connector?: string;
  readonly connectorGloss?: string;
  readonly layout?: string;
  readonly reverse?: boolean;
  readonly fixed?: string;
  readonly combos?: readonly (readonly string[])[];
  readonly units?: readonly LegacyUnit[];
  readonly rows?: readonly {
    readonly label: string;
    readonly form: string;
    readonly hidden?: boolean;
    readonly options?: readonly string[];
  }[];
  readonly wrongAt?: number;
  readonly fix?: { readonly options: readonly string[]; readonly accept: readonly string[] };
  /** a depth item over several words: each word right or wrong (langcore deepRecord) */
  readonly perLex?: Readonly<Record<string, boolean>>;
  readonly [key: string]: unknown;
}
export interface LegacyUnit {
  readonly t: string;
  readonly l?: string;
  readonly p?: boolean;
  readonly label?: string;
  readonly trigger?: boolean;
  readonly from?: string;
  readonly pre?: boolean;
  readonly gloss?: string;
  readonly slot?: { readonly options: readonly string[]; readonly answer: readonly string[]; readonly value?: string | null };
}
interface LegacySentence {
  readonly id: string;
  readonly text: string;
  readonly [key: string]: unknown;
}

declare module './runtime.ts' {
  interface LangCore {
    joinTokens(tokens: readonly { readonly t: string }[], how: unknown): string;
    checkBuilt(C: LegacyCourse, code: string, it: object, built: readonly string[]): boolean;
    checkSlots(it: object, values: readonly string[]): { readonly ok: boolean; readonly wrong: readonly number[] };
    checkTable(it: object, values: readonly string[]): { readonly ok: boolean; readonly wrong: readonly number[] };
    checkProofread(it: object, at: number, fix: string): { readonly ok: boolean };
    readonly TAG_LABEL?: Readonly<Record<string, string>>;
  }
}

/** What typing in the production exercise asks of langcore (script.ts ScriptCore declares the same, more fully). */
interface TypingCore {
  scriptModule(C: LegacyCourse, code: string): { readonly kind?: string } | null;
  checkTyped(C: LegacyCourse, code: string, lex: string, typed: string): { readonly ok: boolean };
}

/** The pieces of the page the exercises put in their models (made by parts.ts with the ports of the open course). */
export interface ExerciseParts {
  /** a word's parameters as its card shows them (noema-lang-params) */
  params(code: string, params: readonly unknown[], o: { compact: boolean; max: number }): Node;
  /** an answer field in the script of a language, with its keyboard (noema-lang-typein) */
  typeIn(code: string, o: { placeholder: string; cls: string; onEnter: (v: string) => void }): Node;
  /** the widgets of the item types other groups draw (the script and speech exercises, the depth items) */
  readonly widgets: Readonly<ItemWidgets>;
}

/** The item types drawn here (the rest: their own widget, or choose). */
const OWN = new Set(['choose', 'build', 'slots', 'table', 'proofread', 'contrast', 'morph', 'combine']);
const HEBR = /[\u0590-\u05ff\ufb1d-\ufb4f]/,
  ARAB = /[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/;
const RUNS =
  /([\u0590-\u05ff\ufb1d-\ufb4f]+(?:[\s\u0590-\u05ff\ufb1d-\ufb4f]*[\u0590-\u05ff\ufb1d-\ufb4f])?|[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]+(?:[\s\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]*[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff])?|[\u3400-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]+)/g;

/** Grapheme clusters (a letter with its marks is one tile). */
export const clusters = (s: string): string[] => {
  return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map(x => x.segment);
};

/** Mixed text: the runs of Arabic, Hebrew or Chinese script as words of their language, the rest as it is (wordsIn). */
export function richIn(has: (code: string) => boolean, s: unknown): ExPiece[] {
  const text = typeof s === 'string' ? s : typeof s === 'number' ? String(s) : '';
  const out: ExPiece[] = [];
  let last = 0;
  for (const m of text.matchAll(RUNS)) {
    const run = m[0],
      at = m.index;
    if (at > last) out.push(text.slice(last, at));
    const code = HEBR.test(run) ? 'he' : ARAB.test(run) ? 'ar' : 'zh';
    out.push(has(code) ? { w: run, lang: code } : { span: run, lang: code, dir: code === 'zh' ? 'ltr' : 'rtl' });
    last = at + run.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export interface ExercisesOf {
  readonly port: Omit<ExercisePort, keyof WordPort>;
  /** the item a model was made from (the runs record by it) */
  itemOf(m: ExModel): LegacyItem | null;
}

/** A new word was introduced on screen (`box`): the speech port says it when the learner asked for it (⚙️ auto-play). */
export type Introduced = (code: string, lex: string, box: HTMLElement) => void;

export function legacyExercises(rt: LegacyLangRuntime, parts: ExerciseParts, introduced: Introduced = () => undefined): ExercisesOf {
  const C = (): LegacyCourse => {
    if (!rt.UI.C) throw new Error('no course is open');
    return rt.UI.C;
  };
  const lexOf = (c: string, id: string): LegacyLexeme & { senses?: readonly string[]; pos?: string; id?: string } => {
    const x = rt.LX(c).lex[id];
    if (!x) throw new Error(`no word ${id} in ${c}`);
    return x;
  };
  const dirOf = (c: string): 'ltr' | 'rtl' => (rt.LX(c).language['dir'] === 'rtl' ? 'rtl' : 'ltr');
  const has = (code: string): boolean => !!C().lang[code];
  const rich = (_c: string, s: unknown): ExPiece[] => richIn(has, s);
  const w = (lang: string, text: string, o: { lex?: string; sub?: boolean } = {}): ExWord => ({
    w: text,
    lang,
    ...(o.lex ? { lex: o.lex } : {}),
    sub: o.sub ?? false,
  });
  const marksOff = (c: string): boolean => !!rt.LX(c).language['vowelMarks'] && rt.UI.prefs['marks'] === false;
  const shownT = (c: string, t: string): string => (marksOff(c) ? rt.N.stripMarks(c, t) : t);
  const items = new WeakMap<ExModel, LegacyItem>();
  const keep = <M extends ExModel>(m: M, it: LegacyItem | null): M => {
    if (it) items.set(m, it);
    return m;
  };
  const q = (text: ExText): ExLine => ({ cls: 'lx-q', text });
  const choice = (opts: { label: ExText; ok?: boolean; value?: string }[]): ExOption[] =>
    opts.map((o, i) => ({ label: o.label, ok: !!o.ok, value: o.value ?? String(i) }));

  /** Other words of the same language to compare with: same subgroup first, then the same field, then anything. */
  const neighbours = (c: string, lid: string, n: number): (LegacyLexeme & { id: string })[] => {
    const X = rt.LX(c),
      me = lexOf(c, lid),
      mine = me.senses ?? [],
      con = (C().concepts[mine[0] ?? ''] ?? {}) as { subgroup?: string; field?: string };
    const pool = Object.values(X.lex).filter(
      x => x['id'] !== lid && !((x['senses'] as string[] | undefined) ?? []).some(s => mine.includes(s)),
    ) as (LegacyLexeme & { id: string })[];
    const score = (x: LegacyLexeme): number => {
      const k = (C().concepts[((x['senses'] as string[] | undefined) ?? [])[0] ?? ''] ?? {}) as { subgroup?: string; field?: string };
      return (
        (k.subgroup && k.subgroup === con.subgroup ? 0 : k.field && k.field === con.field ? 1 : 2) +
        (x['pos'] === me.pos ? 0 : 3) +
        Math.random()
      );
    };
    return pool
      .map(x => ({ x, s: score(x) }))
      .sort((a, b) => a.s - b.s)
      .slice(0, n)
      .map(p => p.x);
  };
  const wordFb = (c: string, lid: string): ExText => [w(c, lexOf(c, lid).lemma, { lex: lid, sub: true }), ' — ', rt.gloss(c, lid)];

  /** After the word itself: what must be learned with it — the German article, the Chinese measure word. */
  const follow = (c: string, lid: string): ExFollow | null => {
    const me = lexOf(c, lid) as LegacyLexeme & { pos?: string; gender?: string; class?: string; measure?: readonly string[] };
    if (c === 'de' && me.pos === 'NOUN' && me.gender && me.class !== 'plt') {
      const right = ({ MASC: 'der', FEM: 'die', NEUT: 'das' } as Record<string, string>)[me.gender];
      return {
        ask: rt.LT('lang.ex.andArticle'),
        askAfterWrong: rt.LT('lang.ex.article'),
        options: ['der', 'die', 'das'].map(a => ({ label: [a], ok: a === right, value: a })),
      };
    }
    if (c === 'zh' && me.pos === 'NOUN' && me.measure?.length) {
      const measure = me.measure,
        clf = Object.values(rt.LX(c).lex)
          .filter(x => x['pos'] === 'CLF')
          .map(x => x.lemma),
        right = measure[0] ?? '',
        wrongs = rt.shuffle(clf.filter(m => !measure.includes(m))).slice(0, 3);
      return {
        ask: rt.LT('lang.ex.measure'),
        askAfterWrong: rt.LT('lang.ex.measure'),
        options: rt
          .shuffle([{ m: right, ok: true }, ...wrongs.map(m => ({ m, ok: false }))])
          .map(o => ({ label: [w(c, '一' + o.m)], ok: o.ok, value: '一' + o.m })),
      };
    }
    return null;
  };

  const recognize = (c: string, lid: string): ExChoice => {
    const right = rt.gloss(c, lid),
      others = rt
        .uniq(neighbours(c, lid, 8).map(x => rt.gloss(c, x.id)))
        .filter(g => g && g !== right)
        .slice(0, 3);
    return {
      task: 'choice',
      kind: 'rec',
      lang: c,
      lex: lid,
      cls: 'lx-exrec',
      lines: [q([rt.LT('lang.ex.whatMeans')]), { cls: 'lx-prompt', text: [w(c, lexOf(c, lid).lemma, { lex: lid, sub: true })] }],
      options: choice(rt.shuffle([{ label: [right], ok: true, value: right }, ...others.map(g => ({ label: [g], value: g }))])),
      fb: wordFb(c, lid),
      follow: null,
    };
  };
  const picture = (c: string, lid: string): ExChoice => {
    const me = lexOf(c, lid);
    const opts = rt.shuffle([
      { id: lid, ok: true },
      ...neighbours(c, lid, 8)
        .filter(x => x.lemma !== me.lemma)
        .slice(0, 3)
        .map(x => ({ id: x.id, ok: false })),
    ]);
    return {
      task: 'choice',
      kind: 'pic',
      lang: c,
      lex: lid,
      cls: 'lx-expic',
      lines: [
        q([rt.LT('lang.ex.whatIsIt', { lang: rt.info(c).name })]),
        { cls: 'lx-prompt', text: [rt.conceptPic(me.senses?.[0] ?? '', 'lx-bigemoji')] },
      ],
      options: opts.map(o => ({ label: [w(c, lexOf(c, o.id).lemma)], ok: o.ok, value: o.id })),
      fb: wordFb(c, lid),
      follow: null,
    };
  };
  /** Typing in the production exercise: offered once the letter stage is complete (ar, he: tiles until then, §5.5), always
   *  for Chinese (pinyin → characters) and the Latin script. */
  const produceTyping = (c: string, lid: string, onAnswer: (ok: boolean, typed: string) => void): Node | null => {
    const X = rt.LX(c),
      me = lexOf(c, lid),
      N = rt.N as LegacyLangRuntime['N'] & TypingCore;
    if (N.scriptModule(C(), c)?.kind === 'letters' && rt.needTranslit(c)) return null;
    return parts.typeIn(c, {
      placeholder: rt.LT('lang.script.orType'),
      cls: 'lx-typein',
      onEnter: v => {
        const t = rt.N.nfc(v.trim());
        if (!t) return;
        const ok =
          N.checkTyped(C(), c, lid, t).ok ||
          (!!X.language['capitalizeFirst'] && t.toLowerCase() === rt.N.nfc(me.lemma).toLowerCase() && me.pos !== 'NOUN');
        onAnswer(ok, t);
      },
    });
  };
  const produce = (c: string, lid: string): ExChoice | ExTiles => {
    const me = lexOf(c, lid),
      cid = me.senses?.[0];
    const lines: ExLine[] = [
      q([rt.LT('lang.ex.inLang', { lang: rt.info(c).name })]),
      { cls: 'lx-prompt lx-meaning', text: [cid ? rt.conceptPic(cid, 'lx-exemoji') : '', ' ', rt.gloss(c, lid)] },
    ];
    const parts = clusters(me.lemma).filter(t => t.trim()); // multi-word words: the spaces are not tiles
    const base = { kind: 'prod', lang: c, lex: lid, cls: 'lx-exprod', lines, follow: follow(c, lid) };
    if (parts.length > 14)
      return {
        ...base,
        task: 'choice',
        options: rt
          .shuffle([{ x: me.lemma, ok: true }, ...neighbours(c, lid, 3).map(x => ({ x: x.lemma, ok: false }))])
          .map(o => ({ label: [w(c, o.x)], ok: o.ok, value: o.x })),
        fb: wordFb(c, lid),
      };
    const others = neighbours(c, lid, 6)
      .flatMap(x => clusters(x.lemma))
      .filter(x => x.trim() && !parts.includes(x));
    const tiles = rt.shuffle([...parts, ...rt.shuffle(rt.uniq(others)).slice(0, Math.min(4, Math.max(2, parts.length >> 1)))]);
    // typing is allowed too, in every script (keyboards, pinyin, umlauts); ar / he once the letters are known (§5.5)
    const typing = (report: (ok: boolean, typed: string) => void): Node => produceTyping(c, lid, report) ?? document.createTextNode('');
    return {
      ...base,
      task: 'tiles',
      tiles,
      size: parts.length,
      dir: dirOf(c),
      extra: [],
      fb: wordFb(c, lid),
      fbNote: null,
      fbShown: wordFb(c, lid),
      typing,
    };
  };
  const intro = (c: string, lid: string): ExIntro => {
    const me = lexOf(c, lid),
      card = rt.N.wordCard(C(), rt.UI.L, c, lid),
      e1 = card.examples[0],
      inf = rt.info(c);
    const pits = card.sections.find(s => s.key === 'pitfalls')?.items,
      pit = Array.isArray(pits) && typeof pits[0] === 'string' ? pits[0] : null;
    const params = card.params.length ? parts.params(c, card.params, { compact: true, max: 5 }) : null; // R3: the word's main parameters
    const body: ExIntro['body'] = [
      { cls: 'lx-meaning', text: [me.senses?.[0] ? rt.conceptPic(me.senses[0], 'lx-exemoji') : '', ' ', card.gloss] },
      ...(params
        ? [{ cls: '', text: [params], bare: true }]
        : card.parts.length
          ? [
              {
                dl: card.parts.slice(0, 4).map(([k, val]) => [k, /[\u0590-\u06ff\u4e00-\u9fff]/.test(val) ? [w(c, val)] : [val]] as const),
              },
            ]
          : []),
      ...(e1 ? [{ cls: 'lx-ex1', text: [w(c, e1.text)], note: e1.tr ?? '' }] : []),
      ...(pit ? [{ cls: 'lx-warn tiny', text: ['⚠️ ', pit] }] : []),
    ];
    return {
      task: 'intro',
      kind: 'intro',
      lang: c,
      lex: lid,
      cls: 'lx-intro',
      lines: [
        q([rt.LT('lang.ex.newIn', { lang: inf.flag + ' ' + inf.label })]),
        { cls: 'lx-prompt', text: [w(c, me.lemma, { lex: lid, sub: true })] },
      ],
      body,
    };
  };

  /* ---------- the items of langcore ---------- */
  const sentence = (c: string, id: string | undefined): LegacySentence | undefined =>
    id ? (rt.LX(c)['sentenceById'] as Readonly<Record<string, LegacySentence>> | undefined)?.[id] : undefined;
  const chooseOf = (it: LegacyItem): ExChoice => {
    const c = it.lang;
    rt.noteNew(c, it.unknown);
    const s = sentence(c, it.sentence);
    const prompt: ExLine =
      it.kind === 'quiz'
        ? { cls: 'lx-prompt lx-quizq', text: rich(c, it.prompt) }
        : s
          ? { cls: 'lx-prompt', text: [rt.sentenceView(c, s, it.unknown ?? [])] }
          : { cls: 'lx-prompt', text: [w(c, it.prompt ?? '', { ...(it.lex ? { lex: it.lex } : {}), sub: true })] };
    const plain = ['gender', 'word', 'meaning', 'quiz'].includes(it.kind);
    return {
      task: 'choice',
      kind: it.kind,
      lang: c,
      cls: 'lx-exchoose',
      lines: [...(it.ask ? [q([it.ask])] : []), prompt],
      options: (it.options ?? []).map(o => ({ label: plain ? rich(c, o) : [w(c, o)], ok: o === it.answer, value: o })),
      fb: rich(c, it.why || it.answer),
      follow: null,
    };
  };
  const newWords = (it: LegacyItem): ExLine[] => {
    const c = it.lang,
      un = it.unknown ?? [];
    if (!un.length) return [];
    return [
      {
        cls: 'tiny lx-newwords',
        text: [
          '🆕 ',
          ...un.flatMap((l, i): ExPiece[] => [i ? ' · ' : '', { open: lexOf(c, l).lemma, lang: c, lex: l }, ' = ' + rt.gloss(c, l)]),
        ],
      },
    ];
  };
  const buildOf = (it: LegacyItem, kind = it.kind): ExTiles => {
    const c = it.lang;
    rt.noteNew(c, it.unknown);
    const answer = it.answers?.[0] ?? '';
    let lines: ExLine[],
      extra: ExLine[] = [];
    if (kind === 'morph') lines = [q([rt.LT('lang.ex.morphAsk')]), { cls: 'lx-prompt lx-meaning', text: rich(c, it.gloss) }];
    else if (kind === 'combine')
      lines = [
        q([rt.LT('lang.ex.combineAsk', { connector: it.connector, gloss: it.connectorGloss })]),
        {
          cls: 'lx-list lx-sources',
          text: [],
          items: (it.sentences ?? []).slice(0, 2).map((id, i) => {
            const s = sentence(c, id);
            return {
              cls: '',
              text: [s ? rt.sentenceView(c, s, it.unknown ?? []) : w(c, it.sources?.[i] ?? '')],
              note: it.sourceGlosses?.[i] ?? '',
            };
          }),
        },
        { cls: 'lx-prompt lx-meaning', text: [it.gloss ?? ''] },
      ];
    else if (it.kind === 'transform')
      lines = [q([it.change ?? '']), { cls: 'lx-prompt', text: [w(c, it.source ?? '')] }, { cls: 'tiny', text: [it.sourceGloss ?? ''] }];
    else lines = [q([rt.LT('lang.gram.buildIn', { lang: rt.info(c).name })]), { cls: 'lx-prompt lx-meaning', text: [it.gloss ?? ''] }];
    extra = newWords(it);
    return {
      task: 'tiles',
      kind,
      lang: c,
      cls: 'lx-exbuild',
      lines,
      tiles: it.tiles ?? [],
      size: it.size ?? 0,
      dir: dirOf(c),
      extra,
      fb: [w(c, answer)],
      fbNote: it.gloss ?? null,
      fbShown: [w(c, answer)],
      follow: null,
      typing: null,
    };
  };
  const selectOf = (c: string, options: readonly string[], value: string | null | undefined, foreign: boolean): ExSelect => ({
    options: options.map(o => ({ value: o, label: foreign ? shownT(c, o) : o })),
    value: value ?? null,
    foreign,
  });
  const unitWord = (c: string, u: LegacyUnit, un: readonly string[]): ExText => {
    if (!u.l || !rt.LX(c).lex[u.l]) return [w(c, u.t)];
    const fresh = un.includes(u.l);
    return [{ tok: shownT(c, u.t), lang: c, dir: dirOf(c), lex: u.l, fresh, title: (fresh ? '🆕 ' : '') + rt.gloss(c, u.l) }];
  };
  /** The tags of a gloss line, spelled out (ACC = accusative …). */
  const legend = (it: LegacyItem): string => {
    const tags = rt
      .uniq((it.units ?? []).flatMap(u => u.slot?.options ?? []).flatMap(o => o.split('.').slice(1)))
      .filter(t => /^[A-Z0-9]+$/.test(t));
    const lab = (t: string): string => rt.N.TAG_LABEL?.[t] ?? t;
    return tags.length ? '🔤 ' + tags.map(t => `${t} = ${lab(t)}`).join(' · ') : '';
  };
  const slotsOf = (it: LegacyItem): ExSlots => {
    const c = it.lang,
      un = it.unknown ?? [];
    rt.noteNew(c, un);
    const lines: ExLine[] = [q(rich(c, it.ask))];
    if (it.kind === 'analyze') {
      lines.push({ cls: 'lx-prompt', text: [w(c, it.prompt ?? '')] });
      if (it.fixed) lines.push({ cls: 'tiny lx-fixed', text: [rt.LT('lang.ex.given') + ' ', it.fixed] });
    }
    if (it.kind === 'agree') {
      const s = sentence(c, it.sentences?.[0]);
      lines.push(
        { cls: 'lx-src', text: [s ? rt.sentenceView(c, s, un) : w(c, it.source ?? '')] },
        { cls: 'tiny', text: [it.sourceGloss ?? '', ' → ', { b: it.gloss ?? '' }] },
      );
    } else if (it.gloss) lines.push({ cls: 'tiny lx-tr', text: ['“', it.gloss, '”'] });
    const foreign = it.kind === 'agree' || (it.kind === 'gloss' && !!it.reverse);
    const rows = it.layout === 'rows';
    const units: ExSlotUnit[] = (it.units ?? []).map(u =>
      u.p
        ? { p: true, word: [u.t], label: u.t, slot: null }
        : {
            word: unitWord(c, u, un),
            ...(u.trigger ? { from: [u.from ?? ''] } : {}),
            ...(u.pre ? { pre: true } : {}),
            label: rows ? (u.label ?? '') : u.t,
            slot: u.slot ? selectOf(c, u.slot.options, u.slot.value, rows ? false : foreign) : null,
            gloss: u.gloss ?? null,
          },
    );
    const reveal = it.combos?.[0] ?? (it.units ?? []).filter(u => u.slot).map(u => u.slot?.answer[0] ?? '');
    return {
      task: 'slots',
      kind: it.kind,
      lang: c,
      cls: 'lx-exslots',
      lines,
      layout: rows ? 'rows' : 'line',
      dir: dirOf(c),
      units,
      legend: it.kind === 'gloss' && !it.reverse ? legend(it) : '',
      reveal: [...reveal],
      fb: rich(c, it.why || ''),
    };
  };
  const tableOf = (it: LegacyItem): ExTable => {
    const c = it.lang,
      lex = it.lex ?? '';
    return {
      task: 'table',
      kind: it.kind,
      lang: c,
      cls: 'lx-extable',
      dir: dirOf(c),
      lines: [
        q(rich(c, it.ask)),
        { cls: 'lx-prompt', text: [w(c, it.prompt ?? '', { lex, sub: true })] },
        { cls: 'tiny lx-tr', text: [lex ? rt.gloss(c, lex) : ''] },
      ],
      rows: (it.rows ?? []).map(r => ({
        label: r.label,
        form: r.hidden ? null : [w(c, r.form)],
        select: r.hidden ? selectOf(c, r.options ?? [], null, true) : null,
      })),
      reveal: (it.rows ?? []).filter(r => r.hidden).map(r => rt.N.nfc(r.form)),
      fb: rich(c, it.why || ''),
    };
  };
  const proofOf = (it: LegacyItem): ExProofread => {
    const c = it.lang,
      un = it.unknown ?? [];
    rt.noteNew(c, un);
    const fix = it.fix ?? { options: [], accept: [] };
    return {
      task: 'proofread',
      kind: it.kind,
      lang: c,
      cls: 'lx-exproof',
      lines: [q([rt.LT('lang.ex.proofAsk')]), { cls: 'tiny lx-tr', text: ['“', it.gloss ?? '', '”'] }],
      dir: dirOf(c),
      spaced: rt.LX(c).language['tokenJoin'] !== 'none',
      units: (it.units ?? []).map(u => {
        const fresh = !!u.l && un.includes(u.l);
        return { t: u.p ? u.t : shownT(c, u.t), p: !!u.p, fresh, title: fresh && u.l ? '🆕 ' + rt.gloss(c, u.l) : '' };
      }),
      wrongAt: it.wrongAt ?? -1,
      fix: fix.options.map(o => ({ label: [w(c, o)], ok: fix.accept.includes(rt.N.nfc(o)), value: o })),
      fb: rich(c, it.why || ''),
    };
  };
  const contrastOf = (it: LegacyItem): ExChoice => {
    const c = it.lang;
    rt.noteNew(c, it.unknown);
    return {
      task: 'choice',
      kind: it.kind,
      lang: c,
      cls: 'lx-excontrast',
      lines: [q([it.ask ?? '']), { cls: 'lx-prompt lx-meaning', text: ['“', it.prompt ?? '', '”'], explain: true }],
      options: (it.options ?? []).map(o => ({ label: [w(c, o)], ok: o === it.answer, value: o })),
      fb: rich(c, it.why || ''),
      follow: null,
    };
  };
  const itemModel = (it: LegacyItem): ExModel => {
    const type = it.type ?? '';
    const widget = OWN.has(type) ? undefined : parts.widgets[type];
    if (widget) return { task: 'legacy', kind: it.kind, lang: it.lang, cls: '', lines: [], make: done => widget(it, done) };
    if (type === 'build') return buildOf(it);
    if (type === 'morph') return buildOf(it, 'morph');
    if (type === 'combine') return buildOf(it, 'combine');
    if (type === 'slots') return slotsOf(it);
    if (type === 'table') return tableOf(it);
    if (type === 'proofread') return proofOf(it);
    if (type === 'contrast') return contrastOf(it);
    return chooseOf(it);
  };

  const port: ExercisesOf['port'] = {
    exercise(spec: ExSpec): ExModel {
      if (spec.kind === 'item') {
        const it = spec.it as LegacyItem;
        return keep(itemModel(it), it);
      }
      const { lang, lex } = spec;
      return spec.kind === 'intro'
        ? intro(lang, lex)
        : spec.kind === 'rec'
          ? recognize(lang, lex)
          : spec.kind === 'pic'
            ? picture(lang, lex)
            : produce(lang, lex);
    },
    check(m: ExModel, a: ExAnswer): ExVerdict {
      const it = items.get(m);
      if ('tiles' in a) {
        if (!it) {
          const lemma = m.lex ? lexOf(m.lang, m.lex).lemma : '';
          return { ok: rt.N.nfc(a.tiles.join('')) === rt.N.nfc(lemma.replace(/\s+/g, '')), wrong: [] };
        }
        return { ok: rt.N.checkBuilt(C(), it.lang, it, a.tiles), wrong: [] };
      }
      if (!it) throw new Error('not an item');
      if ('values' in a) {
        const r = m.task === 'table' ? rt.N.checkTable(it, a.values) : rt.N.checkSlots(it, a.values);
        return { ok: r.ok, wrong: [...r.wrong] };
      }
      return { ok: rt.N.checkProofread(it, a.at, a.fix).ok, wrong: [] };
    },
    tilesText(m: ExTiles, built: readonly string[], full: boolean): string {
      const it = items.get(m);
      if (!it) return built.join('');
      const X = rt.LX(it.lang);
      return (
        rt.N.joinTokens(
          built.map(t => ({ t })),
          it.join || X.language['tokenJoin'],
        ) + (full ? (it.punct ?? '') : '')
      ); // it.join: pieces of one word (morph)
    },
    shown(m: ExModel, box: HTMLElement): void {
      if (m.task === 'intro' && m.lex) introduced(m.lang, m.lex, box);
    },
  };
  return { port, itemOf: m => items.get(m) ?? null };
}
