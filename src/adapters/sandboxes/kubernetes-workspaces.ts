/**
 * Workspaces on Kubernetes (docs/adr/072 "Phase 4b"): one Pod per workspace in the runner's own namespace, a terminal and
 * the probe through pods/exec over a WebSocket.
 *
 *   create  a ConfigMap noema-ws-<id> with the files (mounted read-only at /in), then the Pod: the sealing of a run's pod
 *           (runtimeClassName, no service account token, no service links, runAsNonRoot 65532 with fsGroup, seccomp
 *           RuntimeDefault, read-only root, no privilege escalation, capabilities dropped, requests = limits), the
 *           keep-alive command, emptyDirs /home/learner and /tmp with size limits, activeDeadlineSeconds = the 2 h cap,
 *           labels part-of=noema-runner (so the NetworkPolicy "runs" gives it no ingress and no egress), noema.run/id and
 *           noema.run/kind=workspace; the ConfigMap owned by the Pod; then the Pod polled until it runs and an exec that
 *           waits until the files are copied
 *   attach  GET …/exec?tty=true&stdin=true&stdout=true&command=… upgraded to a WebSocket with the sub-protocols
 *           v5.channel.k8s.io, then v4.channel.k8s.io (each binary message: one byte of channel — 0 stdin, 1 stdout,
 *           2 stderr, 3 the exec's status, 4 resize {"Width","Height"} — then the bytes; v5 adds 255: close a stream)
 *   exec    the same without a TTY: stdout and stderr cut at maxBytes, the exit code from the status on channel 3
 *           (Success = 0; NonZeroExitCode carries it in details.causes ExitCode)
 *   tunnel  an exec without a TTY of `socat STDIO TCP:127.0.0.1:<port>` with stdin (phase 4c, a desktop's streamers):
 *           what is written goes on channel 0, channel 1 comes back; no Service, no ingress to the pod
 *   upload  an exec without a TTY of `noema-put <path> <sha256> <bytes>` with stdin (phase 5): the file on channel 0 in chunks,
 *           with the WebSocket's flow control, then (v5) channel 255 closes stdin (v4 cannot: noema-put reads exactly
 *           `bytes`); noema-put's exit code from the status on channel 3
 *   remove  DELETE the Pod (grace 0) and the ConfigMap; list: the runner's label and the workspace kind
 * Flow control (attach, tunnel): write answers the WebSocket's socket's write, pause stops reading it, so the API server, the
 * kubelet and then the TTY or the streamer wait for a reader that falls behind. The channel byte goes into the frame with
 * the bytes (one copy).
 * A desktop with network "stream" is labelled noema.run/net=stream: the NetworkPolicy "noema-runner-desktop-stream"
 * (cloud/runner/k8s/components/turn) lets the TURN server reach its one UDP port; every other desktop is noema.run/net=none.
 */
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
  type WorkspaceInfo,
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
import { WsConn } from '../websocket/websocket.ts';
import type { KubeAnswer, KubeHttp, KubeUpgrade } from './kube-config.ts';
import { quotaBusy, quotaExceeded } from './kube-quota.ts';
import { pump, putOutcome, uploadProblem } from './upload.ts';

export interface KubeWorkspaceOptions {
  readonly http: KubeHttp;
  readonly upgrade: KubeUpgrade;
  readonly namespace: string;
  readonly runtimeClass?: string;
  readonly now: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly pollMs?: number;
  /** how long create waits for the pod to run (default 90 s: an image pulled ahead starts in seconds) */
  readonly readyMs?: number;
  readonly pullPolicy?: 'IfNotPresent' | 'Always' | 'Never';
  readonly pullSecret?: string;
  /** the runner's instance (WORKSPACE_RUNNER_LABEL; default RUNNER_INSTANCE): list() gives only its own and unlabelled ones */
  readonly instance?: string;
}

export const EXEC_PROTOCOLS = ['v5.channel.k8s.io', 'v4.channel.k8s.io'] as const;
/** create's worst case: the pod polled until it runs, then the exec that waits for its ready file (the API waits longer:
    OPEN_TIMEOUT_MS of src/adapters/runner-http/workspaces-http.ts, review R29) */
