/* noema-academy — adversarial QA (docs/ANSWER_LEAKS.md §4): examinees with no knowledge of the subject, simple algorithms
   with no LLM, take every question of a pack's bank and we measure how far above chance their surface strategy gets.
   A bot's advantage L = P(bot) − P(chance), in percentage points, with a one-sided z test and Holm's correction over the
   bots of a bank; bands (leak_rules.ts LEAKS.bands): <= 3 low, <= 7 watch, <= 12 review, above high. Each language of the
   pack is its own bank (Q118). A tie between options is split evenly (the bot's expected score), so a bot gains nothing
   where the options do not differ in what it reads.
   Then a small classifier of form features (§4.3): a logistic regression trained on all chapters but one, tested on the one
   left out; if it predicts the key of unseen chapters well above chance, the bank leaks in a way no single rule names. */
import { LEAKS } from './leak_rules.ts';
import { choiceItems, leakContext, leaksHard, surface, type ChoiceItem, type LeakContext, type Surface } from './leaks.ts';
import { isObj, list, obj, objs, s, type Obj } from './util.ts';

export type Band = 'low' | 'watch' | 'review' | 'high';
export interface BotResult {
  readonly id: string;
  readonly name: string;
  /** what the bot does, in a line */
  readonly does: string;
  readonly n: number;
  /** the bot's share right, and chance on the same items (0–1) */
  readonly score: number;
  readonly chance: number;
  /** score − chance, in percentage points */
  readonly advantage: number;
  readonly p: number;
  readonly band: Band;
  /** n >= LEAKS.minItems, significant after Holm, band review or high */
  readonly flagged: boolean;
  /** the questions it gets right outright (at most 40): what to rewrite */
  readonly wins: readonly string[];
  readonly note?: string;
}
export interface ClassifierResult {
  readonly n: number;
  readonly chapters: number;
  readonly score: number;
  readonly chance: number;
  readonly advantage: number;
  readonly band: Band;
  /** the features with the largest weights (what the bank leaks through) */
  readonly top: readonly string[];
}
export interface LeakBank {
  readonly lang: string;
  readonly items: number;
  readonly bots: readonly BotResult[];
  readonly classifier: ClassifierResult | null;
  /** the authored place of the key in single-answer questions (the app shuffles; a strong skew is a habit of the writer) */
  readonly positions: readonly number[];
  /** Q35: "cannot be determined" options as key and as distractor */
  readonly insufficient: { readonly right: number; readonly wrong: number };
  /** the questions most surface bots answer right: the first the LLM reviewer reads (ANSWER_LEAKS.md §5) */
  readonly suspects: readonly string[];
  /** translations stored as their own files (not in the pack given): their banks were not run (ANSWER_LEAKS.md §9) */
  readonly notAudited?: readonly string[];
}

/* ---------- statistics ---------- */
const erf = (x: number): number => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
};
/** one-sided p of a z score */
const pOf = (z: number): number => 0.5 * (1 - erf(z / Math.SQRT2));
export const bandOf = (pp: number): Band =>
  pp <= LEAKS.bands.low ? 'low' : pp <= LEAKS.bands.watch ? 'watch' : pp <= LEAKS.bands.review ? 'review' : 'high';
/** a number of a list, 0 where there is none */
const at = (a: readonly number[], i: number): number => a[i] ?? 0;
const r1 = (x: number): number => Math.round(x * 10) / 10;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;

