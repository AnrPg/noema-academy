/**
 * noema runner (docs/adr/072): the service that runs learners' programs in the languages the browser cannot run, one
 * sealed container per run. `noema runner` in the image (docker/entrypoint.sh); PORT (default 8790).
 *
 *   POST /v1/run   a RunJob as JSON, signed by the API (Noema-Runner-Signature: HMAC-SHA256 with NOEMA_RUNNER_SECRET over
 *                  method, path, time and the body's hash; 60 s window; each signature once) → 200 { result } or problem
 *                  details (application/problem+json) with the NoemaError's code
 *   GET  /healthz  200 { ok, running, waiting, workspaces }
 *   /v1/workspaces …  terminal workspaces (phase 4b): src/composition/runner-workspaces.ts
 *
 * Settings (the environment):
 *   NOEMA_RUNNER_SECRET            the key shared with the API (at least 32 characters; required)
 *   NOEMA_RUNNER_BACKEND           docker (default) | kubernetes
 *   NOEMA_RUNNER_MAX_RUNS          runs at once (default 8); NOEMA_RUNNER_QUEUE jobs waiting for a slot (default 2 × that)
 *   NOEMA_RUNNER_IMAGE_PREFIX      default ghcr.io/anrpg/noema-run-; NOEMA_RUNNER_IMAGE_TAG default RUNNER_IMAGE_TAG
 *   NOEMA_RUNNER_IMAGES            per-language image references, "lang=ref,lang=ref" (local and test images); a
 *                                  workspace image is "ws-<id>=ref" (ws-workspace=noema-run-workspace:dev)
 *   NOEMA_RUNNER_MAX_WORKSPACES    workspaces at once, terminals and desktops (default 20); Test my connection's light
 *                                  desktops are counted apart, at most a quarter more (5 by default; review 2 S5)
 *   NOEMA_RUNNER_MAX_BLENDER       Blender desktops at once, within that (default 4: 3 CPUs and 4 GB each; phase 5)
 *   NOEMA_RUNNER_INSTANCE          the label of this runner's workspaces (default main): one runner per backend and instance
 *                                  (tests that share a Docker daemon each take their own)
 *   desktops (phase 4c):        NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK (docker: the internal network of the TURN server a
 *                               desktop joins; unset: no WebRTC, KasmVNC only), NOEMA_RUNNER_DESKTOP_WEBRTC=1 (kubernetes: the
 *                               namespace has cloud/runner/k8s/components/turn, so a desktop labelled noema.run/net=stream is
 *                               reachable by the TURN server)
 *   docker:     NOEMA_RUNNER_DOCKER_SOCKET (default /var/run/docker.sock), NOEMA_RUNNER_DOCKER_RUNTIME (runsc for gVisor)
 *   kubernetes: NOEMA_RUNNER_NAMESPACE (default: the pod's own), NOEMA_RUNNER_RUNTIME_CLASS (default gvisor; empty = none),
 *               NOEMA_RUNNER_KUBECONFIG (outside the cluster: k3d), NOEMA_RUNNER_K8S_SPLIT_STREAMS=1 (Kubernetes ≥ 1.32
 *               with PodLogsQuerySplitStreams), NOEMA_RUNNER_IMAGE_PULL_SECRET (the Secret the run pods pull with)
 * The sweeper removes what a dead run left (60 s past its deadline) at start and every minute; the workspaces' sweeper, at
 * start and every 15 s, removes every workspace that is not one of this runner's sessions (what a runner that stopped left:
 * review R2; one runner per backend, the Deployment's strategy Recreate). SIGTERM: no new run or workspace is taken, every
 * workspace is closed and removed (awaited, at most CLOSE_WORKSPACES_MS, within the pod's grace period), the runs under way
 * finish, then the server closes.
 * Unsigned bodies are not read (review R27): the signature's form and time are checked first, a body over its route's limit
 * is refused unread; a request has 30 s to arrive whole (requestTimeout: the answer of a run may take longer, that is not
 * counted).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { NoemaError } from '../kernel/errors.ts';
import { toProblem } from '../kernel/failure.ts';
import { RUNNER_IMAGE_PREFIX, RUNNER_IMAGE_TAG, type RunLanguage } from '../contracts/code-runner.ts';
import type { RunJob } from '../ports/code-runner.ts';
import type { Sandboxes } from '../ports/sandboxes.ts';
import { createCodeRunner, type ServerCodeRunner } from '../features/code-runner/application/run.ts';
import { dockerSandboxes } from '../adapters/sandboxes/docker.ts';
import { kubernetesSandboxes } from '../adapters/sandboxes/kubernetes.ts';
import { connectionFromKubeconfig, inClusterConnection, kubeHttps } from '../adapters/sandboxes/kube-config.ts';
import { MIN_SECRET_CHARS, replayCache, SIGNATURE_HEADER, signatureLooksFresh, verifyRequest } from '../adapters/runner-http/signature.ts';
import { RUN_PATH } from '../adapters/runner-http/runner-http.ts';
import { createHash, randomBytes } from 'node:crypto';
import type { Duplex } from 'node:stream';
import type { WorkspaceImage } from '../contracts/workspaces.ts';
import { RUNNER_INSTANCE, RUNNER_INSTANCE_RE, type Workspaces } from '../ports/workspaces.ts';
import { MAX_PER_IMAGE, createWorkspaceManager, type WorkspaceManager } from '../features/code-runner/application/workspaces.ts';
import { dockerWorkspaces } from '../adapters/sandboxes/docker-workspaces.ts';
import { kubernetesWorkspaces } from '../adapters/sandboxes/kubernetes-workspaces.ts';
import { kubeUpgrade } from '../adapters/sandboxes/kube-config.ts';
import { readBounded, refuseUnread, workspaceRoutes } from './runner-workspaces.ts';

export interface RunnerEnv {
  readonly PORT?: string;
  readonly NOEMA_RUNNER_SECRET?: string;
  readonly NOEMA_RUNNER_BACKEND?: string;
  readonly NOEMA_RUNNER_MAX_RUNS?: string;
  readonly NOEMA_RUNNER_QUEUE?: string;
  readonly NOEMA_RUNNER_IMAGE_PREFIX?: string;
  readonly NOEMA_RUNNER_IMAGE_TAG?: string;
  readonly NOEMA_RUNNER_IMAGES?: string;
  readonly NOEMA_RUNNER_DOCKER_SOCKET?: string;
  readonly NOEMA_RUNNER_DOCKER_RUNTIME?: string;
  readonly NOEMA_RUNNER_NAMESPACE?: string;
  readonly NOEMA_RUNNER_RUNTIME_CLASS?: string;
  readonly NOEMA_RUNNER_KUBECONFIG?: string;
  readonly NOEMA_RUNNER_K8S_SPLIT_STREAMS?: string;
  readonly NOEMA_RUNNER_IMAGE_PULL_SECRET?: string;
  readonly NOEMA_RUNNER_MAX_WORKSPACES?: string;
  readonly NOEMA_RUNNER_MAX_BLENDER?: string;
  readonly NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK?: string;
  readonly NOEMA_RUNNER_DESKTOP_WEBRTC?: string;
  readonly NOEMA_RUNNER_INSTANCE?: string;
  readonly KUBERNETES_SERVICE_HOST?: string;
  readonly KUBERNETES_SERVICE_PORT?: string;
}

/** a body larger than this is refused unread (a job holds at most 900 KB of files, stdin and args) */
export const MAX_RUN_BODY = 1536 * 1024;
/** how long SIGTERM waits for the workspaces' removal (below the pod's terminationGracePeriodSeconds, 30 s by default) */
export const CLOSE_WORKSPACES_MS = 20_000;