export const KUBE_POD_READY_MS = 90_000;
export const KUBE_READY_EXEC_MS = 30_000;
const NAME = (id: string): string => `noema-ws-${id}`;
const SELECTOR = encodeURIComponent(`${SANDBOX_LABEL.partOf}=${SANDBOX_LABEL.partOfValue},${WORKSPACE_KIND_LABEL}=${WORKSPACE_KIND}`);
const STUCK = new Set([
  'ErrImagePull',
  'ImagePullBackOff',
  'InvalidImageName',
  'CreateContainerConfigError',
  'CreateContainerError',
  'ErrImageNeverPull',
]);

export function workspacePodSpec(
  spec: WorkspaceSpec,
  o: {
    readonly namespace: string;
    readonly runtimeClass: string;
    readonly now: number;
    readonly pullPolicy: string;
    readonly pullSecret?: string;
    readonly instance?: string;
  },
): unknown {
  const name = NAME(spec.id);
  const paths = Object.keys(spec.files).sort();
  const cpu = `${String(Math.max(10, Math.round(spec.limits.cpus * 1000)))}m`;
  const memory = `${String(Math.round(spec.limits.memoryMb))}Mi`;
  const res = { cpu, memory, 'ephemeral-storage': `${String(Math.round(spec.limits.homeMb) * 2)}Mi` };
  const size = `${String(Math.round(spec.limits.homeMb))}Mi`;
  const shm = spec.shmMb ? `${String(Math.round(spec.shmMb))}Mi` : '';
  return {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      name,
      namespace: o.namespace,
      labels: {
        [SANDBOX_LABEL.partOf]: SANDBOX_LABEL.partOfValue,
        [SANDBOX_LABEL.id]: spec.id,
        [WORKSPACE_KIND_LABEL]: WORKSPACE_KIND,
        [WORKSPACE_NET_LABEL]: spec.network === 'stream' ? 'stream' : 'none',
        [WORKSPACE_RUNNER_LABEL]: o.instance ?? RUNNER_INSTANCE,
      },
      annotations: { [SANDBOX_LABEL.deadline]: String(spec.deadlineAt) },
    },
    spec: {
      ...(o.runtimeClass ? { runtimeClassName: o.runtimeClass } : {}),
      ...(o.pullSecret ? { imagePullSecrets: [{ name: o.pullSecret }] } : {}),
      restartPolicy: 'Never',
      automountServiceAccountToken: false,
      enableServiceLinks: false,
      terminationGracePeriodSeconds: 0,
      activeDeadlineSeconds: Math.max(1, Math.ceil((spec.deadlineAt - o.now) / 1000)),
      securityContext: {
        runAsNonRoot: true,
        runAsUser: 65532,
        runAsGroup: 65532,
        fsGroup: 65532,
        seccompProfile: { type: 'RuntimeDefault' },
      },
      containers: [
        {
          name: 'ws',
          image: spec.image,
          imagePullPolicy: o.pullPolicy,
          command: [...(spec.command ?? WORKSPACE_KEEPALIVE)],
          workingDir: WORKSPACE_HOME,
          env: Object.entries({ HOME: WORKSPACE_HOME, TERM: 'xterm-256color', LANG: 'C.UTF-8', ...(spec.env ?? {}) }).map(([k, v]) => ({
            name: k,
            value: v,
          })),
          resources: { requests: res, limits: res },
          securityContext: {
            allowPrivilegeEscalation: false,
            readOnlyRootFilesystem: true,
            runAsNonRoot: true,
            capabilities: { drop: ['ALL'] },
          },
          volumeMounts: [
            { name: 'in', mountPath: '/in', readOnly: true },
            { name: 'home', mountPath: WORKSPACE_HOME },
            { name: 'tmp', mountPath: '/tmp' },
            ...(shm ? [{ name: 'shm', mountPath: '/dev/shm' }] : []),
          ],
        },
      ],
      volumes: [
        { name: 'in', configMap: { name, defaultMode: 0o444, items: paths.map((p, i) => ({ key: `f${String(i)}`, path: p })) } },
        { name: 'home', emptyDir: { sizeLimit: size } },
        { name: 'tmp', emptyDir: { sizeLimit: size } },
        ...(shm ? [{ name: 'shm', emptyDir: { medium: 'Memory', sizeLimit: shm } }] : []),
      ],
    },
  };
}

