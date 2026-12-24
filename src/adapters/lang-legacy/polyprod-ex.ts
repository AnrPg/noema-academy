/**
 * The exercises of the polyglot and production items (src/ports/lang-screens/polyprod.ts PolyExModel, drawn by
 * <noema-lang-polyex>) over the older course runtime, moved here from engine/lang/80_poly.js (🔤 which language, 🌉 bridges,
 * 🔀 parallel translation, 🧷 alignment, ⚖️ compare a rule) and 85_prod.js (✍️ translate and rewrite, 📝 guided writing,
 * numbers, the clock, dates, register, dialogue, questions on a text) as they were. The stored data decide first; an open
 * answer goes to the learner's own AI (NoemaCore.languages.claude, lesson-ai.ts), and every text it writes is checked
 * against the course's form index. Every model notes its words met before they were taught (the list at the end of a run).
 */
import type { ExercisePort, ExModel } from '../../ports/lang-screens/exercises.ts';
import type {
  Mixed,
  PolyExModel,
  PolyItem,
  PxAi,
  PxChecked,
  PxChoice,
  PxFail,
  PxLine,
  PxPiece,
  PxRubric,
  PxText,
  PxTyped,
  PxVerdict,
  WordsNote,
} from '../../ports/lang-screens/polyprod.ts';
import { NO_SPACE, polyText, type LegacyCheck } from './polyprod-text.ts';
import type { LegacyLangRuntime, LegacySentence } from './runtime.ts';

/** The members of a polyglot or production item (langcore) the exercises read. */
interface Item extends PolyItem {
  readonly kind?: string;
  readonly prompt?: string;
  readonly options?: readonly string[];
  readonly answer?: string | number;
  readonly answers?: readonly string[];
  readonly gloss?: string;
  readonly why?: string;
  readonly ask?: string;
  readonly sentence?: string;
  readonly unknown?: readonly string[];
  readonly [key: string]: unknown;
}

