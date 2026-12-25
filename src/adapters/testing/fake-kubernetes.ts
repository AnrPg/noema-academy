/**
 * A fake of the Kubernetes API for the Kubernetes Sandboxes adapter (docs/adr/072): pods and configmaps of one namespace,
 * label selectors, merge patches, a pod's log (limitBytes, tailLines, stream), deletion. Nothing runs: `script(pod, files)`
 * says what the pod's container does (its exit, its output, whether it runs for ever, runs out of memory or cannot pull its
 * image). A pod is Pending on its first read, Running on the next, then ends as scripted. It checks what the adapter must
 * send: a mounted ConfigMap that exists, the security settings of the runner's pods.
 */
import { createHash } from 'node:crypto';
import { duplexPair } from 'node:stream';
import type { KubeAnswer, KubeHttp, KubeUpgrade } from '../sandboxes/kube-config.ts';
import { WsConn } from '../websocket/websocket.ts';

export interface FakePodRun {
  readonly exitCode?: number;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly hang?: boolean;
  readonly oom?: boolean;
  /** the image cannot be pulled */
  readonly pullError?: boolean;
}

type J = Record<string, unknown>;
interface Pod {
  readonly body: J;
  readonly uid: string;
  readonly run: FakePodRun;
  reads: number;
}

/** what a command run through pods/exec without a TTY does (the probe, the workspace's readiness check) */
export interface FakeExecRun {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
}

export interface FakeKubernetes {
  readonly http: KubeHttp;
  /** pods/exec over a WebSocket (docs/adr/072 phase 4b): a TTY echoes what it gets; without one, `exec` answers */
  readonly upgrade: KubeUpgrade;
  /** every exec's command and the sub-protocol agreed */
  readonly execs: { readonly pod: string; readonly command: readonly string[]; readonly tty: boolean; readonly protocol: string }[];
  /** the resize messages a TTY got ({Width, Height}) */
  readonly resizes: { readonly Width: number; readonly Height: number }[];
  readonly pods: () => readonly J[];
  readonly configMaps: () => readonly J[];
  /** every call, as "METHOD path" */
  readonly calls: string[];
  /** the files noema-put wrote (phase 5: Workspaces.upload), by pod and path */
  readonly uploads: Map<string, Buffer>;
}

const json = (status: number, body: unknown): KubeAnswer => ({ status, text: JSON.stringify(body) });
const notFound = (what: string): KubeAnswer => json(404, { kind: 'Status', message: `${what} not found`, code: 404 });
const meta = (o: J): J => (o['metadata'] as J | undefined) ?? {};
const labels = (o: J): Record<string, string> => (meta(o)['labels'] as Record<string, string> | undefined) ?? {};

