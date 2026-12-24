/* noema-academy — the answer-leak checks (docs/ANSWER_LEAKS.md): an exercise must not give its answer away by its form —
   the right option the longest, the only careful one, the only one with a number, the one that repeats the question or
   copies the lesson; options that point at each other by place ("all of the above") although the app shuffles them; a word
   bank with no extra word; the answer of one exercise written in the question of another. Deterministic and cheap, so
   the LLM review (the blind reviewer) only reads what is left: the checks marked LLM in ANSWER_LEAKS.md, and first the
   exercises these checks or the bots (bots.ts) flag.
   choiceItems(chapter) reads every choice of a chapter (mcq, odd, predict and img_reveal with options, inquiry, debate,
   case parts, scenario steps, tree nodes, flaw reasons) as one shape; leakIssues(chapter, subject) checks them;
   checkLeaks(pack) checks a whole pack and its translations, each language on its own (Q118), and the glossary cards' own
   drills as chapters of their own (glossaryChapters), in the pack's language and in each translation's. */
import { lexiconOf } from './glossary_model.ts';
import { LEAKS, LEXICON, type LeakCheck, type Lexicon } from './leak_rules.ts';
import { ruleGate } from './switches.ts';
import { isObj, isStr, list, obj, objs, s, type Obj } from './util.ts';

/** one choice the learner makes among options (a question, a part, a step) */
export interface ChoiceItem {
  /** the exercise id, with "#<part>" for a part or step */
  readonly id: string;
  readonly ex: string;
  readonly chapter: string;
  readonly kind: string;
  readonly stem: string;
  readonly options: readonly string[];
  readonly right: readonly number[];
  readonly multi: boolean;
  /** an exercise of the learner's sources (cite.sq) keeps its options (Q2/Q6): its form warnings are only notes */
  readonly fromSource: boolean;
  /** the step of a sequential exercise (scenario, tree): the path is graded as a whole */
  readonly step: number | null;
  /** the app shows the options in a new order each time (false: flaw reasons and tree nodes, shown as written) */
  readonly shuffled: boolean;
  /** on the path a learner who answers right walks (a tree node off it is reached only after a mistake) */
  readonly onPath: boolean;
}

const txt = (v: unknown): string => (typeof v === 'string' ? v : '');
const ints = (v: unknown): number[] => (Array.isArray(v) ? v : [v]).filter((x): x is number => Number.isInteger(x) && (x as number) >= 0);

