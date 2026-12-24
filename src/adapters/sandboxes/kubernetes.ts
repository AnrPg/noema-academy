/**
 * Sandboxes on Kubernetes (docs/adr/072): one Pod per run in the runner's own namespace, through the API (KubeHttp: the
 * in-cluster ServiceAccount, or a kubeconfig for k3d). Only the runner's ServiceAccount may create and delete pods and
 * configmaps there; the API never reaches Kubernetes.
 *
 *   start   a ConfigMap noema-run-<id> with the job's files (keys f0, f1 …, mapped to their paths; at most 900 KB, as the
 *           runner checks; ConfigMaps hold 1 MiB), then the Pod: runtimeClassName (gvisor by default; none for k3d),
 *           restartPolicy Never, automountServiceAccountToken false, enableServiceLinks false, runAsNonRoot 65532,
 *           seccomp RuntimeDefault, readOnlyRootFilesystem, allowPrivilegeEscalation false, capabilities drop ALL,
 *           requests = limits (cpu, memory, ephemeral storage), activeDeadlineSeconds, the ConfigMap read-only at /in,
 *           emptyDirs /work (sizeLimit) and /tmp; labels app.kubernetes.io/part-of=noema-runner and noema.run/id;
 *           then the ConfigMap is owned by the Pod (ownerReferences), so the garbage collector takes it with the Pod
 *   wait    the Pod polled until its container terminated (exit code, reason OOMKilled), the pod failed with
 *           DeadlineExceeded (timedOut), `until` passed (timedOut: remove kills it), or it cannot start (an image that cannot
 *           be pulled: sandbox.failed)
 *   logs    GET …/log with limitBytes (the head) and tailLines (the result line); stdout and stderr come as one stream
 *           (merged) unless the cluster splits them (`splitStreams`: the stream=Stdout|Stderr parameter, Kubernetes ≥ 1.32
 *           with PodLogsQuerySplitStreams)
 *   remove  DELETE the Pod (grace 0) and the ConfigMap; one that is gone is fine
 *   list    the Pods and ConfigMaps with the runner's label (a ConfigMap whose Pod was never made is found too)
 * Kubernetes has no per-pod process limit in the pod spec: the node's podPidsLimit (kubelet) bounds it.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, OK_VOID, type AsyncResult } from '../../kernel/result.ts';
import {
  SANDBOX_ID_RE,
  SANDBOX_LABEL,
  STDERR_TAIL_BYTES,
  type SandboxExit,
  type SandboxInfo,
  type SandboxSpec,
  type Sandboxes,
} from '../../ports/sandboxes.ts';
import type { KubeAnswer, KubeHttp } from './kube-config.ts';
import { WORKSPACE_KIND, WORKSPACE_KIND_LABEL } from '../../ports/workspaces.ts';
import { quotaBusy, quotaExceeded } from './kube-quota.ts';

export interface KubeSandboxOptions {
  readonly http: KubeHttp;
  readonly namespace: string;
  /** the RuntimeClass (default gvisor); '' for none (k3d without gVisor) */
  readonly runtimeClass?: string;
  readonly now: () => number;
  /** waits between polls (default: setTimeout); tests pass their own */
  readonly sleep?: (ms: number) => Promise<void>;
  /** ms between polls of a running pod (default 250) */
  readonly pollMs?: number;
  /** the cluster splits a pod's log into stdout and stderr (stream=…) */
  readonly splitStreams?: boolean;
  /** the image pull policy (default IfNotPresent: the images are pulled ahead onto the nodes) */
  readonly pullPolicy?: 'IfNotPresent' | 'Always' | 'Never';
  /** the Secret the run pods pull their image with (NOEMA_RUNNER_IMAGE_PULL_SECRET) */
  readonly pullSecret?: string;
}

const NAME = (id: string): string => `noema-run-${id}`;
const SELECTOR = encodeURIComponent(`${SANDBOX_LABEL.partOf}=${SANDBOX_LABEL.partOfValue}`);

interface PodStatus {
  readonly phase?: string;
  readonly reason?: string;
  readonly containerStatuses?: readonly {
    readonly state?: {
      readonly terminated?: { readonly exitCode?: number; readonly reason?: string; readonly signal?: number };
      readonly waiting?: { readonly reason?: string; readonly message?: string };
    };
  }[];
}
interface Meta {
  readonly metadata?: { readonly labels?: Record<string, string>; readonly annotations?: Record<string, string>; readonly uid?: string };
}

/** the container's end as the pod reports it, or null while it runs */
export function exitOf(status: PodStatus, now: number): SandboxExit | null {
  const t = status.containerStatuses?.[0]?.state?.terminated;
  if (status.phase === 'Failed' && status.reason === 'DeadlineExceeded')
    return { exitCode: t?.exitCode ?? null, timedOut: true, oom: false, signal: 'SIGKILL', endedAt: now };
  if (t) {
    const oom = t.reason === 'OOMKilled';
    const code = typeof t.exitCode === 'number' ? t.exitCode : null;
    return { exitCode: code, timedOut: false, oom, ...(oom || code === 137 || t.signal === 9 ? { signal: 'SIGKILL' } : {}), endedAt: now };
  }
  if (status.phase === 'Succeeded' || status.phase === 'Failed')
    return { exitCode: status.phase === 'Succeeded' ? 0 : null, timedOut: false, oom: false, endedAt: now };
  return null;
}

