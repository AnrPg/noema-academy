/**
 * The server's Tracer (src/ports/telemetry.ts, docs/adr/022): spans, metrics and logs buffered in memory and handed to a
 * sink — the OTLP/HTTP exporter in the cluster (./otlp.ts), an array in tests. Every attribute passes the PII filter
 * (./pii.ts) first; a span that lost attributes says how many (noema.pii_dropped), never which values.
 *
 * W3C Trace Context in and out: a span started under an incoming traceparent continues its trace; `span.traceparent`
 * is what the next hop receives.
 */
import { formatTraceParent, parseTraceParent, randomHex } from '../../kernel/trace.ts';
import type { Attributes, LogLevel, Span, SpanKind, Tracer } from '../../ports/telemetry.ts';
import { scrub } from './pii.ts';

export interface SpanRecord {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly kind: SpanKind;
  readonly start: number;
  readonly end: number;
  readonly attributes: Attributes;
  /** the NoemaError code of a failed span */
  readonly error?: string;
}
export interface MetricRecord {
  readonly name: string;
  readonly kind: 'sum' | 'histogram';
  readonly value: number;
  readonly at: number;
  readonly unit?: string;
  readonly attributes: Attributes;
}
export interface LogRecord {
  readonly at: number;
  readonly level: LogLevel;
  readonly name: string;
  readonly attributes: Attributes;
  readonly traceId?: string;
  readonly spanId?: string;
}
export interface TelemetryBatch {
  readonly spans: readonly SpanRecord[];
  readonly metrics: readonly MetricRecord[];
  readonly logs: readonly LogRecord[];
}
/** Where the buffered telemetry goes. */
export type TelemetrySink = (batch: TelemetryBatch) => Promise<void>;

export interface TracerOptions {
  readonly sink: TelemetrySink;
  readonly now: () => number;
  /** random bytes (crypto.getRandomValues) */
  readonly random: (buf: Uint8Array) => Uint8Array;
  /** flushes on its own when this many records wait (default 512) */
  readonly maxBuffer?: number;
  /** batches waiting for the sink at most (default 4): beyond it a new batch is dropped, never queued without end */
  readonly maxPending?: number;
}

export function createTracer(o: TracerOptions): Tracer {
  let spans: SpanRecord[] = [];
  let metrics: MetricRecord[] = [];
  let logs: LogRecord[] = [];
  const max = o.maxBuffer ?? 512;
  const maxPending = o.maxPending ?? 4;
  let pending = 0;
  let sending: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => {
    const batch = { spans, metrics, logs };
    spans = [];
    metrics = [];
    logs = [];
    if (!batch.spans.length && !batch.metrics.length && !batch.logs.length) return sending;
    // a collector slower than the traffic: drop the newest batch rather than hold telemetry without bound
    if (pending >= maxPending) return sending;
    pending++;
    // one send at a time, in order; a failed send is dropped (telemetry never breaks a request)
    sending = sending
      .then(() => o.sink(batch))
      .catch(() => undefined)
      .finally(() => {
        pending--;
      });
    return sending;
  };
  const full = (): void => {
    if (spans.length + metrics.length + logs.length >= max) void flush();
  };

  /** the filtered attributes, with how many were dropped (never which) */
  const scrubbed = (a: Attributes | undefined): Attributes => {
    const r = scrub(a);
    return r.dropped ? { ...r.attributes, 'noema.pii_dropped': r.dropped } : r.attributes;
  };
  return {
    start(name, options = {}) {
      const parent = options.parent;
      const incoming = typeof parent === 'string' ? parseTraceParent(parent) : null;
      const traceId = typeof parent === 'object' ? parent.traceId : (incoming?.traceId ?? randomHex(16, o.random));
      const parentSpanId = typeof parent === 'object' ? parent.spanId : incoming?.spanId;
      const spanId = randomHex(8, o.random);
      const start = o.now();
      const first = scrub(options.attributes);
      const attrs: Record<string, string | number | boolean> = { ...first.attributes };
      let dropped = first.dropped;
      let error: string | undefined;
      let ended = false;
      const span: Span = {
        traceId,
        spanId,
        traceparent: formatTraceParent({ traceId, spanId, sampled: true }),
        set(a) {
          const s = scrub(a);
          Object.assign(attrs, s.attributes);
          dropped += s.dropped;
        },
        fail(code) {
          const s = scrub({ 'error.code': code });
          error = typeof s.attributes['error.code'] === 'string' ? s.attributes['error.code'] : 'invalid';
        },
        end() {
          if (ended) return;
          ended = true;
          if (dropped) attrs['noema.pii_dropped'] = dropped;
          spans.push({
            traceId,
            spanId,
            ...(parentSpanId ? { parentSpanId } : {}),
            name,
            kind: options.kind ?? 'internal',
            start,
            end: o.now(),
            attributes: { ...attrs },
            ...(error ? { error } : {}),
          });
          full();
        },
      };
      return span;
    },
    metric(name, value, options = {}) {
      if (!Number.isFinite(value)) return;
      metrics.push({
        name,
        kind: options.kind ?? 'sum',
        value,
        at: o.now(),
        ...(options.unit ? { unit: options.unit } : {}),
        attributes: scrubbed(options.attributes),
      });
      full();
    },
    log(level, name, attributes, span) {
      logs.push({
        at: o.now(),
        level,
        name,
        attributes: scrubbed(attributes),
        ...(span ? { traceId: span.traceId, spanId: span.spanId } : {}),
      });
      full();
    },
    flush,
  };
}

/** The tracer of a server with no collector configured: everything is filtered, then discarded (nothing is kept). */
export function discardTracer(now: () => number, random: (buf: Uint8Array) => Uint8Array): Tracer {
  return createTracer({ sink: () => Promise.resolve(), now, random });
}

/** For tests: every batch kept in `batches` (grows without bound: never in a running server). */
export function memoryTracer(now: () => number = Date.now): Tracer & { readonly batches: TelemetryBatch[] } {
  const batches: TelemetryBatch[] = [];
  let seed = 1;
  // deterministic ids for tests: a counter, never all zeros
  const random = (buf: Uint8Array): Uint8Array => {
    for (let i = 0; i < buf.length; i++) buf[i] = (seed = (seed * 1103515245 + 12345) % 2147483648) & 0xff;
    return buf;
  };
  const t = createTracer({ sink: b => (batches.push(b), Promise.resolve()), now, random });
  return Object.assign(t, { batches });
}