/** every choice of a chapter, in the order of its exercises */
export function choiceItems(chapter: unknown): ChoiceItem[] {
  const c = obj(chapter),
    cid = s(c.id ?? '?'),
    out: ChoiceItem[] = [];
  const push = (
    e: Obj,
    id: string,
    kind: string,
    stem: string,
    options: unknown,
    right: number[],
    multi: boolean,
    step: number | null,
    fixed?: { shuffled?: boolean; onPath?: boolean },
  ): void => {
    const opts = list(options).map(txt);
    const r = right.filter(i => i < opts.length);
    if (opts.length < 2 || !r.length || !opts.every(isStr)) return;
    out.push({
      id,
      ex: s(e.id),
      chapter: cid,
      kind,
      stem,
      options: opts,
      right: r,
      multi,
      fromSource: isObj(e.cite) && e.cite.sq != null,
      step,
      shuffled: fixed?.shuffled ?? true,
      onPath: fixed?.onPath ?? true,
    });
  };
  for (const e of objs(c.exercises)) {
    const id = s(e.id),
      q = [txt(e.q), txt(e.code)].filter(Boolean).join('\n');
    switch (e.type) {
      case 'mcq':
      case 'odd':
      case 'img_reveal':
        push(e, id, s(e.type), q, e.options, ints(e.answer), e.multi === true || Array.isArray(e.answer), null);
        break;
      case 'predict':
        if (Array.isArray(e.options)) push(e, id, 'predict', q, e.options, ints(e.answer), false, null); // outcome is shown only after the answer
        break;
      case 'inquiry': {
        const sc = list(e.scores).map(x => (typeof x === 'number' ? x : -1));
        const top = Math.max(...sc);
        push(
          e,
          id,
          'inquiry',
          q,
          e.options,
          sc.flatMap((x, i) => (x === top ? [i] : [])),
          false,
          null,
        );
        break;
      }
      case 'flaw':
        push(e, `${id}#reason`, 'flaw', [q, ...list(e.lines).map(txt)].join('\n'), e.reasons, ints(e.reason), false, null, {
          shuffled: false,
        });
        break;
      case 'debate':
        objs(e.sides).forEach((sd, i) => {
          push(e, `${id}#side${i + 1}`, 'debate', [q, txt(sd.position)].join('\n'), sd.counters, ints(sd.best), false, null);
        });
        break;
      case 'case':
        objs(e.parts).forEach((p, i) => {
          if (p.type === 'mcq')
            push(
              e,
              `${id}#part${i + 1}`,
              'case',
              [txt(e.q), txt(p.q)].join('\n'),
              p.options,
              ints(p.answer),
              Array.isArray(p.answer),
              null,
            );
        });
        break;
      case 'scenario':
        objs(e.steps).forEach((st, i) => {
          const o = objs(st.options);
          push(
            e,
            `${id}#step${i + 1}`,
            'scenario',
            [txt(st.prompt), txt(st.code)].join('\n'),
            o.map(x => x.text),
            o.flatMap((x, k) => (x.ok === true ? [k] : [])),
            false,
            i,
          );
        });
        break;
      case 'tree': {
        // the right path from start (the options' "to" of the ok option); the other nodes come only after a mistake
        const N = obj(e.nodes),
          path = new Set<string>();
        let at: unknown = e.start;
        while (typeof at === 'string' && at in N && !path.has(at)) {
          path.add(at);
          at = objs(obj(N[at]).options).find(x => x.ok === true)?.to;
        }
        Object.entries(N).forEach(([k, n], i) => {
          const o = objs(obj(n).options);
          push(
            e,
            `${id}#${k}`,
            'tree',
            txt(obj(n).q),
            o.map(x => x.text),
            o.flatMap((x, j) => (x.ok === true ? [j] : [])),
            false,
            i,
            { shuffled: false, onPath: path.has(k) },
          );
        });
        break;
      }
      default:
    }
  }
  return out;
}

