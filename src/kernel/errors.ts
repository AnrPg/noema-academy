/**
 * NoemaError: every failure carries a stable machine code (docs/adr/004, docs/i18n.md §6).
 *
 * Two kinds of code:
 *  • USER codes are the error contract of docs/i18n.md §6.2 (the catalog i18n/errors/, key "err." + code). The English
 *    `message` of such an error is exactly the English catalog text (or the server's own words where §6.2 says so), and the
 *    UI shows `i18n.err(e)` — the words in the learner's language. The list below is that table; a unit test keeps them equal.
 *  • INTERNAL codes name failures the code handles itself (a full storage, a refused compare-and-swap, a timed-out job).
 *    They have no catalog entry and are never shown as they are: where the learner must hear about one, the ErrorReporter
 *    maps it to a catalog key (NOTICE_KEYS below), and so does `i18n.err(e)`.
 * Rules (as for §6): a code is never renamed, removed or reused for another meaning; params may be added, never removed.
 */
import { textOf } from './text.ts';

export const USER_ERROR_CODES = [
  // Supabase Auth
  'auth.invalid_credentials',
  'auth.email_not_confirmed',
  'auth.user_already_exists',
  'auth.email_exists',
  'auth.weak_password',
  'auth.weak_password_other',
  'auth.email_rate_limit',
  'auth.rate_limit',
  'auth.otp_expired',
  'auth.oauth_failed',
  'auth.email_invalid',
  'auth.signup_disabled',
  'auth.user_banned',
  'auth.user_not_found',
  'auth.same_password',
  'auth.email_not_authorized',
  'auth.captcha_failed',
  'auth.session_expired',
  'auth.not_signed_in',
  'auth.network',
  'auth.server',
  'auth.unknown',
  // the cloud (PostgREST, Storage)
  'cloud.network',
  'cloud.storage_full',
  'cloud.keeps_changing',
  'cloud.schema_old',
  'cloud.permission',
  'cloud.too_large',
  'cloud.rate_limit',
  'cloud.server',
  'cloud.unknown',
  'cloud.selftest.value_missing',
  'cloud.selftest.row_missing',
  'cloud.selftest.column_missing',
  'cloud.selftest.not_listed',
  'cloud.selftest.content_differs',
  'cloud.selftest.public_unreadable',
  // sharing, files
  'share.invalid_email',
  'share.own_email',
  'files.too_big',
  'files.no_reader',
  'files.not_zip',
  'files.no_pack_json',
  'files.bad_pack_json',
  'files.no_writer',
  'files.tool_missing',
  // Roadmaps
  'roadmap.restructure',
  // the in-browser pack generator (src/features/packgen)
  'packgen.no_file_read',
  'packgen.invalid',
  // AI (Claude, Gemini)
  'ai.unauthorized',
  'ai.unauthorized_short',
  'ai.forbidden',
  'ai.no_credit',
  'ai.no_credit_short',
  'ai.too_large',
  'ai.rate_limited',
  'ai.overloaded',
  'ai.http',
  'ai.api',
  'ai.aborted',
  'ai.network',
  'ai.no_connection',
  'ai.skill_unavailable',
  'ai.no_key.device',
  'ai.no_key.claude',
  'ai.no_key.gemini',
  'ai.no_key.any',
  'ai.api_claude',
  'ai.quota',
  'ai.api_gemini',
  'ai.network_gemini',
  'ai.not_json',
  'ai.invalid',
  'ai.job.too_long',
  'ai.job.budget',
  'ai.job.refused',
  'ai.job.stopped',
  // the picture service (/api/img, /api/file) and the pack builder's pictures (src/adapters/browser/web-pictures.ts)
  'img.method',
  'img.origin',
  'img.bad_origin',
  'img.no_query',
  'img.bad_url',
  'img.scheme',
  'img.blocked',
  'img.unreachable',
  'img.timeout',
  'img.upstream',
  'img.no_main_picture',
  'img.file_type',
  'img.not_picture',
  'img.not_picture_bytes',
  'img.too_large',
  'img.redirects',
  'img.http',
  'img.not_picture_page',
  'img.download_failed',
  'img.unreadable',
  'img.picture_too_large',
  'img.url_scheme',
  // the server runner (docs/adr/072): languages the browser cannot run
  'runner.unavailable',
  // terminal workspaces (docs/adr/072 "Phase 4b"): the learner's workspace closed (idle 15 min, 2 h at most, or replaced)
  'workspace.closed',
  // the Noema Helper (the Companion, docs/adr/083) on the learner's computer: the screens of phase 6 show their words (docs/i18n.md §6.2;
  // .message keeps the Companion's own English, as a server's words)
  'companion.absent', // no Companion answers on the loopback ports (not installed, not running)
  'companion.blocked', // the browser refuses this site the loopback ("local network") permission, or a policy blocks it
  'companion.unpaired', // the Companion does not know this site and account (never paired, or unpaired on either side)
  'companion.outdated', // the Companion speaks another version of the local API (params.api, params.version)
  'companion.denied', // the learner said no in the Companion's own window (an add-in install, a folder)
  'companion.program_missing', // the program the task needs is not on this computer, or older than the task needs (params.program)
  'companion.bridge_missing', // Fusion's add-in NoemaBridge is not installed or not connected (params.bridge)
  'companion.pair_code', // a wrong pairing code (params.left: the tries left)
  'companion.pair_expired', // the pairing is over: expired (2 min), locked after 5 wrong codes, or unknown
] as const;