/** a reason the pod will never start (the image cannot be pulled, its spec is wrong) */
const STUCK = new Set([
  'ErrImagePull',
  'ImagePullBackOff',
  'InvalidImageName',
  'CreateContainerConfigError',
  'CreateContainerError',
  'ErrImageNeverPull',
]);

export function podSpec(
  spec: SandboxSpec,
  o: {
    readonly namespace: string;
    readonly runtimeClass: string;
    readonly now: number;
    readonly pullPolicy: string;
    readonly pullSecret?: string;
  },
): unknown {
  const name = NAME(spec.id);
  const paths = Object.keys(spec.files).sort();
  const cpu = `${String(Math.max(10, Math.round(spec.limits.cpus * 1000)))}m`;
  const memory = `${String(Math.round(spec.limits.memoryMb))}Mi`;
  const storage = `${String(Math.round(spec.limits.workMb) * 2)}Mi`;
  const res = { cpu, memory, 'ephemeral-storage': storage };
  return {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      name,
      namespace: o.namespace,
      labels: { [SANDBOX_LABEL.partOf]: SANDBOX_LABEL.partOfValue, [SANDBOX_LABEL.id]: spec.id },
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
      securityContext: { runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532, seccompProfile: { type: 'RuntimeDefault' } },
      containers: [
        {
          name: 'run',
          image: spec.image,
          imagePullPolicy: o.pullPolicy,
          workingDir: '/work',
          env: Object.entries(spec.env ?? {}).map(([k, v]) => ({ name: k, value: v })),
          resources: { requests: res, limits: res },
          securityContext: {
            allowPrivilegeEscalation: false,
            readOnlyRootFilesystem: true,
            runAsNonRoot: true,
            capabilities: { drop: ['ALL'] },
          },
          volumeMounts: [
            { name: 'in', mountPath: '/in', readOnly: true },
            { name: 'work', mountPath: '/work' },
            { name: 'tmp', mountPath: '/tmp' },
          ],
        },
      ],
      volumes: [
        { name: 'in', configMap: { name, defaultMode: 0o444, items: paths.map((p, i) => ({ key: `f${String(i)}`, path: p })) } },
        { name: 'work', emptyDir: { sizeLimit: `${String(Math.round(spec.limits.workMb))}Mi` } },
        // the entry compiles into /tmp (noema-build) and runs the binary from there
        { name: 'tmp', emptyDir: { sizeLimit: `${String(Math.round(spec.limits.workMb))}Mi` } },
      ],
    },
  };
}

export function configMapOf(spec: SandboxSpec, namespace: string): unknown {
  const paths = Object.keys(spec.files).sort();
  return {
    apiVersion: 'v1',
    kind: 'ConfigMap',
    metadata: {
      name: NAME(spec.id),
      namespace,
      labels: { [SANDBOX_LABEL.partOf]: SANDBOX_LABEL.partOfValue, [SANDBOX_LABEL.id]: spec.id },
      annotations: { [SANDBOX_LABEL.deadline]: String(spec.deadlineAt) },
    },
    immutable: true,
    data: Object.fromEntries(paths.map((p, i) => [`f${String(i)}`, spec.files[p] ?? ''])),
  };
}

const enc = new TextEncoder();
const tail = (t: string, n: number): string => {
  const b = enc.encode(t);
  return b.length <= n ? t : new TextDecoder().decode(b.slice(b.length - n)).replace(/^\uFFFD/, '');
};
const head = (t: string, n: number): string => {
  const b = enc.encode(t);
  return b.length <= n ? t : new TextDecoder().decode(b.slice(0, n)).replace(/\uFFFD$/, '');
};