/* ---------- the text of an option, measured ---------- */
const esc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RX = new Map<string, RegExp>();
const phraseRe = (p: string): RegExp => {
  let r = RX.get(p);
  if (!r) {
    r = new RegExp(`(?<![\\p{L}\\p{N}])${esc(p)}(?![\\p{L}\\p{N}])`, 'giu');
    RX.set(p, r);
  }
  return r;
};
/** how many times the phrases of a list occur in a text (lower case) */
export const count = (t: string, ps: readonly string[]): number => {
  let n = 0;
  for (const p of ps) n += (t.match(phraseRe(p)) ?? []).length;
  return n;
};
/** the text without its inline marks (bold, italics, code ticks, math dollars) */
export const plain = (t: string): string => t.replace(/\*\*|__|[*_`$]/g, '').trim();
export const words = (t: string): string[] =>
  plain(t)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+(?:[.'’-][\p{L}\p{N}]+)*/gu) ?? [];
/** the words that carry content, in any language: >= 4 letters, or a number */
export const content = (t: string): Set<string> => new Set(words(t).filter(w => w.length >= 4 || /\d/.test(w)));
export const sentences = (t: string): number =>
  plain(t)
    .split(/[.!?;;。]+(?:\s+|$)/u)
    .filter(x => x.trim().length > 1).length;
const grams = (ws: readonly string[], k: number): Set<string> => {
  const g = new Set<string>();
  for (let i = 0; i + k <= ws.length; i++) g.add(ws.slice(i, i + k).join(' '));
  return g;
};
const jaccard = (a: ReadonlySet<string>, b: ReadonlySet<string>): number => {
  if (!a.size && !b.size) return 1;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
};
/** normalised text: lower case, no marks, no punctuation, single spaces */
export const norm = (t: string): string => words(t).join(' ');

/** what the checks and the bots read of a chapter, worked out once */
export interface LeakContext {
  readonly lex: Lexicon | null;
  readonly lang: string;
  /** the k-word runs of the chapter's theory (k = 4 and k = textbook.min) */
  readonly theory4: ReadonlySet<string>;
  readonly theoryRun: ReadonlySet<string>;
  /** the technical terms of the chapter: its concepts' terms, the terms blocks, in lower case */
  readonly terms: readonly string[];
  /** the focus or title of each section, by id */
  readonly focus: ReadonlyMap<string, string>;
}
const CHK = new Map(LEAKS.checks.map(c => [c.id, c]));
export const leakCheck = (id: string): LeakCheck => {
  const c = CHK.get(id);
  if (!c) throw new Error(`leak_rules.ts has no check ${id}`);
  return c;
};
function* textsOf(x: unknown): Generator<string> {
  if (typeof x === 'string') yield x;
  else if (Array.isArray(x)) for (const v of x) yield* textsOf(v);
  else if (isObj(x))
    for (const [k, v] of Object.entries(x)) if (!['t', 'id', 'media', 'activity', 'lang', 'kind'].includes(k)) yield* textsOf(v);
}

export function leakContext(chapter: unknown, lang: string): LeakContext {
  const c = obj(chapter);
  const theory = words(
    objs(c.sections)
      .flatMap(x => [...textsOf(x.blocks)])
      .join(' \n '),
  );
  const terms = new Set<string>();
  for (const k of objs(obj(c.map).concepts))
    for (const t of list(k.terms)) if (isStr(t) && t.trim().length > 1) terms.add(t.trim().toLowerCase());
  for (const x of objs(c.sections))
    for (const b of objs(x.blocks))
      if (b.t === 'terms') for (const it of objs(b.items)) if (isStr(it.term)) terms.add(it.term.trim().toLowerCase());
  return {
    lex: LEXICON[lang] ?? null,
    lang,
    theory4: grams(theory, 4),
    theoryRun: grams(theory, leakCheck('leak.textbook').min ?? 6),
    terms: [...terms],
    focus: new Map(objs(c.sections).map(x => [s(x.id), [txt(x.focus), txt(x.title)].join(' ')])),
  };
}

/** the surface of one option: what a test-wise learner (and a bot) can see without knowing the subject */
export interface Surface {
  readonly chars: number;
  readonly words: number;
  readonly sentences: number;
  readonly hedges: number;
  readonly absolutes: number;
  readonly positives: number;
  readonly balance: number;
  readonly connectives: number;
  readonly numbers: number;
  readonly parens: number;
  readonly examples: number;
  readonly codes: number;
  readonly names: number;
  readonly explains: number;
  readonly finalStop: number;
  readonly terms: number;
  readonly stemOverlap: number;
  /** 0, 4 or textbook.min: the longest run of words shared with the theory, in those steps */
  readonly textbook: number;
  readonly insufficient: number;
}
export function surface(o: string, stem: string, ctx: LeakContext): Surface {
  const lower = plain(o).toLowerCase(),
    ws = words(o),
    L = ctx.lex;
  const n = (ps: readonly string[] | undefined): number => (ps ? count(lower, ps) : 0);
  const stemW = content(stem);
  const run =
    ctx.theoryRun.size && [...grams(ws, leakCheck('leak.textbook').min ?? 6)].some(g => ctx.theoryRun.has(g))
      ? (leakCheck('leak.textbook').min ?? 6)
      : [...grams(ws, 4)].some(g => ctx.theory4.has(g))
        ? 4
        : 0;
  const acr = (o.match(/(?<![\p{L}])[\p{Lu}]{2,}[\p{Lu}\d]*(?![\p{L}])/gu) ?? []).length;
  const names =
    ctx.lang === 'de'
      ? 0
      : (
          plain(o)
            .slice(1)
            .match(/(?<=[\s(])[\p{Lu}][\p{Ll}]{2,}/gu) ?? []
        ).length;
  return {
    chars: plain(o).length,
    words: ws.length,
    sentences: sentences(o),
    hedges: n(L?.hedge),
    absolutes: n(L?.absolute),
    positives: n(L?.positive),
    balance: n(L?.balance),
    connectives: n(L?.connective) + (o.match(/[,;:]/g) ?? []).length,
    numbers: (o.match(/\d+(?:[.,]\d+)?\s?%?/g) ?? []).length,
    parens: (o.match(/\(/g) ?? []).length,
    examples: n(L?.example),
    codes: (o.match(/`[^`]+`/g) ?? []).length,
    names,
    explains: (/\s[—–-]\s|:\s/.test(o) ? 1 : 0) + n(L?.because),
    finalStop: /[.!]\s*$/.test(o.trim()) ? 1 : 0,
    terms: acr + (o.match(/`[^`]+`/g) ?? []).length + ctx.terms.filter(t => count(lower, [t]) > 0).length,
    stemOverlap: [...content(o)].filter(w => stemW.has(w)).length,
    textbook: run,
    insufficient: n(L?.insufficient),
  };
}

/* ---------- the checks of one choice ---------- */
export interface LeakIssue {
  readonly rule: string;
  readonly at: string;
  readonly message: string;
}
const only = (fs: readonly Surface[], right: readonly number[], k: keyof Surface): boolean =>
  right.length === 1 && fs.every((f, i) => (right.includes(i) ? f[k] > 0 : f[k] === 0)) && fs.length > 2;
const MARKS: readonly [keyof Surface, string][] = [
  ['parens', 'a parenthesis'],
  ['examples', 'an example ("e.g.")'],
  ['numbers', 'a number'],
  ['codes', 'a code span'],
  ['finalStop', 'a final full stop'],
];

export function itemIssues(it: ChoiceItem, ctx: LeakContext): LeakIssue[] {
  const out: LeakIssue[] = [];
  const add = (rule: string, message: string): void => {
    out.push({ rule, at: it.id, message });
  };
  const ns = it.options.map(norm);
  // "the same" keeps the punctuation (`:x` and `@x` differ in code); only case, spaces, marks and a final stop are ignored
  // an option with code is compared as written (`x_y` and `xy`, `a*b` and `ab` differ)
  const same = it.options.map(o =>
    o.includes('`') ? o.replace(/\s+/g, ' ').trim() : plain(o).toLowerCase().replace(/\s+/g, ' ').replace(/[.!]$/, '').trim(),
  );
  // Q23: the same option twice
  for (let i = 0; i < ns.length; i++)
    for (let j = i + 1; j < ns.length; j++)
      if (same[i] && same[i] === same[j]) add('leak.same', `options ${i + 1} and ${j + 1} say the same thing ("${it.options[i] ?? ''}")`);
      else {
        const a = new Set(words(it.options[i] ?? '')),
          b = new Set(words(it.options[j] ?? ''));
        if (Math.min(a.size, b.size) >= 4 && jaccard(a, b) >= (leakCheck('leak.near').ratio ?? 1))
          add('leak.near', `options ${i + 1} and ${j + 1} are near copies: make them differ in the idea, not in a word or two`);
        else if (!it.multi && ns[i] && ns[j] && Math.min(a.size, b.size) >= (leakCheck('leak.subset').min ?? 3)) {
          const [sh, lo] = (ns[i] ?? '').length <= (ns[j] ?? '').length ? [i, j] : [j, i];
          if ((' ' + (ns[lo] ?? '') + ' ').includes(' ' + (ns[sh] ?? '') + ' '))
            add('leak.subset', `option ${lo + 1} contains option ${sh + 1} word for word: one of them is the key or both are right`);
        }
      }
  // Q28/Q29/Q41: options that point at others by place
  const L = ctx.lex;
  const posAll = [...new Set([...(L?.position ?? []), ...(LEXICON.en?.position ?? [])])];
  // "A and B" is a place only when the question names no A, B, … of its own (statements, files, sets labelled by letters)
  const lettered = /(?<![\p{L}])[A-F](?![\p{L}])/u.test(it.stem);
  const byLetter = (p: string): boolean => /(?<![\p{L}\p{N}])[\p{L}\d](?![\p{L}\p{N}])/u.test(p);
  const phrases = lettered ? posAll.filter(p => !byLetter(p)) : posAll;
  it.options.forEach((o, i) => {
    if (
      count(plain(o).toLowerCase(), phrases) ||
      (!lettered && /^\s*(?:both|neither)\s+[A-D]\b|\b[A-D]\s+(?:and|&)\s+[A-D]\b/.test(plain(o)))
    )
      add(
        'leak.position',
        `option ${i + 1} ("${o}") points at other options by place, but the options are shuffled: write out what it means`,
      );
  });
  if (it.fromSource || it.options.length < 3) return out;
  const fs = it.options.map(o => surface(o, it.stem, ctx));
  const r = it.right;
  if (r.length !== 1) return out;
  const ri = r[0] ?? 0,
    me = fs[ri],
    others = fs.filter((_, i) => i !== ri);
  if (!me) return out;
  // Q01 / Q02: length
  const maxO = Math.max(...others.map(f => f.chars)),
    minO = Math.min(...others.map(f => f.chars));
  if (me.chars >= (leakCheck('leak.longest').ratio ?? 9) * maxO && me.chars - maxO >= 15)
    add(
      'leak.longest',
      `the right option is by far the longest (${me.chars} characters, the others <= ${maxO}): shorten it or give the wrong ones the same care`,
    );
  if (minO >= 12 && me.chars <= (leakCheck('leak.shortest').ratio ?? 0) * minO)
    add('leak.shortest', `the right option is by far the shortest (${me.chars} characters, the others >= ${minO})`);
  // Q03 / Q04
  if ((me.sentences >= 2 && others.every(f => f.sentences < 2)) || (me.explains > 0 && others.every(f => f.explains === 0)))
    add(
      'leak.sentences',
      'only the right option explains itself (a second sentence, a dash or colon, "because"): explain in the why, or give every option the same shape',
    );
  // Q15–Q17: one surface mark only the key has
  for (const [k, what] of MARKS) if (only(fs, r, k)) add('leak.unique', `only the right option has ${what}`);
  // Q09 / Q10 / Q11
  if (
    me.hedges > 0 &&
    others.every(f => f.hedges === 0) &&
    others.filter(f => f.absolutes > 0).length >= Math.max(1, others.length - 1) &&
    me.absolutes === 0
  )
    add(
      'leak.hedge',
      'the right option is the only careful one while the wrong ones say always / never: give some wrong options care and the key some firmness',
    );
  // Q12
  const minStem = leakCheck('leak.stem').min ?? 2;
  if (me.stemOverlap >= minStem && others.every(f => f.stemOverlap === 0))
    add(
      'leak.stem',
      `only the right option repeats words of the question (${me.stemOverlap}): reword it or let the wrong ones use the question's words too`,
    );
  // Q13
  const run = leakCheck('leak.textbook').min ?? 6;
  if (me.textbook >= run && others.every(f => f.textbook === 0))
    add(
      'leak.textbook',
      `the right option copies ${run}+ words of the lesson's text while no wrong one echoes it: paraphrase it (recognising a sentence is not understanding it)`,
    );
  // Q05
  const tmin = leakCheck('leak.terms').min ?? 2;
  if (me.terms - Math.max(...others.map(f => f.terms)) >= tmin)
    add('leak.terms', `the right option carries ${me.terms} technical terms, every other at most ${Math.max(...others.map(f => f.terms))}`);
  return out;
}