const count = (v: string | undefined, fallback: number, max: number): number => {
  const n = /^\d{1,4}$/.test(v?.trim() ?? '') ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n >= 1 && n <= max ? n : fallback;
};

/** "go=registry/x:1,rust=…" → a map; entries that are not lang=ref are left out */
export function imageOverrides(setting: string | undefined): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const pair of (setting ?? '').split(',')) {
    const i = pair.indexOf('=');
    const k = pair.slice(0, i).trim();
    const v = pair.slice(i + 1).trim();
    if (i > 0 && /^[a-z][a-z0-9-]*$/.test(k) && /^[A-Za-z0-9./:@_-]+$/.test(v)) out.set(k, v);
  }
  return out;
}

export function imageResolver(env: RunnerEnv): (lang: RunLanguage) => string {
  const overrides = imageOverrides(env.NOEMA_RUNNER_IMAGES);
  const prefix = env.NOEMA_RUNNER_IMAGE_PREFIX ?? RUNNER_IMAGE_PREFIX;
  const tag = env.NOEMA_RUNNER_IMAGE_TAG ?? RUNNER_IMAGE_TAG;
  return lang => overrides.get(lang.id) ?? `${prefix}${lang.image ?? lang.id}:${tag}`;
}

/** a workspace image's reference: "ws-<id>" of NOEMA_RUNNER_IMAGES, or the prefix, the image and the tag */
export function workspaceImageResolver(env: RunnerEnv): (img: WorkspaceImage) => string {
  const overrides = imageOverrides(env.NOEMA_RUNNER_IMAGES);
  const prefix = env.NOEMA_RUNNER_IMAGE_PREFIX ?? RUNNER_IMAGE_PREFIX;
  const tag = env.NOEMA_RUNNER_IMAGE_TAG ?? RUNNER_IMAGE_TAG;
  return img => overrides.get(`ws-${img.id}`) ?? `${prefix}${img.image}:${tag}`;
}

