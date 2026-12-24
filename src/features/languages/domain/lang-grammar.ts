/**
 * P5 — the grammar lane (engine/langcore.js §P5, lines ~1910–2422; docs/LANGUAGES.md §6.3, §6.4, §7.3, §7.5): paradigm tables,
 * analysis, morphemes, roots and patterns, agreement, contrasts, roles, glosses, proofreading, joining.
 *
 * Every answer comes from the course files: the lexemes' forms and features, the bank's tokens and variant pairs. Item types:
 *   {type:'table'}      paradigm — rows [{cell, label, form, hidden, options, accept}]
 *   {type:'slots'}      analyze (layout 'rows': one choice per dimension, `combos` = the accepted combinations) · agree · parse ·
 *                       gloss (layout 'inline': one unit per word)
 *   {type:'proofread'}  units, wrongAt, fix {options, accept}
 *   {type:'contrast'}   a meaning → one of the sentences of a variant group
 *   {type:'morph'} / {type:'combine'}   tiles like 'build' (checkBuilt), morph joined without spaces (join: 'none')
 * The generators join GEN through registerGenerators when this module loads; what the core needs earlier (the auto types, the
 * bank types) is in lang-grammar-auto.ts.
 */
import { textOf } from '../../../kernel/text.ts';
import { canon, capFirst, cellParts, decapFirst, joinTokens, nfc, shuffled, stripMarks, uniqStr } from './lang-basics.ts';
import { lessonFunctions } from './lang-course.ts';
import {
  cmpText,
  endPunct,
  exercises,
  type ExerciseItem,
  type GenContext,
  registerGenerators,
  sentenceTiles,
  wrongTile,
} from './lang-exercises.ts';
import { autoGenerators, P5_TYPES, patternOf, POS_OF_TAG, rootOf } from './lang-grammar-auto.ts';
import { cellLabel, OWNER, TAG_LABEL, variantLabel } from './lang-labels.ts';
import { functionState, known } from './lang-learner.ts';
import { feasibility, type Feasibility } from './lang-sentences.ts';
import { lcLabels, lcOr, lcU, lcX } from './lang-text.ts';
import type { Course, CourseLang, Known, KnownIds, Learner, Lexeme, Rng, Sentence, Token } from './lang-types.ts';

export { autoGenerators, P5_TYPES };

/* i18n-ignore-start — tags, dimension ids (their words: TAG_LABEL, POS_LABEL, DIM_TITLE) */
/** The parts of speech (Universal Dependencies) in words (keys lc.expl.pos.<POS>). */
export const POS_LABEL = lcLabels(
  Object.fromEntries(
    ['NOUN', 'PROPN', 'VERB', 'AUX', 'ADJ', 'DET', 'PRON', 'ADP', 'ADV', 'PART', 'CCONJ', 'SCONJ', 'NUM', 'CLF', 'INTJ'].map(t => [
      t,
      'lc.expl.pos.' + t,
    ]),
  ),
);
const POS_ORDER = Object.keys(POS_LABEL);
const DIMS: readonly (readonly [string, readonly string[]])[] = [
  ['Case', ['NOM', 'ACC', 'DAT', 'GEN']],
  ['Number', ['SG', 'DU', 'PL', 'COLL']],
  ['Gender', ['MASC', 'FEM', 'NEUT']],
  ['Person', ['1', '2', '3']],
  ['Definiteness', ['DEF', 'INDF', 'CONST', 'CSTR']],
  ['Tense', ['PRS', 'PST', 'FUT']],
  ['Mood', ['IND', 'SBJV', 'JUS', 'JUSS', 'IMP']],
  ['Aspect', ['PFV', 'IPFV', 'HAB']],
  ['Form', ['NFIN', 'PTCP', 'MSDR']],
  ['Degree', ['CMPR', 'SPRL']],
  ['Ending', ['STRG', 'WEAK', 'MIX']],
  ['Address', ['FORM', 'INFM']],
  ['Polarity', ['NEG']],
];
const DIM_OF: Record<string, string> = {};
for (const [d, vs] of DIMS) for (const x of vs) DIM_OF[x] = d;
const dimOf = (t: string): string | undefined => (Object.hasOwn(DIM_OF, t) ? DIM_OF[t] : undefined);
const valuesOf = (d: string): readonly string[] => DIMS.find(z => z[0] === d)?.[1] ?? [];
const DIM_ORDER = [...DIMS.map(d => d[0]), 'Owner'];
/** The names of the dimensions of a table (Case, Number …; keys lc.expl.dim.<Dimension>). */
const DIM_TITLE = lcLabels(
  Object.fromEntries(
    [
      'Case',
      'Number',
      'Gender',
      'Person',
      'Definiteness',
      'Tense',
      'Mood',
      'Aspect',
      'Form',
      'Degree',
      'Ending',
      'Address',
      'Polarity',
      'Owner',
    ].map(d => [d, 'lc.expl.dim.' + d]),
  ),
);
const GLOSS_ORDER = [
  'Tense',
  'Mood',
  'Aspect',
  'Form',
  'Degree',
  'Polarity',
  'Person',
  'Number',
  'Gender',
  'Case',
  'Definiteness',
  'Ending',
  'Address',
  'Owner',
];
const SKIP_CELL = /(^|;)(PFX|ALT|SEP)(;|$)/;
const AGREE_DIMS = ['Case', 'Number', 'Gender', 'Person'];
const AGREE_KEYS = ['Number', 'Gender', 'Definiteness', 'Person', 'Addressee', 'Case'];
/* i18n-ignore-end */
const notMarked = (): string => lcX('lc.expl.notMarked');
const label = (t: string): string => TAG_LABEL[t] || t;

/* ---------- shared helpers ---------- */

const CANON = new WeakMap<Lexeme, Map<string, string>>(); // lexeme → Map(canonical cell → its key in forms), built once
const keyOf = (lx: Lexeme, cell: string): string | null => {
  let m = CANON.get(lx);
  if (!m) {
    m = new Map(Object.keys(lx.forms || {}).map(x => [canon(x), x]));
    CANON.set(lx, m);
  }
  return m.get(canon(cell)) || null;
};
const formsOf = (lx: Lexeme): Record<string, string> => lx.forms || {};
const formAt = (lx: Lexeme, key: string): string => formsOf(lx)[key] as string;
const acceptOf = (lx: Lexeme, key: string): string[] => uniqStr([formsOf(lx)[key], ...((lx.formsAlt || {})[key] || [])].map(nfc));
const sameWord = (code: string, a: string, b: string): boolean =>
  stripMarks(code, nfc(a)).toLowerCase() === stripMarks(code, nfc(b)).toLowerCase();
