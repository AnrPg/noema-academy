/**
 * OTLP/HTTP with JSON bodies (https://opentelemetry.io/docs/specs/otlp/#otlphttp): the sink that sends the server's
 * telemetry to the OpenTelemetry collector in the cluster (deploy/observability), which passes traces to Tempo, metrics
 * to Prometheus and logs to Loki (docs/adr/022). No SDK dependency: the three requests are plain JSON. Metrics go out as
 * cumulative totals per series (metricTotals): Prometheus-style stores drop delta points.
 */
import type { AttributeValue, Attributes, LogLevel, SpanKind } from '../../ports/telemetry.ts';
import type { MetricRecord, TelemetryBatch, TelemetrySink } from './tracer.ts';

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
const SCOPE = { name: 'noema-academy', version: '1' };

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

/** Histogram buckets of durations in milliseconds (upper bounds; the last bucket is everything above). */
export const DURATION_BOUNDS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000] as const;
/** Series kept at most: a new series beyond this is not exported (the attributes are bounded, so this is a guard). */
const MAX_SERIES = 10_000;

/** One metric series' running totals since the process started. */
export interface MetricSeries {
  readonly name: string;
  readonly kind: 'sum' | 'histogram';
  readonly unit?: string;
  readonly attributes: MetricRecord['attributes'];
  /** when the totals started (the process start) and the latest record */
  readonly start: number;
  readonly at: number;
  readonly monotonic: boolean;
  readonly count: number;
  readonly sum: number;
  readonly min: number;
  readonly max: number;
  readonly buckets: readonly number[];
}

/**
 * Cumulative totals per series (OTLP aggregationTemporality 2). Prometheus-style stores, Grafana Cloud's among them, drop
 * delta points, so each export carries every touched series' total since `start`, not the batch's own increments.
 */
export function metricTotals(start: number): (records: readonly MetricRecord[]) => MetricSeries[] {
  const all = new Map<string, MetricSeries>();
  return records => {
    const touched = new Map<string, MetricSeries>();
    for (const m of records) {
      const attrs = Object.keys(m.attributes)
        .sort()
        .map(k => [k, m.attributes[k]]);
      const key = JSON.stringify([m.name, m.kind, m.unit ?? '', attrs]);
      const was = all.get(key);
      if (!was && all.size >= MAX_SERIES) continue;
      const bucket = DURATION_BOUNDS_MS.findIndex(b => m.value <= b);
      const buckets = [...(was?.buckets ?? new Array<number>(DURATION_BOUNDS_MS.length + 1).fill(0))];
      const i = bucket === -1 ? DURATION_BOUNDS_MS.length : bucket;
      buckets[i] = (buckets[i] ?? 0) + 1;
      const next: MetricSeries = {
        name: m.name,
        kind: m.kind,
        ...(m.unit ? { unit: m.unit } : {}),
        attributes: m.attributes,
        start,
        at: m.at,
        monotonic: (was?.monotonic ?? true) && m.value >= 0,
        count: (was?.count ?? 0) + 1,
        sum: (was?.sum ?? 0) + m.value,
        min: Math.min(was?.min ?? m.value, m.value),
        max: Math.max(was?.max ?? m.value, m.value),
        buckets,
      };
      all.set(key, next);
      touched.set(key, next);
    }
    return [...touched.values()];
  };
}

const metricOf = (s: MetricSeries): unknown => {
  const point = { startTimeUnixNano: nanos(s.start), timeUnixNano: nanos(s.at), attributes: kv(s.attributes) };
  return {
    name: s.name,
    ...(s.unit ? { unit: s.unit } : {}),
    ...(s.kind === 'sum'
      ? { sum: { aggregationTemporality: 2, isMonotonic: s.monotonic, dataPoints: [{ ...point, asDouble: s.sum }] } }
      : {
          histogram: {
            aggregationTemporality: 2,
            dataPoints: [
              {
                ...point,
                count: String(s.count),
                sum: s.sum,
                min: s.min,
                max: s.max,
                bucketCounts: s.buckets.map(String),
                explicitBounds: [...DURATION_BOUNDS_MS],
              },
            ],
          },
        }),
  };
};

/**
 * The three OTLP JSON bodies of a batch (empty parts are left out). `totals` carries the metrics' running totals from one
 * batch to the next (the sink keeps one); without it a batch's metrics count from its first record.
 */
export function otlpBodies(
  batch: TelemetryBatch,
  r: Resource,
  totals: (records: readonly MetricRecord[]) => MetricSeries[] = metricTotals(batch.metrics[0]?.at ?? 0),
): { traces?: unknown; metrics?: unknown; logs?: unknown } {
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
              metrics: totals(batch.metrics).map(metricOf),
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
  /** when the metrics' totals start (default: now) */
  readonly start?: number;
}): TelemetrySink {
  const base = o.endpoint.replace(/\/+$/, '');
  const totals = metricTotals(o.start ?? Date.now());
  return async batch => {
    const bodies = otlpBodies(batch, o.resource, totals);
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