/** NOEMA_RUNNER_INSTANCE: the label of this runner's workspaces (default RUNNER_INSTANCE). One runner per backend and
    instance: its sweeper removes every workspace of its instance it does not hold (review R2) */
export function runnerInstance(env: RunnerEnv): string {
  const v = env.NOEMA_RUNNER_INSTANCE?.trim() ?? '';
  if (!v) return RUNNER_INSTANCE;
  if (!RUNNER_INSTANCE_RE.test(v))
    throw new NoemaError('input.invalid', 'NOEMA_RUNNER_INSTANCE is [a-z0-9-], at most 40, starting with a letter or digit', {
      params: { path: 'NOEMA_RUNNER_INSTANCE' },
    });
  return v;
}

/** the workspaces of NOEMA_RUNNER_BACKEND (phase 4b) */
export function workspacesFrom(env: RunnerEnv, now: () => number): Workspaces {
  const backend = env.NOEMA_RUNNER_BACKEND ?? 'docker';
  const instance = runnerInstance(env);
  if (backend === 'kubernetes') {
    const conn = env.NOEMA_RUNNER_KUBECONFIG
      ? connectionFromKubeconfig(readFileSync(env.NOEMA_RUNNER_KUBECONFIG, 'utf8'), {
          ...(env.NOEMA_RUNNER_NAMESPACE ? { namespace: env.NOEMA_RUNNER_NAMESPACE } : {}),
        })
      : inClusterConnection(env, env.NOEMA_RUNNER_NAMESPACE);
    if (!conn.ok) throw conn.error;
    return kubernetesWorkspaces({
      http: kubeHttps(conn.value),
      upgrade: kubeUpgrade(conn.value),
      namespace: conn.value.namespace,
      runtimeClass: env.NOEMA_RUNNER_RUNTIME_CLASS ?? 'gvisor',
      ...(env.NOEMA_RUNNER_IMAGE_PULL_SECRET ? { pullSecret: env.NOEMA_RUNNER_IMAGE_PULL_SECRET } : {}),
      instance,
      now,
    });
  }
  return dockerWorkspaces({
    instance,
    ...(env.NOEMA_RUNNER_DOCKER_SOCKET ? { socketPath: env.NOEMA_RUNNER_DOCKER_SOCKET } : {}),
    runtime: env.NOEMA_RUNNER_DOCKER_RUNTIME ?? '',
    ...(env.NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK ? { desktopNetwork: env.NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK } : {}),
    now,
  });
}

