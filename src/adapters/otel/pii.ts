/**
 * The PII filter of the server's telemetry (docs/adr/022: "logs carry ids, never names"). Every attribute passes here
 * before a span, a metric or a log line is buffered, so nothing personal reaches the exporter.
 *
 * An **allowlist**: only the technical attributes named in ALLOWED leave the process, each with its own check of the
 * value (an operation name, an error code, an enum, a number). Anything else is dropped, whatever its key, so a careless
 * `{ student: 'Ana' }` or `{ 'noema.note': '…' }` never reaches the collector. A new attribute is added here on purpose,
 * with its check, in the same change that starts sending it.
 * The filter never rewrites a value: it keeps it or drops it, and counts what it dropped.
 */
import type { AttributeValue, Attributes } from '../../ports/telemetry.ts';

type Check = (v: AttributeValue) => boolean;
const str =
  (re: RegExp): Check =>
  v =>
    typeof v === 'string' && re.test(v);
const oneOf =
  (...values: readonly string[]): Check =>
  v =>
    typeof v === 'string' && values.includes(v);
const count: Check = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const flag: Check = v => typeof v === 'boolean';

const OPERATION = /^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$/;
const ERROR_CODE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

/** every attribute that may leave the process, with the check of its value */
export const ALLOWED: Readonly<Record<string, Check>> = Object.freeze({
  'noema.operation': str(OPERATION),
  'noema.kind': oneOf('query', 'command', 'job'),
  'noema.transport': oneOf('http', 'mcp', 'worker', 'cli', 'scim', 'calendar'),
  'noema.principal.kind': oneOf('learner', 'guardian', 'teacher', 'admin', 'agent', 'service'),
  'noema.outcome': v => v === 'ok' || str(ERROR_CODE)(v),
  'noema.events': count,
  'noema.replayed': flag,
  'noema.ms': count,
  'noema.pii_dropped': count,
  'error.code': str(ERROR_CODE),
  'error.type': str(/^[A-Za-z][A-Za-z0-9_]{0,63}$/),
  'http.status_code': count,
  // a thrown error's evidence without its message (phase-2 review S1-14): the database's SQLSTATE and a hash of the stack
  'db.sqlstate': str(/^[0-9A-Z]{5}$/),
  'error.fingerprint': str(/^[0-9a-f]{8}$/),
  // the consumer whose messages were buried (phase-2 review S1-13): a subscriber's id, never a person's
  'noema.subscriber': str(/^[a-z][a-z0-9_]{0,63}$/),
  // the first outbox event the dispatcher could not read and set aside (2026-12 rollback alerts): a row number, no content
  'noema.outbox.seq': count,
  // an audit chain's anchor as the worker keeps it (phase-2 review S1-09): its sequence number and MAC, no person
  'noema.audit.seq': count,
  'noema.audit.mac': str(/^[0-9a-f]{64}$/),
  // … and what the MAC covers, so the log alone re-checks an anchor deleted in the database (phase-2 review R2-S1-04): the
  // tenant's id (an opaque id, never its name), the entry's hash and the anchor's time
  'noema.audit.tenant': str(/^tn_[A-Za-z0-9_-]{6,64}$/),
  'noema.audit.hash': str(/^[0-9a-f]{64}$/),
  'noema.audit.at': count,
});

export const allowedKey = (key: string): boolean => Object.prototype.hasOwnProperty.call(ALLOWED, key);

/** The attributes that may leave the process, and how many were dropped. */
export function scrub(attributes: Attributes | undefined): { readonly attributes: Attributes; readonly dropped: number } {
  const out: Record<string, AttributeValue> = {};
  let dropped = 0;
  for (const [k, v] of Object.entries(attributes ?? {})) {
    const check = allowedKey(k) ? ALLOWED[k] : undefined;
    if (check?.(v)) out[k] = v;
    else dropped++;
  }
  return { attributes: out, dropped };
}
