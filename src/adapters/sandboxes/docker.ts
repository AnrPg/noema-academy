/**
 * Sandboxes on the Docker Engine (docs/adr/072): the local and CI backend of the runner, through the Engine API on its unix
 * socket with node:http (no docker CLI, no dependency).
 *
 *   start   POST /containers/create (name noema-run-<id>; the runner's labels; HostConfig: Runtime from the options —
 *           NOEMA_RUNNER_DOCKER_RUNTIME=runsc for gVisor —, NetworkMode none, Memory = MemorySwap, NanoCpus, PidsLimit,
 *           ReadonlyRootfs, tmpfs /work and /tmp, CapDrop ALL, no-new-privileges, User 65532:65532, no log driver);
 *           an anonymous volume at /in (a read-only root file system refuses an archive anywhere else) gets the job's files
 *           as a tar archive (PUT /containers/{id}/archive, owned by root, 0644: read-only to the program);
 *           POST …/attach (before start, so no output is missed) and POST …/start
 *   wait    POST …/wait, raced with `until`: then POST …/kill and timedOut; GET …/json for State.OOMKilled and ExitCode
 *   logs    what the attach stream brought (8-byte frames demultiplexed), each stream's head kept up to `keepBytes`, and
 *           stderr's last 4 KB apart
 *   remove  DELETE …?force=1&v=1 (the /in volume with it); a container that is gone is fine
 *   list    GET /containers/json?all=1 filtered by the label app.kubernetes.io/part-of=noema-runner
 * Not auto-remove: Docker would drop the container, and State.OOMKilled with it, before wait could read it; the runner
 * removes every sandbox itself and the sweeper removes what a dead runner left.
 */
import { request, type IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult } from '../../kernel/result.ts';
import {
  SANDBOX_ID_RE,
  SANDBOX_LABEL,
  STDERR_TAIL_BYTES,
  type SandboxExit,
  type SandboxLogs,
  type SandboxSpec,
  type Sandboxes,
} from '../../ports/sandboxes.ts';
import { WORKSPACE_KIND, WORKSPACE_KIND_LABEL } from '../../ports/workspaces.ts';
import { tarOf } from './tar.ts';

export interface DockerSandboxOptions {
  /** the Engine's socket (default /var/run/docker.sock) */
  readonly socketPath?: string;
  /** the OCI runtime (runsc for gVisor); empty: the Engine's default (runc) */
  readonly runtime?: string;
  readonly now: () => number;
  /** what is kept of each stream's head, in bytes (default 256 KB: RUN_LIMITS_MAX.outputKb) */
  readonly keepBytes?: number;
  /** the user the program runs as (default 65532:65532) */
  readonly user?: string;
}

interface Answer {
  readonly status: number;
  readonly body: Buffer;
}

const NAME = (id: string): string => `noema-run-${id}`;

/** the bytes of one stream: its head up to `keep`, its last `tail` bytes, how many came */
class StreamBytes {
  private head: Buffer[] = [];
  private headLen = 0;
  private tail = Buffer.alloc(0);
  seen = 0;
  private readonly keep: number;
  private readonly tailKeep: number;
  constructor(keep: number, tailKeep: number) {
    this.keep = keep;
    this.tailKeep = tailKeep;
  }
  push(b: Buffer): void {
    this.seen += b.length;
    if (this.headLen < this.keep) {
      const part = b.subarray(0, this.keep - this.headLen);
      this.head.push(part);
      this.headLen += part.length;
    }
    if (this.tailKeep) {
      const t = Buffer.concat([this.tail, b]);
      this.tail = t.subarray(Math.max(0, t.length - this.tailKeep));
    }
  }
  headText(max: number): string {
    return utf8(Buffer.concat(this.head).subarray(0, max), 'end');
  }
  tailText(): string {
    return utf8(this.tail, this.seen > this.tail.length ? 'start' : 'none');
  }
}

