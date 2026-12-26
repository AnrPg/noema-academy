/**
 * The failure taxonomy (docs/adr/012): what a client, an agent or a person should DO with each NoemaError code.
 *
 * Every code of ADR 004 maps to
 *   • failureClass — what kind of failure it is (input.schema.invalid, auth.forbidden, dependency.timeout …);
 *   • retryClass   — transient (the same call may work later, with the same idempotency key), permanent (it will not,
 *                    change something first), unknown (a human or a bug decides);
 *   • status       — the HTTP status of an answer that carries it (RFC 9457 problem details);
 *   • action       — the client's next step.
 * The rules below are checked in order; a unit test proves that every code is matched by a rule (none falls through) and
 * that problem details go out and come back unchanged.
 */
import { INTERNAL_ERROR_CODES, NoemaError, USER_ERROR_CODES, isErrorCode, type ErrorCode, type ErrorParams } from './errors.ts';

export type RetryClass = 'transient' | 'permanent' | 'unknown';
export type ClientAction =
  | 'fix_input' // correct the field params.path names
  | 'read_rule' // read the rule's explanation and change the request
  | 'sign_in' // sign in again
  | 'stop' // do not try again; nothing to fix on the client's side
  | 'request_scope' // ask for the scope
  | 'reread' // read the current version and decide again
  | 'new_key' // a new idempotency key for a new intent
  | 'wait_retry' // wait (Retry-After / retryAfterMs), then the same call
  | 'retry_same_key' // try again with the same idempotency key
  | 'tell_admin' // tell the administrator (quota, configuration)
  | 'upgrade' // use a supported contract version
  | 'wait_approval' // wait for a human (MCP: input_required)
  | 'report' // a bug: report it with the correlation id
  | 'free_space'; // free space on the device

export interface FailureInfo {
  readonly failureClass: string;
  readonly retryClass: RetryClass;
  readonly status: number;
  readonly action: ClientAction;
}

type Rule = readonly [match: string | RegExp, info: FailureInfo];
const f = (failureClass: string, retryClass: RetryClass, status: number, action: ClientAction): FailureInfo =>
  Object.freeze({ failureClass, retryClass, status, action });

