/**
 * Term drills (#/termdrill, docs/GLOSSARY.md): the learner picks glossary cards and is tested on them again and again until
 * each is known — questions made from the cards themselves (what a term is, which term a summary describes, what an acronym
 * stands for, what one of its letters stands for, how it relates to the rest of the field) and the cards' own drills.
 *
 * A card is mastered after `need` right answers in a row (2 at first); every wrong answer sets its streak back to 0, asks for
 * one more right answer in a row (at most 4) and brings the card back two or three questions later. The kind of question
 * changes from one time to the next, from recognising (choices) to harder choices and recalling as the streak grows; most
 * questions are answered with a tap, and a typed answer is never longer than TYPE_WORDS words. Pure: the random source
 * comes in.
 */
import {
  entryPatterns,
  firstIn,
  labelOf,
  relationsOf,
  RELATIONS,
  type GlossaryEntry,
  type Lexicon,
} from '../../content/domain/glossary_model.ts';

export type QuestionKind =
  'define' | 'name' | 'expand' | 'acronym' | 'part' | 'relation' | 'category' | 'confused' | 'own' | 'recall' | 'spell';
/** a typed answer has at most this many words; a longer one is a choice or judged by the learner (docs/GLOSSARY.md) */
export const TYPE_WORDS = 3;
const wordsIn = (t: string): number => t.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
/** typed when the answer is short enough to type, else judged by the learner (reveal and tick) */
const typedOrSelf = (a: string): 'typed' | 'self' => (wordsIn(a) <= TYPE_WORDS ? 'typed' : 'self');
export interface DrillQuestion {
  readonly entry: GlossaryEntry;
  readonly kind: QuestionKind;
  /** what the question shows: the term, a summary with the term hidden, an expansion, the part asked, the drill's question… */
  readonly cue: string;
  /** choices (the right one at `answer`), or none: the learner types (typed) or judges themself (self) */
  readonly options?: readonly string[];
  readonly answer: number | string;
  readonly mode: 'choice' | 'typed' | 'self';
  /** part: the acronym's part asked about; relation: the relation's words */
  readonly part?: string;
  readonly rel?: string;
  readonly out?: boolean;
  /** what to read after answering (a drill's why, the card's summary) */
  readonly why?: string;
}
export interface CardProgress {
  streak: number;
  need: number;
  misses: number;
  seen: number;
  due: number;
  last: QuestionKind | null;
  mastered: boolean;
}

const fold = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
/** how far apart two words are (edits) */
export function distance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length,
    n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++)
      cur[j] = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n] ?? 0;
}
/** a typed answer against the right one: accents, case, spaces and punctuation do not count, a small slip is forgiven
    (one edit in short words, about one in seven in long ones) and said */
export function typedOk(given: string, right: string): { readonly ok: boolean; readonly exact: boolean } {
  // a number, a formula or a symbol (-10, 1.5, ∑, E=mc²): every sign counts and nothing is fuzzy; spaces and case do not count
  if (/[^\p{L}\s'’‐-]/u.test(right.normalize('NFD').replace(/\p{M}/gu, ''))) {
    const strict = (t: string): string => t.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');
    const ok = !!strict(given) && strict(given) === strict(right);
    return { ok, exact: ok };
  }
  const g = fold(given),
    r = fold(right);
  if (!g) return { ok: false, exact: false };
  if (g === r) return { ok: true, exact: true };
  const d = distance(g, r);
  return { ok: d <= Math.max(1, Math.floor(r.length / 7)) && r.length >= 4, exact: false };
}

/** the summary with the card's own words hidden (▁▁▁), so naming the term from it is not reading it */
export function masked(e: GlossaryEntry, text: string): string {
  let t = text;
  for (let i = 0; i < 12; i++) {
    const at = firstIn(e, t);
    if (!at) break;
    t = t.slice(0, at[0]) + '▁▁▁' + t.slice(at[1]);
  }
  // the letters of an acronym spelled out ("C-M-G") or a part of a word ("CMG-dependent") stay hidden too
  if (entryPatterns(e).length && e.kind === 'acronym') t = t.split(e.term).join('▁▁▁');
  return t;
}

const shuffle = <T>(xs: readonly T[], rnd: () => number): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
};

/** the cards that make the best wrong choices for a card: those it is confused with, its related ones, its category, its
    neighbours in the ontology, then any */
export function neighbours(lex: Lexicon, e: GlossaryEntry, rnd: () => number): GlossaryEntry[] {
  const near = new Set<string>([
    ...(e.confusedWith ?? []).map(c => c.id),
    ...(e.related ?? []),
    ...relationsOf(lex.ontology, e.id).map(r => r.other),
    ...(e.parts ?? []).flatMap(p => (p.ref ? [p.ref] : [])),
  ]);
  const others = lex.entries.filter(x => x.id !== e.id);
  const score = (x: GlossaryEntry): number =>
    (near.has(x.id) ? 4 : 0) + (x.category && x.category === e.category ? 2 : 0) + (x.kind === e.kind ? 1 : 0) + rnd();
  return [...others].sort((a, b) => score(b) - score(a));
}

