/** `npm run worker`: noema-worker on Node over Postgres + pgmq (NOEMA_DATABASE_URL), docs/API_SERVER.md. */
import { pgClient } from '../adapters/postgres/client.ts';
import { pgInbox, pgJobStore, pgOutbox, pgQueue } from '../adapters/postgres/dispatch.ts';
import { createTracer, discardTracer } from '../adapters/otel/tracer.ts';
import { otlpSink } from '../adapters/otel/otlp.ts';
import { otlpHeaders } from './api.ts';
import { createWorker } from './noema-worker.ts';

const randomFill = (buf: Uint8Array): Uint8Array => {
  crypto.getRandomValues(new Uint8Array(buf.buffer as ArrayBuffer, buf.byteOffset, buf.length));
  return buf;
};

export function runWorker(env: NodeJS.ProcessEnv): void {
  const url = env['NOEMA_DATABASE_URL'];
  if (!url) throw new Error('NOEMA_DATABASE_URL is not set');
  const sql = pgClient(url, { application: 'noema-worker' });
  const endpoint = env['OTEL_EXPORTER_OTLP_ENDPOINT'];
  const tracer = endpoint
    ? createTracer({
        sink: otlpSink({
          endpoint,
          resource: {
            service: 'noema-worker',
            version: env['NOEMA_API_VERSION'] ?? '0.0.0',
            environment: env['NOEMA_ENVIRONMENT'] ?? 'development',
          },
          fetch: (input, init) => fetch(input, init),
          headers: otlpHeaders(env['OTEL_EXPORTER_OTLP_HEADERS']),
        }),
        now: Date.now,
        random: randomFill,
      })
    : discardTracer(Date.now, randomFill);
  const worker = createWorker({
    outbox: pgOutbox(sql),
    queue: pgQueue(sql),
    inbox: pgInbox(sql),
    jobs: pgJobStore(sql),
    tracer,
    now: Date.now,
    worker: env['HOSTNAME'] ?? `worker-${String(process.pid)}`,
  });
  // the subscribers and job handlers of later PRs are added here
  let stopping = false;
  let running: Promise<unknown> = Promise.resolve();
  const loop = setInterval(() => {
    if (stopping) return;
    running = running
      .then(() => worker.tick())
      .catch((e: unknown) => {
        tracer.log('error', 'noema.worker.tick', { 'error.type': e instanceof Error ? e.name : 'unknown' });
      });
  }, 1000);
  const purge = setInterval(() => void worker.purge().catch(() => 0), 3_600_000);
  const flush = setInterval(() => void tracer.flush(), 10_000);
  const stop = async (): Promise<void> => {
    stopping = true;
    for (const t of [loop, purge, flush]) clearInterval(t);
    await running;
    await tracer.flush();
    await sql.end();
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) runWorker(process.env);