/* ---------- the checks of a chapter ---------- */
/** the word banks of a chapter's exercises: a cloze bank and picture labels have plausible extra words (Q68) */
function bankIssues(c: Obj): LeakIssue[] {
  const out: LeakIssue[] = [];
  for (const e of objs(c.exercises)) {
    const id = s(e.id);
    if (e.type === 'cloze' && Array.isArray(e.bank) && !list(e.bank).filter(isStr).length) {
      const blanks = (txt(e.text).match(/\[\[[^\]]+\]\]/g) ?? []).length;
      out.push({
        rule: 'leak.bank',
        at: id,
        message: `the word bank has no extra word, so ${blanks > 1 ? 'the last blank is' : 'the blank is'} given away: add plausible wrong words`,
      });
    }
    if ((e.type === 'img_drag' || e.type === 'img_select') && !list(e.distractors).filter(isStr).length)
      out.push({
        rule: 'leak.bank',
        at: id,
        message: 'the labels to place have no distractor: the last label is given away; add plausible wrong labels (distractors)',
      });
  }
  return out;
}

/** Q87: the answer of one exercise written in the question of another; Q96: two exercises that ask the same thing */
function crossIssues(c: Obj, items: readonly ChoiceItem[]): LeakIssue[] {
  const out: LeakIssue[] = [];
  const exs = objs(c.exercises);
  const stems = exs.map(e => ({
    id: s(e.id),
    type: s(e.type),
    n: ' ' + norm([txt(e.q), txt(e.text).replace(/\[\[[^\]]*\]\]/g, ' … '), txt(e.code)].join(' ')) + ' ',
  }));
  const min = leakCheck('leak.cross').min ?? 4;
  const seen = new Set<string>();
  for (const it of items) {
    if (it.step != null || it.kind === 'odd') continue;
    for (const ri of it.right) {
      const a = norm(it.options[ri] ?? '');
      if (a.split(' ').length < min) continue;
      for (const o of stems)
        if (o.id !== it.ex && o.n.includes(' ' + a + ' ') && !seen.has(it.ex + '>' + o.id)) {
          seen.add(it.ex + '>' + o.id);
          out.push({
            rule: 'leak.cross',
            at: it.ex,
            message: `its answer ("${it.options[ri] ?? ''}") is written in the question of ${o.id}`,
          });
        }
    }
  }
  const ratio = leakCheck('leak.twin').ratio ?? 1;
  const g = stems.map(x => grams(x.n.trim().split(' '), 3));
  for (let i = 0; i < stems.length; i++)
    for (let j = i + 1; j < stems.length; j++) {
      const a = g[i],
        b = g[j],
        x = stems[i],
        y = stems[j];
      if (!a || !b || !x || !y) continue;
      if (a.size >= 6 && b.size >= 6 && x.type === y.type && jaccard(a, b) >= ratio)
        out.push({
          rule: 'leak.twin',
          at: x.id,
          message: `asks nearly the same question as ${y.id}: vary the case, not a word`,
        });
    }
  return out;
}

