/* The server runner's KUBERNETES adapters end to end on a k3d cluster (docs/adr/072, cloud/runner/README.md "Tests").
   tools/runner_k3d.sh makes the cluster, imports the images, deploys the runner (overlays/k3d: NOEMA_RUNNER_BACKEND=
   kubernetes, in-cluster ServiceAccount) and runs this file; it is not meant to be run alone. Through a kubectl
   port-forward to the runner's Service, signed with the HMAC as the API signs:
   • POST /v1/run for go and c: output, stdin, args, a compile error, an exit code, a timeout (timedOut), out of memory
     (oom), and a program that tries the Kubernetes API, the runner, the node and the internet (NetworkPolicy "runs": all
     closed); an unsigned call is 401;
   • a terminal workspace: POST /v1/workspaces, the runner's terminal WebSocket (pods/exec over v5.channel.k8s.io: the
     protocol is also checked directly against the API), `echo hi` typed and read back, no network from the workspace, the
     probe (history), DELETE;
   • afterwards no pod and no ConfigMap of the runner's label is left;
   • a desktop (review R3): POST /v1/workspaces with the desktop image and both streams, the pod labelled
     noema.run/net=stream (the TURN component's NetworkPolicy), admitted under Pod Security restricted, and KasmVNC's RFB
     greeting through the runner's stream route (GET /v1/workspaces/<id>/stream/kasmvnc, a pods/exec tunnel); DELETE;
   • with NOEMA_K3D_RUNTIME_CLASS (gvisor) the workspace pod carries that runtimeClassName and the programs see gVisor's
     kernel.
   Settings (the environment): KUBECONFIG, NOEMA_K3D_NS, NOEMA_RUNNER_SECRET, KUBECTL (default kubectl),
   NOEMA_K3D_RUNTIME_CLASS ('' = runc). Run: KUBECONFIG=… NOEMA_K3D_NS=… NOEMA_RUNNER_SECRET=… node tests/runner_k3d.js */
const cp = require('child_process'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');

if (!process.features.typescript) {
  const r = cp.spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

const NS = process.env.NOEMA_K3D_NS || 'noema-runner-test';
const SECRET = process.env.NOEMA_RUNNER_SECRET || '';
const KUBECTL = process.env.KUBECTL || 'kubectl';
const RUNTIME_CLASS = process.env.NOEMA_K3D_RUNTIME_CLASS || '';
const GVISOR = RUNTIME_CLASS !== '';
const SELECTOR = 'app.kubernetes.io/part-of=noema-runner';

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(100); } return f(); };
const kubectl = (...args) => cp.spawnSync(KUBECTL, ['-n', NS, ...args], { encoding: 'utf8', timeout: 60_000 });
const plain = t => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '');
const show = v => JSON.stringify(v).slice(0, 400);