/** a sample of expected scores against their chances → the result row (p not yet corrected) */
function tally(
  id: string,
  name: string,
  does: string,
  xs: readonly { got: number; chance: number; id?: string }[],
  note?: string,
): BotResult {
  const n = xs.length,
    got = xs.reduce((a, x) => a + x.got, 0),
    ch = xs.reduce((a, x) => a + x.chance, 0),
    v = xs.reduce((a, x) => a + x.chance * (1 - x.chance), 0);
  const adv = n ? (100 * (got - ch)) / n : 0;
  const p = n && v > 0 ? pOf((got - ch) / Math.sqrt(v)) : 1;
  return {
    id,
    name,
    does,
    n,
    score: n ? r3(got / n) : 0,
    chance: n ? r3(ch / n) : 0,
    advantage: r1(adv),
    p,
    band: bandOf(adv),
    flagged: false,
    wins: xs.flatMap(x => (x.got >= 1 && x.id ? [x.id] : [])).slice(0, 40),
    ...(note ? { note } : {}),
  };
}
/** Holm's step-down correction: flags the rows significant at LEAKS.alpha, with enough items and an advantage of review or high */
function holm(rows: BotResult[]): BotResult[] {
  const order = rows.map((r, i) => [r.p, i] as const).sort((a, b) => a[0] - b[0]);
  const sig = new Set<number>();
  for (let k = 0; k < order.length; k++) {
    const [p, i] = order[k] ?? [1, -1];
    if (p > LEAKS.alpha / (order.length - k)) break;
    sig.add(i);
  }
  return rows.map((r, i) => ({
    ...r,
    p: r3(r.p),
    flagged: sig.has(i) && r.n >= LEAKS.minItems && (r.band === 'review' || r.band === 'high'),
  }));
}

/* ---------- the bots of one question ---------- */
interface Q {
  readonly it: ChoiceItem;
  readonly f: readonly Surface[];
}
/** the expected score of picking the options with the highest value (ties split evenly) */
const pickMax = (q: Q, val: (f: Surface, i: number, n: number) => number): number => {
  const v = q.f.map((f, i) => val(f, i, q.f.length));
  const top = Math.max(...v);
  const best = v.flatMap((x, i) => (x === top ? [i] : []));
  return q.it.right.length === 1 ? best.filter(i => q.it.right.includes(i)).length / best.length : 0;
};
const single = (q: Q): number => (q.it.right.length === 1 ? 1 / q.it.options.length : 0);
const median = (xs: readonly number[]): number => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length % 2 ? at(a, (a.length - 1) / 2) : (at(a, a.length / 2 - 1) + at(a, a.length / 2)) / 2;
};

interface SurfaceBot {
  readonly id: string;
  readonly name: string;
  readonly does: string;
  readonly val: (f: Surface, i: number, n: number, q: Q) => number;
  /** reads the authored order, which the app shuffles: reported, never flagged */
  readonly authored?: boolean;
}
export const SURFACE_BOTS: readonly SurfaceBot[] = [
  { id: 'longest', name: 'Longest Bot', does: 'always the longest option', val: f => f.chars },
  { id: 'shortest', name: 'Shortest Bot', does: 'always the shortest option', val: f => -f.chars },
  { id: 'first', name: 'First Bot', does: 'always the first option as written', val: (_f, i) => -i, authored: true },
  { id: 'last', name: 'Last Bot', does: 'always the last option as written', val: (_f, i) => i, authored: true },
  {
    id: 'middle',
    name: 'Middle Bot',
    does: 'always the middle option as written',
    val: (_f, i, n) => -Math.abs(i - (n - 1) / 2),
    authored: true,
  },
  { id: 'keyword', name: 'Keyword Bot', does: 'the most words shared with the question', val: f => f.stemOverlap },
  { id: 'textbook', name: 'Textbook Bot', does: "the longest run of words shared with the lesson's text", val: f => f.textbook },
  { id: 'technical', name: 'Technical Bot', does: 'the most technical terms (concepts of the map, code, acronyms)', val: f => f.terms },
  { id: 'cautious', name: 'Cautious Bot', does: 'the most hedges ("usually", "may", "depends")', val: f => f.hedges },
  { id: 'absolute', name: 'Absolute Avoider', does: 'the fewest absolutes ("always", "never", "only")', val: f => -f.absolutes },
  { id: 'positive', name: 'Positive Bot', does: 'the most positive, supportive wording', val: f => f.positives },
  {
    id: 'verbose',
    name: 'Verbose Bot',
    does: 'the most sentences, then the most connectives',
    val: f => f.sentences * 100 + f.connectives,
  },
  { id: 'numeric', name: 'Numeric Bot', does: 'the most numbers', val: f => f.numbers },
  {
    id: 'balanced',
    name: 'Balanced Bot',
    does: 'the most even-handed option ("but", "while", "depends"), no absolutes, closest to the median length',
    val: (f, _i, _n, q) => f.balance * 1000 - f.absolutes * 100 - Math.abs(f.chars - median(q.f.map(x => x.chars))) / 1000,
  },
];