/** every leak issue of one chapter (lang: the language of its text) */
export function leakIssues(chapter: unknown, lang: string): LeakIssue[] {
  const c = obj(chapter),
    ctx = leakContext(c, lang),
    items = choiceItems(c);
  return [...items.flatMap(it => itemIssues(it, ctx)), ...bankIssues(c), ...crossIssues(c, items)];
}

/** Q113: a translation lengthens the key much more than the wrong options */
export function translationIssues(src: unknown, tr: unknown, loc: string): LeakIssue[] {
  const a = choiceItems(src),
    b = new Map(choiceItems(tr).map(x => [x.id, x]));
  const ratio = leakCheck('leak.translation').ratio ?? 9,
    out: LeakIssue[] = [];
  for (const it of a) {
    const t = b.get(it.id);
    if (!t || t.options.length !== it.options.length || it.right.length !== 1) continue;
    const g = it.options.map((o, i) => plain(t.options[i] ?? '').length / Math.max(1, plain(o).length));
    const ri = it.right[0] ?? 0,
      rest = g.filter((_, i) => i !== ri);
    const mean = rest.reduce((x, y) => x + y, 0) / Math.max(1, rest.length);
    if ((g[ri] ?? 0) >= ratio * mean && plain(t.options[ri] ?? '').length - plain(it.options[ri] ?? '').length * mean >= 20)
      out.push({
        rule: 'leak.translation',
        at: `translations/${loc}/${it.id}`,
        message: `the ${loc} translation lengthens the right option ×${(g[ri] ?? 0).toFixed(2)}, the others ×${mean.toFixed(2)}: translate, do not explain`,
      });
  }
  return out;
}