/** a desktop can be put where the TURN server reaches it (Selkies' WebRTC), phase 4c */
export function streamNetworkFrom(env: RunnerEnv): boolean {
  return (env.NOEMA_RUNNER_BACKEND ?? 'docker') === 'kubernetes'
    ? env.NOEMA_RUNNER_DESKTOP_WEBRTC === '1'
    : /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(env.NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK ?? '');
}

/** the sandboxes of NOEMA_RUNNER_BACKEND */
export function sandboxesFrom(env: RunnerEnv, now: () => number): Sandboxes {
  const backend = env.NOEMA_RUNNER_BACKEND ?? 'docker';
  if (backend === 'docker')
    return dockerSandboxes({
      ...(env.NOEMA_RUNNER_DOCKER_SOCKET ? { socketPath: env.NOEMA_RUNNER_DOCKER_SOCKET } : {}),
      runtime: env.NOEMA_RUNNER_DOCKER_RUNTIME ?? '',
      now,
    });
  if (backend === 'kubernetes') {
    const conn = env.NOEMA_RUNNER_KUBECONFIG
      ? connectionFromKubeconfig(readFileSync(env.NOEMA_RUNNER_KUBECONFIG, 'utf8'), {
          ...(env.NOEMA_RUNNER_NAMESPACE ? { namespace: env.NOEMA_RUNNER_NAMESPACE } : {}),
        })
      : inClusterConnection(env, env.NOEMA_RUNNER_NAMESPACE);
    if (!conn.ok) throw conn.error;
    return kubernetesSandboxes({
      http: kubeHttps(conn.value),
      namespace: conn.value.namespace,
      runtimeClass: env.NOEMA_RUNNER_RUNTIME_CLASS ?? 'gvisor',
      splitStreams: env.NOEMA_RUNNER_K8S_SPLIT_STREAMS === '1',
      ...(env.NOEMA_RUNNER_IMAGE_PULL_SECRET ? { pullSecret: env.NOEMA_RUNNER_IMAGE_PULL_SECRET } : {}),
      now,
    });
  }
  throw new NoemaError('input.invalid', `NOEMA_RUNNER_BACKEND must be docker or kubernetes, not ${backend}`, {
    params: { path: 'NOEMA_RUNNER_BACKEND' },
  });
}

export interface RunnerParts {
  readonly sandboxes?: Sandboxes;
  readonly workspaces?: Workspaces;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly log?: (level: 'info' | 'warn' | 'error', event: string, attrs?: Record<string, string | number | boolean>) => void;
}

export interface RunnerService {
  readonly runner: ServerCodeRunner;
  readonly workspaces: WorkspaceManager;
  handle(req: IncomingMessage, res: ServerResponse): void;
  /** a WebSocket upgrade (the terminal of a workspace, a desktop's stream) */
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void;
  /** no new run is taken from now on */
  drain(): void;
}

const json = (res: ServerResponse, status: number, body: unknown, type = 'application/json'): void => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
const problem = (res: ServerResponse, e: NoemaError): void => {
  const p = toProblem(e);
  json(res, p.status, p, 'application/problem+json');
};