/* ---------- the classifier of form features ---------- */
export const FORM_FEATURES = [
  'longest',
  'shortest',
  'length',
  'sentences',
  'hedges',
  'absolutes',
  'positives',
  'numbers',
  'parens',
  'terms',
  'stem',
  'textbook',
  'explains',
  'stop',
  'codes',
] as const;
function formVectors(q: Q): number[][] {
  const fs = q.f,
    mean = (k: keyof Surface): number => fs.reduce((a, f) => a + f[k], 0) / fs.length;
  const lens = fs.map(f => f.chars),
    mx = Math.max(...lens),
    mn = Math.min(...lens),
    ml = mean('chars'),
    sd = Math.sqrt(lens.reduce((a, x) => a + (x - ml) ** 2, 0) / lens.length) || 1;
  const d = (f: Surface, k: keyof Surface): number => f[k] - mean(k);
  return fs.map(f => [
    f.chars === mx ? 1 : 0,
    f.chars === mn ? 1 : 0,
    (f.chars - ml) / sd,
    d(f, 'sentences'),
    d(f, 'hedges'),
    d(f, 'absolutes'),
    d(f, 'positives'),
    d(f, 'numbers'),
    d(f, 'parens'),
    d(f, 'terms'),
    d(f, 'stemOverlap'),
    d(f, 'textbook') / 4,
    d(f, 'explains'),
    d(f, 'finalStop'),
    d(f, 'codes'),
  ]);
}
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));
function train(rows: readonly { x: number[]; y: number }[]): number[] {
  const D = FORM_FEATURES.length;
  const w = new Array<number>(D + 1).fill(0);
  if (!rows.length) return w;
  const pos = rows.filter(r => r.y).length,
    wPos = rows.length / (2 * Math.max(1, pos)),
    wNeg = rows.length / (2 * Math.max(1, rows.length - pos));
  for (let epoch = 0; epoch < 200; epoch++) {
    const g = new Array<number>(D + 1).fill(0);
    for (const r of rows) {
      const z = at(w, D) + r.x.reduce((a, x, k) => a + x * at(w, k), 0);
      const e = (sigmoid(z) - r.y) * (r.y ? wPos : wNeg);
      r.x.forEach((x, k) => (g[k] = at(g, k) + e * x));
      g[D] = at(g, D) + e;
    }
    for (let k = 0; k <= D; k++) w[k] = at(w, k) - ((0.5 * at(g, k)) / rows.length + (k < D ? 0.01 * at(w, k) : 0));
  }
  return w;
}
function classify(qs: readonly Q[]): ClassifierResult | null {
  const sq = qs.filter(q => q.it.right.length === 1 && !q.it.multi);
  const chapters = [...new Set(sq.map(q => q.it.chapter))];
  if (sq.length < LEAKS.classifier.minItems || chapters.length < LEAKS.classifier.minChapters) return null;
  const vec = new Map(sq.map(q => [q, formVectors(q)]));
  const rowsOf = (xs: readonly Q[]): { x: number[]; y: number }[] =>
    xs.flatMap(q => (vec.get(q) ?? []).map((x, i) => ({ x, y: q.it.right.includes(i) ? 1 : 0 })));
  const xs: { got: number; chance: number }[] = [];
  for (const ch of chapters) {
    const w = train(rowsOf(sq.filter(q => q.it.chapter !== ch)));
    for (const q of sq.filter(x => x.it.chapter === ch)) {
      const sc = (vec.get(q) ?? []).map(x => x.reduce((a, v, k) => a + v * at(w, k), at(w, FORM_FEATURES.length)));
      const top = Math.max(...sc),
        best = sc.flatMap((v, i) => (Math.abs(v - top) < 1e-9 ? [i] : []));
      xs.push({ got: best.filter(i => q.it.right.includes(i)).length / best.length, chance: 1 / q.it.options.length });
    }
  }
  const all = train(rowsOf(sq));
  const t = tally('classifier', 'Form classifier', '', xs);
  const top = FORM_FEATURES.map((f, k) => [f, at(all, k)] as const)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 3)
    .map(([f, v]) => `${f} ${v > 0 ? '+' : ''}${v.toFixed(2)}`);
  return { n: t.n, chapters: chapters.length, score: t.score, chance: t.chance, advantage: t.advantage, band: t.band, top };
}