/** The gate's switch as the checks read it: LEAKS.enforced (the unit tests of the gate turn it on for themselves). */
export const leakGate: { enforced: boolean } = { enforced: LEAKS.enforced };

/** whether a pack's leak errors are errors: the gate is on (leakGate), and the pack is built since LEAKS.since and Claude- or Gemini-made, or coming through the connector
    (fresh); older packs get warnings, so no existing bank disappears */
export function leaksHard(pack: unknown, fresh = false): boolean {
  if (!leakGate.enforced) return false;
  const p = obj(pack),
    auth = obj(obj(p.subject).authoring);
  const built = !p.builtAt || s(p.builtAt) >= LEAKS.since;
  const by = auth.by ?? (p.generatedBy === 'gemini' ? 'gemini' : undefined); // the app's Gemini generator marks its packs generatedBy
  return built && (fresh || ((by === 'claude' || by === 'gemini') && !!p.builtAt));
}
type Put = (i: LeakIssue, where: string) => void;
const putter =
  (hard: boolean, E: string[], W: string[]): Put =>
  (i, where) => {
    (leakCheck(i.rule).level === 'error' && hard ? E : W).push(`${where}${i.at}: [${i.rule}] ${i.message}`);
  };
/** the leak issues of a translation's chapters (in its own language) and against the pack's chapters (Q113) */
function translationLeaks(loc: string, chapters: readonly Obj[], source: ReadonlyMap<unknown, Obj>, put: Put): void {
  for (const c of chapters) {
    for (const i of leakIssues(c, loc.split('-')[0] ?? loc)) put(i, `translations/${loc}/`);
    const src = source.get(c.id);
    if (src) for (const i of translationIssues(src, c, loc)) put(i, '');
  }
}

