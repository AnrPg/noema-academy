/**
 * W3C Trace Context (https://www.w3.org/TR/trace-context/): the `traceparent` value that carries one trace from the
 * browser through noema-api (HTTP header, MCP `_meta.traceparent`) to noema-worker (docs/adr/022).
 *
 *   traceparent = "00-" trace-id (32 hex) "-" parent-id (16 hex) "-" flags (2 hex)
 * An all-zero trace id or parent id is invalid; a version other than 00 is read by its first four fields only, as the
 * recommendation asks of a reader that knows version 00.
 */
export interface TraceParent {
  readonly traceId: string;
  readonly spanId: string;
  readonly sampled: boolean;
}

const RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})(-.*)?$/;
const ZERO_TRACE = '0'.repeat(32);
const ZERO_SPAN = '0'.repeat(16);

/** The parts of a traceparent value, or null when it is not one. */
export function parseTraceParent(value: string | null | undefined): TraceParent | null {
  if (typeof value !== 'string') return null;
  const m = RE.exec(value.trim());
  if (!m) return null;
  const [, version = '', traceId = '', spanId = '', flags = '', rest] = m;
  if (version === 'ff' || (version === '00' && rest !== undefined)) return null;
  if (traceId === ZERO_TRACE || spanId === ZERO_SPAN) return null;
  return { traceId, spanId, sampled: (parseInt(flags, 16) & 1) === 1 };
}

/** The traceparent value of a span. */
export const formatTraceParent = (t: TraceParent): string => `00-${t.traceId}-${t.spanId}-${t.sampled ? '01' : '00'}`;

/** `bytes` random bytes as lower-case hex (the caller passes its source of randomness: the kernel touches no globals). */
export function randomHex(bytes: number, random: (buf: Uint8Array) => Uint8Array): string {
  let out = '';
  for (;;) {
    const b = random(new Uint8Array(bytes));
    out = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    // an all-zero id is invalid (vanishingly rare): draw again
    if (/[1-9a-f]/.test(out)) return out;
  }
}
