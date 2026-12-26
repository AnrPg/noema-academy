/**
 * PostgreSQL errors as NoemaErrors, in one place (phase-2 review S2-06): a race or a refused constraint answers a code a
 * client can act on, never a 500. The message names no table or constraint (it may reach the caller); the SQLSTATE goes
 * in params.sqlstate (five characters, no personal data) for the server's log.
 *
 *   40001 serialization · 40P01 deadlock → state.stale_revision (retryable: someone changed it meanwhile)
 *   23505 unique → input.constraint (rule unique, not retryable: the same insert clashes again; phase-2 review R2-S1-09)
 *   23514 check · 23502 not null · 23503 foreign key · 22xxx data → input.constraint (params.rule)
 *   a rule a trigger names (RAISE … CONSTRAINT, one of NAMED_RULES) → input.constraint with that rule (R2-S1-02)
 *   42501 insufficient privilege (RLS, the triggers' refusals) → auth.forbidden (params.action 'db', reason)
 *   anything else → internal.unexpected (the message stays only in the log)
 */
import { NoemaError } from '../../kernel/errors.ts';
import { SCHOOL_RULES } from '../../contracts/school.ts';
import { LIBRARY_RULES } from '../../contracts/school-library.ts';
import { LESSON_RULES } from '../../contracts/lessons.ts';
import { WORKLOAD_DB_RULES } from '../../contracts/workload.ts';

const SQLSTATE = /^[0-9A-Z]{5}$/;
/** the rules a trigger of ours raises by name (the names are ours, never a table's: safe to tell the caller) */
const NAMED_RULES: ReadonlySet<string> = new Set([
  'last_owner',
  'ai_draft_rejected',
  'erasing',
  ...SCHOOL_RULES,
  ...LIBRARY_RULES,
  ...LESSON_RULES,
  ...WORKLOAD_DB_RULES,
]);

/** The SQLSTATE of a driver error, or null. */
export const sqlstateOf = (thrown: unknown): string | null => {
  const c = thrown && typeof thrown === 'object' ? (thrown as { code?: unknown }).code : undefined;
  return typeof c === 'string' && SQLSTATE.test(c) ? c : null;
};

/** A thrown driver error as a NoemaError (a NoemaError and anything without a SQLSTATE are left to NoemaError.from). */
export function fromPg(thrown: unknown): NoemaError {
  if (thrown instanceof NoemaError) return thrown;
  const state = sqlstateOf(thrown);
  if (!state) return NoemaError.from(thrown);
  const opts = (params: Record<string, string>, retryable = false) => ({
    params: { ...params, sqlstate: state },
    cause: thrown,
    retryable,
  });
  if (state === '40001' || state === '40P01')
    return new NoemaError('state.stale_revision', 'someone changed this meanwhile; read it again and retry', opts({}, true));
  if (state === '23505') return new NoemaError('input.constraint', 'it exists already', opts({ rule: 'unique' }));
  // the driver (postgres) names the constraint constraint_name; RAISE … CONSTRAINT fills the same field
  const raised = thrown as { constraint_name?: unknown; constraint?: unknown };
  const named = raised.constraint_name ?? raised.constraint;
  if (state === '23514' && typeof named === 'string' && NAMED_RULES.has(named))
    return new NoemaError('input.constraint', 'a rule of the data refuses this change', opts({ rule: named }));
  if (state === '23514') return new NoemaError('input.constraint', 'a rule of the data refuses this change', opts({ rule: 'check' }));
  if (state === '23502') return new NoemaError('input.constraint', 'a required value is missing', opts({ rule: 'required' }));
  if (state === '23503') return new NoemaError('input.constraint', 'it names something that does not exist', opts({ rule: 'reference' }));
  if (state.startsWith('22')) return new NoemaError('input.constraint', 'a value the data cannot hold', opts({ rule: 'data' }));
  if (state === '42501')
    return new NoemaError('auth.forbidden', 'the data refuses this change for you', opts({ action: 'db', reason: 'refused' }));
  const message = thrown instanceof Error ? thrown.message : String(thrown);
  return new NoemaError('internal.unexpected', message, opts({}));
}
