/**
 * Workspaces on the Docker Engine (docs/adr/072 "Phase 4b"): the local and CI backend of terminal workspaces, through the
 * Engine API on its unix socket (node:http, no CLI).
 *
 *   create  POST /containers/create (noema-ws-<id>; the runner's labels and noema.run/kind=workspace; the same sealing as a
 *           run: Runtime runsc for gVisor, NetworkMode none, Memory = MemorySwap, NanoCpus, PidsLimit, ReadonlyRootfs,
 *           CapDrop ALL, no-new-privileges, User 65532; tmpfs /home/learner (owned by the learner) and /tmp; the keep-alive
 *           command WORKSPACE_KEEPALIVE as the entrypoint), the files as a tar into an anonymous volume at /in, start, then
 *           an exec that waits until the keep-alive has copied them
 *   attach  POST …/exec (Tty, stdin, TERMINAL_COMMAND) and POST /exec/{id}/start hijacked (Connection: Upgrade, Upgrade:
 *           tcp): with a TTY the stream is raw bytes both ways; resize is POST /exec/{id}/resize
 *   exec    the same without a TTY: the multiplexed stream (8-byte frames) demultiplexed, each stream cut at maxBytes; the
 *           exit code from GET /exec/{id}/json; past timeoutMs the stream is dropped and the answer is timedOut
 *   tunnel  an exec without a TTY of `socat STDIO TCP:127.0.0.1:<port>` (phase 4c, a desktop's streamers): what is written
 *           goes to the exec's stdin as it is, its stdout comes back demultiplexed
 * Flow control (attach, tunnel): write answers the socket's own write, pause and resume pause its reading, so a reader that
 * falls behind makes the Engine's copy, then the TTY or the streamer, wait
 *   upload  an exec without a TTY of `noema-put <path> <sha256> <bytes>` with stdin (phase 5): the file written in chunks with
 *           the socket's flow control, then its write side closed (the Engine closes the exec's stdin); noema-put's exit code
 *           from GET /exec/{id}/json
 *   remove  DELETE …?force=1&v=1; list: the runner's label and the workspace kind
 * A desktop (spec.network "stream") joins NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK, an internal network of the TURN server
 * (docker network create --internal); without that setting it has no network either.
 */
import { request, type ClientRequest, type IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult } from '../../kernel/result.ts';
import { SANDBOX_LABEL } from '../../ports/sandboxes.ts';
import {
  WORKSPACE_KIND,
  WORKSPACE_KIND_LABEL,
  WORKSPACE_NET_LABEL,
  WORKSPACE_RUNNER_LABEL,
  RUNNER_INSTANCE,
  type ByteStream,
  type ExecResult,
  type TerminalStream,
  type Workspaces,
  type WorkspaceSpec,
} from '../../ports/workspaces.ts';
import {
  TERMINAL_COMMAND,
  WORKSPACE_HOME,
  WORKSPACE_ID_RE,
  WORKSPACE_KEEPALIVE,
  WORKSPACE_LIM,
  putCommand,
  readyCommand,
} from '../../contracts/workspaces.ts';
import { tunnelCommand } from '../../contracts/desktops.ts';
import { Demux } from './docker.ts';
import { tarOf } from './tar.ts';
import { pump, putOutcome, uploadProblem } from './upload.ts';

export interface DockerWorkspaceOptions {
  readonly socketPath?: string;
  /** runsc for gVisor; empty: the Engine's default */
  readonly runtime?: string;
  readonly now: () => number;
  /** how long create waits for the workspace to be ready (default 30 s) */
  readonly readyMs?: number;
  /** the network a desktop with network "stream" joins (an internal network with the TURN server); empty: none */
  readonly desktopNetwork?: string;
  /** the runner's instance (WORKSPACE_RUNNER_LABEL; default RUNNER_INSTANCE): list() gives only its own and unlabelled ones */
  readonly instance?: string;
  /** how long one call to the Engine may take before it is dropped (default DOCKER_CALL_MS; review 2 S4) */
  readonly callMs?: number;
}