export function fakeKubernetes(o: {
  readonly namespace: string;
  readonly script: (pod: J, files: Readonly<Record<string, string>>) => FakePodRun;
  /** images the cluster can pull (default: any) */
  readonly images?: readonly string[];
  /** a command without a TTY (default: exit 0, no output) */
  readonly exec?: (pod: J, command: readonly string[]) => FakeExecRun;
  /** the exec sub-protocols this cluster speaks (default v5 and v4: an older API server speaks only v4) */
  readonly protocols?: readonly string[];
}): FakeKubernetes {
  const execs: { pod: string; command: readonly string[]; tty: boolean; protocol: string }[] = [];
  const resizes: { Width: number; Height: number }[] = [];
  const pods = new Map<string, Pod>();
  const cms = new Map<string, J>();
  const calls: string[] = [];
  const uploads = new Map<string, Buffer>();
  let uid = 0;
  const base = `/api/v1/namespaces/${o.namespace}`;

  const select = (items: J[], query: URLSearchParams): J[] => {
    const sel = query.get('labelSelector');
    if (!sel) return items;
    const reqs = sel.split(',').map(r => {
      const i = r.indexOf('=');
      return [r.slice(0, i), r.slice(i + 1)] as const;
    });
    return items.filter(i => reqs.every(([k, v]) => labels(i)[k] === v));
  };

  const status = (p: Pod): J => {
    p.reads++;
    if (p.run.pullError)
      return { phase: 'Pending', containerStatuses: [{ state: { waiting: { reason: 'ErrImagePull', message: 'not found' } } }] };
    if (p.reads === 1) return { phase: 'Pending' };
    if (p.run.hang || p.reads === 2) return { phase: 'Running', containerStatuses: [{ state: { running: {} } }] };
    const exitCode = p.run.oom ? 137 : (p.run.exitCode ?? 0);
    return {
      phase: exitCode === 0 ? 'Succeeded' : 'Failed',
      containerStatuses: [
        { state: { terminated: { exitCode, reason: p.run.oom ? 'OOMKilled' : exitCode === 0 ? 'Completed' : 'Error' } } },
      ],
    };
  };

  const filesOf = (pod: J): Record<string, string> | null => {
    const spec = pod['spec'] as J;
    const vol = ((spec['volumes'] as J[] | undefined) ?? []).find(v => v['name'] === 'in');
    const ref = vol?.['configMap'] as { name?: string; items?: { key: string; path: string }[] } | undefined;
    const cm = ref?.name ? cms.get(ref.name) : undefined;
    if (!cm || !ref) return null;
    const data = (cm['data'] as Record<string, string> | undefined) ?? {};
    return Object.fromEntries((ref.items ?? []).map(i => [i.path, data[i.key] ?? '']));
  };

  /** the rules every pod of the runner keeps (docs/adr/072) */
  const podProblem = (pod: J): string | null => {
    const spec = pod['spec'] as J;
    const c = ((spec['containers'] as J[] | undefined) ?? [])[0] ?? {};
    const sc = (c['securityContext'] as J | undefined) ?? {};
    const res = (c['resources'] as { requests?: J; limits?: J } | undefined) ?? {};
    if (spec['automountServiceAccountToken'] !== false) return 'automountServiceAccountToken must be false';
    if (spec['enableServiceLinks'] !== false) return 'enableServiceLinks must be false';
    if (spec['restartPolicy'] !== 'Never') return 'restartPolicy must be Never';
    if (typeof spec['activeDeadlineSeconds'] !== 'number') return 'activeDeadlineSeconds';
    if (sc['readOnlyRootFilesystem'] !== true || sc['allowPrivilegeEscalation'] !== false) return 'container securityContext';
    if (JSON.stringify(res.requests) !== JSON.stringify(res.limits)) return 'requests must equal limits';
    return null;
  };

  const http: KubeHttp = (method, path, body) => {
    calls.push(`${method} ${path}`);
    const url = new URL(path, 'https://kube');
    const p = url.pathname;
    const b = (body ?? {}) as J;
    if (!p.startsWith(base + '/')) return Promise.resolve(json(403, { message: 'other namespace' }));
    const rest = p.slice(base.length + 1).split('/');
    const [kind, name, sub] = rest;
    if (kind === 'configmaps') {
      if (method === 'POST') {
        const n = String(meta(b)['name']);
        if (cms.has(n)) return Promise.resolve(json(409, { message: 'exists' }));
        const size = JSON.stringify(b['data'] ?? {}).length;
        if (size > 1024 * 1024) return Promise.resolve(json(422, { message: 'ConfigMap too large' }));
        cms.set(n, { ...b, metadata: { ...meta(b), uid: `cm-${String(++uid)}` } });
        return Promise.resolve(json(201, cms.get(n)));
      }
      if (method === 'GET' && !name) return Promise.resolve(json(200, { items: select([...cms.values()], url.searchParams) }));
      if (!name || !cms.has(name)) return Promise.resolve(notFound(`configmaps ${name ?? ''}`));
      if (method === 'PATCH') {
        const cur = cms.get(name) ?? {};
        cms.set(name, { ...cur, metadata: { ...meta(cur), ...meta(b) } });
        return Promise.resolve(json(200, cms.get(name)));
      }
      if (method === 'DELETE') {
        cms.delete(name);
        return Promise.resolve(json(200, { kind: 'Status', status: 'Success' }));
      }
    }
    if (kind === 'pods') {
      if (method === 'POST') {
        const n = String(meta(b)['name']);
        if (pods.has(n)) return Promise.resolve(json(409, { message: 'exists' }));
        const why = podProblem(b);
        if (why) return Promise.resolve(json(422, { message: why }));
        const files = filesOf(b);
        if (!files) return Promise.resolve(json(422, { message: 'the pod mounts a ConfigMap that does not exist' }));
        const image = String((((b['spec'] as J)['containers'] as J[])[0] ?? {})['image']);
        const run = o.images && !o.images.includes(image) ? { pullError: true } : o.script(b, files);
        const pod: Pod = {
          body: { ...b, metadata: { ...meta(b), uid: `pod-${String(++uid)}` } },
          uid: `pod-${String(uid)}`,
          run,
          reads: 0,
        };
        pods.set(n, pod);
        return Promise.resolve(json(201, pod.body));
      }
      if (method === 'GET' && !name)
        return Promise.resolve(
          json(200, {
            items: select(
              [...pods.values()].map(x => x.body),
              url.searchParams,
            ),
          }),
        );
      const pod = name ? pods.get(name) : undefined;
      if (!name || !pod) return Promise.resolve(notFound(`pods ${name ?? ''}`));
      if (method === 'DELETE') {
        pods.delete(name);
        // the garbage collector: a ConfigMap owned by this pod goes with it
        for (const [k, cm] of cms)
          if (((meta(cm)['ownerReferences'] as { uid?: string }[] | undefined) ?? []).some(r => r.uid === pod.uid)) cms.delete(k);
        return Promise.resolve(json(200, { kind: 'Status', status: 'Success' }));
      }
      if (method === 'GET' && sub === 'log') {
        const stream = url.searchParams.get('stream');
        const out = pod.run.stdout ?? '';
        const err = pod.run.stderr ?? '';
        let text = stream === 'Stdout' ? out : stream === 'Stderr' ? err : out + err;
        const tailLines = url.searchParams.get('tailLines');
        if (tailLines)
          text = text
            .split(/(?<=\n)/)
            .slice(-Number(tailLines))
            .join('');
        const limit = url.searchParams.get('limitBytes');
        if (limit) text = Buffer.from(text).subarray(0, Number(limit)).toString('utf8');
        return Promise.resolve({ status: 200, text });
      }
      if (method === 'GET') return Promise.resolve(json(200, { ...pod.body, status: status(pod) }));
    }
    return Promise.resolve(json(405, { message: `${method} ${p}` }));
  };
  const upgrade: KubeUpgrade = (path, protocols) => {
    calls.push(`UPGRADE ${path}`);
    const url = new URL(path, 'https://kube');
    const m = new RegExp(`^${base}/pods/([^/]+)/exec$`).exec(url.pathname);
    const pod = m?.[1] ? pods.get(m[1]) : undefined;
    if (!m || !pod) return Promise.resolve({ ok: false as const, status: 404, text: JSON.stringify({ message: 'pod not found' }) });
    const speaks = o.protocols ?? ['v5.channel.k8s.io', 'v4.channel.k8s.io'];
    const protocol = protocols.find(p => speaks.includes(p)) ?? null;
    if (!protocol) return Promise.resolve({ ok: false as const, status: 400, text: JSON.stringify({ message: 'no sub-protocol' }) });
    const command = url.searchParams.getAll('command');
    const tty = url.searchParams.get('tty') === 'true';
    execs.push({ pod: m[1] ?? '', command, tty, protocol });
    const [client, server] = duplexPair();
    const conn = new WsConn(server, { role: 'server', maxBytes: 1 << 20 });
    const out = (ch: number, text: string): void => {
      conn.sendBinary(Buffer.concat([Buffer.from([ch]), Buffer.from(text, 'utf8')]));
    };
    if (tty) {
      // a terminal that echoes: every byte back, and a prompt after Enter
      setImmediate(() => {
        out(1, '$ ');
      });
      conn.onMessage(msg => {
        if (msg.kind !== 'binary' || !msg.bytes.length) return;
        const ch = msg.bytes[0];
        const b = msg.bytes.subarray(1).toString('utf8');
        if (ch === 4) resizes.push(JSON.parse(b) as { Width: number; Height: number });
        else if (ch === 0) {
          if (b === 'exit\r') {
            conn.close(1000);
            return;
          }
          out(1, b.replace(/\r/g, '\r\n$ '));
        } else if (ch === 255) conn.close(1000);
      });
    } else if (url.searchParams.get('stdin') === 'true' && command[0] === '/usr/local/bin/noema-put') {
      // noema-put (phase 5): exactly <bytes> from channel 0 (or fewer, then channel 255), checked, then kept
      const args = command.slice(1);
      const replace = args[0] === '--replace';
      const [path = '', sha = '', size = '0'] = replace ? args.slice(1) : args;
      const want = Number(size);
      const got: Buffer[] = [];
      let n = 0;
      let done = false;
      const finish = (code: number, why = ''): void => {
        if (done) return;
        done = true;
        if (why) out(2, why);
        out(
          3,
          JSON.stringify(
            code === 0
              ? { status: 'Success' }
              : { status: 'Failure', reason: 'NonZeroExitCode', details: { causes: [{ reason: 'ExitCode', message: String(code) }] } },
          ),
        );
        conn.close(1000);
      };
      const key = `${m[1] ?? ''}/${path}`;
      const exists = uploads.has(key) && !replace;
      const check = (): void => {
        if (exists) {
          finish(3, 'exists');
          return;
        }
        const all = Buffer.concat(got);
        if (all.length !== want) {
          finish(4, 'size');
          return;
        }
        if (createHash('sha256').update(all).digest('hex') !== sha) {
          finish(5, 'sha256');
          return;
        }
        uploads.set(key, all);
        finish(0);
      };
      conn.onMessage(msg => {
        if (done || msg.kind !== 'binary' || !msg.bytes.length) return;
        if (msg.bytes[0] === 0) {
          got.push(Buffer.from(msg.bytes.subarray(1)));
          n += msg.bytes.length - 1;
          if (n >= want) check();
        } else if (msg.bytes[0] === 255) check();
      });
      if (want === 0) setImmediate(check);
    } else if (url.searchParams.get('stdin') === 'true') {
      // a tunnel (phase 4c: socat to a port of the pod's loopback): what comes on channel 0 goes back on channel 1
      conn.onMessage(msg => {
        if (msg.kind !== 'binary' || !msg.bytes.length) return;
        if (msg.bytes[0] === 0) conn.sendBinary(Buffer.concat([Buffer.from([1]), msg.bytes.subarray(1)]));
        else if (msg.bytes[0] === 255) conn.close(1000);
      });
    } else {
      const r = o.exec?.(pod.body, command) ?? {};
      setImmediate(() => {
        if (r.stdout) out(1, r.stdout);
        if (r.stderr) out(2, r.stderr);
        const code = r.exitCode ?? 0;
        out(
          3,
          JSON.stringify(
            code === 0
              ? { status: 'Success' }
              : { status: 'Failure', reason: 'NonZeroExitCode', details: { causes: [{ reason: 'ExitCode', message: String(code) }] } },
          ),
        );
        conn.close(1000);
      });
    }
    return Promise.resolve({ ok: true as const, socket: client, head: Buffer.alloc(0), protocol });
  };
  return {
    http,
    upgrade,
    execs,
    resizes,
    calls,
    uploads,
    pods: () => [...pods.values()].map(x => x.body),
    configMaps: () => [...cms.values()],
  };
}
