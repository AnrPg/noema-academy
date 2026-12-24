/**
 * How an activity exercise (type sim) is graded (docs/adr/001 D8): the graders by mode, as strategies. Pure.
 *   reported — the activity reports its own result (detail 'stale': code@1's code changed since its last test run, so Check waits);
 *   checks   — rules the app evaluates on the activity's current values with the expression language:
 *              { mode: 'checks', checks: [{ expr, label?, weight? }], pass? }. score = the weighted share of checks met, × 0.85 per
 *              hint used (never below × 0.5); passed = share >= pass (default 1). Nothing done yet (no event) → null: Check waits.
 */
/* i18n-ignore-start */ // grader ids and field names, not text

/** what an activity reported (result), or what the checks grader made of it */
export interface ActivityResult {
  readonly score: number;
  readonly passed: boolean;
  readonly detail: string | null;
  readonly t: number;
  readonly checks?: readonly CheckVerdict[];
}

/** one check's verdict: its label (a key of the activity's strings) and whether it is met */
export interface CheckVerdict {
  readonly label: string | null;
  readonly ok: boolean;
}

/** a grade: ok, score, and for the checks grader each check's verdict */
export interface Grade {
  readonly ok: boolean;
  readonly score: number;
  readonly checks?: readonly CheckVerdict[];
}

/** what a grader reads of a session */
export interface GradedSession {
  readonly result: ActivityResult | null;
  readonly events: number;
  readonly hintsUsed: number;
  values(): Readonly<Record<string, unknown>> | null;
}

/** evaluates an expression of the expression language on the values (throws on a bad one) */
export type Evaluate = (expr: string, values: Readonly<Record<string, unknown>>) => unknown;

/** a grader: → the grade, the result to keep (the checks grader makes one), or null (nothing to grade yet) */
export interface Grader {
  readonly id: string;
  grade(
    sess: GradedSession,
    grading: Readonly<Record<string, unknown>> | null,
    now: number,
  ): { grade: Grade; result?: ActivityResult } | null;
}

/** each hint used: × 0.85, never below × 0.5 */
export const hintFactor = (used: number): number => Math.max(0.5, Math.pow(0.85, used));

/** the XP an exercise loses for its hints (a negative bonus) */
export const hintBonus = (difficulty: number, used: number): number => -Math.round((4 + difficulty * 4) * (1 - hintFactor(used)));

export const reportedGrader: Grader = {
  id: 'reported',
  grade: sess => (sess.result && sess.result.detail !== 'stale' ? { grade: { ok: sess.result.passed, score: sess.result.score } } : null),
};

const truthy = (v: unknown): boolean => (typeof v === 'boolean' ? v : typeof v === 'number' && v !== 0 && !Number.isNaN(v));

/** the checks grader, on the expression language the app has (null: not loaded → Check waits) */
export function checksGrader(evaluate: () => Evaluate | null): Grader {
  return {
    id: 'checks',
    grade(sess, grading, now) {
      const X = evaluate(),
        vals = sess.values();
      if (!vals || !sess.events || !X) return null;
      const cs = Array.isArray(grading?.['checks']) ? (grading['checks'] as unknown[]) : [];
      let tot = 0,
        got = 0;
      const per: CheckVerdict[] = [];
      for (const c of cs) {
        const o = c != null && typeof c === 'object' ? (c as Readonly<Record<string, unknown>>) : {};
        const w = typeof o['weight'] === 'number' && o['weight'] > 0 ? o['weight'] : 1;
        let met: boolean;
        try {
          met = truthy(X(String(o['expr']), vals));
        } catch {
          met = false; // an expression that does not evaluate is a check not met
        }
        tot += w;
        if (met) got += w;
        per.push({ label: typeof o['label'] === 'string' && o['label'] ? o['label'] : null, ok: met });
      }
      const share = tot ? got / tot : 0,
        pass = typeof grading?.['pass'] === 'number' ? grading['pass'] : 1;
      const score = Math.round(share * hintFactor(sess.hintsUsed) * 1e4) / 1e4,
        passed = share >= pass - 1e-9;
      const detail = per
        .map(x => (x.ok ? '+' : '-') + (x.label ?? ''))
        .join(' ')
        .slice(0, 500);
      return { grade: { ok: passed, score, checks: per }, result: { score, passed, detail, checks: per, t: now } };
    },
  };
}
/* i18n-ignore-end */