/** “the (school) holidays” → holidays */
const shortGloss = (g: unknown): string => {
  const a = (
      textOf(g || '')
        .replace(/\([^)]*\)/g, ' ')
        .split(/[;,/]/)[0] as string
    )
      .replace(/\s+/g, ' ')
      .trim(),
    b = a.replace(/^(to|the|a|an) /i, '');
  return b || a;
};
const langOf = (C: Course, code: string): CourseLang => C.lang[code] as CourseLang;
/** What a word means, briefly (the concept's gloss, else its role). */
const meaningOf = (C: Course, code: string, l: string | null | undefined): string => {
  const x = l ? langOf(C, code).lex[l] : undefined;
  if (!x) return '';
  const c = (x.senses || [])[0];
  return shortGloss(c ? C.concepts[c]?.gloss : x.role) || x.lemma;
};
/** The dimension values of a cell → {Case: 'NOM', …} or null when a tag belongs to no dimension (such cells are not analysed). */
function cellDims(cell: string): Record<string, string> | null {
  const p = cellParts(canon(cell)).slice(1),
    out: Record<string, string> = {},
    pss = p.find(t => /^PSS/.test(t));
  for (const t of p) {
    if (t === 'POSS' && pss) continue;
    const d = /^PSS/.test(t) ? 'Owner' : dimOf(t); // i18n-ignore (a dimension id)
    if (!d || out[d]) return null;
    out[d] = t;
  }
  return out;
}
/** A cell in words, in the order a table reads (person · number · gender · case · definiteness …), not alphabetically. */
const labelOf = (cell: string): string => {
  const p = cellParts(canon(cell)).slice(1);
  if (p.some(t => t === 'POSS' || /^PSS/.test(t))) return cellLabel(cell);
  const rk = (t: string): number => {
    const i = GLOSS_ORDER.indexOf(String(dimOf(t)));
    return i < 0 ? 99 : i;
  };
  return (
    p
      .sort((a, b) => rk(a) - rk(b))
      .map(label)
      .join(' · ') || lcX('lc.expl.basicForm')
  );
};
const valLabel = (t: string | null | undefined): string =>
  t == null ? notMarked() : /^PSS/.test(t) ? OWNER[t.slice(3)] || t.slice(3) : label(t);
interface DrillFilter {
  pos?: string | undefined;
  class?: string | undefined;
  lemmas?: string[] | undefined;
  exclude?: string[] | undefined;
  concepts?: string[] | undefined;
}
/** The known words a drill may use (the same filters as inflect: pos, class, lemmas, exclude, concepts). */
function drillLexemes(X: CourseLang, gen: DrillFilter, K: KnownIds, rng: Rng): Lexeme[] {
  const gc = gen.concepts;
  return shuffled(
    Object.values(X.lex).filter(
      lx =>
        K.has(lx.id) &&
        (!gen.pos || lx.pos === gen.pos) &&
        (!gen.class || lx.class === gen.class) &&
        (!gen.lemmas || gen.lemmas.includes(lx.id)) &&
        !(gen.exclude || []).includes(lx.id) &&
        (!gc || (lx.senses || []).some(c => gc.some(p => c.startsWith(p)))) &&
        !(lx.separable && !gen.lemmas),
    ),
    rng,
  );
}
const capOf = (ctx: GenContext): number => Math.max(30, (ctx.max || 12) * 3);

/** A slot of a slots item: the choices and the accepted answers (value: what the word was before the change). */
export interface Slot {
  options: string[];
  answer: string[];
  value?: string;
}
/** A word of a sentence one by one (prefixed words split into their parts) or punctuation ({p: true}). */
export interface Unit {
  t: string;
  p?: boolean;
  l?: string | null;
  f?: string | null;
  name?: boolean;
  tok?: number;
  pre?: boolean;
  pos?: string | null;
  slot?: Slot;
  gloss?: string;
  trigger?: boolean;
  from?: string;
}
type Bank = Sentence & { unknown: string[] };

function unitPos(X: CourseLang, k: Token): string | null {
  if (k.name) return 'PROPN';
  const lx = k.l ? X.lex[k.l] : undefined;
  if (lx?.pos && lx.pos !== 'NOUN' && lx.pos !== 'VERB') return lx.pos;
  return (k.f && POS_OF_TAG[String(cellParts(k.f)[0])]) || lx?.pos || null;
}
/** The words of a sentence one by one: prefixed words split into their parts; punctuation kept ({p:true}). */
export function sentenceUnits(C: Course, code: string, s: { id?: string; tokens?: Token[] }): Unit[] {
  const X = langOf(C, code),
    cache = (X._units as Map<string, Unit[]> | undefined) || (X._units = new Map<string, Unit[]>());
  if (s.id && cache.has(s.id)) return cache.get(s.id) as Unit[];
  const out: Unit[] = [];
  (s.tokens || []).forEach((k, ti) => {
    if (k.p) {
      out.push({ t: k.t, p: true, tok: ti });
      return;
    }
    const parts = k.parts;
    if (parts) {
      parts.forEach((q, j) =>
        out.push({
          t: q.t,
          l: q.l || null,
          f: q.f || null,
          name: !!q.name,
          tok: ti,
          pre: j < parts.length - 1,
          pos: unitPos(X, q),
        }),
      );
      return;
    }
    out.push({ t: k.t, l: k.l || null, f: k.f || null, name: !!k.name, tok: ti, pos: unitPos(X, k) });
  });
  if (s.id) cache.set(s.id, out);
  return out;
}
/** The gloss of one word: its meaning + the tags of its cell (carrot.ACC.SG), Leipzig style. */
function unitGloss(C: Course, code: string, u: { l?: string | null | undefined; f?: string | null | undefined }, cell?: string): string {
  const f = cell === undefined ? u.f : cell,
    rk = (t: string): number => {
      const i = GLOSS_ORDER.indexOf(String(/^PSS/.test(t) ? 'Owner' : dimOf(t))); // i18n-ignore (a dimension id)
      return i < 0 ? 99 : i;
    };
  const tags = f
    ? cellParts(canon(f))
        .slice(1)
        .filter(t => !['PFX', 'ALT', 'POSS'].includes(t))
        .sort((a, b) => rk(a) - rk(b))
    : [];
  return meaningOf(C, code, u.l) + (tags.length ? '.' + tags.join('.') : '');
}
const unknownOf = (s: Sentence, K: KnownIds): string[] => s.req.filter(l => !K.has(l));
const fits = (s: Sentence, K: KnownIds, U: 0 | 'auto'): boolean => unknownOf(s, K).length <= (U === 'auto' ? s.cap : 0);
/** Variant groups of a language: original id → [original, variants …] (cached). */
function variantGroups(X: CourseLang): Record<string, Sentence[]> {
  if (X._groups) return X._groups as Record<string, Sentence[]>;
  const g: Record<string, Sentence[]> = {};
  for (const s of X.sentences) {
    const orig = s.variantOf ? X.sentenceById[s.variantOf] : undefined;
    if (s.variantOf && orig) (g[s.variantOf] = g[s.variantOf] || [orig]).push(s);
  }
  return (X._groups = g);
}
const lemmaKey = (k: Token): string => k.l || (k.parts || []).map(p => p.l || p.t).join('+') || (k.name ? 'name:' + k.t : k.t);
const wordToks = (s: Sentence): { k: Token; i: number }[] => (s.tokens || []).map((k, i) => ({ k, i })).filter(x => !x.k.p);
const stripUnit = (u: Unit): Unit => {
  const o: Unit = { t: u.t };
  if (u.p) o.p = u.p;
  if (u.l) o.l = u.l;
  if (u.pre) o.pre = u.pre;
  if (u.name) o.name = u.name;
  if (u.slot) o.slot = u.slot;
  if (u.gloss) o.gloss = u.gloss;
  if (u.trigger) o.trigger = u.trigger;
  if (u.from) o.from = u.from;
  return o;
};

