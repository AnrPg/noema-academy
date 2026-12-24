/**
 * The automatic selector (plan LX-PED, docs/adr/027, docs/adr/064; learning experience §6.1–6.3): from a plan's pedagogy
 * (the teacher's choices per axis: locked, restricted or open), the constraints of the levels above it (law,
 * accommodations, the assessment's rules), the policy's bindings, what the learner model or the class's data suggest and
 * the learner's preferences, it works out which terms the plan uses and which moves (rule codes) the app makes, each with
 * the term and the level that led to it. Pure and deterministic: the same input gives the same answer.
 *
 * Seven levels, the first wins: law › accommodation › locked › assessment › restricted › policy › learner_preference.
 *  · A term the teacher picks stands on the teacher's own level: `locked` on a locked axis, `restricted` otherwise —
 *    also on an open axis, which the pick restricts to itself. So it always ranks above the selector's candidates (the
 *    policy's fill, the learner model's or the class's suggestions, the learner's preferences): a move of one of those
 *    never removes a move of the teacher's term; in a clash the teacher's side wins and the other is rejected with
 *    `teacher_choice`.
 *  · A teacher's choice is never changed silently: a suggestion that would replace it is rejected (teacher_locked,
 *    teacher_choice, outside_restricted) and shown; a move of a teacher's term that a higher level forbids is rejected
 *    with that level's code and flagged `teacher`, so the teacher sees it.
 *  · Myths are never chosen (myth); terms the catalogue lacks (unknown_term) or on another axis (wrong_axis) neither.
 *  · Every rejection carries a reason code (REASON_CODES).
 */
import {
  ACTING_COVERAGE,
  EXCLUSIVE_RULES,
  FORBIDDEN_RULES,
  levelRank,
  type ConstraintLevel,
  type PedagogyBinding,
  type PriorityLevel,
  type ReasonCode,
  type RuntimeCoverage,
} from '../../../../contracts/pedagogy-runtime.ts';
import { isMyth, type TermLookup } from './bindings.ts';

export type AxisMode = 'locked' | 'restricted' | 'open';

/** The teacher's (or the programme's) choice on one axis of a plan. */
export interface AxisChoice {
  readonly axis: string;
  readonly mode: AxisMode;
  /** locked: the terms, filled in; restricted: the terms allowed; open: none needed */
  readonly terms: readonly string[];
  /** the terms the teacher picked (restricted: among `terms`; open: any): never replaced */
  readonly chosen?: readonly string[];
}
export interface Constraint {
  readonly level: ConstraintLevel;
  /** rule codes no move may make */
  readonly forbid: readonly string[];
}
export interface Suggestion {
  readonly term: string;
  /** where it comes from (the learner model, the class's data): a code, shown with it */
  readonly source?: string;
}

export interface PlanInput {
  readonly choices: readonly AxisChoice[];
  readonly constraints?: readonly Constraint[];
  /** policy level: what the learner model or the class's data suggest */
  readonly suggestions?: readonly Suggestion[];
  /** the learner's preferences (the lowest level) */
  readonly preferences?: readonly Suggestion[];
}

export type ChosenBy = 'teacher' | 'selector';
export interface ChosenTerm {
  readonly axis: string;
  readonly term: string;
  /** the level the choice stands on */
  readonly level: PriorityLevel;
  readonly by: ChosenBy;
  readonly source?: string;
}
export interface Move {
  readonly rule: string;
  /** the term that led to it */
  readonly term: string;
  readonly level: PriorityLevel;
  readonly priority: number;
  readonly coverage: RuntimeCoverage;
  /** other chosen terms that ask for the same move */
  readonly alsoFrom?: readonly string[];
}
export interface Rejection {
  readonly what: 'term' | 'move' | 'constraint';
  readonly term?: string;
  readonly rule?: string;
  readonly axis?: string;
  /** the level of what was rejected */
  readonly from: PriorityLevel;
  /** the level that won (absent: the catalogue itself refuses it) */
  readonly by?: PriorityLevel;
  readonly code: ReasonCode;
  /** it was the teacher's own choice: the teacher is shown it */
  readonly teacher: boolean;
  /** a move: other chosen terms that asked for it too (phase-3 review round 2 S2-R2-15) */
  readonly alsoFrom?: readonly string[];
}
export interface PlanDecision {
  readonly terms: readonly ChosenTerm[];
  readonly moves: readonly Move[];
  readonly rejected: readonly Rejection[];
  /** chosen terms with no binding that acts: design labels only */
  readonly labels: readonly string[];
  /** restricted axes the teacher left without a pick that nothing could fill */
  readonly undecided: readonly string[];
}