/* ---------- a whole bank ---------- */
interface TfItem {
  readonly id: string;
  readonly answer: boolean;
}
interface HotItem {
  readonly id: string;
  readonly right: string;
  readonly regions: readonly { id: string; cx: number; cy: number; area: number }[];
  readonly w: number;
  readonly h: number;
}
function tfItems(c: Obj): TfItem[] {
  const out: TfItem[] = [];
  for (const e of objs(c.exercises)) {
    if (e.type === 'tf' && typeof e.answer === 'boolean') out.push({ id: s(e.id), answer: e.answer });
    if (e.type === 'case')
      objs(e.parts).forEach(
        (p, i) => p.type === 'tf' && typeof p.answer === 'boolean' && out.push({ id: `${s(e.id)}#part${i + 1}`, answer: p.answer }),
      );
  }
  return out;
}
function hotItems(c: Obj, media: Obj): HotItem[] {
  const out: HotItem[] = [];
  for (const e of objs(c.exercises)) {
    if (e.type !== 'img_hotspot' || !Array.isArray(e.answer) || e.answer.length !== 1) continue;
    const m = obj(media[s(e.media)]);
    const regs = objs(Array.isArray(e.regions) ? e.regions : m.regions).map(r => {
      const n = (k: string): number => Number(r[k]) || 0;
      if (r.shape === 'circle') return { id: s(r.id), cx: n('cx'), cy: n('cy'), area: Math.PI * n('r') ** 2 };
      if (r.shape === 'poly') {
        const pts = list(r.points).map(p => list(p).map(Number));
        const xs = pts.map(p => p[0] ?? 0),
          ys = pts.map(p => p[1] ?? 0);
        const area =
          Math.abs(
            pts.reduce((a, p, i) => {
              const q = pts[(i + 1) % pts.length] ?? p;
              return a + (p[0] ?? 0) * (q[1] ?? 0) - (q[0] ?? 0) * (p[1] ?? 0);
            }, 0),
          ) / 2;
        return {
          id: s(r.id),
          cx: xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length),
          cy: ys.reduce((a, x) => a + x, 0) / Math.max(1, ys.length),
          area,
        };
      }
      return { id: s(r.id), cx: n('x') + n('w') / 2, cy: n('y') + n('h') / 2, area: n('w') * n('h') };
    });
    if (regs.length >= 2 && Number(m.w) > 0)
      out.push({ id: s(e.id), right: s(e.answer[0]), regions: regs, w: Number(m.w), h: Number(m.h) });
  }
  return out;
}