/** the runner's request handler (tests drive it on their own server) */
export function createRunnerService(env: RunnerEnv, parts: RunnerParts = {}): RunnerService {
  const secret = env.NOEMA_RUNNER_SECRET ?? '';
  if (secret.length < MIN_SECRET_CHARS)
    throw new NoemaError('input.invalid', `NOEMA_RUNNER_SECRET must hold at least ${String(MIN_SECRET_CHARS)} characters`, {
      params: { path: 'NOEMA_RUNNER_SECRET' },
    });
  const now = parts.now ?? Date.now;
  const log =
    parts.log ??
    ((level, event, attrs = {}): void => {
      process.stderr.write(JSON.stringify({ time: new Date(now()).toISOString(), level, event, ...attrs }) + '\n');
    });
  const maxRuns = count(env.NOEMA_RUNNER_MAX_RUNS, 8, 256);
  const runner = createCodeRunner({
    sandboxes: parts.sandboxes ?? sandboxesFrom(env, now),
    imageOf: imageResolver(env),
    now,
    newId: parts.newId ?? ((): string => crypto.randomUUID().replace(/-/g, '').slice(0, 20)),
    maxRuns,
    queue: count(env.NOEMA_RUNNER_QUEUE, 2 * maxRuns, 1024),
    // a queued job waits QUEUE_WAIT_MS at most (review R28)
    after: (ms, fn) => {
      const t = setTimeout(fn, ms);
      return () => {
        clearTimeout(t);
      };
    },
    report: (what, e) => {
      log('warn', 'noema.runner.' + what, { 'error.code': e.code, message: e.message.slice(0, 200) });
    },
  });
  const seen = replayCache();
  let draining = false;
  const workspaces = createWorkspaceManager({
    workspaces: parts.workspaces ?? workspacesFrom(env, now),
    imageOf: workspaceImageResolver(env),
    now,
    newId: () =>
      randomBytes(15)
        .toString('base64url')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '0')
        .slice(0, 20),
    newNonce: () => randomBytes(16).toString('hex'),
    max: count(env.NOEMA_RUNNER_MAX_WORKSPACES, 20, 1000),
    maxPerImage: { blender: count(env.NOEMA_RUNNER_MAX_BLENDER, MAX_PER_IMAGE['blender'] ?? 4, 1000) },
    streamNetwork: streamNetworkFrom(env),
    // node:crypto's sha256 runs natively, off the pure-JS path that would hold every stream for 0.3 s per 32 MB (review P7)
    sha256: b => createHash('sha256').update(b).digest('hex'),
    report: (what, e) => {
      log('warn', 'noema.runner.workspace_' + what, { 'error.code': e.code, message: e.message.slice(0, 200) });
    },
  });
  const wsRoutes = workspaceRoutes({ manager: workspaces, secret, seen, now, draining: () => draining, log });

  /** the answer to POST /v1/run: the result, or the error that stopped it (`unread`: the body was not read to its end) */
  async function answer(
    req: IncomingMessage,
  ): Promise<{ readonly status: number; readonly body: unknown } | NoemaError | { readonly unread: NoemaError }> {
    const header = req.headers[SIGNATURE_HEADER];
    const early = signatureLooksFresh(Array.isArray(header) ? header[0] : header, now());
    if (!early.ok) {
      log('warn', 'noema.runner.refused', { why: String(early.error.params['why'] ?? '') });
      return { unread: early.error };
    }
    const body = await readBounded(req, MAX_RUN_BODY);
    if (!body) return { unread: new NoemaError('input.invalid', 'body too large', { params: { path: '/' }, status: 413 }) };
    const signed = verifyRequest(secret, Array.isArray(header) ? header[0] : header, { method: 'POST', path: RUN_PATH, body }, now(), seen);
    if (!signed.ok) {
      log('warn', 'noema.runner.refused', { why: String(signed.error.params['why'] ?? '') });
      return signed.error;
    }
    if (draining) return new NoemaError('runner.busy', 'the runner is stopping: try again', { retryable: true });
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.toString('utf8'));
    } catch {
      return new NoemaError('input.invalid', 'the body is not JSON', { params: { path: '/' } });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return new NoemaError('input.invalid', 'a job is an object', { params: { path: '/' } });
    const job = parsed as RunJob;
    const language = typeof job.language === 'string' ? job.language.slice(0, 40) : '';
    const t0 = now();
    const r = await runner.run(job);
    if (!r.ok) {
      // the backend's own words stay here, in the log: the API and the learner get a fixed text (review R14)
      log(r.error.code === 'sandbox.failed' ? 'error' : 'info', 'noema.runner.run_failed', {
        'error.code': r.error.code,
        language,
        message: r.error.message.slice(0, 300),
      });
      return r.error;
    }
    log('info', 'noema.runner.run', {
      language,
      phase: r.value.phase,
      exitCode: r.value.exitCode ?? -1,
      timedOut: r.value.timedOut,
      oom: r.value.oom,
      ms: now() - t0,
    });
    return { status: 200, body: { result: r.value } };
  }

  return {
    runner,
    workspaces,
    drain: () => {
      draining = true;
    },
    upgrade: (req, socket, head) => {
      wsRoutes.upgrade(req, socket, head);
    },
    handle(req, res) {
      const path = (req.url ?? '/').split('?')[0];
      if (req.method === 'GET' && path === '/healthz') {
        json(res, draining ? 503 : 200, { ok: !draining, ...runner.load(), workspaces: workspaces.load().open });
        return;
      }
      if (wsRoutes.handle(req, res)) return;
      if (req.method !== 'POST' || path !== RUN_PATH) {
        req.resume();
        problem(res, new NoemaError('state.not_found', 'no such route', { status: 404 }));
        return;
      }
      answer(req).then(
        a => {
          if (a instanceof NoemaError) problem(res, a);
          else if ('unread' in a) refuseUnread(req, res, a.unread);
          else json(res, a.status, a.body);
        },
        (e: unknown) => {
          const ne = NoemaError.from(e);
          log('error', 'noema.runner.unhandled', { 'error.code': ne.code });
          if (!res.headersSent) problem(res, ne);
          else res.end();
        },
      );
    },
  };
}

