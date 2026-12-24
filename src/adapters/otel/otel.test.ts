/* Server telemetry (src/adapters/otel): the PII filter, the tracer and the OTLP/HTTP bodies. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowedKey, scrub } from './pii.ts';
import { createTracer, memoryTracer } from './tracer.ts';
import { DURATION_BOUNDS_MS, metricTotals, otlpBodies, otlpSink } from './otlp.ts';

interface KV {
  readonly key: string;
  readonly value: unknown;
}
interface Bodies {
  readonly traces: {
    readonly resourceSpans: readonly {
      readonly resource: { readonly attributes: readonly KV[] };
      readonly scopeSpans: readonly {
        readonly spans: readonly {
          readonly name: string;
          readonly kind: number;
          readonly parentSpanId?: string;
          readonly status: { readonly code: number };
          readonly attributes: readonly KV[];
          readonly endTimeUnixNano: string;
        }[];
      }[];
    }[];
  };
  readonly metrics: {
    readonly resourceMetrics: readonly {
      readonly scopeMetrics: readonly {
        readonly metrics: readonly {
          readonly name: string;
          readonly sum?: { readonly aggregationTemporality: number };
          readonly histogram?: unknown;
        }[];
      }[];
    }[];
  };
  readonly logs: {
    readonly resourceLogs: readonly {
      readonly scopeLogs: readonly { readonly logRecords: readonly { readonly severityNumber: number }[] }[];
    }[];
  };
}
function first<T>(list: readonly T[]): T {
  const v = list[0];
  assert.ok(v !== undefined);
  return v;
}

test('the PII filter is an allowlist: unknown keys, personal values and free text never pass', () => {
  for (const k of ['email', 'name', 'student', 'response', 'contact', 'noema.note', 'answer_text']) assert.ok(!allowedKey(k), k);
  for (const k of ['noema.operation', 'http.status_code', 'noema.outcome']) assert.ok(allowedKey(k), k);
  const r = scrub({
    'noema.operation': 'learn.get_progress',
    'noema.events': 2,
    'noema.replayed': true,
    'noema.outcome': 'state.not_found',
    student: 'Ana',
    response: 'sodium',
    contact: '+15551234567',
    'noema.kind': 'two words',
    'error.code': 'ana@example.org',
    'error.type': 'eyJhbGciOi.eyJzdWIiOi.sig',
    'noema.ms': Number.NaN,
  });
  assert.deepEqual(r.attributes, {
    'noema.operation': 'learn.get_progress',
    'noema.events': 2,
    'noema.replayed': true,
    'noema.outcome': 'state.not_found',
  });
  assert.equal(r.dropped, 7);
});

test('a slow collector: batches beyond maxPending are dropped, not queued without end', async () => {
  let release: () => void = () => undefined;
  const sent: number[] = [];
  const gate = new Promise<void>(r => {
    release = r;
  });
  const t = createTracer({
    sink: b => gate.then(() => void sent.push(b.metrics.length)),
    now: () => 0,
    random: buf => buf.fill(1),
    maxPending: 2,
  });
  for (let i = 0; i < 5; i++) {
    t.metric('noema.operation.calls', 1);
    void t.flush();
  }
  release();
  await t.flush();
  assert.equal(sent.length, 2, 'two batches waited, the other three were dropped');
});

test('spans continue an incoming trace, end once, and are exported with their status and kind', async () => {
  let now = Date.UTC(2026, 11, 22, 9);
  const t = memoryTracer(() => now);
  const s = t.start('http learn.get_progress', {
    kind: 'server',
    parent: '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
    attributes: { 'noema.operation': 'learn.get_progress', email: 'x' },
  });
  assert.equal(s.traceId, '0af7651916cd43dd8448eb211c80319c');
  assert.match(s.traceparent, /^00-0af7651916cd43dd8448eb211c80319c-[0-9a-f]{16}-01$/);
  const child = t.start('db', { parent: s, kind: 'client' });
  assert.equal(child.traceId, s.traceId);
  now += 12;
  s.fail('state.not_found');
  s.end();
  s.end();
  child.end();
  t.metric('noema.operation.calls', 1, { attributes: { 'noema.outcome': 'ok' } });
  t.metric('noema.operation.duration', 12, { kind: 'histogram', unit: 'ms' });
  t.log('warn', 'noema.slow', { 'noema.ms': 12 }, s);
  await t.flush();
  const [b] = t.batches;
  assert.ok(b);
  assert.equal(b.spans.length, 2);
  const out = otlpBodies(b, { service: 'noema-api', version: '1.0.0', environment: 'test' }) as unknown as Bodies;
  const rs = first(out.traces.resourceSpans);
  const span = first(rs.scopeSpans).spans.find(x => x.name === 'http learn.get_progress');
  assert.ok(span);
  assert.equal(span.kind, 2);
  assert.equal(span.parentSpanId, 'b7ad6b7169203331');
  assert.equal(span.status.code, 2);
  assert.ok(span.attributes.some(x => x.key === 'noema.pii_dropped'));
  assert.equal(span.endTimeUnixNano, `${String(now)}000000`);
  assert.deepEqual(
    rs.resource.attributes.find(x => x.key === 'service.name'),
    { key: 'service.name', value: { stringValue: 'noema-api' } },
  );
  const metrics = first(first(out.metrics.resourceMetrics).scopeMetrics).metrics;
  assert.ok(metrics.some(m => m.name === 'noema.operation.calls' && m.sum?.aggregationTemporality === 2));
  assert.ok(metrics.some(m => m.name === 'noema.operation.duration' && m.histogram !== undefined));
  assert.equal(first(first(first(out.logs.resourceLogs).scopeLogs).logRecords).severityNumber, 13);
});

test('the OTLP sink posts traces, metrics and logs to the collector and never throws', async () => {
  const posted: string[] = [];
  const sink = otlpSink({
    endpoint: 'http://collector:4318/',
    resource: { service: 'noema-api', version: '1', environment: 'test' },
    fetch: ((url: string) => {
      posted.push(url);
      return url.endsWith('logs') ? Promise.reject(new Error('down')) : Promise.resolve(new Response(null, { status: 200 }));
    }) as typeof fetch,
  });
  const t = memoryTracer();
  t.start('x').end();
  t.metric('m', 1);
  t.log('info', 'l');
  await t.flush();
  const [b] = t.batches;
  assert.ok(b);
  await sink(b);
  assert.deepEqual(posted.sort(), ['http://collector:4318/v1/logs', 'http://collector:4318/v1/metrics', 'http://collector:4318/v1/traces']);
});

test('metrics are exported as cumulative totals per series, so Prometheus-style stores keep them', () => {
  const totals = metricTotals(1000);
  const call = (at: number, outcome: string, ms: number) => [
    { name: 'noema.operation.calls', kind: 'sum' as const, value: 1, at, attributes: { 'noema.outcome': outcome } },
    { name: 'noema.operation.duration', kind: 'histogram' as const, value: ms, at, unit: 'ms', attributes: { 'noema.outcome': outcome } },
  ];
  assert.equal(totals([...call(2000, 'ok', 7), ...call(2001, 'ok', 300)]).length, 2);
  const next = totals([...call(3000, 'ok', 20_000), ...call(3001, 'auth.not_signed_in', 3)]);
  const ok = next.filter(x => x.attributes['noema.outcome'] === 'ok');
  const calls = ok.find(x => x.kind === 'sum');
  const duration = ok.find(x => x.kind === 'histogram');
  assert.ok(calls && duration);
  assert.equal(calls.sum, 3);
  assert.equal(calls.start, 1000);
  assert.equal(calls.monotonic, true);
  assert.equal(duration.count, 3);
  assert.equal(duration.max, 20_000);
  assert.equal(duration.buckets.length, DURATION_BOUNDS_MS.length + 1);
  assert.equal(duration.buckets[1], 1);
  assert.equal(duration.buckets.at(-1), 1);
  assert.equal(
    duration.buckets.reduce((a, b) => a + b, 0),
    3,
  );
  assert.equal(next.filter(x => x.attributes['noema.outcome'] === 'auth.not_signed_in').length, 2);
  const body = otlpBodies(
    { spans: [], metrics: call(4000, 'ok', 1), logs: [] },
    { service: 's', version: '1', environment: 't' },
    totals,
  ) as {
    metrics: {
      resourceMetrics: {
        scopeMetrics: { metrics: { name: string; sum: { dataPoints: { asDouble: number; startTimeUnixNano: string }[] } }[] }[];
      }[];
    };
  };
  const sum = body.metrics.resourceMetrics[0]?.scopeMetrics[0]?.metrics.find(m => m.name === 'noema.operation.calls')?.sum.dataPoints[0];
  assert.ok(sum);
  assert.equal(sum.asDouble, 4);
  assert.equal(sum.startTimeUnixNano, '1000000000');
});

test('S1-09: an anchor leaves the process as its sequence number and MAC only', () => {
  const mac = 'ab'.repeat(32);
  const r = scrub({ 'noema.audit.seq': 7, 'noema.audit.mac': mac, 'noema.tenant': 'tn_x' });
  assert.deepEqual(r.attributes, { 'noema.audit.seq': 7, 'noema.audit.mac': mac });
  assert.equal(scrub({ 'noema.audit.mac': 'not hex' }).dropped, 1);
});

test('R2-S1-04: an anchor also leaves with what its MAC covers (tenant id, hash, time), so the log re-checks it', () => {
  const mac = 'ab'.repeat(32);
  const hash = 'cd'.repeat(32);
  const a = {
    'noema.audit.tenant': 'tn_abc123',
    'noema.audit.seq': 7,
    'noema.audit.hash': hash,
    'noema.audit.at': 1,
    'noema.audit.mac': mac,
  };
  assert.deepEqual(scrub(a).attributes, a);
  assert.equal(scrub({ 'noema.audit.tenant': 'Ana’s school' }).dropped, 1, 'a tenant is named by its id only');
});