const termOrder = (a: { term: string }, b: { term: string }): number => (a.term < b.term ? -1 : a.term > b.term ? 1 : 0);

export function selectPlan(input: PlanInput, bindings: readonly PedagogyBinding[], c: TermLookup): PlanDecision {
  const bound = new Map(bindings.map(b => [b.term, b]));
  const rejected: Rejection[] = [];
  const terms: ChosenTerm[] = [];
  const choiceOf = new Map(input.choices.map(x => [x.axis, x]));
  const has = (axis: string, term: string) => terms.some(t => t.axis === axis && t.term === term);
  /** the catalogue's own refusals: unknown, a myth, or on another axis */
  const refusal = (term: string, axis: string | null): ReasonCode | null => {
    const t = c.term(term);
    if (!t) return 'unknown_term';
    if (isMyth(c, term)) return 'myth';
    if (axis !== null && t.axis !== axis) return 'wrong_axis';
    return null;
  };

  // 1. the teacher's choices: kept as they are (only the catalogue's refusals take a term out)
  for (const ch of input.choices) {
    // the teacher's pick on an open axis restricts the axis to itself: it ranks with the restricted level, above the
    // selector's own candidates (policy, learner_preference), so no suggestion can remove its moves
    const level: PriorityLevel = ch.mode === 'locked' ? 'locked' : 'restricted';
    const keep = (term: string, lvl: PriorityLevel): boolean => {
      const no = refusal(term, ch.axis);
      if (no) rejected.push({ what: 'term', term, axis: ch.axis, from: lvl, code: no, teacher: true });
      return !no;
    };
    if (ch.mode === 'locked') {
      for (const term of ch.terms)
        if (keep(term, 'locked') && !has(ch.axis, term)) terms.push({ axis: ch.axis, term, level, by: 'teacher' });
      continue;
    }
    if (ch.mode === 'restricted') for (const term of ch.terms) keep(term, 'restricted');
    for (const term of ch.chosen ?? []) {
      if (!keep(term, level)) continue;
      if (ch.mode === 'restricted' && !ch.terms.includes(term)) {
        rejected.push({ what: 'term', term, axis: ch.axis, from: level, by: 'restricted', code: 'outside_restricted', teacher: true });
        continue;
      }
      if (!has(ch.axis, term)) terms.push({ axis: ch.axis, term, level, by: 'teacher' });
    }
  }

  // 2. the selector's candidates, highest level first: the policy's bound terms and the suggestions (policy), then the
  //    learner's preferences; each fills an axis only where the teacher left room, otherwise it is rejected with a code
  type Candidate = { term: string; level: PriorityLevel; source?: string; priority: number };
  const pri = (term: string) => bound.get(term)?.priority ?? Number.MAX_SAFE_INTEGER;
  const candidates: Candidate[] = [
    ...(input.suggestions ?? []).map(s => ({
      term: s.term,
      level: 'policy' as const,
      ...(s.source ? { source: s.source } : {}),
      priority: pri(s.term),
    })),
    ...(input.preferences ?? []).map(s => ({
      term: s.term,
      level: 'learner_preference' as const,
      ...(s.source ? { source: s.source } : {}),
      priority: pri(s.term),
    })),
  ];
  // the policy's own terms fill an axis the teacher restricted without picking (among the allowed ones)
  for (const ch of input.choices)
    if (ch.mode === 'restricted' && !(ch.chosen ?? []).length)
      for (const b of bindings)
        if (ch.terms.includes(b.term) && ACTING_COVERAGE.includes(b.coverage) && !refusal(b.term, ch.axis))
          candidates.push({ term: b.term, level: 'policy', source: 'policy', priority: b.priority });
  candidates.sort((a, b) => levelRank(a.level) - levelRank(b.level) || a.priority - b.priority || termOrder(a, b));
  for (const cand of candidates) {
    const no = refusal(cand.term, null);
    const axis = c.term(cand.term)?.axis;
    if (no || axis === undefined) {
      rejected.push({ what: 'term', term: cand.term, from: cand.level, code: no ?? 'unknown_term', teacher: false });
      continue;
    }
    if (has(axis, cand.term)) continue;
    const ch = choiceOf.get(axis);
    const reject = (by: PriorityLevel, code: ReasonCode) =>
      rejected.push({ what: 'term', term: cand.term, axis, from: cand.level, by, code, teacher: false });
    if (ch?.mode === 'locked') reject('locked', 'teacher_locked');
    else if ((ch?.chosen ?? []).length) reject('restricted', 'teacher_choice');
    else if (ch?.mode === 'restricted' && !ch.terms.includes(cand.term)) reject('restricted', 'outside_restricted');
    else terms.push({ axis, term: cand.term, level: cand.level, by: 'selector', ...(cand.source ? { source: cand.source } : {}) });
  }
  const undecided = input.choices
    .filter(ch => ch.mode === 'restricted' && !terms.some(t => t.axis === ch.axis))
    .map(ch => ch.axis)
    .sort();

  // 3. the moves of the chosen terms' bindings, one per rule (the strongest term asks for it)
  const strength = (m: { level: PriorityLevel; priority: number; term: string }) => [levelRank(m.level), m.priority, m.term] as const;
  const stronger = (a: { level: PriorityLevel; priority: number; term: string }, b: typeof a): boolean => {
    const x = strength(a);
    const y = strength(b);
    return x[0] !== y[0] ? x[0] < y[0] : x[1] !== y[1] ? x[1] < y[1] : x[2] < y[2];
  };
  const byRule = new Map<string, { move: Move; from: string[]; teacher: boolean }>();
  const alsoOf = (e: { from: string[] }): { alsoFrom?: readonly string[] } =>
    e.from.length ? { alsoFrom: [...new Set(e.from)].sort() } : {};
  const labels: string[] = [];
  for (const t of terms) {
    const b = bound.get(t.term);
    if (!b || !ACTING_COVERAGE.includes(b.coverage) || !b.rules.length) {
      labels.push(t.term);
      continue;
    }
    for (const rule of b.rules) {
      const move: Move = { rule, term: t.term, level: t.level, priority: b.priority, coverage: b.coverage };
      const had = byRule.get(rule);
      if (!had) byRule.set(rule, { move, from: [], teacher: t.by === 'teacher' });
      else if (stronger(move, had.move))
        byRule.set(rule, { move, from: [...had.from, had.move.term], teacher: had.teacher || t.by === 'teacher' });
      else {
        had.from.push(t.term);
        // a teacher's term asks for this move too: whoever leads it, the teacher sees what becomes of it
        had.teacher ||= t.by === 'teacher';
      }
    }
  }

  // 4. constraints: a higher level forbids a move; a lower one (the assessment under a teacher's lock) yields
  const forbidders: { level: PriorityLevel; rule: string }[] = [
    ...FORBIDDEN_RULES.map(rule => ({ level: 'law' as const, rule })),
    ...(input.constraints ?? []).flatMap(k => k.forbid.map(rule => ({ level: k.level, rule }))),
  ];
  for (const [rule, entry] of [...byRule].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const against = forbidders.filter(f => f.rule === rule).sort((a, b) => levelRank(a.level) - levelRank(b.level));
    const top = against[0];
    if (!top) continue;
    if (levelRank(top.level) < levelRank(entry.move.level)) {
      byRule.delete(rule);
      rejected.push({
        what: 'move',
        rule,
        term: entry.move.term,
        from: entry.move.level,
        by: top.level,
        code: top.level as ReasonCode,
        teacher: entry.teacher,
        ...alsoOf(entry),
      });
    } else
      for (const f of against)
        rejected.push({
          what: 'constraint',
          rule,
          term: entry.move.term,
          from: f.level,
          by: entry.move.level,
          code: entry.move.level === 'locked' ? 'teacher_locked' : 'teacher_choice',
          teacher: false,
        });
  }

  // 5. moves that exclude each other, resolved greedily in order of strength (phase-3 review round 2 S2-R2-04): the
  //    teacher's first, then by level, priority and term; a move stays unless a move already kept excludes it. (Pair
  //    by pair, a move removed by a rival that a third move removes later was lost although nothing it excludes stays.)
  //    When exactly one side is the teacher's, the teacher's wins — its level is never below the selector's own, so this
  //    only makes the promise explicit.
  const excludes = new Map<string, Set<string>>();
  for (const [a, b] of EXCLUSIVE_RULES) {
    if (!excludes.has(a)) excludes.set(a, new Set());
    if (!excludes.has(b)) excludes.set(b, new Set());
    excludes.get(a)?.add(b);
    excludes.get(b)?.add(a);
  }
  const strongestFirst = [...byRule.values()].sort((x, y) =>
    x.teacher !== y.teacher ? (x.teacher ? -1 : 1) : stronger(x.move, y.move) ? -1 : stronger(y.move, x.move) ? 1 : 0,
  );
  const kept: typeof strongestFirst = [];
  for (const lose of strongestFirst) {
    const rivals = excludes.get(lose.move.rule);
    const win = rivals ? kept.find(k => rivals.has(k.move.rule)) : undefined;
    if (!win) {
      kept.push(lose);
      continue;
    }
    byRule.delete(lose.move.rule);
    rejected.push({
      what: 'move',
      rule: lose.move.rule,
      term: lose.move.term,
      from: lose.move.level,
      by: win.move.level,
      code:
        win.move.level === 'locked' && lose.move.level !== 'locked'
          ? 'teacher_locked'
          : win.teacher && !lose.teacher
            ? 'teacher_choice'
            : 'lower_priority',
      teacher: lose.teacher,
      ...alsoOf(lose),
    });
  }

  const moves = [...byRule.values()]
    .map(e => (e.from.length ? { ...e.move, alsoFrom: [...new Set(e.from)].sort() } : e.move))
    .sort((a, b) => levelRank(a.level) - levelRank(b.level) || a.priority - b.priority || (a.rule < b.rule ? -1 : 1));
  return {
    terms: terms.sort((a, b) => (a.axis < b.axis ? -1 : a.axis > b.axis ? 1 : termOrder(a, b))),
    moves,
    rejected,
    labels: [...new Set(labels)].sort(),
    undecided,
  };
}