/** The item types drawn here. */
export const POLY_EX_TYPES: readonly string[] = [
  'which_language',
  'cognate_bridge',
  'parallel_translate',
  'parallel_align',
  'compare_rule',
  'translate',
  'rewrite',
  'compose',
  'number',
  'date',
  'readq',
  'register',
  'dialogue',
  'clock',
];
const BRIDGE_SIGN: Readonly<Record<string, string>> = { cognate: '🌉', loan: '🔁', falseFriend: '⚠️' };
const ASPECTS = ['grammar', 'vocabulary', 'spelling', 'cohesion'];
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const strs = (v: unknown): readonly string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The models of the items of this group (null: an item of another type). `base` makes the build exercise of the tiles. */
export function legacyPolyEx(baseRt: LegacyLangRuntime, win: Window, base: Pick<ExercisePort, 'exercise'>): (it: object) => ExModel | null {
  const T = polyText(baseRt, win),
    { rt, course, learner, known, X, dirOf, flag, lemma } = T;
  const LT = (k: string, p?: Record<string, unknown>): string => rt.LT(k, p);
  const sent = (c: string, id: string | undefined): LegacySentence | undefined => (id ? X(c).sentenceById[id] : undefined);
  const w = (lang: string, text: string, o: { lex?: string; sub?: boolean } = {}): PxPiece => ({
    word: text,
    lang,
    sub: o.sub ?? false,
    ...(o.lex ? { lex: o.lex } : {}),
  });
  /** a word of the course by its id (85_prod.js lexWord): its lemma, its reading under it with `sub` */
  const lexWord = (c: string, id: string, sub = false): PxPiece => w(c, lemma(c, id), sub ? { lex: id, sub: true } : {});
  const mixed = (c: string, s: unknown): PxPiece => ({ mixed: T.mixed(c, s) });
  const mixedOf = (c: string, s: unknown): Mixed => T.mixed(c, s);
  const flagName = (c: string): string => flag(c) + ' ' + rt.info(c).label;
  const fresh = (c: string, ids: readonly string[] | undefined): WordsNote['unlearned'] =>
    (ids ?? []).map(l => ({ lex: l, lemma: lemma(c, l), gloss: rt.gloss(c, l) }));
  const freshLine = (c: string, ids: readonly string[] | undefined): PxLine[] => {
    const f = fresh(c, ids);
    return f.length
      ? [
          {
            cls: 'tiny lx-newwords',
            text: ['🆕 ', ...f.flatMap((x, i): PxPiece[] => [i ? ' · ' : '', { open: x.lemma, lang: c, lex: x.lex }, ' = ' + x.gloss])],
          },
        ]
      : [];
  };
  const checkedOf = (c: string, r: LegacyCheck): PxChecked => ({ sentence: T.checked(c, r), note: T.note(c, r) });
  const checkText = (c: string, text: string): LegacyCheck => rt.N.checkText(course(), c, text, known(c).R);
  const ai: PxAi = { ready: T.aiReady, saveKey: T.saveKey };
  const fail = (e: unknown): PxFail => {
    const msg = e instanceof Error ? e.message : String(e);
    return { error: T.err(e) || msg, key: /key/i.test(msg) };
  };
  const judge = async (c: string, task: Readonly<Record<string, unknown>>) =>
    (await T.ai().judge(rt.UI.acc ?? '', course(), learner(), c, task, { chatLang: T.chatLang(), native: rt.nativeL() })).data;
  /** a production answer decided by the stored data counts as a production review of the sentence's words (§5.1) */
  const credit = (c: string, s: LegacySentence | undefined): void => {
    if (!s) return;
    const k = known(c),
      day = rt.today();
    for (const l of s.req) if (k.R.has(l)) rt.N.review(course(), learner(), c, l, 'p', 'good', day);
  };
  const base0 = (it: Item, cls: string, kind: string) => ({
    task: 'x-polyprod' as const,
    kind: it.kind || kind,
    lang: it.lang,
    cls,
    lines: [],
  });
  const choice = (it: Item, m: Omit<PxChoice, 'task' | 'w' | 'kind' | 'lang' | 'cls' | 'lines'>, cls: string, kind: string): PxChoice => ({
    ...base0(it, cls, kind),
    w: 'choice',
    ...m,
  });

  /* ---------- 🔤 which language ---------- */
  const which = (it: Item): PxChoice => {
    const c = it.lang,
      s = sent(c, it.sentence),
      lx = typeof it['lex'] === 'string' ? it['lex'] : null;
    const shown: PxPiece = s
      ? { sent: T.sentence(c, s, it.unknown) }
      : it['roman']
        ? { span: 'lx-w lx-roman', text: [it.prompt ?? ''], lang: c + '-Latn', dir: 'ltr' }
        : w(c, it.prompt ?? '');
    const answer = str(it.answer);
    return choice(
      it,
      {
        ask: [LT(it.sentence ? 'lang.poly.whichSentence' : 'lang.poly.whichWord')],
        prompt: { cls: 'lx-prompt', text: [shown], hide: true },
        dialog: null,
        reader: null,
        options: (it.options ?? []).map(o => ({
          label: [{ span: 'lx-langopt', text: [flagName(o)], code: o }],
          ok: o === answer,
          value: o,
        })),
        fb: {
          text: [
            flagName(answer),
            ': ',
            ...(lx && X(c).lex[lx] ? [w(c, lemma(c, lx), { lex: lx, sub: true })] : []),
            ' — ',
            it.gloss ?? '',
          ],
          note: it['pair'] ? ['⇄ ' + LT('lang.poly.pairNote')] : null,
          list: null,
        },
      },
      'lx-exwhich',
      'which',
    );
  };

  /* ---------- 🌉 bridges ---------- */
  const bridge = (it: Item): PxChoice => {
    const c = it.lang;
    if (it.kind === 'false_friend') {
      const pairs = (it['pairs'] as readonly { a: { lang: string; lex: string }; b: { lang: string; lex: string } }[] | undefined) ?? [];
      return choice(
        it,
        {
          ask: [LT('lang.poly.falseFriendAsk')],
          prompt: null,
          dialog: null,
          reader: null,
          options: pairs.map((p, i) => ({
            label: [
              {
                span: 'lx-pair',
                text: [flag(p.a.lang), ' ', lexWord(p.a.lang, p.a.lex), ' ⇄ ', flag(p.b.lang), ' ', lexWord(p.b.lang, p.b.lex)],
              },
            ],
            ok: i === it.answer,
            value: String(i),
          })),
          fb: {
            text: [mixed(c, it.why ?? '')],
            note: null,
            list: pairs.map(p => [
              lexWord(p.a.lang, p.a.lex),
              ' = ' + rt.gloss(p.a.lang, p.a.lex) + ' · ',
              lexWord(p.b.lang, p.b.lex),
              ' = ' + rt.gloss(p.b.lang, p.b.lex),
            ]),
          },
        },
        'lx-exbridge',
        'bridge',
      );
    }
    const isKnown = it.kind === 'known',
      other = it['other'] as { code: string; word: string } | undefined,
      from = str(it['from']),
      lex = str(it['lex']),
      answer = str(it.answer),
      kind = str(it['bridge']);
    const prompt: PxLine =
      isKnown && other
        ? {
            cls: 'lx-prompt',
            text: [
              { span: 'tiny', text: [rt.capFirst(rt.langName(other.code)) + ' '] },
              { span: 'lx-w lx-ow', text: [other.word], lang: other.code, dir: dirOf(other.code) },
            ],
          }
        : { cls: 'lx-prompt', text: [flag(from), ' ', lexWord(from, lex, true)], note: [rt.gloss(from, lex)] };
    const badge = !isKnown && BRIDGE_SIGN[kind] ? kind : kind === 'falseFriend' ? 'falseFriend' : null;
    return choice(
      it,
      {
        ask: [
          isKnown && other
            ? LT('lang.poly.knownAsk', { other: rt.langName(other.code), lang: rt.info(c).name })
            : LT('lang.poly.relatedAsk', { lang: rt.info(c).name }),
        ],
        prompt,
        dialog: null,
        reader: null,
        options: (it.options ?? []).map(id => ({ label: [lexWord(c, id)], ok: id === answer, value: id })),
        fb: {
          text: [
            lexWord(c, answer, true),
            ' — ' + rt.gloss(c, answer) + ' ',
            ...(badge ? [{ span: 'lx-badge ctx', text: [(BRIDGE_SIGN[badge] ?? '') + ' ' + LT('lang.poly.bridge.' + badge)] }] : []),
          ],
          note: it.why ? [mixed(c, it.why)] : null,
          list: null,
        },
      },
      'lx-exbridge',
      'bridge',
    );
  };

  /* ---------- 🔀 the same sentence in another language ---------- */
  const parallel = (it: Item): PolyExModel => {
    const c = it.lang,
      from = str(it['from']),
      unFrom = strs(it['unknownFrom']);
    rt.noteNew(from, unFrom);
    rt.noteNew(c, it.unknown);
    const XL = X(c);
    return {
      ...base0(it, 'lx-exparallel', 'parallel'),
      w: 'parallel',
      q: LT('lang.poly.saySame', { from: flagName(from), to: flagName(c) }),
      source: T.sentence(from, sent(from, str(it['source'])), unFrom),
      gloss: it.gloss ?? '',
      fresh: fresh(c, it.unknown),
      tiles: strs(it['tiles']),
      size: Number(it['size']) || 0,
      dir: dirOf(c),
      target: T.sentence(c, sent(c, it.sentence), it.unknown),
      check: built => rt.N.checkBuilt(course(), c, it, built),
      text: (built, full) =>
        rt.N.joinTokens(
          built.map(t => ({ t })),
          XL.language['tokenJoin'],
        ) + (full ? str(it['punct']) : ''),
    };
  };

  /* ---------- 🧷 tap the words that say the same ---------- */
  const align = (it: Item): PolyExModel => {
    const langs = strs(it['langs']),
      pv = langs[0] ?? it.lang,
      ids = (it['sentences'] as Readonly<Record<string, string>> | undefined) ?? {},
      rows = (it['rows'] as readonly { pivot: number; hits: Record<string, number[]>; gloss: string }[] | undefined) ?? [];
    for (const [c, u] of Object.entries((it['unknown'] as Record<string, string[]> | undefined) ?? {})) rt.noteNew(c, u);
    const tokText = (c: string, t: string): string =>
      X(c).language['vowelMarks'] && rt.UI.prefs['marks'] === false ? rt.N.stripMarks(c, t) : t;
    const toks = (c: string) =>
      (sent(c, ids[c])?.tokens ?? []).map((t, i) => {
        const shown = t.p ? t.t : tokText(c, t.t);
        return { i, t: shown, p: !!t.p, space: i > 0 && T.spaced(c) && !NO_SPACE.test(shown) };
      });
    const tokOf = (c: string, i: number): string => toks(c)[i]?.t ?? '';
    return {
      ...base0(it, 'lx-exalign', 'align'),
      w: 'align',
      q: LT('lang.poly.alignAsk', { n: langs.length }),
      pivot: pv,
      langLines: langs.map(c => ({ code: c, flag: flag(c), label: rt.info(c).label, dir: dirOf(c), toks: toks(c) })),
      rows: rows.map((row, r) => ({
        pivot: row.pivot,
        hits: row.hits,
        ask: LT('lang.poly.alignStep', {
          i: r + 1,
          n: rows.length,
          word: tokOf(pv, row.pivot),
          langs: T.land(Object.keys(row.hits).map(c => rt.info(c).name)),
        }),
        wrong: LT('lang.poly.alignWrong', { word: tokOf(pv, row.pivot), gloss: row.gloss }),
        gloss: row.gloss,
        shown: langs.flatMap(c => {
          const is = c === pv ? [row.pivot] : (row.hits[c] ?? []);
          return is.length ? [{ flag: flag(c), word: w(c, is.map(i => tokOf(c, i)).join(' ')) }] : [];
        }),
      })),
      gloss: it.gloss ?? '',
    };
  };

  /* ---------- ⚖️ which languages a statement holds for ---------- */
  const compare = (it: Item): PolyExModel => {
    const c = it.lang;
    return {
      ...base0(it, 'lx-excompare', 'compare'),
      w: 'compare',
      q: LT(it.kind === 'whose' ? 'lang.poly.whoseAsk' : 'lang.poly.holdsAsk', { title: it['title'] }),
      multi: !!it['multi'],
      langs: strs(it['langs']).map(x => ({ code: x, flag: flag(x), label: rt.info(x).label })),
      statements: ((it['statements'] as readonly { text: string; holds: string[] }[] | undefined) ?? []).map(st => ({
        text: mixedOf(c, st.text),
        holds: st.holds,
      })),
      title: str(it['title']),
      why: mixedOf(c, it.why ?? ''),
    };
  };

  /* ---------- ✍️ typed answers ---------- */
  const verdictOf = (c: string, d: Readonly<Record<string, unknown>>): PxVerdict => {
    const v = d['verdict'],
      corrected = str(d['corrected']);
    return {
      verdict: v === 'correct' || v === 'acceptable' ? v : 'wrong',
      feedback: d['feedback'] ? mixedOf(c, d['feedback']) : null,
      mistakes: ((d['mistakes'] as readonly Record<string, unknown>[] | undefined) ?? []).map(m => ({
        wrong: str(m['wrong']),
        right: str(m['right']),
        why: str(m['why']),
      })),
      corrected: corrected ? checkedOf(c, checkText(c, corrected)) : null,
    };
  };
  const typedBox = (c: string, s: LegacySentence | undefined, task: Record<string, unknown>, vocab: boolean): PxTyped['box'] => ({
    lang: c,
    name: rt.info(c).name,
    dir: dirOf(c),
    answer(typed) {
      if (!s) return null;
      const r = rt.N.typedAnswer(course(), c, s, typed);
      if (!r.ok) return null;
      credit(c, s);
      return { how: r.how ?? 'exact', shown: s.text === typed ? typed : s.text };
    },
    ref: s?.text ?? null,
    vocab: vocab ? typed => checkedOf(c, checkText(c, typed)) : null,
    async judge(typed) {
      try {
        return verdictOf(c, await judge(c, { ...task, answer: typed }));
      } catch (e) {
        return fail(e);
      }
    },
    ai,
  });
  const translateTyped = (it: Item): PxTyped => {
    const c = it.lang,
      s = sent(c, it.sentence);
    rt.noteNew(c, it.unknown);
    return {
      ...base0(it, 'lx-extrans', 'translate'),
      w: 'typed',
      mode: 'translate',
      head: [
        { cls: 'lx-q', text: [LT('lang.prod.sayIn', { lang: rt.info(c).name })] },
        { cls: 'lx-prompt lx-meaning', text: [it.gloss ?? ''] },
        ...freshLine(c, it.unknown),
      ],
      box: typedBox(c, s, { kind: 'translate', gloss: it.gloss, reference: it.answers }, false),
    };
  };
  const translate = (it: Item): PolyExModel =>
    it['mode'] === 'tiles'
      ? {
          ...base0(it, 'lx-extrans', 'translate'),
          w: 'tiles',
          build: base.exercise({ kind: 'item', it: { ...it, type: 'build', kind: 'translate' } }),
          typed: () => translateTyped({ ...it, mode: 'typed' }),
        }
      : translateTyped(it);
  const rewrite = (it: Item): PolyExModel => {
    const c = it.lang,
      src = sent(c, it.sentence),
      target = sent(c, str(it['target']) || undefined);
    rt.noteNew(c, it.unknown);
    const head: PxLine[] = [
      { cls: 'lx-q', text: [it.kind === 'expand' ? '➕ ' + LT('lang.prod.expand') : '🔁 ' + LT('lang.prod.rewrite')] },
      { cls: 'lx-prompt lx-src', text: [{ sent: T.sentence(c, src, it.unknown) }] },
      { cls: 'lx-tr', text: [str(it['sourceGloss'])] },
      { cls: 'lx-constraint', text: ['👉 ', str(it['constraint'])] },
    ];
    if (!target)
      head.push({
        cls: 'tiny',
        text: [
          { span: 'lx-badge lx-ai', text: ['🤖 ' + LT('lang.prod.openAnswer')], title: LT('lang.prod.aiJudgedTitle') },
          ' ' + LT('lang.prod.openAnswerNote'),
        ],
      });
    return {
      ...base0(it, 'lx-exrewrite', 'rewrite'),
      w: 'typed',
      mode: 'rewrite',
      head,
      box: typedBox(
        c,
        target,
        {
          kind: it.kind,
          source: it['source'],
          sourceGloss: it['sourceGloss'],
          constraint: it['constraint'],
          reference: it.answers,
        },
        !target,
      ),
    };
  };

  /* ---------- 📝 guided writing ---------- */
  const rubricOf = (c: string, text: string, d: Readonly<Record<string, unknown>>): PxRubric => {
    const asp = (d['aspects'] as Readonly<Record<string, { score?: number; comment?: string } | undefined>> | undefined) ?? {};
    const cors = ((d['corrections'] as readonly Record<string, unknown>[] | undefined) ?? []).map(x => ({
      from: str(x['from']),
      to: str(x['to']),
      why: str(x['why']),
    }));
    const marked: (string | { from: string; to: string; why: string })[] = [];
    let rest = text;
    for (const cor of cors) {
      const i = cor.from ? rest.indexOf(cor.from) : -1;
      if (i < 0) continue;
      marked.push(rest.slice(0, i), cor);
      rest = rest.slice(i + cor.from.length);
    }
    marked.push(rest);
    const corrected = str(d['corrected']);
    const avg = ASPECTS.reduce((a, x) => a + (asp[x]?.score ?? 0), 0) / ASPECTS.length;
    return {
      aspects: ASPECTS.map(a => ({ id: a, score: asp[a]?.score ?? null, comment: asp[a]?.comment ?? '' })),
      marked: cors.length ? marked : null,
      corrections: cors,
      corrected: corrected ? checkedOf(c, checkText(c, corrected)) : null,
      feedback: d['feedback'] ? mixedOf(c, d['feedback']) : null,
      pass: avg >= 3,
    };
  };
  const compose = (it: Item): PolyExModel => {
    const c = it.lang,
      pic = str(it['picture']);
    return {
      ...base0(it, 'lx-excompose', 'compose'),
      kind: 'compose',
      w: 'compose',
      prompt: it.prompt ?? '',
      pic: pic ? rt.conceptPic(pic, 'lx-bigemoji') : null,
      required: fresh(c, strs(it['required'])),
      dir: dirOf(c),
      name: rt.info(c).name,
      check(text) {
        const r = rt.N.composeCheck(course(), c, text, it, known(c).R);
        return { ...checkedOf(c, r), used: r.used, missing: r.missing, sentences: r.sentences };
      },
      async grade(text) {
        try {
          return rubricOf(c, text, await judge(c, { ...it, kind: 'compose', answer: text }));
        } catch (e) {
          return fail(e);
        }
      },
      ai,
    };
  };

  /* ---------- numbers, the clock, dates, register, dialogue, questions on a text ---------- */
  const digits = (o: string): PxPiece => (/^\d+$/.test(o) ? { span: 'lx-digits', text: [o] } : o);
  const pick = (it: Item, prompt: Pick<PxChoice, 'prompt' | 'dialog' | 'reader'>, label: (o: string) => PxText, ask?: string): PxChoice => {
    rt.noteNew(it.lang, it.unknown);
    const answer = str(it.answer),
      a = ask ?? it.ask;
    return choice(
      it,
      {
        ask: a ? [a] : null,
        ...prompt,
        options: (it.options ?? []).map(o => ({ label: label(o), ok: o === answer, value: o })),
        fb: { text: [mixed(it.lang, it.why || answer)], note: null, list: null },
      },
      'lx-exchoose lx-ex-' + it.type,
      '',
    );
  };
  const only = (prompt: PxLine | null): Pick<PxChoice, 'prompt' | 'dialog' | 'reader'> => ({ prompt, dialog: null, reader: null });
  const asWord =
    (c: string) =>
    (o: string): PxText => [w(c, o)];
  const sentLine = (it: Item): PxLine => ({
    cls: 'lx-prompt lx-src',
    text: [{ sent: T.sentence(it.lang, sent(it.lang, it.sentence), it.unknown) }],
  });
  const prodChoice = (it: Item): PxChoice => {
    const c = it.lang,
      p = it.prompt ?? '';
    switch (it.type) {
      case 'number':
        return pick(
          it,
          only({
            cls: 'lx-prompt' + (it.kind === 'word2digits' ? '' : ' lx-digits'),
            text: [it.kind === 'word2digits' ? w(c, p) : it.kind === 'counting' ? mixed(c, p) : p],
          }),
          it.kind === 'word2digits' ? o => [digits(o)] : asWord(c),
        );
      case 'date':
        return pick(
          it,
          only(
            it.sentence
              ? sentLine(it)
              : { cls: 'lx-prompt' + (/^\D/.test(p) ? '' : ' lx-digits'), text: [/^[\d٠-٩]/.test(p) ? p : w(c, p)] },
          ),
          it.kind === 'word2month' ? o => [digits(o)] : it.kind === 'sentence2date' ? o => [o] : asWord(c),
        );
      case 'readq': {
        const k = known(c),
          rows = strs(it['text']).flatMap(id => {
            const s = sent(c, id);
            if (!s) return [];
            const un = s.req.filter(l => !k.R.has(l));
            rt.noteNew(c, un);
            return [T.sentence(c, s, un)];
          });
        return pick(
          it,
          { prompt: null, dialog: null, reader: rows.length ? { lang: c, dir: dirOf(c), rows } : null },
          o => [mixed(c, o)],
          p,
        );
      }
      case 'register':
        return pick(it, only({ cls: 'lx-meaning', text: [it.gloss ?? ''] }), asWord(c));
      case 'dialogue':
        return pick(it, { prompt: null, reader: null, dialog: { turn: [w(c, p)], gloss: str(it['promptGloss']) || null } }, asWord(c));
      default: {
        // the clock
        const time = it['time'] as { h: number; m: number } | undefined;
        if (it.kind === 'time2sentence')
          return pick(it, only({ cls: 'lx-prompt', text: [{ clock: time ?? { h: 0, m: 0 } }] }), id => [
            { sent: T.sentence(c, sent(c, id)) },
          ]);
        return pick(it, only(sentLine(it)), o => {
          const [hh, mm] = o.split(':').map(Number);
          return [{ clock: { h: hh ?? 0, m: mm ?? 0 }, digits: o }];
        });
      }
    }
  };

  const MAKE: Readonly<Record<string, (it: Item) => PolyExModel>> = {
    which_language: which,
    cognate_bridge: bridge,
    parallel_translate: parallel,
    parallel_align: align,
    compare_rule: compare,
    translate,
    rewrite,
    compose,
    number: prodChoice,
    date: prodChoice,
    readq: prodChoice,
    register: prodChoice,
    dialogue: prodChoice,
    clock: prodChoice,
  };
  return (it: object): ExModel | null => {
    const x = it as Item,
      make = MAKE[x.type];
    return make ? make(x) : null;
  };
}