export const INTERNAL_ERROR_CODES = [
  'storage.quota', // the browser's storage for this site is full (the storage-full signal)
  'storage.unavailable', // no localStorage / IndexedDB (private mode, blocked site data, a test context)
  'storage.corrupt', // a stored value is not what it should be (not JSON, wrong shape)
  'storage.failed', // a storage operation failed for another reason (a transaction error)
  'remote.conflict', // compare-and-swap refused: the row changed since the version the writer read
  'remote.unknown_collection', // a Remote collection the adapter has no table for
  'sync.invalid_event', // an event from the cloud that is not one (skipped; the others are kept)
  'compute.timeout', // a job ran longer than its time limit (its Worker is stopped)
  'compute.cancelled', // a job was cancelled by its caller
  'compute.unknown_job', // no handler is registered for the job name
  'compute.failed', // the job's handler threw
  'compute.unavailable', // no Worker could be started (the inline fallback runs instead)
  'ui.unavailable', // a bundle of screens (build/lang-activities.js) could not be loaded into the page
  'piece.unavailable', // a lazy piece of the page (build/<name>.js: the AI adapters, a screen) could not be loaded (offline, a blocked script)
  'piece.stale', // a lazy piece of another build than the page's build/app.js or build/ui.js (a deploy while the tab was open): reload
  'ai.unsupported', // the provider cannot do what the request asks (e.g. tools on a model without tools)
  'hlc.drift', // a remote hybrid-clock time is too far ahead of this device's clock
  'hlc.invalid', // a hybrid-clock time stamp that cannot be read
  'hlc.overflow', // more events in one millisecond than the counter holds (the physical clock stands still)
  'day.invalid', // not a calendar day "YYYY-MM-DD"
  'id.invalid', // not a valid id of its kind
  'events.invalid', // an event that is not a valid noema.events/v1 event (or not of the log's account)
  'events.closed', // the learning log is not open (no account yet) or was opened for another account
  'languages.unavailable', // the language courses' progress could not be opened on the learning log (the device's copy is used)
  'study.invalid', // study data that does not fit its model: a rating, FSRS parameters, an answer of another shape
  'container.unknown', // the composition root has no registration for a token
  'container.cycle', // registrations that depend on each other in a circle
  'container.frozen', // a registration after the container was frozen
  'invariant.failed', // a broken invariant: a bug
  'internal.unexpected', // something was thrown that is not a NoemaError (wrapped by NoemaError.from)
  // the operation registry and the platform (docs/adr/011, 012, 016, 020; the failure classes: src/kernel/failure.ts)
  'input.invalid', // an operation's input does not match its JSON Schema (params.path names the field)
  'input.constraint', // a valid input that breaks a rule of the domain (params.rule)
  'auth.forbidden', // the principal may not do this; it does not learn whether the resource exists
  'auth.missing_scope', // the token lacks a scope the operation needs (params.scope)
  'state.not_found', // the resource does not exist (or is not visible to the principal)
  'state.stale_revision', // If-Match / expectedRevision differs from the current revision
  'idempotency.key_conflict', // the same Idempotency-Key with another body
  'rate.limited', // too many calls; params.retryAfterMs
  'quota.exceeded', // a usage quota of the tenant is spent
  'dependency.unavailable', // a provider or service the operation needs is down
  'dependency.timeout', // a provider or service did not answer in time
  'version.unsupported', // the client asks for a contract version this server does not serve
  'human.approval_required', // the operation waits for a human (oversight `approve`); MCP: input_required
  'ops.unknown', // no operation of that name in the registry
  'ops.invalid_descriptor', // an operation descriptor that breaks the registry's rules (params.problem)
  'settings.unknown', // no setting of that key in the registry
  'settings.level', // the setting may not be set at that level
  'settings.locked', // a higher level locked the setting
  'settings.out_of_range', // the value is outside the range or the list a higher level allows
  'settings.invalid', // the value does not match the setting's schema
  'plugin.permission', // a plugin reached for data its manifest was not granted
  'plugin.sandbox', // third-party code without a sandbox, or a sandbox the host cannot give
  'plugin.unknown', // no plugin of that id
  'records.not_found', // no decision record of that id on this device
  'tool.credential_missing', // a tool task's environment needs the learner's own credential and none was given (docs/adr/057)
  'tool.denied', // the tool (AWS…) refused the learner's credential or its permissions (docs/adr/057)
  'tool.unreachable', // the tool's endpoint did not answer (LocalStack not running, the network) (docs/adr/057)
  // the server runner (docs/adr/072)
  'runner.busy', // every run slot and the runner's small queue are taken: try again in a moment
  'runner.signature', // a call to the runner without a valid, fresh, unused HMAC signature (Noema-Runner-Signature)
  'sandbox.failed', // the sandbox backend (Docker Engine, the Kubernetes API) refused or failed a step of a run
  'workspace.ticket', // a terminal's WebSocket without a valid, fresh, unused ticket of its person and workspace (docs/adr/072 "Phase 4b")
  'workspace.probe', // an image's own probe gave no reading that may be graded: its output cut at its cap, or without its one line (params.reason; docs/adr/072 "Phase 5")
] as const;