/** the exit code of an exec from its status (channel 3): Success, or NonZeroExitCode with details.causes ExitCode */
export function exitOfStatus(text: string): number | null {
  try {
    const s = JSON.parse(text) as { status?: string; reason?: string; details?: { causes?: { reason?: string; message?: string }[] } };
    if (s.status === 'Success') return 0;
    const c = s.details?.causes?.find(x => x.reason === 'ExitCode');
    return c?.message && /^\d+$/.test(c.message) ? Number(c.message) : null;
  } catch {
    return null;
  }
}

export function kubernetesWorkspaces(o: KubeWorkspaceOptions): Workspaces {
  const ns = encodeURIComponent(o.namespace);
  const pods = `/api/v1/namespaces/${ns}/pods`;
  const cms = `/api/v1/namespaces/${ns}/configmaps`;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const pollMs = o.pollMs ?? 250;

  const apiError = (what: string, a: unknown): NoemaError => {
    if (a && typeof a === 'object' && 'status' in a && 'text' in a) {
      const ans = a as KubeAnswer;
      let message = ans.text.slice(0, 300).trim();
      try {
        const j = JSON.parse(ans.text) as { message?: unknown };
        if (typeof j.message === 'string') message = j.message;
      } catch {
        // not JSON: the API's text is kept as it came
        message = message.trim();
      }
      // the namespace's ResourceQuota is used up: busy, not broken (review R13)
      if (quotaExceeded(ans.status, message)) return quotaBusy(what);
      return new NoemaError('sandbox.failed', `kubernetes ${what}: ${message}`, {
        params: { step: what, status: ans.status },
        retryable: ans.status >= 500 || ans.status === 429,
      });
    }
    return new NoemaError('sandbox.failed', `kubernetes ${what}: the API does not answer (${a instanceof Error ? a.message : String(a)})`, {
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
  ): AsyncResult<KubeAnswer> {
    try {
      const a = await o.http(method, path, body, type);
      return good.includes(a.status) ? ok(a) : err(apiError(what, a));
    } catch (e) {
      return err(apiError(what, e));
    }
  }

  /** a WebSocket of pods/exec for this command */
  async function openExec(id: string, argv: readonly string[], tty: boolean, stdin = tty): AsyncResult<{ conn: WsConn; v5: boolean }> {
    const q = new URLSearchParams({ container: 'ws', stdin: String(stdin), stdout: 'true', stderr: String(!tty), tty: String(tty) });
    for (const a of argv) q.append('command', a);
    let r;
    try {
      r = await o.upgrade(`${pods}/${NAME(id)}/exec?${q.toString()}`, EXEC_PROTOCOLS);
    } catch (e) {
      return err(apiError('exec', e));
    }
    if (!r.ok)
      return r.status === 404
        ? err(
            new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
              params: { workspace: id, step: 'exec' },
              status: 410,
            }),
          )
        : err(apiError('exec', { status: r.status, text: r.text }));
    if (!r.protocol || !(EXEC_PROTOCOLS as readonly string[]).includes(r.protocol)) {
      r.socket.destroy();
      return err(new NoemaError('sandbox.failed', 'kubernetes exec: no channel protocol was agreed', { params: { step: 'exec' } }));
    }
    return ok({ conn: new WsConn(r.socket, { role: 'client', maxBytes: 1 << 20, head: r.head }), v5: r.protocol === EXEC_PROTOCOLS[0] });
  }

  async function exec(
    id: string,
    argv: readonly string[],
    x: { readonly timeoutMs: number; readonly maxBytes: number },
  ): AsyncResult<ExecResult> {
    const opened = await openExec(id, argv, false);
    if (!opened.ok) return opened;
    const { conn } = opened.value;
    const out: Buffer[] = [],
      errs: Buffer[] = [];
    let outLen = 0,
      errLen = 0,
      status = '';
    conn.onMessage(m => {
      if (m.kind !== 'binary' || !m.bytes.length) return;
      const ch = m.bytes[0];
      const b = m.bytes.subarray(1);
      if (ch === 1) {
        if (outLen < x.maxBytes) out.push(b.subarray(0, x.maxBytes - outLen));
        outLen += b.length;
      } else if (ch === 2) {
        if (errLen < x.maxBytes) errs.push(b.subarray(0, x.maxBytes - errLen));
        errLen += b.length;
      } else if (ch === 3) status += b.toString('utf8');
    });
    const timedOut = await new Promise<boolean>(resolve => {
      const timer = setTimeout(() => {
        conn.socket.destroy();
        resolve(true);
      }, x.timeoutMs);
      conn.onClose(() => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    return ok({
      exitCode: timedOut ? null : exitOfStatus(status),
      stdout: Buffer.concat(out).toString('utf8'),
      stderr: Buffer.concat(errs).toString('utf8'),
      truncated: outLen > x.maxBytes || errLen > x.maxBytes,
      timedOut,
    });
  }

  return {
    async create(spec) {
      if (!WORKSPACE_ID_RE.test(spec.id)) return err(new NoemaError('invariant.failed', `bad workspace id ${spec.id}`));
      const paths = Object.keys(spec.files).sort();
      const meta = {
        name: NAME(spec.id),
        namespace: o.namespace,
        labels: {
          [SANDBOX_LABEL.partOf]: SANDBOX_LABEL.partOfValue,
          [SANDBOX_LABEL.id]: spec.id,
          [WORKSPACE_KIND_LABEL]: WORKSPACE_KIND,
          [WORKSPACE_RUNNER_LABEL]: o.instance ?? RUNNER_INSTANCE,
        },
        annotations: { [SANDBOX_LABEL.deadline]: String(spec.deadlineAt) },
      };
      const cm = await step('configmap', 'POST', cms, [201], {
        apiVersion: 'v1',
        kind: 'ConfigMap',
        metadata: meta,
        immutable: true,
        data: Object.fromEntries(paths.map((p, i) => [`f${String(i)}`, spec.files[p] ?? ''])),
      });
      if (!cm.ok) return cm;
      const pod = await step(
        'pod',
        'POST',
        pods,
        [201],
        workspacePodSpec(spec, {
          namespace: o.namespace,
          runtimeClass: o.runtimeClass ?? 'gvisor',
          now: o.now(),
          pullPolicy: o.pullPolicy ?? 'IfNotPresent',
          ...(o.pullSecret ? { pullSecret: o.pullSecret } : {}),
          ...(o.instance ? { instance: o.instance } : {}),
        }),
      );
      if (!pod.ok) return pod;
      const uid = (JSON.parse(pod.value.text) as { metadata?: { uid?: string } }).metadata?.uid;
      if (uid)
        await step(
          'own',
          'PATCH',
          `${cms}/${NAME(spec.id)}`,
          [200],
          { metadata: { ownerReferences: [{ apiVersion: 'v1', kind: 'Pod', name: NAME(spec.id), uid }] } },
          'application/merge-patch+json',
        );
      const until = o.now() + (o.readyMs ?? KUBE_POD_READY_MS);
      for (;;) {
        const r = await step('wait', 'GET', `${pods}/${NAME(spec.id)}`, [200]);
        if (!r.ok) return r;
        const st =
          (
            JSON.parse(r.value.text) as {
              status?: {
                phase?: string;
                containerStatuses?: { state?: { running?: unknown; waiting?: { reason?: string; message?: string } } }[];
              };
            }
          ).status ?? {};
        const c = st.containerStatuses?.[0]?.state;
        if (st.phase === 'Running' && c?.running) break;
        if (st.phase === 'Failed' || st.phase === 'Succeeded')
          return err(
            new NoemaError('sandbox.failed', `kubernetes: the workspace ended at once (${st.phase})`, { params: { step: 'start' } }),
          );
        if (c?.waiting?.reason && STUCK.has(c.waiting.reason))
          return err(
            new NoemaError('sandbox.failed', `kubernetes: the workspace cannot start (${c.waiting.reason}: ${c.waiting.message ?? ''})`, {
              params: { step: 'start', reason: c.waiting.reason },
            }),
          );
        if (o.now() >= until)
          return err(
            new NoemaError('sandbox.failed', 'kubernetes: the workspace did not start in time', {
              params: { step: 'start' },
              retryable: true,
            }),
          );
        await sleep(pollMs);
      }
      const ready = await exec(spec.id, readyCommand(spec.readyPath ?? `${WORKSPACE_HOME}/.noema/history`), {
        timeoutMs: KUBE_READY_EXEC_MS,
        maxBytes: 4096,
      });
      if (!ready.ok) return ready;
      if (ready.value.exitCode !== 0)
        return err(
          new NoemaError('sandbox.failed', 'kubernetes: the workspace did not get ready', { params: { step: 'ready' }, retryable: true }),
        );
      return ok({ id: spec.id, startedAt: o.now() });
    },

    async attach(id, a) {
      const argv =
        a.env && Object.keys(a.env).length
          ? ['/usr/bin/env', ...Object.entries(a.env).map(([k, v]) => `${k}=${v}`), ...TERMINAL_COMMAND]
          : TERMINAL_COMMAND;
      const opened = await openExec(id, argv, true);
      if (!opened.ok) return opened;
      const { conn, v5 } = opened.value;
      const data: ((b: Uint8Array) => void)[] = [];
      const ends: (() => void)[] = [];
      let ended = false;
      conn.onMessage(m => {
        if (m.kind !== 'binary' || !m.bytes.length) return;
        const ch = m.bytes[0];
        if (ch === 1 || ch === 2) for (const l of data) l(m.bytes.subarray(1));
      });
      conn.onClose(() => {
        ended = true;
        for (const l of ends) l();
      });
      const send = (ch: number, b: Uint8Array): boolean => conn.sendBinary(b, ch);
      const resize = (cols: number, rows: number): void => {
        send(4, Buffer.from(JSON.stringify({ Width: cols, Height: rows })));
      };
      resize(a.cols, a.rows);
      const stream: TerminalStream = {
        write: b => (ended ? true : send(0, b)),
        onDrain: l => {
          conn.onDrain(l);
        },
        pause: () => {
          conn.pause();
        },
        resume: () => {
          conn.resume();
        },
        resize,
        onData: l => {
          data.push(l);
        },
        onEnd: l => {
          if (ended) l();
          else ends.push(l);
        },
        close: () => {
          // v5: close stdin first, so the shell sees its end; then the WebSocket
          if (v5 && !ended) conn.sendBinary(Buffer.from([255, 0]));
          conn.close(1000);
        },
      };
      return ok(stream);
    },

    exec,

    async tunnel(id, port) {
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        return err(new NoemaError('invariant.failed', `bad tunnel port ${String(port)}`));
      const opened = await openExec(id, tunnelCommand(port), false, true);
      if (!opened.ok) return opened;
      const { conn, v5 } = opened.value;
      const data: ((b: Uint8Array) => void)[] = [];
      const ends: (() => void)[] = [];
      let ended = false;
      conn.onMessage(m => {
        if (m.kind !== 'binary' || !m.bytes.length) return;
        if (m.bytes[0] === 1) for (const l of data) l(m.bytes.subarray(1));
      });
      conn.onClose(() => {
        ended = true;
        for (const l of ends) l();
      });
      const t: ByteStream = {
        // channel 0 (stdin) in the frame's first byte, without a copy of the bytes first
        write: b => (ended ? true : conn.sendBinary(b, 0)),
        onDrain: l => {
          conn.onDrain(l);
        },
        pause: () => {
          conn.pause();
        },
        resume: () => {
          conn.resume();
        },
        onData: l => {
          data.push(l);
        },
        onEnd: l => {
          if (ended) l();
          else ends.push(l);
        },
        close: () => {
          if (v5 && !ended) conn.sendBinary(Buffer.from([255, 0]));
          conn.close(1000);
        },
      };
      return ok(t);
    },

    async upload(id, path, bytes, u) {
      const bad = uploadProblem(path, bytes, u.sha256);
      if (bad) return err(bad);
      const opened = await openExec(id, putCommand(path, u.sha256, bytes.length, u.replace), false, true);
      if (!opened.ok) return opened;
      const { conn, v5 } = opened.value;
      let status = '';
      let stderr = '';
      let ended = false;
      let waiting: ((go: boolean) => void) | null = null;
      conn.onMessage(m => {
        if (m.kind !== 'binary' || !m.bytes.length) return;
        if (m.bytes[0] === 3) status += m.bytes.subarray(1).toString('utf8');
        else if (m.bytes[0] === 2 && stderr.length < 4096) stderr += m.bytes.subarray(1).toString('utf8');
      });
      conn.onDrain(() => {
        const w = waiting;
        waiting = null;
        w?.(true);
      });
      const closed = new Promise<void>(r => {
        conn.onClose(() => {
          ended = true;
          const w = waiting;
          waiting = null;
          w?.(false);
          r();
        });
      });
      const timeoutMs = u.timeoutMs ?? WORKSPACE_LIM.uploadMs;
      const timedOut = await new Promise<boolean>(resolve => {
        const timer = setTimeout(() => {
          conn.socket.destroy();
          resolve(true);
        }, timeoutMs);
        void (async () => {
          const sent = await pump(
            bytes,
            b => (ended ? true : conn.sendBinary(b, 0)),
            () =>
              ended
                ? Promise.resolve(false)
                : new Promise<boolean>(r => {
                    waiting = r;
                  }),
          );
          // v5: stdin closed on channel 255 (noema-put reads exactly `bytes` anyway, so v4 needs no close)
          if (sent && v5 && !ended) conn.sendBinary(Buffer.from([255, 0]));
          await closed;
          clearTimeout(timer);
          resolve(false);
        })();
      });
      return putOutcome(timedOut ? null : exitOfStatus(status), timedOut, path, stderr);
    },

    async remove(id) {
      const body = { kind: 'DeleteOptions', apiVersion: 'v1', gracePeriodSeconds: 0, propagationPolicy: 'Background' };
      const p = await step('remove', 'DELETE', `${pods}/${NAME(id)}`, [200, 202, 404], body);
      const c = await step('remove', 'DELETE', `${cms}/${NAME(id)}`, [200, 202, 404], body);
      if (!p.ok) return p;
      return c.ok ? OK_VOID : c;
    },

    async list() {
      const out = new Map<string, WorkspaceInfo>();
      for (const path of [pods, cms]) {
        const r = await step('list', 'GET', `${path}?labelSelector=${SELECTOR}`, [200]);
        if (!r.ok) return r;
        for (const item of (
          JSON.parse(r.value.text) as { items?: { metadata?: { labels?: Record<string, string>; annotations?: Record<string, string> } }[] }
        ).items ?? []) {
          const id = item.metadata?.labels?.[SANDBOX_LABEL.id] ?? '';
          if (item.metadata?.labels?.[WORKSPACE_KIND_LABEL] !== WORKSPACE_KIND) continue;
          if ((item.metadata.labels[WORKSPACE_RUNNER_LABEL] ?? o.instance ?? RUNNER_INSTANCE) !== (o.instance ?? RUNNER_INSTANCE)) continue;
          const deadline = Number(item.metadata.annotations?.[SANDBOX_LABEL.deadline] ?? '0');
          if (WORKSPACE_ID_RE.test(id) && !out.has(id)) out.set(id, { id, deadlineAt: Number.isFinite(deadline) ? deadline : 0 });
        }
      }
      return ok([...out.values()]);
    },
  };
}