/** the bank of one language: its chapters (and the pack's media for the picture bots) */
export function runBank(chapters: readonly unknown[], lang: string, media: Obj = {}, opts: { classifier?: boolean } = {}): LeakBank {
  const qs: Q[] = [];
  const tf: TfItem[] = [],
    hot: HotItem[] = [];
  for (const c of chapters.map(obj)) {
    const ctx: LeakContext = leakContext(c, lang);
    // a tree node off the right path is reached only after a mistake: never scored
    for (const it of choiceItems(c).filter(x => x.onPath)) qs.push({ it, f: it.options.map(o => surface(o, it.stem, ctx)) });
    tf.push(...tfItems(c));
    hot.push(...hotItems(c, media));
  }
  const sq = qs.filter(q => q.it.right.length === 1);
  const rows: BotResult[] = [];
  rows.push(
    tally(
      'random',
      'Random Bot',
      'a random option (the baseline)',
      sq.map(q => ({ got: single(q), chance: single(q) })),
    ),
  );
  const picks = new Map<string, number[]>();
  for (const b of SURFACE_BOTS) {
    const got = sq.map(q => pickMax(q, (f, i, n) => b.val(f, i, n, q)));
    picks.set(b.id, got);
    rows.push(
      tally(
        b.id,
        b.name,
        b.does,
        sq.map((q, k) => ({ got: at(got, k), chance: single(q), id: q.it.id })),
        b.authored
          ? 'reads the order as written; the app shuffles the options, so this measures a habit of the writer, not a leak the learner sees'
          : undefined,
      ),
    );
    // the choices the app shows as written (flaw reasons, tree nodes): there a place IS what the learner sees
    const fixed = sq.flatMap((q, k) => (q.it.shuffled ? [] : [{ got: at(got, k), chance: single(q) }]));
    if (b.authored && fixed.length) rows.push(tally(`${b.id}.fixed`, `${b.name} (choices shown as written)`, b.does, fixed));
  }
  // Pattern Bot: the authored place most often right so far
  {
    const seen = new Map<number, number>();
    const xs = sq.map(q => {
      const n = q.it.options.length,
        cnt = Array.from({ length: n }, (_, i) => seen.get(i) ?? 0),
        top = Math.max(...cnt),
        best = cnt.flatMap((x, i) => (x === top ? [i] : []));
      const got = best.filter(i => q.it.right.includes(i)).length / best.length;
      for (const r of q.it.right) seen.set(r, (seen.get(r) ?? 0) + 1);
      return { got, chance: single(q) };
    });
    rows.push(
      tally(
        'pattern',
        'Pattern Bot',
        'the place that was right most often so far',
        xs,
        'reads the order as written; the app shuffles the options',
      ),
    );
  }
  // Combined Heuristic Bot: each content bot votes with its pick; the option with the most votes
  {
    const content = SURFACE_BOTS.filter(b => !b.authored && b.id !== 'shortest');
    const xs = sq.map(q => {
      const votes = q.f.map(() => 0);
      for (const b of content) {
        const v = q.f.map((f, i) => b.val(f, i, q.f.length, q)),
          top = Math.max(...v),
          best = v.flatMap((x, i) => (x === top ? [i] : []));
        if (best.length < q.f.length) for (const i of best) votes[i] = at(votes, i) + 1 / best.length;
      }
      return { got: pickMax(q, (_f, i) => at(votes, i)), chance: single(q) };
    });
    rows.push(tally('combined', 'Combined Heuristic Bot', 'the option most surface bots pick', xs));
  }
  // multiple response
  const mq = qs.filter(q => q.it.multi);
  const binom = (n: number, k: number): number => {
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
    return r;
  };
  // the app says how many to tick ("select N"), so chance is one set of that size among all of them
  const mChance = (q: Q): number => 1 / binom(q.it.options.length, q.it.right.length);
  rows.push(
    tally(
      'all',
      'Select All Bot',
      'ticks every option of a multiple-response question',
      mq.map(q => ({ got: q.it.right.length === q.it.options.length ? 1 : 0, chance: mChance(q) })),
    ),
  );
  rows.push(
    tally(
      'half',
      'Select Half Bot',
      'ticks half of the options (any half, on average)',
      mq.map(q => {
        const n = q.it.options.length,
          h = Math.ceil(n / 2);
        return { got: q.it.right.length === h ? 1 / binom(n, h) : 0, chance: mChance(q) };
      }),
    ),
  );
  // true / false
  rows.push(
    tally(
      'noerror',
      'No Error Bot',
      'always "true": the statement has no error',
      tf.map(t => ({ got: t.answer ? 1 : 0, chance: 0.5 })),
    ),
  );
  rows.push(
    tally(
      'error',
      'Always Error Bot',
      'always "false": the statement has an error',
      tf.map(t => ({ got: t.answer ? 0 : 1, chance: 0.5 })),
    ),
  );
  // pictures
  const near = (h: HotItem, val: (r: HotItem['regions'][number]) => number): number => {
    const v = h.regions.map(val),
      top = Math.max(...v),
      best = h.regions.filter((_, i) => v[i] === top);
    return best.filter(r => r.id === h.right).length / best.length;
  };
  rows.push(
    tally(
      'centre',
      'Centre Bot',
      'the part nearest the centre of the picture',
      hot.map(h => ({ got: near(h, r => -Math.hypot(r.cx - h.w / 2, r.cy - h.h / 2)), chance: 1 / h.regions.length })),
    ),
  );
  rows.push(
    tally(
      'largest',
      'Largest Region Bot',
      'the largest part of the picture',
      hot.map(h => ({ got: near(h, r => r.area), chance: 1 / h.regions.length })),
    ),
  );
  // sequential exercises: the whole path
  {
    const byEx = new Map<string, Q[]>();
    for (const q of sq) if (q.it.step != null) byEx.set(q.it.ex, [...(byEx.get(q.it.ex) ?? []), q]);
    const xs = [...byEx.values()].map(steps => ({
      got: steps.reduce((a, q) => a * pickMax(q, f => -f.words), 1),
      chance: steps.reduce((a, q) => a * single(q), 1),
    }));
    rows.push(tally('greedy', 'Greedy Bot', 'at every step of a scenario or decision tree, the shortest (cheapest-looking) move', xs));
  }
  rows.push({
    ...tally('default', 'Default Bot', 'keeps the starting order of an order or match exercise', []),
    note: 'guaranteed by the app: order and match never start in the solved order (Q64, ANSWER_LEAKS.md §3)',
  });
  const bots = holm(rows).map(r => (r.note && /order as written/.test(r.note) ? { ...r, flagged: false } : r));
  // what the most bots get right: the reviewer's first reads
  const content = SURFACE_BOTS.filter(b => !b.authored);
  const suspects = sq
    .map(q => ({ id: q.it.id, k: content.filter(b => pickMax(q, (f, i, n) => b.val(f, i, n, q)) === 1).length }))
    .filter(x => x.k >= 3)
    .sort((a, b) => b.k - a.k)
    .map(x => x.id);
  const positions: number[] = [];
  for (const q of sq) {
    const r = q.it.right[0] ?? 0;
    positions[r] = at(positions, r) + 1;
  }
  let iRight = 0,
    iWrong = 0;
  for (const q of qs) q.f.forEach((f, i) => (f.insufficient ? (q.it.right.includes(i) ? iRight++ : iWrong++) : 0));
  return {
    lang,
    items: qs.length + tf.length + hot.length,
    bots,
    classifier: opts.classifier === false ? null : classify(qs),
    positions: Array.from({ length: positions.length }, (_, i) => at(positions, i)),
    insufficient: { right: iRight, wrong: iWrong },
    suspects,
  };
}