/** First match wins: exact codes first, then families. */
const RULES: readonly Rule[] = [
  // the registry's codes (C §5 of the contracts catalogue)
  ['input.invalid', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['input.constraint', f('input.constraint.violation', 'permanent', 422, 'read_rule')],
  ['auth.not_signed_in', f('auth.invalid_token', 'permanent', 401, 'sign_in')],
  ['auth.session_expired', f('auth.invalid_token', 'permanent', 401, 'sign_in')],
  ['auth.forbidden', f('auth.forbidden', 'permanent', 403, 'stop')],
  ['auth.missing_scope', f('auth.missing_scope', 'permanent', 403, 'request_scope')],
  ['state.not_found', f('state.not_found', 'permanent', 404, 'stop')],
  ['records.not_found', f('state.not_found', 'permanent', 404, 'stop')],
  ['ops.unknown', f('state.not_found', 'permanent', 404, 'stop')],
  ['settings.unknown', f('state.not_found', 'permanent', 404, 'stop')],
  ['plugin.unknown', f('state.not_found', 'permanent', 404, 'stop')],
  ['state.stale_revision', f('state.conflict', 'permanent', 412, 'reread')],
  ['remote.conflict', f('state.conflict', 'transient', 412, 'reread')],
  ['cloud.keeps_changing', f('state.conflict', 'transient', 409, 'reread')],
  ['idempotency.key_conflict', f('idempotency.duplicate', 'permanent', 409, 'new_key')],
  ['rate.limited', f('rate.limit.exceeded', 'transient', 429, 'wait_retry')],
  ['quota.exceeded', f('quota.exceeded', 'permanent', 409, 'tell_admin')],
  ['dependency.unavailable', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  ['dependency.timeout', f('dependency.timeout', 'transient', 504, 'retry_same_key')],
  ['version.unsupported', f('dependency.contract_mismatch', 'permanent', 409, 'upgrade')],
  ['human.approval_required', f('state.conflict', 'unknown', 202, 'wait_approval')],
  ['ops.invalid_descriptor', f('internal.invariant_violation', 'unknown', 500, 'report')],
  ['settings.level', f('input.constraint.violation', 'permanent', 422, 'read_rule')],
  ['settings.locked', f('auth.forbidden', 'permanent', 403, 'read_rule')],
  ['settings.out_of_range', f('input.constraint.violation', 'permanent', 422, 'read_rule')],
  ['settings.invalid', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['plugin.permission', f('auth.forbidden', 'permanent', 403, 'stop')],
  ['plugin.sandbox', f('input.constraint.violation', 'permanent', 422, 'read_rule')],
  // a tool task's tool (docs/adr/057): the learner's credential, the tool's answer
  ['tool.credential_missing', f('auth.invalid_token', 'permanent', 401, 'fix_input')],
  ['tool.denied', f('auth.forbidden', 'permanent', 403, 'fix_input')],
  ['tool.unreachable', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  // the server runner (docs/adr/072)
  ['runner.unavailable', f('dependency.unavailable', 'transient', 503, 'wait_retry')],
  ['runner.busy', f('dependency.unavailable', 'transient', 503, 'wait_retry')],
  ['runner.signature', f('auth.invalid_token', 'permanent', 401, 'tell_admin')],
  ['sandbox.failed', f('dependency.unavailable', 'unknown', 502, 'retry_same_key')],
  // terminal workspaces (docs/adr/072 "Phase 4b")
  ['workspace.closed', f('state.not_found', 'permanent', 410, 'stop')],
  ['workspace.ticket', f('auth.invalid_token', 'permanent', 401, 'reread')],
  // an image's probe that gave no reading (phase 5): the file may be broken or too large; another check may read it
  ['workspace.probe', f('dependency.unavailable', 'unknown', 502, 'retry_same_key')],
  // the Noema Companion on the learner's computer (docs/adr/083)
  ['companion.absent', f('dependency.unavailable', 'transient', 503, 'wait_retry')],
  ['companion.blocked', f('auth.forbidden', 'permanent', 403, 'read_rule')],
  ['companion.unpaired', f('auth.invalid_token', 'permanent', 401, 'read_rule')],
  ['companion.outdated', f('dependency.contract_mismatch', 'permanent', 409, 'upgrade')],
  ['companion.denied', f('auth.forbidden', 'permanent', 403, 'stop')],
  ['companion.program_missing', f('state.not_found', 'permanent', 404, 'read_rule')],
  ['companion.bridge_missing', f('dependency.unavailable', 'permanent', 409, 'read_rule')],
  ['companion.pair_code', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['companion.pair_expired', f('state.not_found', 'permanent', 410, 'new_key')],
  // the app's own codes
  ['invariant.failed', f('internal.invariant_violation', 'unknown', 500, 'report')],
  ['internal.unexpected', f('internal.unexpected', 'unknown', 500, 'report')],
  ['storage.quota', f('quota.exceeded', 'permanent', 507, 'free_space')],
  ['cloud.storage_full', f('quota.exceeded', 'permanent', 507, 'tell_admin')],
  [/^storage\./, f('dependency.unavailable', 'unknown', 500, 'report')],
  ['remote.unknown_collection', f('internal.invariant_violation', 'unknown', 500, 'report')],
  ['sync.invalid_event', f('input.schema.invalid', 'permanent', 422, 'stop')],
  ['compute.timeout', f('dependency.timeout', 'transient', 504, 'retry_same_key')],
  ['compute.cancelled', f('state.cancelled', 'permanent', 499, 'stop')],
  [/^compute\./, f('dependency.unavailable', 'unknown', 500, 'report')],
  ['ui.unavailable', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  ['piece.unavailable', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  ['piece.stale', f('dependency.contract_mismatch', 'permanent', 409, 'upgrade')],
  ['languages.unavailable', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  ['ai.unsupported', f('dependency.contract_mismatch', 'permanent', 422, 'read_rule')],
  ['hlc.drift', f('input.constraint.violation', 'permanent', 422, 'stop')],
  [/^hlc\./, f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['day.invalid', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['id.invalid', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['events.invalid', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['events.closed', f('state.not_ready', 'transient', 409, 'wait_retry')],
  ['study.invalid', f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  [/^container\./, f('internal.invariant_violation', 'unknown', 500, 'report')],
  // user codes by family (docs/i18n.md §6.2)
  [
    /^auth\.(invalid_credentials|email_not_confirmed|user_not_found|user_banned|email_not_authorized)$/,
    f('auth.invalid_credentials', 'permanent', 401, 'sign_in'),
  ],
  [/^auth\.(user_already_exists|email_exists|same_password)$/, f('state.conflict', 'permanent', 409, 'fix_input')],
  [
    /^auth\.(weak_password|weak_password_other|email_invalid|captcha_failed|otp_expired)$/,
    f('input.constraint.violation', 'permanent', 422, 'fix_input'),
  ],
  [/^auth\.(email_rate_limit|rate_limit)$/, f('rate.limit.exceeded', 'transient', 429, 'wait_retry')],
  ['auth.signup_disabled', f('auth.forbidden', 'permanent', 403, 'tell_admin')],
  ['auth.oauth_failed', f('auth.invalid_credentials', 'permanent', 401, 'sign_in')],
  ['auth.network', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  [/^auth\.(server|unknown)$/, f('dependency.unavailable', 'unknown', 502, 'retry_same_key')],
  ['cloud.network', f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  ['cloud.schema_old', f('dependency.contract_mismatch', 'permanent', 409, 'tell_admin')],
  ['cloud.permission', f('auth.forbidden', 'permanent', 403, 'stop')],
  ['cloud.too_large', f('input.constraint.violation', 'permanent', 413, 'read_rule')],
  ['cloud.rate_limit', f('rate.limit.exceeded', 'transient', 429, 'wait_retry')],
  [/^cloud\.(server|unknown)$/, f('dependency.unavailable', 'unknown', 502, 'retry_same_key')],
  [/^cloud\.selftest\./, f('dependency.contract_mismatch', 'permanent', 409, 'tell_admin')],
  [/^share\./, f('input.constraint.violation', 'permanent', 422, 'fix_input')],
  ['files.too_big', f('input.constraint.violation', 'permanent', 413, 'read_rule')],
  [/^files\.(no_reader|no_writer)$/, f('dependency.unavailable', 'permanent', 501, 'stop')],
  [/^files\./, f('input.schema.invalid', 'permanent', 400, 'fix_input')],
  ['roadmap.restructure', f('input.constraint.violation', 'permanent', 422, 'read_rule')],
  ['packgen.no_file_read', f('input.constraint.violation', 'permanent', 422, 'fix_input')],
  ['packgen.invalid', f('dependency.contract_mismatch', 'transient', 502, 'retry_same_key')], // the AI's pack: a new try makes another
  [/^ai\.(unauthorized|unauthorized_short|forbidden)$/, f('auth.invalid_token', 'permanent', 401, 'tell_admin')],
  [/^ai\.(no_credit|no_credit_short|quota)$/, f('quota.exceeded', 'permanent', 402, 'tell_admin')],
  [/^ai\.no_key\./, f('auth.missing_credentials', 'permanent', 401, 'tell_admin')],
  [/^ai\.(too_large|job\.too_long|job\.budget)$/, f('input.constraint.violation', 'permanent', 413, 'read_rule')],
  ['ai.rate_limited', f('rate.limit.exceeded', 'transient', 429, 'wait_retry')],
  ['ai.overloaded', f('dependency.unavailable', 'transient', 503, 'wait_retry')],
  [/^ai\.(network|network_gemini|no_connection)$/, f('dependency.unavailable', 'transient', 503, 'retry_same_key')],
  [/^ai\.(aborted|job\.stopped)$/, f('state.cancelled', 'permanent', 499, 'stop')],
  [/^ai\.(not_json|invalid)$/, f('dependency.contract_mismatch', 'transient', 502, 'retry_same_key')],
  ['ai.job.refused', f('input.constraint.violation', 'permanent', 422, 'read_rule')],
  ['ai.skill_unavailable', f('dependency.unavailable', 'permanent', 503, 'tell_admin')],
  [/^ai\.(http|api|api_claude|api_gemini)$/, f('dependency.unavailable', 'unknown', 502, 'retry_same_key')],
  [/^img\.(method|origin|bad_origin)$/, f('auth.forbidden', 'permanent', 403, 'stop')],
  [/^img\.(timeout)$/, f('dependency.timeout', 'transient', 504, 'retry_same_key')],
  [/^img\.(unreachable|upstream|http|download_failed)$/, f('dependency.unavailable', 'transient', 502, 'retry_same_key')],
  [/^img\.(too_large|picture_too_large|redirects)$/, f('input.constraint.violation', 'permanent', 413, 'read_rule')],
  [/^img\./, f('input.schema.invalid', 'permanent', 400, 'fix_input')],
];

const CACHE = new Map<string, FailureInfo | null>();
/** The rule that matches a code, or null (a test proves none of the known codes gets null). */
export function failureRule(code: string): FailureInfo | null {
  let hit = CACHE.get(code);
  if (hit !== undefined) return hit;
  hit = null;
  for (const [m, info] of RULES)
    if (typeof m === 'string' ? m === code : m.test(code)) {
      hit = info;
      break;
    }
  CACHE.set(code, hit);
  return hit;
}

const FALLBACK = f('internal.unexpected', 'unknown', 500, 'report');
/** What a code means for the client: its failure class, retry class, HTTP status and action. */
export function failureOf(code: ErrorCode): FailureInfo {
  return failureRule(code) ?? FALLBACK;
}

export const ALL_ERROR_CODES: readonly ErrorCode[] = Object.freeze([...USER_ERROR_CODES, ...INTERNAL_ERROR_CODES]);

/** RFC 9457 problem details, with the NoemaError code and the taxonomy as extension members. */
export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly instance?: string;
  readonly code: ErrorCode;
  readonly params: ErrorParams;
  readonly failureClass: string;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly correlationId?: string;
}

/** A URN, so the type names the code and follows no host (a rename moves no problem type). */
export const PROBLEM_TYPE_BASE = 'urn:noema:problem:';

/** What a caller reads for an error the server did not expect: the real message stays in the server's log. */
export const UNEXPECTED_DETAIL = 'An unexpected error on the server. Quote the correlation id when you report it.';

/**
 * The codes whose message may carry a backend's own words (the Docker Engine's or the Kubernetes API's answer, with
 * namespaces, quotas, image names; a socket error with a cluster address: docs/adr/072, review R14): their caller reads a
 * fixed text instead, and only the params named here (the runner's log keeps the rest).
 */
export const BACKEND_DETAILS: Readonly<Partial<Record<ErrorCode, { readonly detail: string; readonly params: readonly string[] }>>> =
  Object.freeze({
    'sandbox.failed': {
      detail: 'Our code server could not prepare or run the sandbox. Try again in a moment.',
      params: ['step'],
    },
    'runner.unavailable': {
      // the text is the catalog's (err.runner.unavailable), so it is the message as the code's raisers write it
      detail: '',
      params: ['language'],
    },
  });

/**
 * A NoemaError as problem details (the HTTP API's error body). An internal failure (failure class internal.*) answers a
 * generic detail: its message may name tables, constraints or other internals, which only the server's log keeps. A code of
 * BACKEND_DETAILS answers its fixed text and only its named params.
 */
export function toProblem(e: NoemaError, extra: { readonly correlationId?: string; readonly instance?: string } = {}): ProblemDetails {
  const info = failureOf(e.code);
  const after = e.params['retryAfterMs'];
  const internal = info.failureClass.startsWith('internal.');
  const backend = BACKEND_DETAILS[e.code];
  const params = backend ? Object.fromEntries(Object.entries(e.params).filter(([k]) => backend.params.includes(k))) : e.params;
  return Object.freeze({
    type: PROBLEM_TYPE_BASE + e.code,
    title: e.code,
    status: e.status ?? info.status,
    detail: internal ? UNEXPECTED_DETAIL : backend ? backend.detail || e.message : e.message,
    ...(extra.instance ? { instance: extra.instance } : {}),
    code: e.code,
    params,
    failureClass: info.failureClass,
    retryable: e.retryable || info.retryClass === 'transient',
    ...(typeof after === 'number' ? { retryAfterMs: after } : {}),
    ...(extra.correlationId ? { correlationId: extra.correlationId } : {}),
  });
}

/** Problem details back to a NoemaError (code, params, message, retryable and status unchanged). */
export function fromProblem(p: Partial<ProblemDetails> & { readonly code?: unknown }): NoemaError {
  const code: ErrorCode = isErrorCode(p.code) ? p.code : 'internal.unexpected';
  return new NoemaError(code, typeof p.detail === 'string' ? p.detail : code, {
    params: p.params ?? {},
    retryable: p.retryable === true,
    ...(typeof p.status === 'number' ? { status: p.status } : {}),
  });
}
