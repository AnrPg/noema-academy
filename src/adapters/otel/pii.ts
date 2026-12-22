/**
 * The PII filter of the server's telemetry (docs/adr/022: "logs carry ids, never names"). Every attribute passes here
 * before a span, a metric or a log line is buffered, so nothing personal reaches the exporter:
 *
 *   • keys that name personal data (email, name, text, note, answer, message, token, phone, address …) are dropped;
 *   • string values must look like an id, a code, a route or an enum: no spaces, at most 256 characters, not an e-mail
 *     address, not a bearer token (a JWT) — anything else is dropped;
 *   • numbers must be finite.
 * The filter never rewrites a value: it keeps it or drops it, and counts what it dropped.
 */
import type { AttributeValue, Attributes } from '../../ports/telemetry.ts';

const FORBIDDEN_KEY =
  /(^|[._])(email|e_?mail|mail|name|display_?name|full_?name|first_?name|last_?name|user_?name|person_?name|text|note|notes|answer|answers|message|body|content|comment|comments|password|passcode|token|secret|authorization|cookie|phone|tel|address|street|birth_?date|dob|ip|client_ip|user_agent|query_string|input)($|[._])/i;
const SAFE_STRING = /^[A-Za-z0-9_.:/@\-+=#,]{0,256}$/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const JWT = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./;
const KEY = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

export function safeValue(v: unknown): v is AttributeValue {
  if (typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v !== 'string') return false;
  return SAFE_STRING.test(v) && !EMAIL.test(v) && !JWT.test(v);
}

export const forbiddenKey = (key: string): boolean => !KEY.test(key) || FORBIDDEN_KEY.test(key);

/** The attributes that may leave the process, and how many were dropped. */
export function scrub(attributes: Attributes | undefined): { readonly attributes: Attributes; readonly dropped: number } {
  const out: Record<string, AttributeValue> = {};
  let dropped = 0;
  for (const [k, v] of Object.entries(attributes ?? {})) {
    if (forbiddenKey(k) || !safeValue(v)) dropped++;
    else out[k] = v;
  }
  return { attributes: out, dropped };
}