/** a choice question: the right value and up to 3 wrong ones from the best neighbours (distinct, never equal to the right one) */
function choice(right: string, wrong: readonly string[], rnd: () => number): { options: string[]; answer: number } | null {
  const seen = new Set([fold(right)]);
  const picks: string[] = [];
  for (const w of wrong) {
    const k = fold(w);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    picks.push(w);
    if (picks.length === 3) break;
  }
  if (picks.length < 2) return null;
  const options = shuffle([right, ...picks], rnd);
  return { options, answer: options.indexOf(right) };
}

/** every question that can be asked about a card now */
export function questionsFor(lex: Lexicon, e: GlossaryEntry, rnd: () => number): DrillQuestion[] {
  const nb = neighbours(lex, e, rnd);
  const out: DrillQuestion[] = [];
  const why = e.short;
  if (e.short) {
    const c = choice(
      e.short,
      nb.map(x => x.short),
      rnd,
    );
    if (c) out.push({ entry: e, kind: 'define', cue: e.term, ...c, mode: 'choice', why });
    const cue = masked(e, e.short);
    if (cue.includes('▁▁▁') || !cue.toLowerCase().includes(e.term.toLowerCase())) {
      const n = choice(
        e.term,
        nb.map(x => x.term),
        rnd,
      );
      if (n) out.push({ entry: e, kind: 'name', cue, ...n, mode: 'choice', why });
      if (wordsIn(e.term) <= TYPE_WORDS) out.push({ entry: e, kind: 'spell', cue, answer: e.term, mode: 'typed', why });
    }
    out.push({ entry: e, kind: 'recall', cue: e.term, answer: e.short, mode: 'self', why: e.explain });
  }
  if (e.kind === 'acronym' && e.expansion) {
    const acr = nb.filter(x => x.kind === 'acronym' && x.expansion);
    const c = choice(
      e.expansion,
      acr.map(x => x.expansion ?? ''),
      rnd,
    );
    if (c) out.push({ entry: e, kind: 'expand', cue: e.term, ...c, mode: 'choice', why });
    else out.push({ entry: e, kind: 'expand', cue: e.term, answer: e.expansion, mode: typedOrSelf(e.expansion), why });
    const a = choice(
      e.term,
      acr.map(x => x.term),
      rnd,
    );
    if (a) out.push({ entry: e, kind: 'acronym', cue: e.expansion, ...a, mode: 'choice', why });
    // a part: a choice among the card's other parts and the parts of its neighbours, else typed (short) or judged
    const pool = [...(e.parts ?? []), ...acr.flatMap(x => x.parts ?? [])].map(x => x.stands);
    for (const p of e.parts ?? [])
      if (p.part !== e.term || (e.parts?.length ?? 0) > 1) {
        const pc = choice(
          p.stands,
          shuffle(
            pool.filter(x => x !== p.stands),
            rnd,
          ),
          rnd,
        );
        out.push({
          entry: e,
          kind: 'part',
          cue: e.term,
          part: p.part,
          ...(pc ? { ...pc, mode: 'choice' as const } : { answer: p.stands, mode: typedOrSelf(p.stands) }),
          why: p.what ?? (p.ref ? lex.byId.get(p.ref)?.short : undefined) ?? why,
        });
      }
  }
  for (const r of relationsOf(lex.ontology, e.id)) {
    const words = RELATIONS[r.rel];
    if (!words) continue;
    const right = labelOf(lex, r.other);
    const others = [...nb.map(x => x.term), ...lex.ontology.nodes.map(n => n.label)].filter(
      x => x !== right && x !== e.term && !relationsOf(lex.ontology, e.id).some(y => y.rel === r.rel && labelOf(lex, y.other) === x),
    );
    const c = choice(right, shuffle(others, rnd), rnd);
    if (c)
      out.push({ entry: e, kind: 'relation', cue: e.term, rel: r.out ? words.fwd : words.back, out: r.out, ...c, mode: 'choice', why });
  }
  // its category, among the field's other categories
  if (e.category) {
    const c = choice(
      e.category,
      shuffle(
        lex.entries.map(x => x.category ?? ''),
        rnd,
      ),
      rnd,
    );
    if (c) out.push({ entry: e, kind: 'category', cue: e.term, ...c, mode: 'choice', why });
  }
  // the card it is confused with, among its other neighbours
  const cw = (e.confusedWith ?? []).flatMap(c => {
    const x = lex.byId.get(c.id);
    return x ? [{ term: x.term, why: c.why }] : [];
  });
  const right = cw[Math.floor(rnd() * cw.length)];
  if (right) {
    const c = choice(
      right.term,
      nb.filter(x => !cw.some(y => y.term === x.term)).map(x => x.term),
      rnd,
    );
    if (c) out.push({ entry: e, kind: 'confused', cue: e.term, ...c, mode: 'choice', why: right.why || why });
  }
  for (const d of e.drills ?? []) {
    if (d.options && d.options.length >= 2) {
      const options = shuffle(d.options, rnd);
      const answer = options.findIndex(o => fold(o) === fold(d.a));
      if (answer >= 0) {
        out.push({ entry: e, kind: 'own', cue: d.q, options, answer, mode: 'choice', why: d.why ?? why });
        continue;
      }
    }
    out.push({ entry: e, kind: 'own', cue: d.q, answer: d.a, mode: typedOrSelf(d.a), why: d.why ?? why });
  }
  return out;
}