/** the levels of the selector's own candidates: what they reject of the teacher's is a silent change */
const SELECTOR_LEVELS: readonly PriorityLevel[] = ['policy', 'learner_preference'];

/**
 * The selector's promise, checked: every term the teacher chose that the catalogue accepts is in the decision, as the
 * teacher's, and no move a teacher's term asks for was removed by the selector's own levels (the policy, the learner's
 * preference). (The gate tests and the application call it; a broken promise is a bug, never a silent change.)
 */
export function keepsTeacherChoices(input: PlanInput, d: PlanDecision, c: TermLookup): boolean {
  if (d.rejected.some(r => r.teacher && r.what !== 'constraint' && r.by !== undefined && SELECTOR_LEVELS.includes(r.by))) return false;
  for (const ch of input.choices) {
    const mine = ch.mode === 'locked' ? ch.terms : (ch.chosen ?? []).filter(t => ch.mode !== 'restricted' || ch.terms.includes(t));
    for (const term of mine) {
      const t = c.term(term);
      if (!t || t.axis !== ch.axis || isMyth(c, term)) continue;
      if (!d.terms.some(x => x.axis === ch.axis && x.term === term && x.by === 'teacher')) return false;
    }
  }
  return true;
}

export interface Explanation {
  readonly about: { readonly term?: string; readonly rule?: string };
  /**
   * applied: in the plan (a term: with every move it asks for); partly: a term in the plan of which some moves were
   * rejected; rejected: with its reasons (a term: also when it is chosen but every move it asked for was rejected);
   * absent: nothing asked for it
   */
  /** kept_without_moves: a chosen term still in the plan (a label) whose every move was removed */
  readonly decision: 'applied' | 'partly' | 'kept_without_moves' | 'rejected' | 'absent';
  readonly terms: readonly ChosenTerm[];
  readonly moves: readonly Move[];
  readonly rejected: readonly Rejection[];
}

