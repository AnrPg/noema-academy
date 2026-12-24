/**
 * Exercises made from stored data (engine/langcore.js; docs/LANGUAGES.md §6.7 generators) — every answer comes from the course
 * files: a function's exercises from its generators, built sentences checked, word items, the lesson check.
 *
 * GEN is the generator registry, the extension point of the later sections: each section adds its exercise types with
 * registerGenerators({type: ctx => items}) when its module loads (GEN.paradigm = …), keeping exercises() one place. A type
 * built in here comes first; a registered type next; 'quiz' last.
 */
import { canon, joinTokens, nfc, shuffled, stripMarks, uniqStr } from './lang-basics.ts';
import { lessonFunctions } from './lang-course.ts';
import { autoGenerators } from './lang-grammar-auto.ts';
import { cellLabel, GENDER_WORD, variantLabel } from './lang-labels.ts';
import { known } from './lang-learner.ts';
import { selectSentences, type Selected } from './lang-sentences.ts';
import { lcU } from './lang-text.ts';
import type { Course, CourseLang, GrammarFile, Generator, Known, KnownIds, Learner, Rng, Sentence, Token } from './lang-types.ts';

/** An exercise item (§6.7): {type:'choose', kind, prompt, ask, options, answer, why} · {type:'build', kind, source?, change?, tiles,
 *  answers, punct, gloss} · the later sections' types. */
export type ExerciseItem = Record<string, unknown>;
/** What a generator gets: the course, the learner, the language, the function and its file, the generator, what is known,
 *  the random source, the sentences it may use (bank()), the size and the unknown words a sentence may have (U, D20). */
export interface GenContext {
  C: Course;
  L: Learner;
  code: string;
  fid: string;
  g: GrammarFile;
  gen: Generator;
  k: Known;
  K: KnownIds;
  rng: Rng;
  bank: () => (Sentence & { unknown: string[] })[];
  max: number;
  U: 0 | 'auto';
}
export type GeneratorFn = (ctx: GenContext) => ExerciseItem[] | null | undefined;

/** Generator registry: each section adds its exercise types here (GEN.paradigm = ctx => items), keeping exercises() one place. */
export const GEN: Record<string, GeneratorFn> = {};
/** Adds a section's generators to GEN (a later registration of a type replaces the earlier one, as an assignment would). */
export function registerGenerators(gens: Readonly<Record<string, GeneratorFn>>): void {
  Object.assign(GEN, gens);
}

/** The pieces of a sentence a learner puts in order: its written words (a word with attached prefixes stays one tile). */
export const sentenceTiles = (s: { tokens?: Token[] }): string[] => (s.tokens || []).filter(k => !k.p).map(k => k.t);
export const endPunct = (s: { tokens?: Token[] }): string => {
  const toks = s.tokens || [];
  const last = toks[toks.length - 1];
  return last && last.p === true ? last.t : '';
};
export const cmpText = (_code: string, t: unknown): string =>
  nfc(t)
    .replace(/[\p{P}\s]+/gu, ' ')
    .trim()
    .toLowerCase();
/** A wrong tile for a sentence: another form of one of its inflected words (never a form that is in the sentence). */
export function wrongTile(C: Course, code: string, s: { tokens?: Token[] }, rng: Rng): string | null {
  const X = C.lang[code] as CourseLang,
    used = new Set(sentenceTiles(s).map(nfc)),
    cands: string[] = [];
  for (const k of s.tokens || []) {
    if (k.p || !k.l || !k.f) continue;
    const lx = X.lex[k.l];
    if (!lx) continue;
    for (const f of Object.values(lx.forms || {}))
      if (!used.has(nfc(f)) && stripMarks(code, f).toLowerCase() !== stripMarks(code, k.t).toLowerCase()) cands.push(f);
  }
  const u = uniqStr(cands);
  return u.length ? (u[Math.floor(rng() * u.length)] ?? null) : null;
}

const SKIP_CELL = /(^|;)(PFX|ALT|SEP)(;|$)/;
const DEFAULT_GENS: Generator[] = [{ type: 'sentence_meaning' }, { type: 'build_sentence' }, { type: 'transform' }];

export interface ExerciseOptions {
  k?: Known | null;
  rng?: Rng;
  max?: number;
  auto?: boolean;
  strictKnown?: boolean;
}
/** Items for one grammar function in one language, from its generators. opts: {k (known), rng, max = 12}.
    Item kinds: {type:'choose', kind, prompt, ask, options, answer, why} · {type:'build', kind, source?, change?, tiles, answers, punct, gloss}. */