/* ---------- the generators ---------- */

/* paradigm: a known word's table, cells hidden by how far the function is (new → a third, practising → half, solid → all but one, mastered → all) */
function genParadigm(ctx: GenContext): ExerciseItem[] {
  const { C, L, code, fid, g, gen, K, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [];
  const share =
    ({ new: 0.34, practicing: 0.5, solid: 0.75, mastered: 1 } as Record<string, number>)[functionState(C, L, code, fid)] || 0.34;
  const base = gen.cells || g.paradigmCells || null;
  for (const lx of drillLexemes(X, gen, K, rng)) {
    if (out.length >= capOf(ctx)) break;
    const fm = formsOf(lx),
      keys = Object.keys(fm).filter(c => !SKIP_CELL.test(c));
    let rows = base ? keys.filter(c => base.some(b => canon(b) === canon(c))) : [];
    if (rows.length < 3) rows = keys.slice(0, 12);
    if (rows.length < 2) continue;
    const forms = uniqStr(rows.map(c => nfc(fm[c])));
    if (forms.length < 2) continue;
    const n = rows.length,
      nh = Math.min(n, Math.max(1, Math.round(n * share)));
    const lemmaRow = rows.find(c => nfc(fm[c]) === nfc(lx.lemma));
    const order = shuffled(rows, rng).sort((a, b) => (a === lemmaRow ? 1 : 0) - (b === lemmaRow ? 1 : 0)); // the lemma's cell is hidden last
    const hide = new Set(order.slice(0, nh));
    const extra = uniqStr(
      Object.keys(fm)
        .filter(c => !SKIP_CELL.test(c) && !rows.includes(c))
        .map(c => nfc(fm[c])),
    ).filter(f => !forms.includes(f));
    const pool = uniqStr([...forms, ...shuffled(extra, rng).slice(0, 1)]);
    const optsFor = (c: string): string[] =>
      shuffled(
        uniqStr([
          nfc(fm[c]),
          ...shuffled(
            pool.filter(f => !acceptOf(lx, c).includes(f)),
            rng,
          ).slice(0, 5),
        ]),
        rng,
      ); // the answer + five others
    out.push({
      type: 'table',
      kind: 'paradigm',
      fn: fid,
      lang: code,
      lex: lx.id,
      prompt: lx.lemma,
      ask: lcU('lc.ui.ask.paradigm', { word: lx.lemma }),
      rows: rows.map(c => ({
        cell: canon(c),
        label: labelOf(c),
        form: fm[c],
        hidden: hide.has(c),
        ...(hide.has(c) ? { options: optsFor(c), accept: acceptOf(lx, c) } : {}),
      })),
      why: rows.map(c => `${labelOf(c)}: ${formAt(lx, c)}`).join(' · '),
    });
  }
  return out;
}

/* analyze: a form → one choice per dimension that varies in the word's table; every cell with that form is accepted */
function genAnalyze(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, g, gen, K, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [];
  const base = gen.cells || g.paradigmCells || null;
  type Cell = { key: string; cell: string; dims: Record<string, string>; form: string; accept: string[] };
  for (const lx of drillLexemes(X, gen, K, rng)) {
    if (out.length >= capOf(ctx)) break;
    const fm = formsOf(lx);
    const all: Cell[] = [];
    for (const c of Object.keys(fm).filter(c => !SKIP_CELL.test(c))) {
      const dims = cellDims(c);
      if (dims) all.push({ key: c, cell: canon(c), dims, form: nfc(fm[c]), accept: acceptOf(lx, c) });
    }
    const inBase = (x: Cell): boolean => !!base && base.some(b => canon(b) === x.cell);
    const uni = base && all.filter(inBase).length >= 2 ? all.filter(inBase) : all;
    const first = uni[0];
    if (uni.length < 2 || !first) continue;
    const dims = DIM_ORDER.filter(d => new Set(uni.map(x => x.dims[d] || null)).size > 1);
    if (!dims.length) continue;
    const fixed = DIM_ORDER.filter(d => !dims.includes(d) && first.dims[d]).map(d => valLabel(first.dims[d]));
    const done = new Set<string>();
    for (const x of shuffled(uni, rng)) {
      if (done.has(x.form)) continue;
      done.add(x.form);
      const matches = uni.filter(o => o.accept.includes(x.form));
      const units = dims.map(d => {
        const vals = valuesOf(d),
          present = uniqStr(uni.map(o => o.dims[d] || null).map(String));
        const rank = (a: string): number => (a === 'null' ? 99 : vals.indexOf(a) < 0 ? 50 : vals.indexOf(a));
        const ordered = present.sort((a, b) => rank(a) - rank(b));
        return {
          label: DIM_TITLE[d],
          slot: { options: ordered.map(v => valLabel(v === 'null' ? null : v)), answer: uniqStr(matches.map(m => valLabel(m.dims[d]))) },
        };
      });
      out.push({
        type: 'slots',
        kind: 'analyze',
        layout: 'rows',
        fn: fid,
        lang: code,
        lex: lx.id,
        prompt: fm[x.key],
        ask: lcU('lc.ui.ask.whichForm', { word: lx.lemma }),
        fixed: fixed.join(' · '),
        units,
        combos: matches.map(m => dims.map(d => valLabel(m.dims[d]))),
        why: lcX('lc.expl.formOf', { form: fm[x.key], labels: lcOr(matches.map(m => labelOf(m.cell))), word: lx.lemma }),
      });
    }
  }
  return out;
}

/* morph_build: prefix + word (the bank's parts), Arabic stem + owner suffix (the pronoun's suffix) → the word */
function genMorphBuild(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, gen, K, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [],
    seen = new Set<string>();
  const prefixes = uniqStr(X.prefixes.map(p => p.t));
  for (const s of ctx.bank()) {
    if (out.length >= capOf(ctx)) break;
    for (const k of s.tokens || []) {
      const parts = k.parts;
      if (!parts || parts.some(q => q.name || !q.l || !K.has(q.l)) || seen.has(nfc(k.t))) continue;
      if (nfc(parts.map(q => q.t).join('')) !== nfc(k.t)) continue;
      seen.add(nfc(k.t));
      const host = parts[parts.length - 1] as Token,
        hx = X.lex[String(host.l)];
      const otherPre = shuffled(
        prefixes.filter(p => !parts.some(q => nfc(q.t) === nfc(p))),
        rng,
      ).slice(0, 1);
      const otherForm = shuffled(
        Object.entries(hx?.forms || {})
          .filter(([c, f]) => !SKIP_CELL.test(c) && !sameWord(code, f, host.t))
          .map(([, f]) => f),
        rng,
      ).slice(0, 1);
      const pieces = parts.map(q => q.t);
      out.push({
        type: 'morph',
        kind: 'morph',
        fn: fid,
        lang: code,
        lex: host.l,
        join: 'none',
        pieces,
        tiles: shuffled(uniqStr([...pieces, ...otherPre, ...otherForm]), rng),
        size: pieces.length,
        answers: [k.t],
        punct: '',
        gloss: parts.map(q => unitGloss(C, code, q)).join(' + '),
        why: `${pieces.join(' + ')} → ${k.t}`,
      });
    }
  }
  // Arabic: a possessed form = the stem + the owner's suffix (from the pronoun's `suffix`)
  const sufs = Object.values(X.lex)
    .filter(x => x.pos === 'PRON' && typeof x.suffix === 'string')
    .map(x => nfc((String(x.suffix).split(/[,(]/)[0] as string).replace(/ـ/g, '').trim()))
    .filter(Boolean);
  if (sufs.length >= 2 && (gen.suffixes || /possess|suffix|pronoun/.test(fid)))
    for (const lx of drillLexemes(X, { pos: 'NOUN' }, K, rng)) {
      if (out.length >= capOf(ctx) * 2) break;
      for (const [c, f] of Object.entries(formsOf(lx))) {
        const pss = cellParts(c).find(t => /^PSS/.test(t));
        if (!pss || SKIP_CELL.test(c) || seen.has(nfc(f))) continue;
        const suf = sufs.filter(x => nfc(f).endsWith(x)).sort((a, b) => b.length - a.length)[0];
        if (!suf) continue;
        const stem = nfc(f).slice(0, -suf.length);
        if (!stem) continue;
        seen.add(nfc(f));
        const tiles = shuffled(
          uniqStr([
            stem,
            suf,
            ...shuffled(
              sufs.filter(x => x !== suf),
              rng,
            ).slice(0, 2),
            ...(nfc(lx.lemma) !== stem && !nfc(lx.lemma).includes(' ') ? [nfc(lx.lemma)] : []),
          ]),
          rng,
        );
        out.push({
          type: 'morph',
          kind: 'morph',
          fn: fid,
          lang: code,
          lex: lx.id,
          join: 'none',
          pieces: [stem, suf],
          tiles,
          size: 2,
          answers: [f],
          punct: '',
          gloss: `${lx.lemma} + ${valLabel(pss)}`,
          why: `${stem} + ${suf} → ${f} (${cellLabel(c)})`,
        });
      }
    }
  return out;
}

/* root_pattern: root × pattern → word; word → root; word → pattern (Arabic and Hebrew; verbs: the verb form / binyan) */
function genRootPattern(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, gen, K, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [];
  const all = Object.values(X.lex).filter(x => rootOf(x) && patternOf(x) && (!gen.pos || x.pos === gen.pos));
  const knownAll = all.filter(x => K.has(x.id));
  const pickFrom = (cands: Lexeme[], n: number): Lexeme[] => {
    const kn = shuffled(
        cands.filter(x => K.has(x.id)),
        rng,
      ),
      un = shuffled(
        cands.filter(x => !K.has(x.id)),
        rng,
      );
    return [...kn, ...un].slice(0, n);
  };
  const modes = gen.mode ? [textOf(gen.mode)] : ['build', 'root', 'pattern'];
  for (const lx of drillLexemes(X, { ...gen, pos: gen.pos }, K, rng)) {
    if (out.length >= capOf(ctx)) break;
    const r = rootOf(lx),
      p = patternOf(lx);
    if (!r || !p) continue;
    const lem = nfc(lx.lemma),
      unknown: string[] = [];
    for (const mode of modes) {
      let options: string[], answer: string, ask: string, prompt: string, why: string;
      if (mode === 'build') {
        const d = pickFrom(
          all.filter(x => x.id !== lx.id && nfc(x.lemma) !== lem && (rootOf(x) === r || patternOf(x) === p)),
          3,
        );
        const more =
          d.length < 2
            ? pickFrom(
                all.filter(x => x.id !== lx.id && nfc(x.lemma) !== lem && !d.includes(x) && x.pos === lx.pos),
                3 - d.length,
              )
            : [];
        const ds = [...d, ...more];
        if (ds.length < 2) continue;
        ds.forEach(x => {
          if (!K.has(x.id)) unknown.push(x.id);
        });
        options = uniqStr([lx.lemma, ...ds.map(x => x.lemma)]);
        answer = lx.lemma;
        ask = lcU('lc.ui.ask.rootPattern');
        prompt = `${r} + ${p}`;
        why = `${r} + ${p} → ${lx.lemma} (${meaningOf(C, code, lx.id)})`;
      } else if (mode === 'root') {
        const letters = new Set(r.split(/\s+/));
        const common = (a: string): number => a.split(/\s+/).filter(z => letters.has(z)).length;
        const roots = uniqStr(all.map(rootOf).filter((x): x is string => x !== r)).sort((a, b) => common(b) - common(a) || rng() - 0.5);
        if (roots.length < 2) continue;
        options = [r, ...roots.slice(0, 3)];
        answer = r;
        ask = lcU('lc.ui.ask.root');
        prompt = lx.lemma;
        why = lcX('lc.expl.rootPattern', { word: lx.lemma, root: r, pattern: p });
      } else {
        const pats = shuffled(
          uniqStr(
            all
              .filter(x => x.pos === lx.pos)
              .map(patternOf)
              .filter(x => x !== p),
          ),
          rng,
        );
        if (pats.length < 2) continue;
        options = [p, ...(pats.slice(0, 3) as string[])];
        answer = p;
        ask = lcU('lc.ui.ask.pattern');
        prompt = lx.lemma;
        why = lcX('lc.expl.patternRoot', { word: lx.lemma, root: r, pattern: p });
      }
      out.push({
        type: 'choose',
        kind: 'root',
        mode,
        fn: fid,
        lang: code,
        lex: lx.id,
        prompt,
        ask,
        options: shuffled(uniqStr(options), rng),
        answer,
        why,
        unknown: mode === 'build' ? uniqStr(unknown) : [],
      });
    }
  }
  return knownAll.length ? out : [];
}

/* agree: an original and its variant that differ in ≥ 2 aligned words — the first changed noun / pronoun is given, the learner updates the rest */
function genAgree(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, gen, K, rng, U } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [],
    want = gen.bank?.variant;
  for (const s2 of shuffled(ctx.bank(), rng)) {
    if (out.length >= capOf(ctx)) break;
    if (!s2.variantOf || !Object.keys(s2.variant || {}).some(k => AGREE_KEYS.includes(k)) || (want && !(want in (s2.variant || {}))))
      continue;
    const s1 = X.sentenceById[s2.variantOf];
    if (!s1 || !fits(s1, K, U)) continue;
    const w1 = wordToks(s1),
      w2 = wordToks(s2);
    const at2 = (i: number): Token => (w2[i] as { k: Token }).k;
    if (w1.length !== w2.length || w1.some((a, i) => lemmaKey(a.k) !== lemmaKey(at2(i)))) continue;
    const changed = w1.map((a, i) => nfc(a.k.t) !== nfc(at2(i).t));
    if (changed.filter(Boolean).length < 2) continue;
    const posAt = (i: number): string | null => {
      const k = (w1[i] as { k: Token }).k;
      return unitPos(X, k.parts ? (k.parts[k.parts.length - 1] as Token) : k);
    }; // the noun is given (else a pronoun): the rest agrees with it
    let tr = changed.findIndex((c, i) => c && posAt(i) === 'NOUN');
    if (tr < 0) tr = changed.findIndex((c, i) => c && ['PRON', 'PROPN'].includes(String(posAt(i))));
    if (tr < 0) tr = changed.indexOf(true);
    const units: Unit[] = [];
    let nslots = 0;
    for (const [ti, k] of (s1.tokens || []).entries()) {
      if (k.p) {
        units.push({ t: k.t, p: true });
        continue;
      }
      const wi = w1.findIndex(x => x.i === ti),
        k2 = at2(wi);
      if (wi === tr) {
        units.push({ t: k2.t, from: k.t, l: k.l || null, trigger: true });
        continue;
      }
      const lx = k.l ? X.lex[k.l] : undefined;
      const others =
        lx && k.f
          ? shuffled(
              Object.entries(lx.forms || {})
                .filter(([c, f]) => !SKIP_CELL.test(c) && !sameWord(code, f, k.t) && !sameWord(code, f, k2.t))
                .map(([, f]) => f),
              rng,
            ).slice(0, 2)
          : [];
      if (!changed[wi] && !others.length) {
        units.push({ t: k.t, l: k.l || null });
        continue;
      }
      const key2 = lx && k2.f ? keyOf(lx, k2.f) : null;
      units.push({
        t: k.t,
        l: k.l || null,
        slot: {
          options: shuffled(uniqStr([k.t, k2.t, ...others]), rng),
          answer: lx && key2 ? uniqStr([k2.t, ...acceptOf(lx, key2)]) : [k2.t],
          value: k.t,
        },
      });
      nslots++;
    }
    if (!nslots) continue;
    const un = uniqStr([...unknownOf(s2, K), ...unknownOf(s1, K)]);
    const trW1 = (w1[tr] as { k: Token }).k,
      trW2 = at2(tr);
    out.push({
      type: 'slots',
      kind: 'agree',
      layout: 'inline',
      fn: fid,
      lang: code,
      sentence: s2.id,
      sentences: [s1.id, s2.id],
      source: s1.text,
      sourceGloss: s1.gloss,
      gloss: s2.gloss,
      change: variantLabel(s2.variant),
      ask: lcU('lc.ui.ask.agree', { change: variantLabel(s2.variant), from: trW1.t, to: trW2.t }),
      units,
      why: s2.text,
      unknown: un,
    });
  }
  return out;
}

/* contrast: a meaning → which sentence of one variant group (minimal pairs) says it, with what separates them */
const variantWords = (v: Readonly<Record<string, string>> | undefined): string =>
  Object.entries(v || {})
    .map(([k, x]) => TAG_LABEL[x] || TAG_LABEL[x.toUpperCase()] || `${k}: ${x}`)
    .join(', ');
function genContrast(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, gen, K, rng, U } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [],
    groups = variantGroups(X),
    want = gen.bank?.variant,
    seen = new Set<string>();
  for (const s of shuffled(ctx.bank(), rng)) {
    if (out.length >= capOf(ctx)) break;
    const gid = s.variantOf || (groups[s.id] ? s.id : null);
    if (!gid || seen.has(gid)) continue;
    seen.add(gid);
    const grp0 = groups[gid] || [];
    const grp = grp0.filter(x => fits(x, K, U) && (!want || x === grp0[0] || want in (x.variant || {})));
    if (grp.length < 2) continue;
    for (const t of grp) {
      if (grp.some(o => o !== t && (o.gloss === t.gloss || nfc(o.text) === nfc(t.text)))) continue; // the meaning must tell them apart
      const others = grp.filter(o => o !== t);
      out.push({
        type: 'contrast',
        kind: 'contrast',
        fn: fid,
        lang: code,
        sentence: t.id,
        sentences: grp.map(x => x.id),
        prompt: t.gloss,
        ask: lcU('lc.ui.ask.whichSentence'),
        options: shuffled(uniqStr(grp.map(x => x.text)), rng),
        answer: t.text,
        why:
          `${t.text} — ${t.variant ? variantWords(t.variant) : lcX('lc.expl.startingSentence')}` +
          others
            .map(
              o =>
                ' · ' +
                (o.variant
                  ? lcX('lc.expl.contrastOtherVariant', { text: o.text, gloss: o.gloss, variant: variantWords(o.variant) })
                  : lcX('lc.expl.contrastOther', { text: o.text, gloss: o.gloss })),
            )
            .join(''),
        unknown: uniqStr(grp.flatMap(x => unknownOf(x, K))),
      });
    }
  }
  return out;
}