export function startRunner(
  env: RunnerEnv,
  parts: RunnerParts & { readonly closeWorkspacesMs?: number } = {},
): { readonly port: Promise<number>; readonly service: RunnerService; close(): Promise<void> } {
  const service = createRunnerService(env, parts);
  const closeWorkspacesMs = parts.closeWorkspacesMs ?? CLOSE_WORKSPACES_MS;
  const server = createServer((req, res) => {
    service.handle(req, res);
  });
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    service.upgrade(req, socket, head);
  });
  // the request must arrive whole within 30 s (the API is in the cluster; a body is at most 1.5 MB). This does not bound the
  // answer: a run may take minutes with its queue, and the socket waits for it
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  server.keepAliveTimeout = 65_000;
  const sweep = (): void => {
    void service.runner.sweep().then(r => {
      if (!r.ok) process.stderr.write(JSON.stringify({ level: 'warn', event: 'noema.runner.sweep', 'error.code': r.error.code }) + '\n');
    });
  };
  sweep();
  const sweeper = setInterval(sweep, 60_000);
  sweeper.unref();
  // workspaces: "Closes in 2 min" and the idle close are told within 15 s; at start, what a runner before this one left goes
  const wsSweep = (): void => {
    void service.workspaces.sweep().then(r => {
      if (!r.ok)
        process.stderr.write(JSON.stringify({ level: 'warn', event: 'noema.runner.workspace_sweep', 'error.code': r.error.code }) + '\n');
    });
  };
  wsSweep();
  const wsSweeper = setInterval(wsSweep, 15_000);
  wsSweeper.unref();
  const port = new Promise<number>(resolve => {
    server.listen(Number(env.PORT ?? '8790'), () => {
      const a = server.address();
      resolve(typeof a === 'object' && a ? a.port : 0);
    });
  });
  return {
    port,
    service,
    close: async () => {
      service.drain();
      clearInterval(sweeper);
      clearInterval(wsSweeper);
      // every workspace removed before the process goes (else they would run on, nobody's, until the next runner's sweep)
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        service.workspaces.closeAll(),
        new Promise<void>(r => {
          timer = setTimeout(r, closeWorkspacesMs);
        }),
      ]);
      clearTimeout(timer);
      await new Promise<void>(done => {
        server.close(() => {
          done();
        });
        server.closeIdleConnections();
      });
    },
  };
}

// `node --experimental-strip-types src/composition/runner-node.ts` starts it
if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const running = startRunner(process.env);
  const stop = (): void => {
    void running.close().then(() => process.exit(0));
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
