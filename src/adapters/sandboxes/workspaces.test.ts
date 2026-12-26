/// <reference types="node" />
/** The Workspaces adapters (docs/adr/072 "Phase 4b"): the contract on memory, on Kubernetes against the fake API (v5 and an
    API server that speaks only v4), and on Docker under gVisor when tests/runner_workspace.js has built the image and says so
    (NOEMA_TEST_WORKSPACE_IMAGE); the workspace pod's settings; the exit code of an exec's status. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { homeFiles, workspacesContract } from '../../ports/contract/workspaces.contract.ts';
import { WORKSPACE_KEEPALIVE } from '../../contracts/workspaces.ts';
import { DESKTOP_MAIN, DESKTOP_READY } from '../../contracts/desktops.ts';
import { memoryWorkspaces } from '../memory/workspaces.ts';
import { fakeKubernetes } from '../testing/fake-kubernetes.ts';
import { dockerWorkspaces } from './docker-workspaces.ts';
import { exitOfStatus, kubernetesWorkspaces, workspacePodSpec } from './kubernetes-workspaces.ts';
import type { Workspaces } from '../../ports/workspaces.ts';

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

workspacesContract('memory', () => {
  const workspaces = memoryWorkspaces();
  return {
    workspaces,
    image: 'noema-run-workspace:test',
    now: Date.now,
    files: id =>
      Promise.resolve(
        Object.fromEntries([...(workspaces.get(id)?.uploaded ?? new Map<string, Uint8Array>())].map(([p, b]) => [p, sha(b)])),
      ),
  };
});

function kube(protocols?: readonly string[]) {
  const fake = fakeKubernetes({
    namespace: 'tenant-m4',
    script: () => ({ hang: true }),
    ...(protocols ? { protocols } : {}),
  });
  const workspaces = kubernetesWorkspaces({
    http: fake.http,
    upgrade: fake.upgrade,
    namespace: 'tenant-m4',
    now: Date.now,
    sleep: () => new Promise(r => setTimeout(r, 1)),
    pollMs: 1,
  });
  const files = (id: string): Promise<Record<string, string>> => {
    const lead = `noema-ws-${id}/`;
    return Promise.resolve(
      Object.fromEntries([...fake.uploads].filter(([k]) => k.startsWith(lead)).map(([k, b]) => [k.slice(lead.length), sha(b)])),
    );
  };
  return { fake, workspaces, files };
}
workspacesContract('kubernetes (fake API, v5.channel.k8s.io)', () => ({ ...kube(), image: 'noema-run-workspace:test', now: Date.now }));
workspacesContract('kubernetes (fake API that speaks only v4)', () => ({
  ...kube(['v4.channel.k8s.io']),
  image: 'noema-run-workspace:test',
  now: Date.now,
}));

/** a real backend: the files of a home read by an exec in it */
const withHome = (workspaces: Workspaces) => ({ workspaces, files: (id: string) => homeFiles(workspaces, id) });
const dockerImage = process.env['NOEMA_TEST_WORKSPACE_IMAGE'];
if (dockerImage)
  workspacesContract(
    'docker (gVisor)',
    () => ({
      ...withHome(dockerWorkspaces({ runtime: process.env['NOEMA_TEST_RUNTIME'] ?? 'runsc', now: Date.now })),
      image: dockerImage,
      now: Date.now,
      real: true,
      // the terminal image has no socat and nothing on its loopback: tests/runner_desktop.js tests the tunnel on a desktop
      tunnel: null,
    }),
    { timeoutMs: 60_000 },
  );
const desktopImage = process.env['NOEMA_TEST_DESKTOP_IMAGE'];
if (desktopImage)
  workspacesContract(
    'docker desktop (gVisor)',
    () => ({
      ...withHome(dockerWorkspaces({ runtime: process.env['NOEMA_TEST_RUNTIME'] ?? 'runsc', now: Date.now })),
      image: desktopImage,
      now: Date.now,
      real: true,
      spec: { command: DESKTOP_MAIN, readyPath: DESKTOP_READY, limits: { cpus: 2, memoryMb: 2048, pids: 256, homeMb: 256 } },
      // KasmVNC's own web server on the desktop's loopback answers a plain GET
      tunnel: { port: 6901, send: 'GET / HTTP/1.0\r\n\r\n', want: 'Server: KasmVNC' },
    }),
    { timeoutMs: 90_000 },
  );