/* parse: the case of every case-marked word (languages with case), otherwise the part of speech of every word */
function casesOf(X: CourseLang): Set<string> {
  let cases = X._cases as Set<string> | undefined;
  if (!cases) {
    cases = new Set();
    for (const lx of Object.values(X.lex))
      for (const c of Object.keys(lx.forms || {})) for (const t of cellParts(c)) if (dimOf(t) === 'Case') cases.add(t);
    X._cases = cases;
  }
  return cases;
}
function genParse(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, gen, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [];
  const caseOf = (u: Unit): string | undefined => cellParts(u.f || '').find(t => dimOf(t) === 'Case');
  for (const s of shuffled(ctx.bank(), rng)) {
    if (out.length >= capOf(ctx)) break;
    const us = sentenceUnits(C, code, s);
    const cased = us.filter(u => u.f && caseOf(u));
    const mode = (gen.tags as string | undefined) || (new Set(cased.map(caseOf)).size >= 2 ? 'case' : 'pos');
    let asked: Unit[];
    if (mode === 'case') {
      const cases = casesOf(X);
      const opts = (DIMS[0] as readonly [string, readonly string[]])[1].filter(cs => cases.has(cs)).map(label);
      if (opts.length < 2) continue;
      asked = us.map(u => {
        const cs = !u.p && !u.name ? caseOf(u) : undefined;
        return cs ? { ...u, slot: { options: opts, answer: [label(cs)] } } : u;
      });
    } else {
      const named = (u: Unit): string | null => (!u.p && !u.name && u.pos && Object.hasOwn(POS_LABEL, u.pos) ? u.pos : null);
      const ps = us.filter(u => named(u));
      if (ps.length < 2) continue;
      const fill = ['NOUN', 'VERB', 'PRON', 'ADJ', 'ADP', 'ADV'];
      const opts = POS_ORDER.filter(p => ps.some(u => u.pos === p) || fill.includes(p)).map(p => POS_LABEL[p] as string);
      asked = us.map(u => {
        const pos = named(u);
        return pos ? { ...u, slot: { options: opts, answer: [POS_LABEL[pos] as string] } } : u;
      });
    }
    const slots = asked.filter((u): u is Unit & { slot: Slot } => !!u.slot);
    if (slots.length < 2 || new Set(slots.map(u => u.slot.answer[0])).size < 2) continue;
    out.push({
      type: 'slots',
      kind: 'parse',
      mode,
      layout: 'inline',
      fn: fid,
      lang: code,
      sentence: s.id,
      gloss: s.gloss,
      ask: lcU(mode === 'case' ? 'lc.ui.ask.parseCase' : 'lc.ui.ask.parsePos'),
      units: asked.map(stripUnit),
      why: slots.map(u => `${u.t} = ${String(u.slot.answer[0])}`).join(' · '),
      unknown: s.unknown,
    });
  }
  return out;
}

