/**
 * A fake of the Kubernetes API for the Kubernetes Sandboxes adapter (docs/adr/072): pods and configmaps of one namespace,
 * label selectors, merge patches, a pod's log (limitBytes, tailLines, stream), deletion. Nothing runs: `script(pod, files)`
 * says what the pod's container does (its exit, its output, whether it runs for ever, runs out of memory or cannot pull its
 * image). A pod is Pending on its first read, Running on the next, then ends as scripted. It checks what the adapter must
 * send: a mounted ConfigMap that exists, the security settings of the runner's pods.
 */
import type { KubeAnswer, KubeHttp } from '../sandboxes/kube-config.ts';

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

export interface FakeKubernetes {
  readonly http: KubeHttp;
  readonly pods: () => readonly J[];
  readonly configMaps: () => readonly J[];
  /** every call, as "METHOD path" */
  readonly calls: string[];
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
}): FakeKubernetes {
  const pods = new Map<string, Pod>();
  const cms = new Map<string, J>();
  const calls: string[] = [];
  let uid = 0;
  const base = `/api/v1/namespaces/${o.namespace}`;

  const select = (items: J[], query: URLSearchParams): J[] => {
    const sel = query.get('labelSelector');
    if (!sel) return items;
    const [k, v] = sel.split('=');
    return items.filter(i => labels(i)[k ?? ''] === v);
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
  return { http, calls, pods: () => [...pods.values()].map(x => x.body), configMaps: () => [...cms.values()] };
}