/** UTF-8 text of bytes that may be cut through a character at one end (the cut character is dropped) */
function utf8(b: Buffer, cut: 'end' | 'start' | 'none'): string {
  const t = new TextDecoder().decode(b);
  return cut === 'end' ? t.replace(/\uFFFD$/, '') : cut === 'start' ? t.replace(/^\uFFFD/, '') : t;
}

/** the Engine's multiplexed stream (Tty false): frames of [type, 0, 0, 0, size (uint32 BE)] + payload */
export class Demux {
  private pending = Buffer.alloc(0);
  private readonly onFrame: (stream: 1 | 2, payload: Buffer) => void;
  constructor(onFrame: (stream: 1 | 2, payload: Buffer) => void) {
    this.onFrame = onFrame;
  }
  push(chunk: Buffer): void {
    let buf = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    while (buf.length >= 8) {
      const type = buf[0];
      const size = buf.readUInt32BE(4);
      if (buf.length < 8 + size) break;
      const payload = buf.subarray(8, 8 + size);
      if (type === 1 || type === 2) this.onFrame(type, payload);
      buf = buf.subarray(8 + size);
    }
    this.pending = Buffer.from(buf);
  }
}

interface Box {
  readonly out: StreamBytes;
  readonly err: StreamBytes;
  /** settles when the attach stream ended */
  readonly attached: Promise<void>;
  readonly startedAt: number;
}

