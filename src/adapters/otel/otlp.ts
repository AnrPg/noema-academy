/**
 * OTLP/HTTP with JSON bodies (https://opentelemetry.io/docs/specs/otlp/#otlphttp): the sink that sends the server's
 * telemetry to the OpenTelemetry collector in the cluster (deploy/observability), which passes traces to Tempo, metrics
 * to Prometheus and logs to Loki (docs/adr/022). No SDK dependency: the three requests are plain JSON.
 */
import type { AttributeValue, Attributes, LogLevel, SpanKind } from '../../ports/telemetry.ts';
import type { TelemetryBatch, TelemetrySink } from './tracer.ts';

type AnyValue = { stringValue: string } | { intValue: string } | { doubleValue: number } | { boolValue: boolean };
interface KeyValue {
  readonly key: string;
  readonly value: AnyValue;
}

const value = (v: AttributeValue): AnyValue =>
  typeof v === 'string'
    ? { stringValue: v }
    : typeof v === 'boolean'
      ? { boolValue: v }
      : Number.isInteger(v)
        ? { intValue: String(v) }
        : { doubleValue: v };
const kv = (a: Attributes): KeyValue[] => Object.keys(a).map(key => ({ key, value: value(a[key] as AttributeValue) }));
/** epoch milliseconds as the decimal string of nanoseconds OTLP JSON wants */
export const nanos = (ms: number): string => (Math.round(ms) === 0 ? '0' : `${String(Math.round(ms))}000000`);

const SPAN_KIND: Record<SpanKind, number> = { internal: 1, server: 2, client: 3, producer: 4, consumer: 5 };
const SEVERITY: Record<LogLevel, number> = { debug: 5, info: 9, warn: 13, error: 17 };
const SCOPE = { name: 'noema-lite', version: '1' };

export interface Resource {
  /** service.name: noema-api, noema-worker */
  readonly service: string;
  readonly version: string;
  /** deployment.environment.name: staging, production */
  readonly environment: string;
}

const resourceOf = (r: Resource): { attributes: KeyValue[] } => ({
  attributes: kv({ 'service.name': r.service, 'service.version': r.version, 'deployment.environment.name': r.environment }),
});

/** The three OTLP JSON bodies of a batch (empty parts are left out). */
export function otlpBodies(batch: TelemetryBatch, r: Resource): { traces?: unknown; metrics?: unknown; logs?: unknown } {
  const resource = resourceOf(r);
  const out: { traces?: unknown; metrics?: unknown; logs?: unknown } = {};
  if (batch.spans.length)
    out.traces = {
      resourceSpans: [
        {
          resource,
          scopeSpans: [
            {
              scope: SCOPE,
              spans: batch.spans.map(s => ({
                traceId: s.traceId,
                spanId: s.spanId,
                ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                name: s.name,
                kind: SPAN_KIND[s.kind],
                startTimeUnixNano: nanos(s.start),
                endTimeUnixNano: nanos(s.end),
                attributes: kv(s.error ? { ...s.attributes, 'error.type': s.error } : s.attributes),
                status: s.error ? { code: 2, message: s.error } : { code: 1 },
              })),
            },
          ],
        },
      ],
    };
  if (batch.metrics.length)
    out.metrics = {
      resourceMetrics: [
        {
          resource,
          scopeMetrics: [
            {
              scope: SCOPE,
              metrics: batch.metrics.map(m => {
                const point = { timeUnixNano: nanos(m.at), attributes: kv(m.attributes) };
                return {
                  name: m.name,
                  ...(m.unit ? { unit: m.unit } : {}),
                  ...(m.kind === 'sum'
                    ? { sum: { aggregationTemporality: 1, isMonotonic: m.value >= 0, dataPoints: [{ ...point, asDouble: m.value }] } }
                    : {
                        histogram: {
                          aggregationTemporality: 1,
                          dataPoints: [
                            { ...point, count: '1', sum: m.value, min: m.value, max: m.value, bucketCounts: ['1'], explicitBounds: [] },
                          ],
                        },
                      }),
                };
              }),
            },
          ],
        },
      ],
    };
  if (batch.logs.length)
    out.logs = {
      resourceLogs: [
        {
          resource,
          scopeLogs: [
            {
              scope: SCOPE,
              logRecords: batch.logs.map(l => ({
                timeUnixNano: nanos(l.at),
                severityNumber: SEVERITY[l.level],
                severityText: l.level.toUpperCase(),
                body: { stringValue: l.name },
                attributes: kv(l.attributes),
                ...(l.traceId ? { traceId: l.traceId, spanId: l.spanId } : {}),
              })),
            },
          ],
        },
      ],
    };
  return out;
}

/** The sink that POSTs a batch to `endpoint` (http://otel-collector:4318): /v1/traces, /v1/metrics, /v1/logs. */
export function otlpSink(o: {
  readonly endpoint: string;
  readonly resource: Resource;
  readonly fetch: typeof fetch;
  readonly headers?: Record<string, string>;
  /** each request is given up after this long (default 10 s): a stalled collector never blocks later batches or shutdown */
  readonly timeoutMs?: number;
}): TelemetrySink {
  const base = o.endpoint.replace(/\/+$/, '');
  return async batch => {
    const bodies = otlpBodies(batch, o.resource);
    const sends = (['traces', 'metrics', 'logs'] as const)
      .filter(k => bodies[k] !== undefined)
      .map(k =>
        o.fetch(`${base}/v1/${k}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(o.headers ?? {}) },
          body: JSON.stringify(bodies[k]),
          signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
        }),
      );
    await Promise.allSettled(sends);
  };
}
