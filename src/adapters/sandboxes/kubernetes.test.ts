/// <reference types="node" />
/** The Kubernetes adapter against the fake API: the contract, the pod's security settings, the ConfigMap at /in, the
    result of an OOMKilled container, the kubeconfig k3d writes. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sandboxesContract, scripted } from '../../ports/contract/sandboxes.contract.ts';
import { fakeKubernetes } from '../testing/fake-kubernetes.ts';
import { connectionFromKubeconfig } from './kube-config.ts';
import { exitOf, kubernetesSandboxes, podSpec } from './kubernetes.ts';

function harness(o: { split?: boolean; runtimeClass?: string } = {}) {
  let t = Date.UTC(2026, 11, 24, 9);
  const now = (): number => t;
  const fake = fakeKubernetes({
    namespace: 'tenant-m4',
    script: (_pod, files) => scripted({ id: 'x', image: '', files, limits: { cpus: 1, memoryMb: 1, pids: 1, workMb: 1 }, deadlineAt: 0 }),
    images: ['noema-run-test:local'],
  });
  const sandboxes = kubernetesSandboxes({
    http: fake.http,
    namespace: 'tenant-m4',
    now,
    sleep: ms => {
      t += ms;
      return Promise.resolve();
    },
    ...(o.split !== undefined ? { splitStreams: o.split } : {}),
    ...(o.runtimeClass !== undefined ? { runtimeClass: o.runtimeClass } : {}),
  });
  return { fake, sandboxes, now, image: 'noema-run-test:local', missingImage: 'noema-run-none:0' };
}

sandboxesContract('kubernetes (fake API, one log stream)', () => harness());
sandboxesContract('kubernetes (fake API, split streams)', () => harness({ split: true }));

const SPEC = {
  id: 'r1',
  image: 'ghcr.io/anrpg/noema-run-go:1',
  files: { 'main.go': 'package main', 'pkg/util.go': 'package pkg', '.stdin': '', '.args': '[]', '.entry': 'main.go' },
  env: { NOEMA_RUN_MS: '10000' },
  limits: { cpus: 1, memoryMb: 256, pids: 64, workMb: 64 },
  deadlineAt: 1_000_045_000,
};

test('the pod: gVisor, no token, no service links, non-root, read-only root, no capabilities, requests = limits, a deadline', () => {
  const pod = podSpec(SPEC, { namespace: 'tenant-m4', runtimeClass: 'gvisor', now: 1_000_000_000, pullPolicy: 'IfNotPresent' }) as {
    metadata: { labels: Record<string, string> };
    spec: Record<string, unknown> & { containers: Record<string, unknown>[]; volumes: Record<string, unknown>[] };
  };
  assert.equal(pod.spec['runtimeClassName'], 'gvisor');
  assert.equal(pod.spec['automountServiceAccountToken'], false);
  assert.equal(pod.spec['enableServiceLinks'], false);
  assert.equal(pod.spec['restartPolicy'], 'Never');
  assert.equal(pod.spec['activeDeadlineSeconds'], 45);
  assert.deepEqual(pod.spec['securityContext'], {
    runAsNonRoot: true,
    runAsUser: 65532,
    runAsGroup: 65532,
    seccompProfile: { type: 'RuntimeDefault' },
  });
  const c = pod.spec.containers[0] ?? {};
  assert.deepEqual(c['securityContext'], {
    allowPrivilegeEscalation: false,
    readOnlyRootFilesystem: true,
    runAsNonRoot: true,
    capabilities: { drop: ['ALL'] },
  });
  assert.deepEqual(c['resources'], {
    requests: { cpu: '1000m', memory: '256Mi', 'ephemeral-storage': '128Mi' },
    limits: { cpu: '1000m', memory: '256Mi', 'ephemeral-storage': '128Mi' },
  });
  assert.deepEqual(pod.metadata.labels, { 'app.kubernetes.io/part-of': 'noema-runner', 'noema.run/id': 'r1' });
  const vin = pod.spec.volumes.find(v => v['name'] === 'in') as { configMap: { items: { key: string; path: string }[] } };
  assert.deepEqual(
    vin.configMap.items.map(i => i.path),
    ['.args', '.entry', '.stdin', 'main.go', 'pkg/util.go'],
  );
  const none = podSpec(SPEC, { namespace: 'n', runtimeClass: '', now: 0, pullPolicy: 'Never' }) as { spec: Record<string, unknown> };
  assert.equal('runtimeClassName' in none.spec, false, 'k3d without gVisor: no RuntimeClass');
  const pulled = podSpec(SPEC, {
    namespace: 'n',
    runtimeClass: 'gvisor',
    now: 0,
    pullPolicy: 'IfNotPresent',
    pullSecret: 'noema-pull-secret',
  }) as {
    spec: Record<string, unknown>;
  };
  assert.deepEqual(pulled.spec['imagePullSecrets'], [{ name: 'noema-pull-secret' }]);
});

test('a run on the fake: ConfigMap first and owned by its Pod; both gone after remove', async () => {
  const h = harness();
  const s = {
    ...SPEC,
    id: 'own1',
    image: h.image,
    files: { 'main.sh': 'echo hello; echo oops >&2', '.stdin': '', '.args': '[]', '.entry': 'main.sh' },
    deadlineAt: h.now() + 60_000,
  };
  assert.ok((await h.sandboxes.start(s)).ok);
  assert.ok(h.fake.calls[0]?.startsWith('POST /api/v1/namespaces/tenant-m4/configmaps'));
  const cm = h.fake.configMaps()[0] as { metadata: { ownerReferences?: { kind: string }[] } };
  assert.equal(cm.metadata.ownerReferences?.[0]?.kind, 'Pod');
  assert.ok((await h.sandboxes.remove('own1')).ok);
  assert.equal(h.fake.pods().length + h.fake.configMaps().length, 0);
});

test('OOMKilled and DeadlineExceeded are read from the pod status', () => {
  const oom = exitOf({ phase: 'Failed', containerStatuses: [{ state: { terminated: { exitCode: 137, reason: 'OOMKilled' } } }] }, 5);
  assert.deepEqual(oom, { exitCode: 137, timedOut: false, oom: true, signal: 'SIGKILL', endedAt: 5 });
  const late = exitOf({ phase: 'Failed', reason: 'DeadlineExceeded' }, 7);
  assert.equal(late?.timedOut, true);
  assert.equal(exitOf({ phase: 'Running' }, 1), null);
});

test('the kubeconfig k3d writes: the current context, the CA and client certificate from base64', () => {
  const b = (s: string): string => Buffer.from(s).toString('base64');
  const yaml = [
    'apiVersion: v1',
    'clusters:',
    '- cluster:',
    `    certificate-authority-data: ${b('CA PEM')}`,
    '    server: https://0.0.0.0:6550',
    '  name: k3d-noema',
    'contexts:',
    '- context:',
    '    cluster: k3d-noema',
    '    user: admin@k3d-noema',
    '  name: k3d-noema',
    'current-context: k3d-noema',
    'kind: Config',
    'preferences: {}',
    'users:',
    '- name: admin@k3d-noema',
    '  user:',
    `    client-certificate-data: ${b('CERT PEM')}`,
    `    client-key-data: ${b('KEY PEM')}`,
    '',
  ].join('\n');
  const c = connectionFromKubeconfig(yaml, { namespace: 'noema-runner' });
  assert.ok(c.ok, c.ok ? '' : c.error.message);
  assert.deepEqual(c.value, { server: 'https://0.0.0.0:6550', namespace: 'noema-runner', ca: 'CA PEM', cert: 'CERT PEM', key: 'KEY PEM' });
  const j = connectionFromKubeconfig(
    JSON.stringify({
      'current-context': 'a',
      contexts: [{ name: 'a', context: { cluster: 'c', user: 'u', namespace: 'ns' } }],
      clusters: [{ name: 'c', cluster: { server: 'https://k:443' } }],
      users: [{ name: 'u', user: { token: 'abc' } }],
    }),
  );
  assert.ok(j.ok);
  assert.deepEqual(j.value, { server: 'https://k:443', namespace: 'ns', token: 'abc' });
});