export function exercises(C: Course, L: Learner, code: string, fid: string, opts: ExerciseOptions = {}): ExerciseItem[] {
  const X = C.lang[code];
  if (!X) throw new TypeError(`unknown language ${code}`);
  const g = X.grammar[fid],
    rng = opts.rng || Math.random,
    max = opts.max ?? 12;
  if (!g || (g.status === 'absent' && !(g.quiz || []).length)) return [];
  const k = opts.k || known(C, L, code),
    K = k.R;
  const gens0 = g.generators && g.generators.length ? g.generators : DEFAULT_GENS;
  const gens = opts.auto ? gens0.concat(autoGenerators(C, code, fid, gens0)) : gens0; // P5: the types its data allows (grammar lane, function page, session)
  const fnsOf = (gen: Generator): string[] => gen.bank?.functions || [fid];
  // the sentences a generator draws on: by functions (default: this one) or by frames (for points no word shows, e.g. a verbless “to be”)
  const U = opts.strictKnown ? 0 : 'auto'; // D20: up to ⌈30 %⌉ unknown words (marked 🆕); strictKnown: only known words
  const bankFor = (gen: Generator): Selected[] => {
    const frames = gen.bank?.frames;
    return frames
      ? selectSentences(C, code, { known: K, maxUnknown: U }).filter(s => frames.includes(String(s.frame)))
      : selectSentences(C, code, { known: K, functions: fnsOf(gen), maxUnknown: U });
  };
  const pools: ExerciseItem[][] = [];
  for (const gen of gens) {
    const items: ExerciseItem[] = [];
    if (['inflect', 'principal_parts'].includes(gen.type)) {
      for (const lx of Object.values(X.lex)) {
        if (
          !K.has(lx.id) ||
          (gen.pos && lx.pos !== gen.pos) ||
          (gen.class && lx.class !== gen.class) ||
          (gen.lemmas && !gen.lemmas.includes(lx.id)) ||
          (gen.exclude || []).includes(lx.id)
        )
          continue;
        const gc = gen.concepts;
        if (gc && !(lx.senses || []).some(c => gc.some(p => c.startsWith(p)))) continue;
        if (lx.separable && !gen.lemmas) continue; // a separable verb's stem alone is not its whole form (komme … an)
        const forms = lx.forms || {},
          cells = (gen.cells || Object.keys(forms).filter(c => !SKIP_CELL.test(c))).filter(c =>
            Object.keys(forms).some(x => canon(x) === canon(c)),
          );
        for (const c of cells) {
          const key = Object.keys(forms).find(x => canon(x) === canon(c)) as string,
            ans = forms[key] as string;
          const alsoRight = new Set([ans, ...((lx.formsAlt || {})[key] || [])].map(f => stripMarks(code, nfc(f)).toLowerCase())); // e.g. Onkel / Onkels
          const wrong = uniqStr(
            Object.entries(forms)
              .filter(([c2, f]) => !SKIP_CELL.test(c2) && !alsoRight.has(stripMarks(code, nfc(f)).toLowerCase()))
              .map(([, f]) => f),
          ); // a spelling variant is never offered as wrong
          if (!wrong.length || (key === Object.keys(forms).find(x => forms[x] === lx.lemma) && cells.length > 1)) continue; // asking for the lemma itself teaches nothing
          items.push({
            type: 'choose',
            kind: 'inflect',
            fn: fid,
            lang: code,
            lex: lx.id,
            prompt: lx.lemma,
            ask: cellLabel(c),
            cell: canon(c),
            options: shuffled([ans, ...shuffled(wrong, rng).slice(0, 3)], rng),
            answer: ans,
            why: `${lx.lemma} — ${cellLabel(c)}: ${ans}`,
          });
        }
      }
    } else if (gen.type === 'gender_article') {
      for (const lx of Object.values(X.lex)) {
        const gc = gen.concepts;
        if (
          !K.has(lx.id) ||
          lx.pos !== 'NOUN' ||
          !GENDER_WORD[String(lx.gender)] ||
          lx.class === 'plt' ||
          (gc && !(lx.senses || []).some(c => gc.some(p => c.startsWith(p))))
        )
          continue;
        const gw = String(GENDER_WORD[String(lx.gender)]);
        if (code === 'de') {
          const a = ({ MASC: 'der', FEM: 'die', NEUT: 'das' } as Record<string, string>)[String(lx.gender)],
            f = lx.forms || {},
            after = f[String(Object.keys(f).find(x => canon(x) === canon('N;NOM;SG;DEF')))] || lx.lemma;
          items.push({
            type: 'choose',
            kind: 'gender',
            fn: fid,
            lang: code,
            lex: lx.id,
            prompt: lx.lemma,
            ask: lcU('lc.ui.ask.article'),
            options: ['der', 'die', 'das'],
            answer: a,
            why: `${String(a)} ${after} (${gw})`, // i18n-ignore (German words, a cell)
          });
        } else {
          const opts2 = (code === 'ar' || code === 'he' ? ['MASC', 'FEM'] : ['MASC', 'FEM', 'NEUT']).map(x => GENDER_WORD[x]);
          items.push({
            type: 'choose',
            kind: 'gender',
            fn: fid,
            lang: code,
            lex: lx.id,
            prompt: lx.lemma,
            ask: lcU('lc.ui.ask.gender'),
            options: opts2,
            answer: GENDER_WORD[String(lx.gender)],
            why: `${lx.lemma}: ${gw}`,
          });
        }
      }
    } else if (gen.type === 'measure_word') {
      const clf = Object.values(X.lex).filter(x => x.pos === 'CLF'),
        knownClf = clf.filter(x => K.has(x.id)).map(x => x.lemma),
        allClf = clf.map(x => x.lemma);
      for (const lx of Object.values(X.lex)) {
        const ms = lx.measure || [];
        const ans = ms[0];
        if (!K.has(lx.id) || lx.pos !== 'NOUN' || ans === undefined) continue;
        const wrong = (knownClf.length >= 3 ? knownClf : allClf).filter(m => !ms.includes(m) && m !== '个'); // 个 is never offered as wrong: it is often heard with anything
        if (wrong.length < 1) continue;
        items.push({
          type: 'choose',
          kind: 'measure',
          fn: fid,
          lang: code,
          lex: lx.id,
          prompt: lx.lemma,
          ask: lcU('lc.ui.ask.measureWord'),
          options: shuffled([ans, ...shuffled(wrong, rng).slice(0, 3)], rng).map(m => '一' + m),
          answer: '一' + ans,
          why: `一${ms.join(' / 一')}${lx.lemma}`, // i18n-ignore (Chinese words)
        });
      }
    } else if (gen.type === 'sentence_meaning') {
      const ss = bankFor(gen);
      const all = selectSentences(C, code, { known: K, maxUnknown: U });
      // two sentences mean the same when their words stand for the same concepts (再见 / 拜拜, 你 / 您): never offer one as a wrong meaning of the other
      const ck = new Map<string, string>(),
        conceptKey = (o: Selected): string => {
          let v = ck.get(o.id);
          if (v === undefined) {
            v = o.req
              .map(l => (X.lex[l]?.senses || [])[0] || l)
              .sort()
              .join('|');
            ck.set(o.id, v);
          }
          return v;
        }; // computed once per sentence
      for (const s of ss.length > max * 3 + 30 ? shuffled(ss, rng).slice(0, max * 3 + 30) : ss) {
        // a big bank: a sample is enough (the pool is cut to max anyway)
        const key = conceptKey(s);
        const others = shuffled(
          all.filter(o => o.id !== s.id && o.gloss !== s.gloss && conceptKey(o) !== key),
          rng,
        );
        const near = others.filter(o => o.req.some(l => s.req.includes(l))),
          wrong = uniqStr([...near, ...others].map(o => o.gloss)).slice(0, 3);
        if (wrong.length < 2) continue;
        items.push({
          type: 'choose',
          kind: 'meaning',
          fn: fid,
          lang: code,
          sentence: s.id,
          prompt: s.text,
          ask: lcU('lc.ui.ask.meaning'),
          options: shuffled([s.gloss, ...wrong], rng),
          answer: s.gloss,
          why: s.gloss,
          unknown: s.unknown,
        });
      }
    } else if (gen.type === 'build_sentence' || gen.type === 'word_order') {
      for (const s of bankFor(gen)) {
        const tiles = sentenceTiles(s);
        if (tiles.length < 2) continue;
        const wt = wrongTile(C, code, s, rng);
        items.push({
          type: 'build',
          kind: 'build',
          fn: fid,
          lang: code,
          sentence: s.id,
          gloss: s.gloss,
          tiles: shuffled(wt ? [...tiles, wt] : tiles, rng),
          size: tiles.length,
          answers: [s.text, ...(s.alts || [])],
          punct: endPunct(s),
          why: s.text,
          unknown: s.unknown,
        });
      }
    } else if (gen.type === 'transform') {
      const want = gen.bank?.variant,
        frames = gen.bank?.frames;
      for (const s2 of selectSentences(C, code, { known: K, functions: gen.bank?.functions ? fnsOf(gen) : [], maxUnknown: U })) {
        if (!s2.variantOf || (want && !(want in (s2.variant || {}))) || (frames && !frames.includes(String(s2.frame)))) continue;
        const s1 = X.sentenceById[s2.variantOf];
        if (!s1 || s1.req.filter(l => !K.has(l)).length > (U === 'auto' ? s1.cap : 0)) continue;
        if (!gen.bank?.functions && !frames && !(s2.functions || []).includes(fid) && !(s1.functions || []).includes(fid)) continue;
        const tiles = sentenceTiles(s2),
          extra = sentenceTiles(s1).filter(t => !tiles.includes(t));
        items.push({
          type: 'build',
          kind: 'transform',
          fn: fid,
          lang: code,
          sentence: s2.id,
          source: s1.text,
          sourceGloss: s1.gloss,
          change: variantLabel(s2.variant),
          gloss: s2.gloss,
          tiles: shuffled([...tiles, ...extra.slice(0, 1)], rng),
          size: tiles.length,
          answers: [s2.text, ...(s2.alts || [])],
          punct: endPunct(s2),
          why: s2.text,
          unknown: [...new Set([...s2.unknown, ...s1.req.filter(l => !K.has(l))])],
        });
      }
    } else if (GEN[gen.type]) {
      // generators added by later sections (P4–P9): GEN[type](ctx) → items
      const run = GEN[gen.type] as GeneratorFn;
      items.push(...(run({ C, L, code, fid, g, gen, k, K, rng, bank: () => bankFor(gen), max, U }) || []));
    } else if (gen.type === 'quiz') {
      for (const q of g.quiz || [])
        items.push({
          type: 'choose',
          kind: 'quiz',
          fn: fid,
          lang: code,
          prompt: q.q,
          ask: '',
          options: shuffled(q.options, rng),
          answer: q.answer,
          why: q.why,
        });
    }
    if (items.length) pools.push(shuffled(items, rng));
  }
  return roundRobin(pools, max);
}
/** Takes from the pools in turn, so a short set still has every kind. */
function roundRobin<T>(pools: T[][], max: number): T[] {
  const out: T[] = [];
  let i = 0;
  while (out.length < max && pools.some(p => p.length)) {
    const p = pools[i++ % pools.length] as T[];
    const x = p.shift();
    if (x !== undefined) out.push(x);
  }
  return out;
}
/** Is a built sentence right? (the tiles in order vs the sentence and its alternatives) */
export function checkBuilt(
  C: Course,
  code: string,
  item: { join?: string; answers: readonly string[] },
  tiles: readonly string[],
): boolean {
  const X = C.lang[code] as CourseLang,
    how = item.join || X.language.tokenJoin,
    text = joinTokens(
      tiles.map(t => ({ t })),
      how,
    );
  // a language written without spaces (Chinese): the punctuation inside the sentence (，、) is no tile, so it must not leave a space
  const key = (s: string): string => (how === 'none' ? cmpText(code, s).replace(/\s+/g, '') : cmpText(code, s));
  return item.answers.some(a => key(a) === key(text));
}
/** Recognition items for words: the word → its meaning (distractors: other words of the same lesson/node first). */
export function wordItems(C: Course, L: Learner, code: string, lexIds: readonly string[], opts: { rng?: Rng } = {}): ExerciseItem[] {
  const X = C.lang[code] as CourseLang,
    rng = opts.rng || Math.random,
    lex = (id: string) => X.lex[id] as NonNullable<CourseLang['lex'][string]>,
    gl = (id: string): string | undefined => {
      const c = (lex(id).senses || [])[0];
      return c ? C.concepts[c]?.gloss : lex(id).role || '';
    };
  return lexIds
    .filter(id => (lex(id).senses || []).length)
    .map(id => {
      const mine = lex(id).senses || [];
      const pool = uniqStr(
        [...lexIds, ...Object.keys(X.lex)]
          .filter(x => x !== id && (lex(x).senses || []).length && !(lex(x).senses || []).some(s => mine.includes(s)))
          .map(gl),
      ).filter(g => g && g !== gl(id));
      return {
        type: 'choose',
        kind: 'word',
        lang: code,
        lex: id,
        prompt: lex(id).lemma,
        ask: lcU('lc.ui.ask.meaning'),
        options: shuffled([gl(id), ...pool.slice(0, 3)], rng),
        answer: gl(id),
        why: `${lex(id).lemma} — ${String(gl(id))}`,
      };
    });
}
/** The lesson check (§6.7): n items mixing the lesson's words and its functions, in one language. */
export function lessonCheck(
  C: Course,
  L: Learner,
  code: string,
  nid: string,
  opts: { rng?: Rng; size?: number; k?: Known | null } = {},
): ExerciseItem[] {
  const rng = opts.rng || Math.random,
    size = opts.size || 10,
    k = opts.k || known(C, L, code);
  const words = shuffled(wordItems(C, L, code, C.lang[code]?.byNode[nid] || [], { rng }), rng);
  const fx = lessonFunctions(C, code, nid).map(f => exercises(C, L, code, f, { k, rng, max: size }));
  return roundRobin(
    [words, ...fx].filter(p => p.length),
    size,
  );
}