/** every bank of a pack: its own language, then each translation (classifier: false skips training the form classifier,
    for the gate, which reads only the bots) */
export function runBots(pack: unknown, opts: { classifier?: boolean } = {}): LeakBank[] {
  const p = obj(pack),
    sj = obj(p.subject),
    media = obj(p.media);
  const out = [runBank(objs(p.chapters), typeof sj.language === 'string' && sj.language ? sj.language : 'en', media, opts)];
  for (const [loc, t] of Object.entries(obj(p.translations)))
    if (isObj(t) && Array.isArray(t.chapters)) out.push(runBank(objs(t.chapters), loc.split('-')[0] ?? loc, media, opts));
  const files = Object.entries(obj(p.translations))
    .filter(([, t]) => !(isObj(t) && Array.isArray(t.chapters)))
    .map(([loc]) => loc);
  return files.length && out[0] ? [{ ...out[0], notAudited: files }, ...out.slice(1)] : out;
}

/** the banks as text, for an agent (the audit report) */
export function botReport(banks: readonly LeakBank[], opts: { suspects?: number } = {}): string {
  const out: string[] = [];
  const pc = (x: number): string => `${Math.round(x * 100)} %`;
  for (const b of banks) {
    out.push(`\n## Answer leaks — ${b.lang} (${b.items} questions; bots with no knowledge, docs/ANSWER_LEAKS.md §4)`);
    if (b.notAudited?.length)
      out.push(
        `- Not run: the translations ${b.notAudited.join(', ')} are separate files, not in this pack — run audit.py on the work folder (it reads them) or check each file`,
      );
    const live = b.bots.filter(r => r.n > 0);
    for (const r of b.bots.filter(x => x.n === 0 && x.id === 'default')) out.push(`- ${r.name}: ${r.note ?? ''}`);
    for (const r of live)
      out.push(
        `- ${r.flagged ? '⚠ ' : ''}${r.name}: ${pc(r.score)} vs chance ${pc(r.chance)} on ${r.n} → ${r.advantage >= 0 ? '+' : ''}${r.advantage} pp (${r.band}${r.p < 0.05 ? `, p=${r.p}` : ''})${r.note ? ` — ${r.note}` : ''}`,
      );
    if (b.classifier)
      out.push(
        `- Form classifier (trained on the other chapters, tested on each unseen one): ${pc(b.classifier.score)} vs chance ${pc(b.classifier.chance)} on ${b.classifier.n} → ${b.classifier.advantage >= 0 ? '+' : ''}${b.classifier.advantage} pp (${b.classifier.band}); it leans on ${b.classifier.top.join(', ')}`,
      );
    if (b.insufficient.right + b.insufficient.wrong)
      out.push(
        `- "Cannot be determined" options: ${b.insufficient.right} as the key, ${b.insufficient.wrong} as a distractor${b.insufficient.right === 0 || b.insufficient.wrong === 0 ? ' — use it both ways (Q35)' : ''}`,
      );
    const flagged = live.filter(r => r.flagged);
    if (flagged.length)
      out.push(
        `→ Revise: ${flagged.map(r => r.name).join(', ')} beat chance by more than ${LEAKS.bands.watch} pp. Rewrite the options of the questions they win (give the wrong options the same length, care and terms as the key), then run the audit again.`,
      );
    if (b.suspects.length) {
      const k = opts.suspects ?? 30;
      out.push(
        `→ The LLM reviewer reads these first (3+ surface bots get them right): ${b.suspects.slice(0, k).join(', ')}${b.suspects.length > k ? ` … +${b.suspects.length - k}` : ''}`,
      );
    }
  }
  return out.join('\n');
}