/* gloss: the interlinear gloss under every word (meaning + the cell's tags), or the reverse */
function genGloss(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, gen, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [];
  for (const s of shuffled(ctx.bank(), rng)) {
    if (out.length >= capOf(ctx)) break;
    const us = sentenceUnits(C, code, s),
      words = us.filter(u => !u.p && !u.name && u.l && X.lex[u.l]);
    if (words.length < 2 || words.length > 9) continue;
    const memo = new Map<Unit, string>(),
      glossOf = (u: Unit): string => {
        if (!memo.has(u)) memo.set(u, unitGloss(C, code, u));
        return memo.get(u) as string;
      };
    const units = us.map((u): Unit => {
      const lx = !u.p && !u.name && u.l ? X.lex[u.l] : undefined;
      if (!lx) return stripUnit(u);
      const right = glossOf(u);
      if (gen.reverse) {
        const forms = shuffled(
          uniqStr([
            u.t,
            ...Object.entries(lx.forms || {})
              .filter(([c, f]) => !SKIP_CELL.test(c) && !sameWord(code, f, u.t))
              .map(([, f]) => f),
          ]),
          rng,
        ).slice(0, 3);
        const opts = shuffled(
          uniqStr([
            u.t,
            ...forms.filter(f => f !== u.t).slice(0, 2),
            ...shuffled(
              words.filter(w => w.l !== u.l).map(w => w.t),
              rng,
            ).slice(0, 1),
          ]),
          rng,
        );
        return { ...stripUnit(u), gloss: right, slot: { options: opts, answer: [u.t] } };
      }
      const cells = u.f
        ? shuffled(
            Object.entries(lx.forms || {}).filter(([c, f]) => !SKIP_CELL.test(c) && !sameWord(code, f, u.t)),
            rng,
          )
            .slice(0, 2)
            .map(([c]) => glossOf({ ...u, f: c }))
            .filter(x => x !== right)
        : [];
      const other = shuffled(words.filter(w => w.l !== u.l).map(glossOf), rng);
      const opts = shuffled(
        uniqStr([right, ...shuffled(cells, rng).slice(0, 1), ...other.slice(0, 2)])
          .filter((x, i, a) => a.indexOf(x) === i)
          .slice(0, 4),
        rng,
      );
      if (opts.length < 2) return { ...stripUnit(u), gloss: right };
      return { ...stripUnit(u), slot: { options: opts.includes(right) ? opts : [...opts.slice(0, 3), right], answer: [right] } };
    });
    if (units.filter(u => u.slot).length < 2) continue;
    out.push({
      type: 'slots',
      kind: 'gloss',
      reverse: !!gen.reverse,
      layout: 'inline',
      fn: fid,
      lang: code,
      sentence: s.id,
      gloss: s.gloss,
      ask: lcU(gen.reverse ? 'lc.ui.ask.glossReverse' : 'lc.ui.ask.gloss'),
      units,
      why: words.map(u => `${u.t} = ${glossOf(u)}`).join(' · '),
      unknown: s.unknown,
    });
  }
  return out;
}