/** a text as the term drill compares answers: no accents, no case, only letters and digits */
const key = (t: string): string =>
  plain(t)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
/** a translation's glossary cards (its own words over the pack's cards, the pack's where it has none) as chapters */
function translatedGlossary(pack: unknown, tr: unknown): Obj[] {
  const own = obj(obj(pack).glossary);
  if (!objs(own.entries).length || !objs(obj(tr).entries).length) return [];
  return glossaryChapters({ entries: lexiconOf({ glossary: own }, tr, false).entries });
}
/** The glossary's cards as chapters of their own (docs/GLOSSARY.md "Quality of the drills"), so the checks of a lesson's
    exercises read a card's drills the same way: each drill with options an mcq, the card's summary and explanation its
    theory, its term and aliases its terms. One chapter per card: a drill's answer may name another card. */
export function glossaryChapters(glossary: unknown): Obj[] {
  return objs(obj(glossary).entries).map(e => {
    const id = `glossary/${s(e.id ?? '?')}`;
    return {
      id,
      sections: [{ id, blocks: [{ t: 'p', md: [txt(e.short), txt(e.explain)].join('\n\n') }] }],
      map: { concepts: [{ terms: [e.term, ...list(e.aliases)].filter(isStr) }] },
      exercises: objs(e.drills).map((d, i) => {
        const options = list(d.options).filter(isStr);
        // the answer found the way the drill grades it: accents, case, spaces and punctuation do not count
        const a = key(txt(d.a));
        return options.length
          ? { id: `${id}#${String(i)}`, type: 'mcq', q: txt(d.q), options, answer: options.findIndex(o => key(o) === a) }
          : { id: `${id}#${String(i)}`, type: 'short', q: txt(d.q) };
      }),
    };
  });
}

/** the pack's leak issues as errors and warnings (leaksHard decides the level); translations stored inline are checked
    here, translation files by checkTranslationLeaks when they are checked */
export function checkLeaks(pack: unknown, opts: { fresh?: boolean } = {}): { errors: string[]; warnings: string[] } {
  const p = obj(pack),
    own = txt(obj(p.subject).language) || 'en';
  const E: string[] = [],
    W: string[] = [];
  const put = putter(leaksHard(p, opts.fresh === true), E, W);
  const chapters = objs(p.chapters);
  for (const c of chapters) for (const i of leakIssues(c, own)) put(i, i.at.startsWith(s(c.id)) ? '' : `${s(c.id)}: `);
  // the glossary cards' drills follow the switch of the glossary rule too (switches.ts RULE_SWITCHES.glossary)
  const gput = ruleGate.glossary ? put : putter(false, E, W);
  for (const c of glossaryChapters(p.glossary)) for (const i of leakIssues(c, own)) gput(i, '');
  const byId = new Map(chapters.map(c => [c.id, c]));
  for (const [loc, t] of Object.entries(obj(p.translations))) {
    translationLeaks(loc, objs(obj(t).chapters), byId, put);
    for (const c of translatedGlossary(p, obj(t).glossary))
      for (const i of leakIssues(c, loc.split('-')[0] ?? loc)) gput(i, `translations/${loc}/`);
  }
  return { errors: E, warnings: W };
}

/** the leak issues of one translation file (noema-translation) against its pack, at the pack's level */
export function checkTranslationLeaks(
  tr: unknown,
  pack: unknown,
  opts: { fresh?: boolean } = {},
): { errors: string[]; warnings: string[] } {
  const E: string[] = [],
    W: string[] = [];
  const t = obj(tr),
    loc = txt(t.locale) || '?',
    put = putter(leaksHard(pack, opts.fresh === true), E, W);
  translationLeaks(loc, objs(t.chapters), new Map(objs(obj(pack).chapters).map(c => [c.id, c])), put);
  const gput = ruleGate.glossary ? put : putter(false, E, W);
  for (const c of translatedGlossary(pack, t.glossary))
    for (const i of leakIssues(c, loc.split('-')[0] ?? loc)) gput(i, `translations/${loc}/`);
  return { errors: E, warnings: W };
}