/** kubectl port-forward to svc/noema-runner on a free local port → its URL and the process */
async function portForward() {
  const pf = cp.spawn(KUBECTL, ['-n', NS, 'port-forward', 'svc/noema-runner', ':8080'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  pf.stdout.on('data', b => { out += b; });
  pf.stderr.on('data', b => { out += b; });
  const port = await new Promise(resolve => {
    const end = Date.now() + 20_000;
    const t = setInterval(() => {
      const m = /Forwarding from 127\.0\.0\.1:(\d+)/.exec(out);
      if (m || Date.now() > end || pf.exitCode !== null) { clearInterval(t); resolve(m ? Number(m[1]) : 0); }
    }, 100);
  });
  if (!port) throw new Error('kubectl port-forward did not start: ' + out);
  return { url: `http://127.0.0.1:${port}`, pf };
}

/** the runner's pods and ConfigMaps still there (runs and workspaces; the runner's own pod has no part-of label) */
function leftovers() {
  const r = kubectl('get', 'pods,configmaps', '-l', SELECTOR, '-o', 'name');
  return r.status === 0 ? r.stdout.trim().split('\n').filter(Boolean) : ['(kubectl failed: ' + r.stderr.trim() + ')'];
}

const GO_ECHO = `package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

func main() {
	fmt.Println("args:", strings.Join(os.Args[1:], "|"))
	s := bufio.NewScanner(os.Stdin)
	for s.Scan() {
		fmt.Println("stdin:", s.Text())
	}
	v, _ := os.ReadFile("/proc/version")
	fmt.Print("kernel: ", string(v))
}
`;
// each address at once and 5 s later (a CNI may program a new pod's policy only after the pod started), and DNS; the
// dials of a round run together (a dropped SYN waits for its timeout), so both rounds fit in the 10 s of a run
const GO_NET = `package main

import (
	"context"
	"fmt"
	"net"
	"os"
	"sync"
	"time"
)

func main() {
	for _, round := range []string{"t0", "t5"} {
		if round == "t5" {
			time.Sleep(5 * time.Second)
		}
		lines := make([]string, len(os.Args[1:])+1)
		var wg sync.WaitGroup
		for i, t := range os.Args[1:] {
			wg.Add(1)
			go func(i int, t string) {
				defer wg.Done()
				c, err := net.DialTimeout("tcp", t, 1000*time.Millisecond)
				if err == nil {
					c.Close()
					lines[i] = round + " open " + t
				} else {
					lines[i] = round + " closed " + t
				}
			}(i, t)
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 1000*time.Millisecond)
			defer cancel()
			if _, err := net.DefaultResolver.LookupHost(ctx, "kubernetes.default.svc.cluster.local"); err == nil {
				lines[len(lines)-1] = round + " open dns"
			} else {
				lines[len(lines)-1] = round + " closed dns"
			}
		}()
		wg.Wait()
		for _, l := range lines {
			fmt.Println(l)
		}
	}
}
`;
const C_ECHO = `#include <stdio.h>
int main(int argc, char **argv) {
    char buf[256];
    for (int i = 1; i < argc; i++) printf("arg %d: %s\\n", i, argv[i]);
    while (fgets(buf, sizeof buf, stdin)) printf("stdin: %s", buf);
    return 7;
}
`;
const C_LOOP = 'int main(void) { volatile unsigned long n = 0; for (;;) n++; }\n';
// touches every page it gets, until the cgroup's memory limit stops it
const C_HOG = `#include <stdlib.h>
#include <string.h>
#include <stdio.h>
int main(void) {
    for (int i = 0; i < 4096; i++) {
        char *p = malloc(1 << 20);
        if (!p) { puts("malloc failed"); return 3; }
        memset(p, i & 0xff, 1 << 20);
    }
    puts("4 GB and still alive");
    return 0;
}
`;

(async () => {
  if (SECRET.length < 32) { console.error('runner_k3d.js: NOEMA_RUNNER_SECRET (the cluster Secret noema-runner) is needed'); process.exit(2); }
  const imp = p => import(path.join(ROOT, p));
  const { runnerHttp, RUN_PATH } = await imp('src/adapters/runner-http/runner-http.ts');
  const { workspacesHttp, runnerTerminal, runnerStream } = await imp('src/adapters/runner-http/workspaces-http.ts');
  const { ownerKey } = await imp('src/contracts/workspaces.ts');
  const { WsConn } = await imp('src/adapters/websocket/websocket.ts');
  const { connectionFromKubeconfig, kubeUpgrade } = await imp('src/adapters/sandboxes/kube-config.ts');
  const { EXEC_PROTOCOLS } = await imp('src/adapters/sandboxes/kubernetes-workspaces.ts');

  console.log(`runner_k3d: namespace ${NS}, runtime class ${RUNTIME_CLASS || '(none: runc)'}`);
  const kubeIp = cp.spawnSync(KUBECTL, ['-n', 'default', 'get', 'svc', 'kubernetes', '-o', 'jsonpath={.spec.clusterIP}'], { encoding: 'utf8' }).stdout.trim();
  const slice = (ns, svc, path) =>
    cp.spawnSync(KUBECTL, ['-n', ns, 'get', 'endpointslices', '-l', `kubernetes.io/service-name=${svc}`, '-o', `jsonpath=${path}`], { encoding: 'utf8' }).stdout.trim();
  // the API server's own address (the node, 6443) and the runner pod's, behind their Services
  const apiEp = slice('default', 'kubernetes', '{.items[0].endpoints[0].addresses[0]}:{.items[0].ports[0].port}');
  const runnerIp = kubectl('get', 'svc', 'noema-runner', '-o', 'jsonpath={.spec.clusterIP}').stdout.trim();
  const runnerPod = slice(NS, 'noema-runner', '{.items[0].endpoints[0].addresses[0]}');
  const targets = [`${kubeIp}:443`, apiEp, `${runnerIp}:8080`, `${runnerPod}:8080`, '1.1.1.1:443'];
  ok(kubeIp && /^[\d.]+:\d+$/.test(apiEp) && runnerIp && runnerPod, 'the addresses of the network check are known');
  console.log('  ·  targets of the network check: ' + targets.join(' '));

  const { url, pf } = await portForward();
  const runner = runnerHttp({ url, secret: SECRET, now: Date.now });
  const run = job => runner.run(job);
  // gVisor reports its own kernel: "Linux version 4.19.0-gvisor #1 SMP Sun Jan 10 15:06:54 PST 2016" (4.4.0 in older ones)
  const GVISOR_KERNEL = /Linux version [0-9.]+(?:-gvisor)? #1 SMP Sun Jan 10 15:06:54 PST 2016/;
  const kernelOk = out => (GVISOR ? GVISOR_KERNEL.test(out) : /kernel: Linux version/.test(out) && !GVISOR_KERNEL.test(out));
  try {
    const health = await (await fetch(url + '/healthz')).json();
    ok(health.ok === true, '/healthz through the port-forward: ' + show(health));

    console.log('POST /v1/run on Kubernetes');
    const unsigned = await fetch(url + RUN_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"language":"go"}' });
    ok(unsigned.status === 401, 'an unsigned run is refused: ' + unsigned.status);

    let t = Date.now();
    let r = await run({ language: 'go', files: { 'main.go': GO_ECHO }, stdin: 'line one\nzwei ü\n', args: ['a b', "it's", '--x'] });
    const goMs = Date.now() - t;
    ok(r.ok && r.value.phase === 'run' && r.value.exitCode === 0 && /^args: a b\|it's\|--x\nstdin: line one\nstdin: zwei ü\n/.test(r.value.stdout),
      `go: output, stdin, args (${goMs} ms): ` + show(r.ok ? r.value : r.error.message));
    ok(r.ok && !/NOEMA-RESULT/.test(r.value.stdout + r.value.stderr) && typeof r.value.runMs === 'number', 'go: the result line is read and stripped from the merged log');
    ok(r.ok && kernelOk(r.value.stdout), `go: the kernel is ${GVISOR ? "gVisor's" : 'the node’s (runc)'}: ` + show(r.ok && (/kernel: (.*)/.exec(r.value.stdout) || [])[1]));

    r = await run({ language: 'go', files: { 'main.go': 'package main\n\nfunc main() { x := 1 }\n' } });
    ok(r.ok && r.value.phase === 'compile' && r.value.exitCode !== 0 && /declared and not used/.test(r.value.stdout), 'go: a compile error (phase compile): ' + show(r.ok ? { phase: r.value.phase, exitCode: r.value.exitCode } : r.error.message));

    t = Date.now();
    r = await run({ language: 'c', files: { 'main.c': C_ECHO }, stdin: 'one\ntwo\n', args: ['x y'] });
    ok(r.ok && r.value.phase === 'run' && r.value.exitCode === 7 && r.value.stdout === 'arg 1: x y\nstdin: one\nstdin: two\n',
      `c: output, stdin, args, exit code 7 (${Date.now() - t} ms): ` + show(r.ok ? r.value : r.error.message));

    t = Date.now();
    r = await run({ language: 'c', files: { 'main.c': C_LOOP }, limits: { wallMs: 2000 } });
    // the image's own timeout (NOEMA_RUN_TIMEOUT_S) kills it first: exit code 137 and timedOut; the pod's deadline: null
    ok(r.ok && r.value.timedOut === true && (r.value.exitCode === null || r.value.exitCode === 137) && Date.now() - t < 40_000,
      `c: an endless loop is cut at the wall limit (${Date.now() - t} ms): ` + show(r.ok ? { timedOut: r.value.timedOut, exitCode: r.value.exitCode, signal: r.value.signal, runMs: r.value.runMs } : r.error.message));

    t = Date.now();
    r = await run({ language: 'c', files: { 'main.c': C_HOG }, limits: { memoryMb: 64 } });
    ok(r.ok && r.value.oom === true && r.value.exitCode === null && !/still alive/.test(r.value.stdout),
      `c: a memory hog is out of memory (${Date.now() - t} ms): ` + show(r.ok ? { oom: r.value.oom, exitCode: r.value.exitCode, signal: r.value.signal, stdout: r.value.stdout } : r.error.message));

    r = await run({ language: 'go', files: { 'main.go': GO_NET }, args: targets });
    const net = r.ok ? r.value.stdout : '';
    ok(r.ok && /^t5 /m.test(net) && !/^t5 open/m.test(net), 'a run reaches neither the Kubernetes API, the runner, the node nor the internet, nor DNS (NetworkPolicy noema-runner-runs):\n' + net.replace(/^/gm, '       | '));
    if (/^t0 open/m.test(net)) console.log('  ⚠️  at its start the run reached the network: this CNI applied the policy only after the pod started (README "What the cluster admin provides" 6)');

    ok(await until(() => leftovers().length === 0, 30_000), 'no run pod or ConfigMap is left: ' + show(leftovers()));

    console.log('a terminal workspace on Kubernetes');
    const ws = workspacesHttp({ url, secret: SECRET, now: Date.now });
    const owner = ownerKey('k3d-learner');
    t = Date.now();
    const opened = await ws.open({ owner, activity: 'k3d-e2e', image: 'workspace', files: { 'project/README.md': '# hello\n' }, cwd: 'project' });
    ok(opened.ok && opened.value.id, `POST /v1/workspaces (${Date.now() - t} ms): ` + show(opened.ok ? opened.value : opened.error.message));
    if (!opened.ok) throw new Error('no workspace');
    const id = opened.value.id;
    const pod = JSON.parse(kubectl('get', 'pod', `noema-ws-${id}`, '-o', 'json').stdout || '{}');
    ok((pod.spec?.runtimeClassName ?? '') === RUNTIME_CLASS && pod.metadata?.labels?.['noema.run/kind'] === 'workspace' && pod.spec?.automountServiceAccountToken === false,
      `the workspace pod: runtimeClassName ${show(pod.spec?.runtimeClassName ?? '')}, labels ${show(pod.metadata?.labels)}`);

    // the protocol the API agrees for the adapter's exec (the adapter does not say which it got)
    const conn = connectionFromKubeconfig(fs.readFileSync(process.env.KUBECONFIG, 'utf8'), { namespace: NS });
    if (conn.ok) {
      const q = new URLSearchParams({ container: 'ws', stdout: 'true', stderr: 'true' });
      for (const a of ['/bin/echo', 'v5']) q.append('command', a);
      const up = await kubeUpgrade(conn.value)(`/api/v1/namespaces/${NS}/pods/noema-ws-${id}/exec?${q}`, EXEC_PROTOCOLS);
      ok(up.ok && up.protocol === 'v5.channel.k8s.io', 'pods/exec agrees v5.channel.k8s.io: ' + (up.ok ? up.protocol : up.status + ' ' + up.text.slice(0, 200)));
      if (up.ok) up.socket.destroy();
    } else ok(false, 'the kubeconfig: ' + conn.error.message);

    const term = await runnerTerminal({ url, secret: SECRET, now: Date.now })(id, owner, { cols: 100, rows: 30 });
    ok(term.ok, 'the runner’s terminal WebSocket: ' + (term.ok ? '101' : term.status + ' ' + term.body));
    if (!term.ok) throw new Error('no terminal');
    const tc = new WsConn(term.socket, { role: 'client', maxBytes: 1 << 20, head: term.head });
    const seen = { text: '', messages: [] };
    tc.onMessage(m => { if (m.kind === 'binary') seen.text += m.bytes.toString('utf8'); else seen.messages.push(m.text); });
    const type = async (line, want, ms) => { tc.sendBinary(Buffer.from(line + '\r')); return until(() => want.test(plain(seen.text)), ms); };
    ok(await until(() => /learner@ws:~\/project\$ $/.test(plain(seen.text)), 30_000), 'the prompt, in the task’s folder: ' + show(plain(seen.text).slice(-80)));
    ok(await type('echo hi', /echo hi\r?\n(?:\r)?hi\r?\n/), '`echo hi` typed and read back: ' + show(plain(seen.text).slice(-60)));
    ok(await type('cat README.md; id -u', /# hello\r?\n65532\r?\n/), 'the task’s file, user 65532');
    // the marker is computed, so the echo of the typed line does not match it
    await type(`for a in ${targets.join(' ')}; do timeout 3 bash -c "exec 3<>/dev/tcp/\${a%:*}/\${a##*:}" 2>/dev/null && echo "OPEN $a" || echo "shut $a"; done; echo net-$((40+2))-done`, /net-42-done\r?\n/, 40_000);
    const shut = plain(seen.text);
    ok(targets.every(a => shut.includes('shut ' + a)) && !/OPEN \d/.test(shut), 'the workspace reaches nothing on the network: ' + show(shut.split('\n').filter(l => /^(OPEN|shut) /.test(l.trim()))));
    ok(await type('cat /proc/version', GVISOR ? GVISOR_KERNEL : /Linux version \d/) && (GVISOR || !GVISOR_KERNEL.test(plain(seen.text))), `the workspace’s kernel is ${GVISOR ? "gVisor's" : 'the node’s'}`);
    const snap = await ws.probe(id, owner);
    ok(snap.ok && snap.value.history.some(h => h.command === 'echo hi' && h.exit === 0 && h.cwd === 'project') && snap.value.files.some(f => f.path === 'project/README.md'),
      'the probe (exec without a TTY): ' + show(snap.ok ? { history: snap.value.history.slice(0, 3), files: snap.value.files.length } : snap.error.message));
    tc.close(1000, '');
    const closed = await ws.close(id, owner);
    ok(closed.ok, 'DELETE /v1/workspaces/' + id);
    const gone = await ws.state(id, owner);
    ok(!gone.ok && gone.error.code === 'workspace.closed', 'its state afterwards: workspace.closed');
    ok(await until(() => leftovers().length === 0, 30_000), 'no workspace pod or ConfigMap is left: ' + show(leftovers()));

    // a desktop (review R3): the image of desktop@1 under the namespace's Pod Security (restricted), labelled for the TURN
    // component's NetworkPolicy, and KasmVNC's RFB greeting through the runner's stream route (pods/exec tunnel)
    console.log('a desktop on Kubernetes');
    t = Date.now();
    const dk = await ws.open({ owner, activity: 'k3d-desktop', image: 'desktop', streams: ['selkies', 'kasmvnc'] });
    ok(dk.ok && dk.value.kind === 'desktop', `POST /v1/workspaces, a desktop (${Date.now() - t} ms): ` + show(dk.ok ? dk.value : dk.error.message));
    if (!dk.ok) throw new Error('no desktop');
    const dpod = JSON.parse(kubectl('get', 'pod', `noema-ws-${dk.value.id}`, '-o', 'json').stdout || '{}');
    ok(dpod.metadata?.labels?.['noema.run/net'] === 'stream' && (dpod.spec?.runtimeClassName ?? '') === RUNTIME_CLASS,
      `the desktop pod: on the stream network (the TURN component's policy selects it), labels ${show(dpod.metadata?.labels)}`);
    ok(JSON.stringify(dk.value.streams) === '["selkies","kasmvnc"]', 'both streams offered: ' + show(dk.value.streams));
    let rfb = '';
    await until(async () => {
      const st = await runnerStream({ url, secret: SECRET, now: Date.now })(dk.value.id, owner, 'kasmvnc', ['binary']);
      if (!st.ok) return false;
      const c = new WsConn(st.socket, { role: 'client', maxBytes: 16 << 20, head: st.head });
      let got = Buffer.alloc(0);
      c.onMessage(m => { if (m.kind === 'binary') got = Buffer.concat([got, m.bytes]); });
      await until(() => got.length >= 12, 5_000);
      rfb = got.subarray(0, 12).toString('latin1');
      c.close(1000, '');
      return rfb === 'RFB 003.008\n';
    }, 90_000);
    ok(rfb === 'RFB 003.008\n', `KasmVNC's RFB greeting through the runner's stream route: ${show(rfb)}`);
    ok((await ws.close(dk.value.id, owner)).ok, 'DELETE the desktop');
    ok(await until(() => leftovers().length === 0, 60_000), 'no desktop pod or ConfigMap is left: ' + show(leftovers()));
  } finally {
    pf.kill();
  }
  console.log(fails ? `runner_k3d.js: ${fails} FAILED` : 'runner_k3d.js: all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