/** Why a term or a move is (or is not) in a decision: the entries that name it. */
export function explain(d: PlanDecision, about: { term?: string; rule?: string }): Explanation {
  const terms = d.terms.filter(t => about.term !== undefined && t.term === about.term);
  const moves = d.moves.filter(
    m =>
      (about.rule !== undefined && m.rule === about.rule) ||
      (about.term !== undefined && (m.term === about.term || m.alsoFrom?.includes(about.term))),
  );
  // a term's rejections: the moves it led and those it asked for too (alsoFrom), phase-3 review round 2 S2-R2-15
  const rejected = d.rejected.filter(
    r =>
      (about.rule !== undefined && r.rule === about.rule) ||
      (about.term !== undefined && (r.term === about.term || r.alsoFrom?.includes(about.term))),
  );
  let decision: Explanation['decision'];
  if (about.rule !== undefined) decision = moves.some(m => m.rule === about.rule) ? 'applied' : rejected.length ? 'rejected' : 'absent';
  else if (!terms.length) decision = rejected.length ? 'rejected' : 'absent';
  else {
    // a chosen term is applied only as far as its moves are: the moves it asked for that were rejected count against it
    const lost = rejected.some(r => r.what === 'move');
    decision = !lost ? 'applied' : moves.length ? 'partly' : 'kept_without_moves';
  }
  return {
    about: { ...(about.term !== undefined ? { term: about.term } : {}), ...(about.rule !== undefined ? { rule: about.rule } : {}) },
    decision,
    terms,
    moves,
    rejected,
  };
}