/** Internal codes the learner may be told about, and the catalog key of the words (the ErrorReporter's notice and
    `i18n.err(e)` both show it; the error's English `.message` keeps the details for the journal). */
export const NOTICE_KEYS: Readonly<Partial<Record<string, string>>> = Object.freeze({
  'storage.quota': 'loader.storage.full',
  'languages.unavailable': 'loader.languages.unavailable',
  'piece.unavailable': 'loader.piece.unavailable',
  'piece.stale': 'loader.piece.stale',
});

export type UserErrorCode = (typeof USER_ERROR_CODES)[number];
export type InternalErrorCode = (typeof INTERNAL_ERROR_CODES)[number];
export type ErrorCode = UserErrorCode | InternalErrorCode;
export type ErrorParam = string | number | boolean;
export type ErrorParams = Readonly<Record<string, ErrorParam>>;
/** How bad a reported failure is (ErrorReporter): debug and info only reach the journal. */
export type Severity = 'debug' | 'info' | 'warning' | 'error' | 'fatal';
export const SEVERITIES: readonly Severity[] = ['debug', 'info', 'warning', 'error', 'fatal'];

const USER = new Set<string>(USER_ERROR_CODES);
const ALL = new Set<string>([...USER_ERROR_CODES, ...INTERNAL_ERROR_CODES]);
export const isErrorCode = (s: unknown): s is ErrorCode => typeof s === 'string' && ALL.has(s);
export const isUserErrorCode = (s: unknown): s is UserErrorCode => typeof s === 'string' && USER.has(s);

/** The serialisable form of a NoemaError (the backend's `{ error: { code, params, message } }`, a Worker message, the journal). */
export interface ErrorInfo {
  readonly code: ErrorCode;
  readonly params: ErrorParams;
  readonly message: string;
}

export interface NoemaErrorOptions {
  readonly params?: ErrorParams;
  readonly cause?: unknown;
  /** Trying the same thing again later may succeed (network, rate limits, a refused compare-and-swap). */
  readonly retryable?: boolean;
  /** The HTTP status of the answer behind it, when there was one. */
  readonly status?: number;
}

export class NoemaError extends Error {
  readonly code: ErrorCode;
  readonly params: ErrorParams;
  readonly retryable: boolean;
  readonly status: number | undefined;

  constructor(code: ErrorCode, message: string, options: NoemaErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'NoemaError';
    this.code = code;
    this.params = Object.freeze({ ...(options.params ?? {}) });
    this.retryable = options.retryable ?? false;
    this.status = options.status;
  }

  toJSON(): ErrorInfo {
    return { code: this.code, params: this.params, message: this.message };
  }

  /** A NoemaError from anything thrown: a NoemaError as it is; an Error with a known `.code` (the old engine's coded
      errors, docs/i18n.md §6.1) keeps its code and params; anything else becomes `fallback` with the thrown thing as cause. */
  static from(thrown: unknown, fallback: ErrorCode = 'internal.unexpected'): NoemaError {
    if (thrown instanceof NoemaError) return thrown;
    if (thrown && typeof thrown === 'object') {
      const o = thrown as { code?: unknown; params?: unknown; message?: unknown; status?: unknown };
      const message = typeof o.message === 'string' ? o.message : textOf(thrown);
      const code = isErrorCode(o.code) ? o.code : fallback;
      const params = o.params && typeof o.params === 'object' ? cleanParams(o.params as Record<string, unknown>) : {};
      return new NoemaError(code, message, { params, cause: thrown, ...(typeof o.status === 'number' ? { status: o.status } : {}) });
    }
    return new NoemaError(fallback, String(thrown), { cause: thrown });
  }

  /** A NoemaError back from its serialised form (a Worker's answer). */
  static fromInfo(info: { code?: unknown; params?: unknown; message?: unknown }, fallback: ErrorCode = 'internal.unexpected'): NoemaError {
    const code = isErrorCode(info.code) ? info.code : fallback;
    const params = info.params && typeof info.params === 'object' ? cleanParams(info.params as Record<string, unknown>) : {};
    return new NoemaError(code, typeof info.message === 'string' ? info.message : code, { params });
  }
}

export const isNoemaError = (x: unknown): x is NoemaError => x instanceof NoemaError;

/** Only the params an error may carry (strings, numbers, booleans): anything else is dropped. */
function cleanParams(p: Record<string, unknown>): ErrorParams {
  const out: Record<string, ErrorParam> = {};
  for (const [k, v] of Object.entries(p)) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  return out;
}