interface Answer {
  readonly status: number;
  readonly body: Buffer;
}
export const WS_NAME = (id: string): string => `noema-ws-${id}`;
/** create's wait for the workspace to be ready (default readyMs) */
export const DOCKER_READY_MS = 30_000;
const USER = '65532:65532';
/** one call to the Engine (create, put the files, start, exec, remove, list) is dropped past this: a hung Engine never holds
    an owner's opens, which run one after the other, for ever (review 2 S4) */
export const DOCKER_CALL_MS = 60_000;

export function dockerWorkspaces(o: DockerWorkspaceOptions): Workspaces {
  const socketPath = o.socketPath ?? '/var/run/docker.sock';
  const instance = o.instance ?? RUNNER_INSTANCE;

  function call(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        req.destroy(new Error(`no answer in ${String(o.callMs ?? DOCKER_CALL_MS)} ms`));
      }, o.callMs ?? DOCKER_CALL_MS);
      timer.unref();
      const data =
        body === undefined ? undefined : body instanceof Uint8Array ? Buffer.from(body) : Buffer.from(JSON.stringify(body), 'utf8');
      const req = request(
        {
          socketPath,
          method,
          path,
          headers: { host: 'docker', ...(data ? { 'content-type': contentType, 'content-length': String(data.length) } : {}) },
        },
        res => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            clearTimeout(timer);
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) });
          });
          res.on('error', e => {
            clearTimeout(timer);
            reject(e);
          });
        },
      );
      req.on('error', e => {
        clearTimeout(timer);
        reject(e);
      });
      req.end(data);
    });
  }
  const failed = (what: string, a: unknown): NoemaError => {
    if (a && typeof a === 'object' && 'status' in a && 'body' in a) {
      const ans = a as Answer;
      let message = ans.body.toString('utf8').slice(0, 300).trim();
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
    good: readonly number[],
    body?: unknown,
    type?: string,
  ): AsyncResult<Answer> {
    try {
      const a = await call(method, path, body, type);
      return good.includes(a.status) ? ok(a) : err(failed(what, a));
    } catch (e) {
      return err(failed(what, e));
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the shape of the Engine's answer
  const jsonOf = <T>(a: Answer): T => JSON.parse(a.body.toString('utf8')) as T;

  /** POST /exec/{id}/start hijacked: the raw socket of the exec's streams */
  function startExec(execId: string, tty: boolean, size?: readonly [number, number]): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const body = Buffer.from(JSON.stringify({ Detach: false, Tty: tty, ...(size ? { ConsoleSize: size } : {}) }));
      const req: ClientRequest = request({
        socketPath,
        method: 'POST',
        path: `/exec/${execId}/start`,
        headers: {
          host: 'docker',
          connection: 'Upgrade',
          upgrade: 'tcp',
          'content-type': 'application/json',
          'content-length': String(body.length),
        },
        agent: false,
      });
      req.on('upgrade', (_res, socket: Socket, head: Buffer) => {
        if (head.length) socket.unshift(head);
        resolve(socket);
      });
      req.on('response', (res: IncomingMessage) => {
        res.resume();
        reject(new Error(`exec start answered ${String(res.statusCode)}`));
      });
      req.on('error', reject);
      req.end(body);
    });
  }

  async function makeExec(
    id: string,
    argv: readonly string[],
    tty: boolean,
    env: Readonly<Record<string, string>>,
    size?: readonly [number, number],
    stdin = tty,
  ): AsyncResult<string> {
    const made = await step('exec', 'POST', `/containers/${WS_NAME(id)}/exec`, [201], {
      AttachStdin: stdin,
      AttachStdout: true,
      AttachStderr: true,
      Tty: tty,
      Cmd: argv,
      User: USER,
      WorkingDir: WORKSPACE_HOME,
      Env: Object.entries({ HOME: WORKSPACE_HOME, ...env }).map(([k, v]) => `${k}=${v}`),
      ...(size ? { ConsoleSize: size } : {}),
    });
    if (!made.ok) return made.error.params['status'] === 404 || made.error.params['status'] === 409 ? err(gone(id)) : made;
    return ok(jsonOf<{ Id: string }>(made.value).Id);
  }
  const gone = (id: string): NoemaError =>
    new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
      params: { workspace: id, step: 'exec' },
      status: 410,
    });

  async function exec(
    id: string,
    argv: readonly string[],
    x: { readonly timeoutMs: number; readonly maxBytes: number },
  ): AsyncResult<ExecResult> {
    const e = await makeExec(id, argv, false, {});
    if (!e.ok) return e;
    let socket: Socket;
    try {
      socket = await startExec(e.value, false);
    } catch (er) {
      return err(failed('exec', er));
    }
    const out: Buffer[] = [],
      errs: Buffer[] = [];
    let outLen = 0,
      errLen = 0,
      truncated = false;
    const demux = new Demux((s, p) => {
      if (s === 1) {
        if (outLen < x.maxBytes) out.push(p.subarray(0, x.maxBytes - outLen));
        outLen += p.length;
      } else {
        if (errLen < x.maxBytes) errs.push(p.subarray(0, x.maxBytes - errLen));
        errLen += p.length;
      }
      if (outLen > x.maxBytes || errLen > x.maxBytes) truncated = true;
    });
    const timedOut = await new Promise<boolean>(resolve => {
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(true);
      }, x.timeoutMs);
      socket.on('data', (c: Buffer) => {
        demux.push(c);
      });
      const done = (): void => {
        clearTimeout(timer);
        resolve(false);
      };
      socket.on('end', done);
      socket.on('close', done);
      socket.on('error', done);
    });
    let exitCode: number | null = null;
    if (!timedOut) {
      // the exit code can lag the stream's end by a moment
      for (let i = 0; i < 20; i++) {
        const seen = await step('exec', 'GET', `/exec/${e.value}/json`, [200]);
        if (!seen.ok) return seen;
        const s = jsonOf<{ Running?: boolean; ExitCode?: number | null }>(seen.value);
        if (!s.Running) {
          exitCode = typeof s.ExitCode === 'number' ? s.ExitCode : null;
          break;
        }
        await new Promise(r => setTimeout(r, 50));
      }
    }
    return ok({
      exitCode,
      stdout: Buffer.concat(out).toString('utf8'),
      stderr: Buffer.concat(errs).toString('utf8'),
      truncated,
      timedOut,
    });
  }

  return {
    async create(spec: WorkspaceSpec) {
      if (!WORKSPACE_ID_RE.test(spec.id)) return err(new NoemaError('invariant.failed', `bad workspace id ${spec.id}`));
      const name = WS_NAME(spec.id);
      const mb = (n: number): number => Math.round(n) * 1024 * 1024;
      const net = spec.network === 'stream' && o.desktopNetwork ? o.desktopNetwork : '';
      const made = await step('create', 'POST', `/containers/create?name=${name}`, [201], {
        Image: spec.image,
        User: USER,
        WorkingDir: WORKSPACE_HOME,
        Entrypoint: spec.command ?? WORKSPACE_KEEPALIVE,
        Cmd: [],
        Env: Object.entries({ HOME: WORKSPACE_HOME, TERM: 'xterm-256color', LANG: 'C.UTF-8', ...(spec.env ?? {}) }).map(
          ([k, v]) => `${k}=${v}`,
        ),
        Labels: {
          [SANDBOX_LABEL.partOf]: SANDBOX_LABEL.partOfValue,
          [SANDBOX_LABEL.id]: spec.id,
          [SANDBOX_LABEL.deadline]: String(spec.deadlineAt),
          [WORKSPACE_KIND_LABEL]: WORKSPACE_KIND,
          [WORKSPACE_NET_LABEL]: net ? 'stream' : 'none',
          [WORKSPACE_RUNNER_LABEL]: instance,
        },
        // NetworkDisabled takes the loopback too (gVisor then has no 127.0.0.1): an image's own main process (a desktop's
        // streamers) listens there for the runner's tunnel, so it keeps NetworkMode none with its loopback
        NetworkDisabled: !net && !spec.command,
        Tty: false,
        OpenStdin: false,
        HostConfig: {
          ...(o.runtime ? { Runtime: o.runtime } : {}),
          NetworkMode: net || 'none',
          ...(spec.shmMb ? { ShmSize: mb(spec.shmMb) } : {}),
          Memory: mb(spec.limits.memoryMb),
          MemorySwap: mb(spec.limits.memoryMb),
          NanoCpus: Math.round(spec.limits.cpus * 1e9),
          PidsLimit: spec.limits.pids,
          ReadonlyRootfs: true,
          Tmpfs: {
            [WORKSPACE_HOME]: `rw,exec,nosuid,nodev,size=${String(Math.round(spec.limits.homeMb))}m,uid=65532,gid=65532,mode=0755`,
            '/tmp': `rw,exec,nosuid,nodev,size=${String(Math.round(spec.limits.homeMb))}m,mode=1777`,
          },
          Mounts: [{ Type: 'volume', Target: '/in' }],
          CapDrop: ['ALL'],
          SecurityOpt: ['no-new-privileges'],
          IpcMode: 'private',
          LogConfig: { Type: 'none', Config: {} },
          Ulimits: [{ Name: 'nofile', Soft: 1024, Hard: 1024 }],
        },
      });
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
      const go = await step('start', 'POST', `/containers/${name}/start`, [204, 304]);
      if (!go.ok) return go;
      const startedAt = o.now();
      // ready when the keep-alive has copied the files (it makes ~/.noema/history last), or the image's own ready file
      const ready = await exec(spec.id, readyCommand(spec.readyPath ?? `${WORKSPACE_HOME}/.noema/history`), {
        timeoutMs: o.readyMs ?? DOCKER_READY_MS,
        maxBytes: 4096,
      });
      if (!ready.ok || ready.value.exitCode !== 0)
        // a workspace that never got ready is no one's: it goes at once, not at its deadline's sweep
        await step('remove', 'DELETE', `/containers/${name}?force=1&v=1`, [204, 404]);
      if (!ready.ok) return ready;
      if (ready.value.exitCode !== 0)
        return err(
          new NoemaError('sandbox.failed', 'docker: the workspace did not get ready', { params: { step: 'ready' }, retryable: true }),
        );
      return ok({ id: spec.id, startedAt });
    },

    async attach(id, a) {
      const size = [a.rows, a.cols] as const;
      const e = await makeExec(id, TERMINAL_COMMAND, true, a.env ?? {}, size);
      if (!e.ok) return e;
      let socket: Socket;
      try {
        socket = await startExec(e.value, true, size);
      } catch (er) {
        return err(failed('attach', er));
      }
      const execId = e.value;
      const ends: (() => void)[] = [];
      let ended = false;
      const end = (): void => {
        if (ended) return;
        ended = true;
        for (const l of ends) l();
      };
      socket.on('end', end);
      socket.on('close', end);
      socket.on('error', end);
      const stream: TerminalStream = {
        write: b => (ended ? true : socket.write(b)),
        onDrain: l => {
          socket.on('drain', l);
        },
        pause: () => {
          socket.pause();
        },
        resume: () => {
          socket.resume();
        },
        resize: (cols, rows) => {
          void call('POST', `/exec/${execId}/resize?h=${String(rows)}&w=${String(cols)}`).catch(() => undefined);
        },
        onData: l => {
          socket.on('data', (c: Buffer) => {
            l(new Uint8Array(c));
          });
        },
        onEnd: l => {
          if (ended) l();
          else ends.push(l);
        },
        close: () => {
          socket.destroy();
        },
      };
      return ok(stream);
    },

    exec,

    async tunnel(id, port) {
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        return err(new NoemaError('invariant.failed', `bad tunnel port ${String(port)}`));
      const e = await makeExec(id, tunnelCommand(port), false, {}, undefined, true);
      if (!e.ok) return e;
      let socket: Socket;
      try {
        socket = await startExec(e.value, false);
      } catch (er) {
        return err(failed('tunnel', er));
      }
      const data: ((b: Uint8Array) => void)[] = [];
      const ends: (() => void)[] = [];
      let ended = false;
      const end = (): void => {
        if (ended) return;
        ended = true;
        socket.destroy();
        for (const l of ends) l();
      };
      const demux = new Demux((s, p) => {
        if (s === 1) for (const l of data) l(new Uint8Array(p));
      });
      socket.on('data', (c: Buffer) => {
        demux.push(c);
      });
      socket.on('end', end);
      socket.on('close', end);
      socket.on('error', end);
      const t: ByteStream = {
        write: b => (ended ? true : socket.write(b)),
        onDrain: l => {
          socket.on('drain', l);
        },
        pause: () => {
          socket.pause();
        },
        resume: () => {
          socket.resume();
        },
        onData: l => {
          data.push(l);
        },
        onEnd: l => {
          if (ended) l();
          else ends.push(l);
        },
        close: end,
      };
      return ok(t);
    },

    async upload(id, path, bytes, u) {
      const bad = uploadProblem(path, bytes, u.sha256);
      if (bad) return err(bad);
      const e = await makeExec(id, putCommand(path, u.sha256, bytes.length, u.replace), false, {}, undefined, true);
      if (!e.ok) return e;
      let socket: Socket;
      try {
        socket = await startExec(e.value, false);
      } catch (er) {
        return err(failed('upload', er));
      }
      const errs: Buffer[] = [];
      const demux = new Demux((s, p) => {
        if (s === 2 && errs.length < 16) errs.push(Buffer.from(p.subarray(0, 1024)));
      });
      let ended = false;
      // what runs when the exec ends; a drain wait takes its own entry out once the drain came (review P19)
      const ends = new Set<() => void>();
      const end = (): void => {
        if (ended) return;
        ended = true;
        const all = [...ends];
        ends.clear();
        for (const l of all) l();
      };
      socket.on('data', (c: Buffer) => {
        demux.push(c);
      });
      socket.on('end', end);
      socket.on('close', end);
      socket.on('error', end);
      const finished = new Promise<void>(r => {
        if (ended) r();
        else ends.add(r);
      });
      const timeoutMs = u.timeoutMs ?? WORKSPACE_LIM.uploadMs;
      const timedOut = await new Promise<boolean>(resolve => {
        const timer = setTimeout(() => {
          socket.destroy();
          resolve(true);
        }, timeoutMs);
        void (async () => {
          const sent = await pump(
            bytes,
            b => (ended ? true : socket.write(b)),
            () =>
              new Promise<boolean>(r => {
                if (ended) {
                  r(false);
                  return;
                }
                const stop = (): void => {
                  socket.off('drain', go);
                  r(false);
                };
                const go = (): void => {
                  ends.delete(stop);
                  r(!ended);
                };
                socket.once('drain', go);
                ends.add(stop);
              }),
          );
          // the write side closed: the Engine closes noema-put's stdin (it reads exactly `bytes` anyway)
          if (sent && !ended) socket.end();
          await finished;
          clearTimeout(timer);
          resolve(false);
        })();
      });
      let exitCode: number | null = null;
      if (!timedOut)
        for (let i = 0; i < 40; i++) {
          const seen = await step('upload', 'GET', `/exec/${e.value}/json`, [200]);
          if (!seen.ok) return seen;
          const st = jsonOf<{ Running?: boolean; ExitCode?: number | null }>(seen.value);
          if (!st.Running) {
            exitCode = typeof st.ExitCode === 'number' ? st.ExitCode : null;
            break;
          }
          await new Promise(r => setTimeout(r, 50));
        }
      return putOutcome(exitCode, timedOut, path, Buffer.concat(errs).toString('utf8'));
    },

    async remove(id) {
      const r = await step('remove', 'DELETE', `/containers/${WS_NAME(id)}?force=1&v=1`, [204, 404]);
      return r.ok ? OK_VOID : r;
    },

    async list() {
      const filters = encodeURIComponent(
        JSON.stringify({ label: [`${SANDBOX_LABEL.partOf}=${SANDBOX_LABEL.partOfValue}`, `${WORKSPACE_KIND_LABEL}=${WORKSPACE_KIND}`] }),
      );
      const r = await step('list', 'GET', `/containers/json?all=1&filters=${filters}`, [200]);
      if (!r.ok) return r;
      const rows = jsonOf<{ Labels?: Record<string, string> }[]>(r.value);
      return ok(
        rows
          .filter(c => (c.Labels?.[WORKSPACE_RUNNER_LABEL] ?? instance) === instance)
          .map(c => ({ id: c.Labels?.[SANDBOX_LABEL.id] ?? '', deadlineAt: Number(c.Labels?.[SANDBOX_LABEL.deadline] ?? '0') }))
          .filter(s => WORKSPACE_ID_RE.test(s.id))
          .map(s => ({ id: s.id, deadlineAt: Number.isFinite(s.deadlineAt) ? s.deadlineAt : 0 })),
      );
    },
  };
}