/** The bots as a gate (rule leak.bots, docs/ANSWER_LEAKS.md §14): a bot with no knowledge that beats chance by more than
    LEAKS.bands.watch points (significant after Holm, enough items) is an error for a new Claude- or Gemini-made pack, or one
    coming through the connector (leaksHard); a warning for older packs. Run where the pack is checked before it is written
    (make_pack.py, through checkPack) and again at upload, on the same verdict, so a package that left the sandbox passes. */
export function botIssues(pack: unknown, fresh = false): { errors: string[]; warnings: string[] } {
  return gate(runBots(pack, { classifier: false }), leaksHard(pack, fresh));
}

/** the same gate on one translation file (noema-translation), with its pack's policy: a translation whose keys are the
    longest is caught when it is checked, in make_pack.py and at upload */
export function translationBotIssues(tr: unknown, pack: unknown, fresh = false): { errors: string[]; warnings: string[] } {
  const t = obj(tr),
    loc = typeof t.locale === 'string' && t.locale ? t.locale : '?';
  const bank = runBank(objs(t.chapters), loc.split('-')[0] ?? loc, obj(obj(pack).media), { classifier: false });
  return gate([bank], leaksHard(pack, fresh));
}

function gate(banks: readonly LeakBank[], hard: boolean): { errors: string[]; warnings: string[] } {
  const E: string[] = [],
    W: string[] = [];
  const pc = (x: number): string => `${String(Math.round(x * 100))} %`;
  for (const b of banks)
    for (const r of b.bots.filter(x => x.flagged)) {
      const how =
        r.id === 'error' || r.id === 'noerror'
          ? 'balance the true/false statements: about as many true as false in the chapter'
          : `rewrite the questions it wins — give the wrong options the same length, care, terms and wording as the key${r.wins.length ? ` (${r.wins.slice(0, 12).join(', ')}${r.wins.length > 12 ? ', …' : ''})` : ''}`;
      (hard ? E : W).push(
        `[leak.bots] ${b.lang}: ${r.name} (${r.does}) gets ${pc(r.score)} right with no knowledge, chance is ${pc(r.chance)} (+${String(r.advantage)} points on ${String(r.n)} questions): ${how}. scripts/audit.py lists every bot and the questions to read first`,
      );
    }
  return { errors: E, warnings: W };
}