export function dockerSandboxes(o: DockerSandboxOptions): Sandboxes {
  const socketPath = o.socketPath ?? '/var/run/docker.sock';
  const keep = Math.max(1024, o.keepBytes ?? 256 * 1024);
  const boxes = new Map<string, Box>();

  function call(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const data =
        body === undefined ? undefined : body instanceof Uint8Array ? Buffer.from(body) : Buffer.from(JSON.stringify(body), 'utf8');
      const req = request(
        {
          socketPath,
          method,
          path,
          headers: {
            host: 'docker',
            ...(data ? { 'content-type': contentType, 'content-length': String(data.length) } : {}),
          },
        },
        res => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) });
          });
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      req.end(data);
    });
  }

  const engineError = (what: string, a: unknown): NoemaError => {
    if (a && typeof a === 'object' && 'status' in a && 'body' in a) {
      const ans = a as Answer;
      let message = ans.body.toString('utf8').slice(0, 300);
      try {
        const j = JSON.parse(message) as { message?: unknown };
        if (typeof j.message === 'string') message = j.message;
      } catch {
        // not JSON: the Engine's text is kept as it came
        message = message.trim();
      }
      return new NoemaError('sandbox.failed', `docker ${what}: ${message}`, {
        params: { step: what, status: ans.status },
        retryable: ans.status >= 500,
      });
    }
    return new NoemaError('sandbox.failed', `docker ${what}: the Engine does not answer (${a instanceof Error ? a.message : String(a)})`, {
      params: { step: what },
      retryable: true,
      cause: a,
    });
  };

  async function step(
    what: string,
    method: string,
    path: string,
    okStatus: readonly number[],
    body?: unknown,
    type?: string,
  ): AsyncResult<Answer> {
    try {
      const a = await call(method, path, body, type);
      return okStatus.includes(a.status) ? ok(a) : err(engineError(what, a));
    } catch (e) {
      return err(engineError(what, e));
    }
  }

  /** the attach stream (101 Upgrade or a plain 200), demultiplexed into the box's streams; resolves once connected */
  function attach(name: string, out: StreamBytes, errs: StreamBytes): Promise<{ readonly ended: Promise<void> }> {
    return new Promise((connected, failed) => {
      let done: () => void = () => undefined;
      const ended = new Promise<void>(r => {
        done = r;
      });
      const demux = new Demux((s, p) => {
        (s === 1 ? out : errs).push(p);
      });
      const req = request({
        socketPath,
        method: 'POST',
        path: `/containers/${name}/attach?stream=1&stdout=1&stderr=1`,
        headers: { host: 'docker', connection: 'Upgrade', upgrade: 'tcp' },
        // its own socket: the Engine hijacks the connection, which a kept-alive socket of the agent cannot give
        agent: false,
      });
      const read = (src: Socket | IncomingMessage, head?: Buffer): void => {
        if (head?.length) demux.push(head);
        src.on('data', (c: Buffer) => {
          demux.push(c);
        });
        src.on('end', done);
        src.on('close', done);
        src.on('error', done);
        // wrapped: a promise resolved with a promise would wait for it (the stream's end)
        connected({ ended });
      };
      req.on('upgrade', (_res, socket: Socket, head: Buffer) => {
        read(socket, head);
      });
      req.on('response', res => {
        if (res.statusCode !== 200) {
          res.resume();
          failed(new Error(`attach answered ${String(res.statusCode)}`));
          return;
        }
        read(res);
      });
      req.on('error', failed);
      req.end();
    });
  }

  function createBody(spec: SandboxSpec): unknown {
    const mb = (n: number): number => Math.round(n) * 1024 * 1024;
    return {
      Image: spec.image,
      User: o.user ?? '65532:65532',
      WorkingDir: '/work',
      Env: Object.entries(spec.env ?? {}).map(([k, v]) => `${k}=${v}`),
      Labels: {
        [SANDBOX_LABEL.partOf]: SANDBOX_LABEL.partOfValue,
        [SANDBOX_LABEL.id]: spec.id,
        [SANDBOX_LABEL.deadline]: String(spec.deadlineAt),
      },
      NetworkDisabled: true,
      AttachStdin: false,
      AttachStdout: true,
      AttachStderr: true,
      OpenStdin: false,
      Tty: false,
      HostConfig: {
        ...(o.runtime ? { Runtime: o.runtime } : {}),
        NetworkMode: 'none',
        Memory: mb(spec.limits.memoryMb),
        MemorySwap: mb(spec.limits.memoryMb),
        NanoCpus: Math.round(spec.limits.cpus * 1e9),
        PidsLimit: spec.limits.pids,
        ReadonlyRootfs: true,
        Tmpfs: {
          '/work': `rw,exec,nosuid,nodev,size=${String(Math.round(spec.limits.workMb))}m,mode=1777`,
          // the entry compiles into /tmp (noema-build) and runs the binary from there
          '/tmp': `rw,exec,nosuid,nodev,size=${String(Math.round(spec.limits.workMb))}m,mode=1777`,
        },
        Mounts: [{ Type: 'volume', Target: '/in' }],
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
        IpcMode: 'private',
        LogConfig: { Type: 'none', Config: {} },
        Ulimits: [{ Name: 'nofile', Soft: 256, Hard: 256 }],
      },
    };
  }

  const sandboxes: Sandboxes = {
    async start(spec) {
      if (!SANDBOX_ID_RE.test(spec.id)) return err(new NoemaError('invariant.failed', `bad sandbox id ${spec.id}`));
      const name = NAME(spec.id);
      const made = await step('create', 'POST', `/containers/create?name=${name}`, [201], createBody(spec));
      if (!made.ok) return made;
      const put = await step(
        'archive',
        'PUT',
        `/containers/${name}/archive?path=${encodeURIComponent('/in')}`,
        [200],
        tarOf(spec.files, Math.floor(o.now() / 1000)),
        'application/x-tar',
      );
      if (!put.ok) return put;
      const out = new StreamBytes(keep, 0);
      const errs = new StreamBytes(keep, STDERR_TAIL_BYTES);
      let attached: Promise<void>;
      try {
        attached = (await attach(name, out, errs)).ended;
      } catch (e) {
        return err(engineError('attach', e));
      }
      const go = await step('start', 'POST', `/containers/${name}/start`, [204, 304]);
      if (!go.ok) return go;
      const startedAt = o.now();
      boxes.set(spec.id, { out, err: errs, attached, startedAt });
      return ok({ id: spec.id, startedAt });
    },

    async wait(id, until) {
      const name = NAME(id);
      const killed = { atDeadline: false };
      const left = Math.max(0, until - o.now());
      const timer = setTimeout(() => {
        killed.atDeadline = true;
        // a container already stopped answers 409: the wait below answers either way
        void call('POST', `/containers/${name}/kill?signal=KILL`).catch(() => undefined);
      }, left);
      const waited = await step('wait', 'POST', `/containers/${name}/wait?condition=not-running`, [200]);
      clearTimeout(timer);
      if (!waited.ok) return waited;
      const endedAt = o.now();
      const seen = await step('inspect', 'GET', `/containers/${name}/json`, [200]);
      if (!seen.ok) return seen;
      const state = (JSON.parse(seen.value.body.toString('utf8')) as { State?: { ExitCode?: number; OOMKilled?: boolean } }).State ?? {};
      // the attach stream ends with the container; a little while for its last bytes
      const box = boxes.get(id);
      if (box) await Promise.race([box.attached, new Promise(r => setTimeout(r, 2000).unref())]);
      const oom = state.OOMKilled === true;
      const timedOut = killed.atDeadline;
      const exitCode = typeof state.ExitCode === 'number' ? state.ExitCode : null;
      const exit: SandboxExit = {
        exitCode,
        timedOut,
        oom,
        ...(timedOut || oom || exitCode === 137 ? { signal: 'SIGKILL' } : {}),
        endedAt,
      };
      return ok(exit);
    },

    logs(id, { maxBytes }) {
      const box = boxes.get(id);
      if (!box)
        return Promise.resolve(err(new NoemaError('sandbox.failed', `no output of sandbox ${id} here`, { params: { step: 'logs' } })));
      const max = Math.min(maxBytes, keep);
      const logs: SandboxLogs = {
        stdout: box.out.headText(max),
        stderr: box.err.headText(max),
        stderrTail: box.err.tailText(),
        truncated: box.out.seen > max || box.err.seen > max,
      };
      return Promise.resolve(ok(logs));
    },

    async remove(id) {
      boxes.delete(id);
      const r = await step('remove', 'DELETE', `/containers/${NAME(id)}?force=1&v=1`, [204, 404]);
      return r.ok ? OK_VOID : r;
    },

    async list() {
      const filters = encodeURIComponent(JSON.stringify({ label: [`${SANDBOX_LABEL.partOf}=${SANDBOX_LABEL.partOfValue}`] }));
      const r = await step('list', 'GET', `/containers/json?all=1&filters=${filters}`, [200]);
      if (!r.ok) return r;
      const rows = JSON.parse(r.value.body.toString('utf8')) as { Labels?: Record<string, string> }[];
      return ok(
        rows
          // a terminal workspace (phase 4b) carries the runner's label too: its own port lists and removes it
          .filter(c => c.Labels?.[WORKSPACE_KIND_LABEL] !== WORKSPACE_KIND)
          .map(c => ({ id: c.Labels?.[SANDBOX_LABEL.id] ?? '', deadlineAt: Number(c.Labels?.[SANDBOX_LABEL.deadline] ?? '0') }))
          .filter(s => SANDBOX_ID_RE.test(s.id))
          .map(s => ({ id: s.id, deadlineAt: Number.isFinite(s.deadlineAt) ? s.deadlineAt : 0 })),
      );
    },
  };
  return sandboxes;
}

/** the Engine answers on its socket (for tests that skip without a daemon) */
export function dockerAnswers(socketPath = '/var/run/docker.sock'): Promise<boolean> {
  return new Promise(resolve => {
    const req = request({ socketPath, method: 'GET', path: '/_ping', headers: { host: 'docker' }, timeout: 2000 }, res => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => {
      resolve(false);
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}