test('kubernetes: the terminal is an exec with a TTY on the agreed sub-protocol; a resize goes on channel 4', async () => {
  for (const [protocols, want] of [
    [undefined, 'v5.channel.k8s.io'],
    [['v4.channel.k8s.io'], 'v4.channel.k8s.io'],
  ] as const) {
    const { fake, workspaces } = kube(protocols);
    const id = 'kubews00000000000001';
    const made = await workspaces.create({
      id,
      image: 'noema-run-workspace:test',
      files: { 'project/a.txt': 'a' },
      limits: { cpus: 1, memoryMb: 512, pids: 128, homeMb: 256 },
      deadlineAt: Date.now() + 60_000,
    });
    assert.ok(made.ok, made.ok ? '' : made.error.message);
    const a = await workspaces.attach(id, { cols: 100, rows: 30 });
    assert.ok(a.ok, a.ok ? '' : a.error.message);
    a.value.resize(120, 40);
    await new Promise(r => setTimeout(r, 30));
    const tty = fake.execs.find(e => e.tty);
    assert.ok(tty, JSON.stringify(fake.execs));
    assert.equal(tty.protocol, want);
    assert.deepEqual(tty.command, ['/bin/bash', '--rcfile', '/in/.noema/bashrc', '-i']);
    assert.deepEqual(fake.resizes, [
      { Width: 100, Height: 30 },
      { Width: 120, Height: 40 },
    ]);
    a.value.close();
    assert.ok((await workspaces.remove(id)).ok);
    assert.equal(fake.pods().length, 0);
    assert.equal(fake.configMaps().length, 0, 'the ConfigMap goes with the pod');
  }
});

test('the workspace pod: gVisor, no token, non-root with fsGroup, read-only root, the keep-alive command, home and /tmp sized', () => {
  const pod = workspacePodSpec(
    {
      id: 'kubews00000000000002',
      image: 'ghcr.io/anrpg/noema-run-workspace:1',
      files: { '.noema/bashrc': 'x', 'project/README.md': '# hi' },
      env: { NOEMA_CWD: 'project' },
      limits: { cpus: 1, memoryMb: 512, pids: 128, homeMb: 256 },
      deadlineAt: 1_000_000_000 + 7_200_000,
    },
    { namespace: 'tenant-m4', runtimeClass: 'gvisor', now: 1_000_000_000, pullPolicy: 'IfNotPresent' },
  ) as {
    metadata: { labels: Record<string, string> };
    spec: Record<string, unknown> & { containers: Record<string, unknown>[]; volumes: Record<string, unknown>[] };
  };
  assert.equal(pod.spec['runtimeClassName'], 'gvisor');
  assert.equal(pod.spec['automountServiceAccountToken'], false);
  assert.equal(pod.spec['activeDeadlineSeconds'], 7200);
  assert.equal(pod.metadata.labels['noema.run/kind'], 'workspace');
  assert.deepEqual(pod.spec['securityContext'], {
    runAsNonRoot: true,
    runAsUser: 65532,
    runAsGroup: 65532,
    fsGroup: 65532,
    seccompProfile: { type: 'RuntimeDefault' },
  });
  const c = pod.spec.containers[0] as Record<string, unknown> & { resources: { limits: Record<string, string> } };
  assert.deepEqual(c['command'], [...WORKSPACE_KEEPALIVE]);
  assert.deepEqual(c.resources.limits, { cpu: '1000m', memory: '512Mi', 'ephemeral-storage': '512Mi' });
  assert.deepEqual((c['securityContext'] as Record<string, unknown>)['capabilities'], { drop: ['ALL'] });
  const cm = pod.spec.volumes[0] as { configMap: { items: { key: string; path: string }[] } };
  assert.deepEqual(cm.configMap.items, [
    { key: 'f0', path: '.noema/bashrc' },
    { key: 'f1', path: 'project/README.md' },
  ]);
  assert.deepEqual(pod.spec.volumes[1], { name: 'home', emptyDir: { sizeLimit: '256Mi' } });
});

test('exitOfStatus: Success is 0; NonZeroExitCode carries the code; anything else is unknown', () => {
  assert.equal(exitOfStatus('{"status":"Success"}'), 0);
  assert.equal(
    exitOfStatus('{"status":"Failure","reason":"NonZeroExitCode","details":{"causes":[{"reason":"ExitCode","message":"3"}]}}'),
    3,
  );
  assert.equal(exitOfStatus('{"status":"Failure","reason":"InternalError"}'), null);
  assert.equal(exitOfStatus('not json'), null);
});