/* proofread: one word replaced by another cell of its own paradigm that breaks agreement with a partner (never another correct sentence) */
const NOMINAL = new Set(['N', 'PRON', 'DET', 'ADJ', 'NUM']),
  MODIFIER = new Set(['DET', 'ADJ', 'NUM']);
type WordToken = Token & { l: string; f: string };
function tagsWithGender(X: CourseLang, k: WordToken): string[] {
  const p = cellParts(canon(k.f)),
    lx = X.lex[k.l];
  if (lx?.gender && !p.some(t => dimOf(t) === 'Gender') && p[0] === 'N') p.push(lx.gender);
  return p;
}
/** The other cell with one value changed: the same tags with v → v2 (or without a gender, as plural cells often are). */
function changedCell(lx: Lexeme, cell: string, v: string, v2: string): string | null {
  const p = cellParts(canon(cell)),
    q = p.includes(v) ? p.map(t => (t === v ? v2 : t)) : [...p, v2];
  for (const c of [q, q.filter(t => dimOf(t) !== 'Gender')]) {
    const k = keyOf(lx, c.join(';'));
    if (k) return k;
  }
  return null;
}
interface FoundError {
  i: number;
  wrong?: string;
  right: string;
  accept: string[];
  clfs?: string[];
  mk: () => string;
}
type ShownError = Omit<FoundError, 'mk'> & { why: string };
function errorsOf(C: Course, code: string, s: Sentence, rng: Rng): ShownError[] {
  const X = langOf(C, code),
    cache = (X._errs as Map<string, FoundError[]> | undefined) || (X._errs = new Map<string, FoundError[]>());
  if (!cache.has(s.id)) cache.set(s.id, findErrors(C, code, s));
  return (cache.get(s.id) as FoundError[]).map(({ mk, ...e }) => ({
    ...e,
    why: mk(),
    ...(e.clfs ? { wrong: e.clfs[Math.floor(rng() * e.clfs.length)] as string } : {}),
  })); // the why in the current language
}
function findErrors(C: Course, code: string, s: Sentence): FoundError[] {
  const X = langOf(C, code),
    toks = s.tokens || [],
    out: FoundError[] = [];
  const isW = (k: Token | undefined): k is WordToken => !!k && !k.p && !k.parts && !k.name && !!k.l && !!k.f && !!X.lex[k.l]?.forms;
  toks.forEach((T, i) => {
    if (!isW(T) || SKIP_CELL.test(T.f)) return;
    const lx = X.lex[T.l] as Lexeme,
      tKey = keyOf(lx, T.f);
    if (!tKey) return;
    const tp = cellParts(canon(T.f)),
      catT = String(tp[0]),
      accept = uniqStr([nfc(T.t), ...acceptOf(lx, tKey)]);
    const cap =
      X.language.capitalizeFirst && i === toks.findIndex(k => !k.p) && T.t !== decapFirst(T.t) ? capFirst : (x: string): string => x; // the first word keeps its capital
    for (const d of AGREE_DIMS) {
      const v = tp.find(t => dimOf(t) === d);
      if (!v) continue;
      for (const v2 of valuesOf(d).filter(x => x !== v)) {
        const k2 = changedCell(lx, T.f, v, v2);
        if (!k2 || SKIP_CELL.test(k2)) continue;
        const wrong = cap(formAt(lx, k2));
        if (accept.some(a => sameWord(code, a, wrong))) continue;
        // a partner whose form would have to change too
        const found: { partner: WordToken | null } = { partner: null };
        toks.forEach((P, j) => {
          if (found.partner || j === i || !isW(P)) return;
          const pp = tagsWithGender(X, P),
            catP = String(pp[0]),
            dist = Math.abs(i - j);
          const between = toks.slice(Math.min(i, j) + 1, Math.max(i, j));
          const np =
            NOMINAL.has(catT) &&
            NOMINAL.has(catP) &&
            (MODIFIER.has(catT) || MODIFIER.has(catP)) &&
            dist <= 2 &&
            between.every(b => isW(b) && MODIFIER.has(String(cellParts(b.f)[0]))) &&
            (!pp.some(t => dimOf(t) === 'Case') ||
              !tp.some(t => dimOf(t) === 'Case') ||
              pp.find(t => dimOf(t) === 'Case') === tp.find(t => dimOf(t) === 'Case'));
          const subj =
            ((catT === 'V' && ['PRON', 'N'].includes(catP)) || (catP === 'V' && ['PRON', 'N'].includes(catT))) &&
            dist <= 3 &&
            (() => {
              const nomTags = catT === 'V' ? pp : tp,
                hasCase = nomTags.some(t => dimOf(t) === 'Case');
              return hasCase ? nomTags.includes('NOM') : catT === 'V' ? j < i : i < j; // without case: the subject comes before its verb
            })();
          if (!np && !subj) return;
          if (!pp.includes(v)) return;
          const plx = X.lex[P.l] as Lexeme;
          if (!cellParts(canon(P.f)).includes(v)) {
            if (d === 'Gender' && catP === 'N') found.partner = P;
            return;
          } // a noun's own gender cannot follow
          const pk = changedCell(plx, P.f, v, v2);
          if (!pk) return;
          if (!sameWord(code, formAt(plx, pk), P.t)) found.partner = P;
        });
        const partner = found.partner;
        if (partner) {
          const word = partner.t;
          out.push({ i, wrong, right: T.t, accept, mk: () => lcX('lc.expl.agreeWith', { label: labelOf(T.f), word }) });
        }
      }
    }
  });
  // Chinese: a measure word the noun does not take
  const clfs = Object.values(X.lex)
    .filter(x => x.pos === 'CLF')
    .map(x => x.lemma);
  toks.forEach((T, i) => {
    if (T.p || !T.l || X.lex[T.l]?.pos !== 'CLF') return;
    const nk = toks.slice(i + 1, i + 3).find(k => k.l && X.lex[k.l]?.pos === 'NOUN'),
      noun = nk?.l ? X.lex[nk.l] : undefined;
    const measure = noun?.measure || [];
    if (!noun || !measure.length || !measure.includes(T.t)) return;
    const bad = clfs.filter(m => !measure.includes(m) && m !== '个' && m !== T.t);
    if (bad.length)
      out.push({
        i,
        clfs: bad,
        right: T.t,
        accept: [T.t, ...measure.filter(m => m !== T.t)],
        mk: () => lcX('lc.expl.takesMeasure', { noun: noun.lemma, measures: measure.join(' / ') }),
      });
  });
  return out;
}
function genProofread(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, rng } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [];
  const texts =
    (X._texts as Set<string> | undefined) ||
    (X._texts = new Set(X.sentences.flatMap(s => [s.text, ...(s.alts || [])]).map(t => cmpText(code, t))));
  for (const s of shuffled(ctx.bank(), rng)) {
    if (out.length >= capOf(ctx)) break;
    const errs = shuffled(errorsOf(C, code, s, rng), rng);
    const toks = s.tokens || [];
    for (const e of errs) {
      const wrong = String(e.wrong);
      const units = toks.map((k, i): Unit => (k.p ? { t: k.t, p: true } : { t: i === e.i ? wrong : k.t, ...(k.l ? { l: k.l } : {}) }));
      const text = joinTokens(
        units.map(u => ({ t: u.t, p: u.p })),
        X.language.tokenJoin,
      );
      if (texts.has(cmpText(code, text))) continue; // the "error" is another stored sentence: not an error
      const at = toks[e.i] as Token;
      const lx = at.l ? X.lex[at.l] : undefined;
      const capF =
        X.language.capitalizeFirst && e.i === toks.findIndex(k => !k.p) && e.right !== decapFirst(e.right)
          ? capFirst
          : (x: string): string => x;
      const more = lx?.forms
        ? shuffled(
            Object.values(lx.forms).filter(f => !sameWord(code, f, e.right) && !sameWord(code, f, wrong)),
            rng,
          )
            .slice(0, 1)
            .map(capF)
        : [];
      out.push({
        type: 'proofread',
        kind: 'proofread',
        fn: fid,
        lang: code,
        sentence: s.id,
        gloss: s.gloss,
        units,
        wrongAt: e.i,
        fix: { options: shuffled(uniqStr([e.right, e.wrong, ...more]), rng), accept: uniqStr(e.accept.map(nfc)) },
        why: `${wrong} → ${e.right}: ${e.why}`,
        unknown: s.unknown,
      });
      break;
    }
  }
  return out;
}