const RECOGNISE: ReadonlySet<QuestionKind> = new Set(['define', 'name', 'expand', 'acronym', 'relation']);

/** A drill of chosen cards, until each is mastered. */
export class TermDrill {
  readonly #lex: Lexicon;
  readonly #rnd: () => number;
  readonly cards: readonly GlossaryEntry[];
  readonly progress = new Map<string, CardProgress>();
  #turn = 0;
  #lastId: string | null = null;
  #current: DrillQuestion | null = null;
  answers = 0;
  wrong = 0;

  constructor(lex: Lexicon, cards: readonly GlossaryEntry[], rnd: () => number, o: { readonly need?: number } = {}) {
    this.#lex = lex;
    this.#rnd = rnd;
    this.cards = cards;
    for (const c of cards)
      this.progress.set(c.id, { streak: 0, need: o.need ?? 2, misses: 0, seen: 0, due: 0, last: null, mastered: false });
  }
  get done(): boolean {
    return [...this.progress.values()].every(p => p.mastered);
  }
  get mastered(): number {
    return [...this.progress.values()].filter(p => p.mastered).length;
  }
  get current(): DrillQuestion | null {
    return this.#current;
  }

  /** the next question (null: every card is mastered) */
  next(): DrillQuestion | null {
    const open = this.cards.filter(c => !this.progress.get(c.id)?.mastered);
    if (!open.length) return (this.#current = null);
    const P = (c: GlossaryEntry): CardProgress => this.progress.get(c.id) as CardProgress;
    let pool = open.filter(c => P(c).due <= this.#turn && c.id !== this.#lastId);
    if (!pool.length) pool = open.filter(c => c.id !== this.#lastId);
    if (!pool.length) pool = open;
    // the least known first: a card due again after a miss, then the lowest streak, then the least seen
    const rank = (c: GlossaryEntry): number => P(c).streak * 10 + P(c).seen - (P(c).misses && P(c).due <= this.#turn ? 5 : 0) + this.#rnd();
    const card = [...pool].sort((a, b) => rank(a) - rank(b))[0] as GlossaryEntry;
    const p = P(card);
    const qs = questionsFor(this.#lex, card, this.#rnd);
    // recognise while the streak is 0, then the harder questions (mostly tapped, a few words typed); never the same kind twice in a row
    const want = (q: DrillQuestion): number =>
      (q.kind === p.last ? -10 : 0) +
      (p.streak === 0 ? (RECOGNISE.has(q.kind) ? 3 : 0) : RECOGNISE.has(q.kind) ? 0 : q.mode === 'typed' ? 2 : 3) +
      (q.kind === 'own' ? 2 : 0) +
      this.#rnd() * 2;
    const q = [...qs].sort((a, b) => want(b) - want(a))[0] ?? null;
    this.#current = q;
    this.#lastId = card.id;
    return q;
  }

  /** the answer to the current question → the card is mastered now */
  answer(ok: boolean): { readonly entry: GlossaryEntry; readonly masteredNow: boolean } | null {
    const q = this.#current;
    if (!q) return null;
    const p = this.progress.get(q.entry.id);
    if (!p) return null;
    this.#turn++;
    this.answers++;
    p.seen++;
    p.last = q.kind;
    if (ok) {
      p.streak++;
      if (p.streak >= p.need) p.mastered = true;
      p.due = this.#turn + 1;
    } else {
      this.wrong++;
      p.streak = 0;
      p.misses++;
      p.need = Math.min(4, p.need + 1);
      p.due = this.#turn + 2 + Math.floor(this.#rnd() * 2);
    }
    this.#current = null;
    return { entry: q.entry, masteredNow: ok && p.mastered };
  }

  /** a card's result for its long-term memory, as an FSRS rating: 4 easy (right every time, no more questions than it
      needed), 3 good (right every time), 2 hard (known in the end after one miss), 1 again (missed twice or more) */
  rating(id: string): 1 | 2 | 3 | 4 {
    const p = this.progress.get(id);
    if (!p || p.misses >= 2) return 1;
    if (p.misses === 1) return 2;
    return p.seen <= p.need ? 4 : 3;
  }
}