export function kubernetesSandboxes(o: KubeSandboxOptions): Sandboxes {
  const ns = encodeURIComponent(o.namespace);
  const runtimeClass = o.runtimeClass ?? 'gvisor';
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const pollMs = o.pollMs ?? 250;
  const pods = `/api/v1/namespaces/${ns}/pods`;
  const cms = `/api/v1/namespaces/${ns}/configmaps`;

  const apiError = (what: string, a: unknown): NoemaError => {
    if (a && typeof a === 'object' && 'status' in a && 'text' in a) {
      const ans = a as KubeAnswer;
      let message = ans.text.slice(0, 300);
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

  const readLog = async (name: string, query: string): AsyncResult<string> => {
    const r = await step('logs', 'GET', `${pods}/${name}/log?container=run&${query}`, [200]);
    return r.ok ? ok(r.value.text) : r;
  };

  return {
    async start(spec) {
      if (!SANDBOX_ID_RE.test(spec.id)) return err(new NoemaError('invariant.failed', `bad sandbox id ${spec.id}`));
      const cm = await step('configmap', 'POST', cms, [201], configMapOf(spec, o.namespace));
      if (!cm.ok) return cm;
      const pod = await step(
        'pod',
        'POST',
        pods,
        [201],
        podSpec(spec, {
          namespace: o.namespace,
          runtimeClass,
          now: o.now(),
          pullPolicy: o.pullPolicy ?? 'IfNotPresent',
          ...(o.pullSecret ? { pullSecret: o.pullSecret } : {}),
        }),
      );
      if (!pod.ok) return pod;
      const startedAt = o.now();
      // the ConfigMap goes with its Pod (the garbage collector), should the runner die before it removes both
      const uid = (JSON.parse(pod.value.text) as Meta).metadata?.uid;
      if (uid)
        await step(
          'own',
          'PATCH',
          `${cms}/${NAME(spec.id)}`,
          [200],
          { metadata: { ownerReferences: [{ apiVersion: 'v1', kind: 'Pod', name: NAME(spec.id), uid }] } },
          'application/merge-patch+json',
        );
      return ok({ id: spec.id, startedAt });
    },

    async wait(id, until) {
      const name = NAME(id);
      for (;;) {
        const r = await step('wait', 'GET', `${pods}/${name}`, [200]);
        if (!r.ok) return r;
        const status = (JSON.parse(r.value.text) as { status?: PodStatus }).status ?? {};
        const now = o.now();
        const exit = exitOf(status, now);
        if (exit) return ok(exit);
        const waiting = status.containerStatuses?.[0]?.state?.waiting;
        if (waiting?.reason && STUCK.has(waiting.reason))
          return err(
            new NoemaError('sandbox.failed', `kubernetes: the run cannot start (${waiting.reason}: ${waiting.message ?? ''})`, {
              params: { step: 'start', reason: waiting.reason },
            }),
          );
        // past its time: the pod is still there, so its output can be read; remove kills it
        if (now >= until) return ok({ exitCode: null, timedOut: true, oom: false, signal: 'SIGKILL', endedAt: now });
        await sleep(Math.min(pollMs, Math.max(1, until - now)));
      }
    },

    async logs(id, { maxBytes }) {
      const name = NAME(id);
      if (o.splitStreams) {
        const out = await readLog(name, `stream=Stdout&limitBytes=${String(maxBytes + 1)}`);
        if (!out.ok) return out;
        const errs = await readLog(name, `stream=Stderr&limitBytes=${String(maxBytes + 1)}`);
        if (!errs.ok) return errs;
        const tailed = await readLog(name, `stream=Stderr&tailLines=5`);
        if (!tailed.ok) return tailed;
        return ok({
          stdout: head(out.value, maxBytes),
          stderr: head(errs.value, maxBytes),
          stderrTail: tail(tailed.value, STDERR_TAIL_BYTES),
          truncated: enc.encode(out.value).length > maxBytes || enc.encode(errs.value).length > maxBytes,
        });
      }
      const all = await readLog(name, `limitBytes=${String(maxBytes + 1)}`);
      if (!all.ok) return all;
      const tailed = await readLog(name, 'tailLines=5');
      if (!tailed.ok) return tailed;
      return ok({
        stdout: head(all.value, maxBytes),
        stderr: '',
        stderrTail: tail(tailed.value, STDERR_TAIL_BYTES),
        truncated: enc.encode(all.value).length > maxBytes,
        merged: true,
      });
    },

    async remove(id) {
      const name = NAME(id);
      const body = { kind: 'DeleteOptions', apiVersion: 'v1', gracePeriodSeconds: 0, propagationPolicy: 'Background' };
      const p = await step('remove', 'DELETE', `${pods}/${name}`, [200, 202, 404], body);
      const c = await step('remove', 'DELETE', `${cms}/${name}`, [200, 202, 404], body);
      if (!p.ok) return p;
      return c.ok ? OK_VOID : c;
    },

    async list() {
      const out = new Map<string, SandboxInfo>();
      for (const path of [pods, cms]) {
        const r = await step('list', 'GET', `${path}?labelSelector=${SELECTOR}`, [200]);
        if (!r.ok) return r;
        for (const item of (JSON.parse(r.value.text) as { items?: Meta[] }).items ?? []) {
          // a terminal workspace (phase 4b) carries the runner's label too: its own port lists and removes it
          if (item.metadata?.labels?.[WORKSPACE_KIND_LABEL] === WORKSPACE_KIND) continue;
          const id = item.metadata?.labels?.[SANDBOX_LABEL.id] ?? '';
          const deadline = Number(item.metadata?.annotations?.[SANDBOX_LABEL.deadline] ?? '0');
          if (SANDBOX_ID_RE.test(id) && !out.has(id)) out.set(id, { id, deadlineAt: Number.isFinite(deadline) ? deadline : 0 });
        }
      }
      return ok([...out.values()]);
    },
  };
}