/* combine: a sentence with one connector whose two clauses are, word for word, two other bank sentences */
const CONNECTOR = new Set(['CCONJ', 'SCONJ']);
const wordKey = (ws: readonly string[]): string =>
  ws
    .map(w => nfc(w).toLowerCase())
    .sort()
    .join('\u0001');
function clauseIndex(C: Course, code: string): Map<string, Sentence[]> {
  const X = langOf(C, code);
  if (X._clauses) return X._clauses as Map<string, Sentence[]>;
  const m = new Map<string, Sentence[]>();
  for (const s of X.sentences) {
    const key = wordKey(
      sentenceUnits(C, code, s)
        .filter(u => !u.p)
        .map(u => u.t),
    );
    let list = m.get(key);
    if (!list) m.set(key, (list = []));
    list.push(s);
  }
  return (X._clauses = m);
}
function genCombine(ctx: GenContext): ExerciseItem[] {
  const { C, code, fid, K, rng, U } = ctx,
    X = langOf(C, code),
    out: ExerciseItem[] = [],
    idx = clauseIndex(C, code);
  for (const s of shuffled(ctx.bank(), rng)) {
    if (out.length >= capOf(ctx)) break;
    const us = sentenceUnits(C, code, s),
      conn = us.filter(u => !u.p && u.l && CONNECTOR.has(String(X.lex[u.l]?.pos)));
    const c0 = conn[0];
    if (conn.length !== 1 || !c0) continue;
    const ci = us.indexOf(c0),
      words = (a: number, b: number): string[] =>
        us
          .slice(a, b)
          .filter(u => !u.p)
          .map(u => u.t);
    let A: string[], B: string[];
    if (!us.slice(0, ci).some(u => !u.p)) {
      // the clause with the connector comes first: … , main clause
      const comma = us.findIndex((u, i) => i > ci && u.p && /^[,،，、]$/.test(u.t));
      if (comma < 0) continue;
      A = words(ci + 1, comma);
      B = words(comma + 1, us.length);
    } else {
      A = words(0, ci);
      B = words(ci + 1, us.length);
    }
    if (!A.length || !B.length) continue;
    const find = (ws: string[]): Sentence | undefined => (idx.get(wordKey(ws)) || []).find(x => x.id !== s.id && fits(x, K, U));
    const pa = find(A),
      pb = find(B);
    if (!pa || !pb || pa.id === pb.id) continue;
    const tiles = sentenceTiles(s),
      wt = wrongTile(C, code, s, rng);
    out.push({
      type: 'combine',
      kind: 'combine',
      fn: fid,
      lang: code,
      sentence: s.id,
      sentences: [pa.id, pb.id, s.id],
      sources: [pa.text, pb.text],
      sourceGlosses: [pa.gloss, pb.gloss],
      connector: c0.t,
      connectorGloss: meaningOf(C, code, c0.l),
      gloss: s.gloss,
      tiles: shuffled(wt ? [...tiles, wt] : tiles, rng),
      size: tiles.length,
      answers: [s.text, ...(s.alts || [])],
      punct: endPunct(s),
      why: s.text,
      unknown: uniqStr([...s.unknown, ...unknownOf(pa, K), ...unknownOf(pb, K)]),
    });
  }
  return out;
}

registerGenerators({
  paradigm: genParadigm,
  analyze: genAnalyze,
  morph_build: genMorphBuild,
  root_pattern: genRootPattern,
  agree: genAgree,
  contrast: genContrast,
  parse: genParse,
  gloss: genGloss,
  proofread: genProofread,
  combine: genCombine,
});

/* ---------- checking the answers ---------- */

/** Is a slots item right? values: the chosen value of every slot, in order → {ok, wrong: [slot indexes]} */
export function checkSlots(
  item: { units?: readonly { slot?: { answer: readonly string[] } }[]; combos?: readonly (readonly string[])[] },
  values: readonly (string | null | undefined)[],
): { ok: boolean; wrong: number[] } {
  const slots = (item.units || []).filter(u => u.slot);
  if (item.combos) {
    const score = (combo: readonly string[]): number => combo.filter((v, i) => v === values[i]).length,
      best = item.combos.slice().sort((a, b) => score(b) - score(a))[0] ?? [];
    const wrong = best.map((v, i) => (v === values[i] ? -1 : i)).filter(i => i >= 0);
    return { ok: !wrong.length, wrong };
  }
  const wrong = slots.map((u, i) => (u.slot?.answer.some(a => nfc(a) === nfc(values[i] ?? '')) ? -1 : i)).filter(i => i >= 0);
  return { ok: !wrong.length, wrong };
}
/** Is a filled table right? values: the chosen form of every hidden row, in order */
export function checkTable(
  item: { rows: readonly { hidden?: boolean; accept?: readonly string[] }[] },
  values: readonly (string | null | undefined)[],
): { ok: boolean; wrong: number[] } {
  const hid = item.rows.filter(r => r.hidden);
  const wrong = hid.map((r, i) => ((r.accept as readonly string[]).includes(nfc(values[i] ?? '')) ? -1 : i)).filter(i => i >= 0);
  return { ok: !wrong.length, wrong };
}
/** Proofreading: the word tapped and the fix chosen → {found, fixed, ok} */
export function checkProofread(
  item: { wrongAt: number; fix: { accept: readonly string[] } },
  at: number,
  fix: string | null | undefined,
): { found: boolean; fixed: boolean; ok: boolean } {
  const found = at === item.wrongAt,
    fixed = found && item.fix.accept.includes(nfc(fix ?? ''));
  return { found, fixed, ok: found && fixed };
}

/* ---------- the lane ---------- */

/** A row of the 📐 grammar lane: a function, the lesson that opened it, its state and feasibility. */
export interface LaneRow {
  fn: string;
  title: string;
  lesson: string | null;
  state: string;
  feasibility: Feasibility;
}
const OPEN = new Set(['open', 'learning', 'passed', 'known', 'mastered']);
/** The 📐 grammar lane of one language: the functions of the learner's open lessons (common order) with state and feasibility. */
export function grammarLane(C: Course, L: Learner, code: string, opts: { k?: Known; minSentences?: number } = {}): LaneRow[] {
  const X = langOf(C, code),
    k = opts.k || known(C, L, code),
    out: LaneRow[] = [],
    seen = new Set<string>();
  const lessons = C.order.filter(nid => C.nodes[nid]?.kind === 'lesson' && X.applies[nid]);
  const ids: [string, string | null][] = lessons.length
    ? lessons
        .filter(nid => OPEN.has(String(k.nodes[nid])))
        .flatMap(nid => lessonFunctions(C, code, nid).map((f): [string, string] => [f, nid]))
    : Object.keys(C.functions).map((f): [string, null] => [f, null]); // a course without lessons: every function
  for (const [fid, nid] of ids) {
    if (seen.has(fid) || C.functions[fid]?.category === 'overview') continue;
    seen.add(fid);
    const g = X.grammar[fid];
    if (!g || g.status === 'absent') continue;
    const fopts: { k: Known; minSentences?: number } = { k };
    if (opts.minSentences !== undefined) fopts.minSentences = opts.minSentences;
    out.push({
      fn: fid,
      title: C.functions[fid]?.title || fid,
      lesson: nid,
      state: functionState(C, L, code, fid),
      feasibility: feasibility(C, L, code, fid, fopts),
    } as LaneRow);
  }
  return out;
}
/** A block of mixed items over several functions of one language (round robin), with the P5 types added where the data allows. */
export function practiceBlock(
  C: Course,
  L: Learner,
  code: string,
  fids: readonly string[],
  opts: { k?: Known; rng?: Rng; max?: number; auto?: boolean } = {},
): ExerciseItem[] {
  const k = opts.k || known(C, L, code),
    rng = opts.rng || Math.random,
    max = opts.max || 10;
  const pools = fids.map(f => exercises(C, L, code, f, { k, rng, max, auto: opts.auto !== false })).filter(p => p.length);
  const out: ExerciseItem[] = [];
  let i = 0;
  while (out.length < max && pools.some(p => p.length)) {
    const p = pools[i++ % pools.length] as ExerciseItem[];
    if (p.length) out.push(p.shift() as ExerciseItem);
  }
  return out;
}
/** Does an item use one of these words (the words just learned)? */
const touches = (C: Course, code: string, it: ExerciseItem, words: Set<string>): boolean =>
  (typeof it.lex === 'string' && words.has(it.lex)) ||
  [it.sentence, ...((it.sentences as unknown[] | undefined) || [])].some(
    id => id && (langOf(C, code).sentenceById[textOf(id)]?.req || []).some(l => words.has(l)),
  );
/** What sessionGrammar returns: one trainable function, its items (those using the new words first). */
export interface SessionGrammar {
  lang: string;
  fn: string;
  feasibility: string;
  items: ExerciseItem[];
  usesNew: number;
}
/** §7.5 step 3: one trainable function using the words just learned. words: {code: [lexIds]} → {lang, fn, items, feasibility} | null */
export function sessionGrammar(
  C: Course,
  L: Learner,
  opts: { langs?: readonly string[]; rng?: Rng; max?: number; limit?: number; words?: Readonly<Record<string, readonly string[]>> } = {},
): SessionGrammar | null {
  const langs = (opts.langs || L.settings.languages || C.languages).filter(c => C.lang[c]),
    rng = opts.rng || Math.random,
    max = opts.max || 6;
  let best: (SessionGrammar & { score: number }) | null = null;
  for (const code of langs) {
    const words = new Set((opts.words || {})[code] || []),
      k0 = known(C, L, code);
    const k: Known = { ...k0, R: new Set([...k0.R, ...words]) }; // the words of this session are learned by the time the grammar comes
    const lane = grammarLane(C, L, code, { k, minSentences: 1 })
      .filter(x => x.state !== 'mastered' && ['ready', 'thin'].includes(x.feasibility.state))
      .slice(0, opts.limit || 24);
    for (const x of lane) {
      const items = exercises(C, L, code, x.fn, { k, rng, max: 40, auto: true });
      if (!items.length) continue;
      const hit = items.filter(it => touches(C, code, it, words));
      const score = hit.length * 100 + Math.min(items.length, 20);
      if (!best || score > best.score)
        best = {
          score,
          lang: code,
          fn: x.fn,
          feasibility: x.feasibility.state,
          items: [...hit, ...items.filter(it => !hit.includes(it))].slice(0, max),
          usesNew: hit.length,
        };
      if (best.usesNew >= max) break;
    }
  }
  return best && { lang: best.lang, fn: best.fn, feasibility: best.feasibility, items: best.items, usesNew: best.usesNew };
}

/* used by the depth section (lang-deep.ts) */
export type { Bank };
