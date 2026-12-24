/* Terminal workspaces on a real Docker Engine under gVisor (docs/adr/072 "Phase 4b"):
   • builds the workspace image (cloud/runner/images/workspace, tagged noema-run-workspace:local) unless
     NOEMA_TEST_WORKSPACE_IMAGE names one already built;
   • the Workspaces contract against the Docker adapter (src/adapters/sandboxes/workspaces.test.ts with the image);
   • the runner service (startRunner, docker backend) and the API's pieces in this process: code.open_workspace on the bus
     over the signed HTTP adapter, the one-time ticket, the API's WebSocket proxy (src/composition/api-terminal.ts). Through
     the WebSocket the test types the Git task of tools/activities_examples/git-first-commit as a learner would, then checks
     it with terminal@1 (the runner's probe, the shared assertion engine): every check passes; a reconnect gets the same
     shell and its scrollback; the box has no network and no curl; Restart (close, open) starts again from the task's files;
     `yes` with a browser that stops reading keeps the runner's memory bounded (flow control, review R1) and Ctrl-C still
     works; a browser that floods input into `sleep 600` is read no more once the TTY is full (review 2 S2); every container
     is removed at the end.
   Skipped, with a message, when no Docker daemon answers. Run: node tests/runner_workspace.js */
const cp = require('child_process'), fs = require('fs'), path = require('path'), http = require('http');
const ROOT = path.resolve(__dirname, '..');

if (!process.features.typescript) {
  const r = cp.spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const sh = (cmd, args, o = {}) => cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 600_000, ...o });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(50); } return f(); };

(async () => {
  if (sh('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) {
    console.log('runner_workspace: skipped — no Docker daemon answers (start one: sudo -n dockerd >/tmp/dockerd.log 2>&1 &)');
    return;
  }
  const runtimes = sh('docker', ['info', '--format', '{{json .Runtimes}}']).stdout || '';
  const runtime = /"runsc"/.test(runtimes) ? 'runsc' : '';
  console.log(`runner_workspace: runtime ${runtime || 'runc (no gVisor here)'}`);

  let IMAGE = process.env.NOEMA_TEST_WORKSPACE_IMAGE || '';
  if (!IMAGE) {
    IMAGE = 'noema-run-workspace:local';
    console.log('the workspace image');
    const args = ['build', '-q', '-t', IMAGE, '-f', 'cloud/runner/images/workspace/Dockerfile'];
    // behind a TLS-intercepting proxy, its CA for the build only (the image keeps the stock bundle)
    const ca = process.env.NOEMA_BUILD_CA;
    if (ca) args.push('--secret', `id=build-ca,src=${ca}`, '--network', 'host');
    for (const k of ['HTTPS_PROXY', 'HTTP_PROXY']) if (process.env[k]) args.push('--build-arg', `${k}=${process.env[k]}`);
    const built = sh('docker', [...args, 'cloud/runner/images'], { cwd: ROOT });
    ok(built.status === 0, `docker build ${IMAGE}` + (built.status === 0 ? '' : ': ' + built.stderr.slice(-600)));
    if (built.status !== 0) process.exit(1);
  }

  console.log('the Workspaces contract on Docker');
  const contract = sh(process.execPath, ['--test', '--experimental-strip-types', '--no-warnings', 'src/adapters/sandboxes/workspaces.test.ts'], {
    cwd: ROOT,
    env: { ...process.env, NOEMA_TEST_WORKSPACE_IMAGE: IMAGE, NOEMA_TEST_RUNTIME: runtime },
  });
  const fail = /# fail (\d+)/.exec(contract.stdout);
  ok(contract.status === 0 && fail && fail[1] === '0' && /Workspaces contract: docker/.test(contract.stdout),
    'workspaces.test.ts with Docker' + (contract.status === 0 ? '' : '\n' + contract.stdout.slice(-2000)));

  console.log('a learner in a terminal, through the API');
  const imp = p => import(path.join(ROOT, p));
  const { startRunner } = await imp('src/composition/runner-node.ts');
  const { workspacesHttp, runnerTerminal } = await imp('src/adapters/runner-http/workspaces-http.ts');
  const { terminalProxy } = await imp('src/composition/api-terminal.ts');
  const { createTickets } = await imp('src/features/code-runner/application/ticket.ts');
  const { handleWorkspaceOperations } = await imp('src/features/code-runner/application/workspace-ops.ts');
  const { createOperationBus } = await imp('src/features/platform/application/operation-bus.ts');
  const { defaultRegistry } = await imp('src/contracts/operations/index.ts');
  const { memoryOutbox } = await imp('src/adapters/memory/dispatch.ts');
  const { memoryTenancy } = await imp('src/adapters/memory/tenancy.ts');
  const { terminalTool } = await imp('src/adapters/terminal/tool.ts');
  const { ownerKey } = await imp('src/contracts/workspaces.ts');
  const { WsConn, clientHandshake, upgradeVia } = await imp('src/adapters/websocket/websocket.ts');

  const SECRET = 'runner-workspace-test-only-'.padEnd(48, 'q');
  // review R2: a workspace a runner of this instance left (it stopped) goes at start, long before its deadline; one of
  // another instance on the same daemon is not this runner's to remove
  const { dockerWorkspaces } = await imp('src/adapters/sandboxes/docker-workspaces.ts');
  const { WORKSPACE_BASHRC } = await imp('src/contracts/workspaces.ts');
  const leftBy = inst => dockerWorkspaces({ runtime, now: Date.now, instance: inst });
  const spec = id => ({ id, image: IMAGE, files: { '.noema/bashrc': WORKSPACE_BASHRC }, env: { NOEMA_CWD: '' },
    limits: { cpus: 1, memoryMb: 256, pids: 64, homeMb: 32 }, deadlineAt: Date.now() + 2 * 3600_000 });
  const pidId = String(process.pid).padStart(8, '0').slice(-8);
  const orphanId = `orphan${pidId}000000`, otherId = `others${pidId}000000`;
  const other = leftBy(`other-${process.pid}`);
  const madeOrphan = await leftBy(`test-${process.pid}`).create(spec(orphanId));
  const madeOther = await other.create(spec(otherId));
  ok(madeOrphan.ok && madeOther.ok, 'two workspaces left before the runner starts: one of its instance, one of another');
  const running = startRunner(
    { PORT: '0', NOEMA_RUNNER_SECRET: SECRET, NOEMA_RUNNER_INSTANCE: `test-${process.pid}`, NOEMA_RUNNER_BACKEND: 'docker', NOEMA_RUNNER_DOCKER_RUNTIME: runtime, NOEMA_RUNNER_IMAGES: `ws-workspace=${IMAGE}` },
    { log: () => undefined },
  );
  const url = `http://127.0.0.1:${await running.port}`;
  const exists = id => sh('docker', ['ps', '-aq', '--filter', `name=noema-ws-${id}`]).stdout.trim() !== '';
  ok(await until(() => !exists(orphanId), 20_000), 'what this instance left is removed at start (R2)');
  await sleep(500);
  ok(exists(otherId), 'another instance’s workspace stays');
  await other.remove(otherId);
  const runner = workspacesHttp({ url, secret: SECRET, now: Date.now });
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => Math.random().toString(36).slice(2) });
  let n = 0;
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => `op${++n}` });
  handleWorkspaceOperations(bus, { runner, tickets, transact: memoryTenancy(memoryOutbox(Date.now)).transact, now: Date.now, newId: () => `ev${++n}` });
  const upgrade = terminalProxy({ tickets, connect: runnerTerminal({ url, secret: SECRET, now: Date.now }), origins: [] });
  const api = http.createServer((q, s) => s.writeHead(404).end());
  api.on('upgrade', (req, socket, head) => { if (!upgrade(req, socket, head)) socket.destroy(); });
  await new Promise(r => api.listen(0, '127.0.0.1', r));
  const apiPort = api.address().port;
  const me = { principal: { id: 'learner-one', kind: 'learner', scopes: ['code:write'] } };
  const owner = ownerKey('learner-one');
  const task = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/activities_examples/git-first-commit/task.json'), 'utf8'));
  const files = Object.entries(task.workspace.files || {}).map(([p, text]) => ({ path: p, text }));
  const terminal = async p => {
    const r = await clientHandshake(upgradeVia(h => http.request({ host: '127.0.0.1', port: apiPort, path: p + '&cols=100&rows=30', headers: h, agent: false })));
    if (!('socket' in r)) throw new Error('refused: ' + r.status + ' ' + r.body);
    const conn = new WsConn(r.socket, { role: 'client', maxBytes: 1 << 20, head: r.head });
    const seen = { text: '', messages: [] };
    conn.onMessage(m => { if (m.kind === 'binary') seen.text += m.bytes.toString('utf8'); else seen.messages.push(JSON.parse(m.text)); });
    return { conn, seen, type: async (line, want) => { conn.sendBinary(Buffer.from(line + '\r')); return until(() => want.test(seen.text)); } };
  };
  try {
    const t0 = Date.now();
    const opened = await bus.call('code.open_workspace', { activityId: 'git-first-commit', image: task.workspace.image, files, cwd: task.workspace.cwd }, me);
    ok(opened.ok, `open: ${opened.ok ? `${Date.now() - t0} ms` : opened.error.code + ' ' + opened.error.message}`);
    if (!opened.ok) throw new Error('no workspace');
    const ws = opened.value.data.workspace;
    const t = await terminal(opened.value.data.path);
    ok(await until(() => /learner@ws:~\/project\$ $/.test(t.seen.text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''))), 'the prompt, in the task’s folder: ' + JSON.stringify(t.seen.text.slice(-60)));
    ok(await t.type('git init', /Initialized empty Git repository/), 'git init');
    ok(await t.type('git add README.md && git commit -q -m "First commit" && echo done-$((6*7))', /done-42/), 'git add, git commit');
    ok(await t.type('git status', /nothing to commit, working tree clean/), 'git status: clean');
    ok(await t.type('curl --version; getent hosts example.com || echo no-net', /no-net/) && /curl: command not found/.test(t.seen.text), 'no curl, no network');
    const tool = terminalTool({ runner, now: Date.now });
    const snap = await tool.observe({ environment: 'workspace', scope: ws.id, owner });
    ok(snap.ok, 'the probe: ' + (snap.ok ? JSON.stringify(snap.value.data.git) : snap.error.message));
    if (snap.ok) {
      const report = tool.check(task.checks, snap.value);
      ok(report.ok && report.value.passed && report.value.results.every(r => r.ok), 'every check of the task passes: ' + JSON.stringify(report.ok ? report.value.results.map(r => [r.id, r.ok]) : report));
      const hist = snap.value.data.history;
      ok(Array.isArray(hist) && hist.some(h => h.command === 'git init' && h.exit === 0 && h.cwd === 'project'), 'the history keeps the command, its exit code and its folder: ' + JSON.stringify(hist).slice(0, 400));
    }
    t.conn.socket.destroy();
    const again = await bus.call('code.open_workspace', { activityId: 'git-first-commit', workspaceId: ws.id }, me);
    ok(again.ok && again.value.data.workspace.id === ws.id, 'Reconnect: the same workspace');
    const t2 = await terminal(again.value.data.path);
    ok(await until(() => t2.seen.text.includes('done-42')), 'the scrollback comes back');
    ok(await t2.type('git log --oneline | wc -l', /\b1\r?\n/), 'the same files');
    t2.conn.close(1000, '');
    // Restart workspace: close it, open a new one: the task's files again, nothing the learner made
    await bus.call('code.close_workspace', { workspaceId: ws.id }, me);
    const fresh = await bus.call('code.open_workspace', { activityId: 'git-first-commit', image: task.workspace.image, files, cwd: task.workspace.cwd }, me);
    ok(fresh.ok && fresh.value.data.workspace.id !== ws.id, 'Restart: a new workspace');
    const snap2 = fresh.ok ? await tool.observe({ environment: 'workspace', scope: fresh.value.data.workspace.id, owner }) : null;
    ok(snap2 && snap2.ok && snap2.value.data.git.repos.length === 0 && snap2.value.data.files.some(f => f.path === 'project/README.md'), 'Restart: the task’s files, no repository');
    const theirs = await tool.observe({ environment: 'workspace', scope: fresh.value.data.workspace.id, owner: ownerKey('someone-else') });
    ok(!theirs.ok && theirs.error.code === 'workspace.closed', 'another person’s probe: workspace.closed');
    // flow control (review R1): `yes` in the terminal and a browser that stops reading: the shell waits, the runner (this
    // process) does not buffer what it prints; Ctrl-C still reaches the shell, and once the browser reads again it is usable
    const fr = await bus.call('code.open_workspace', { activityId: 'git-first-commit', workspaceId: fresh.value.data.workspace.id }, me);
    const t3 = await terminal(fr.value.data.path);
    ok(await t3.type('echo ready-$((3*3))', /ready-9/), 'a terminal for the flood');
    let flooded = 0;
    t3.conn.socket.on('data', b => { flooded += b.length; });
    t3.conn.sendBinary(Buffer.from('yes "$(printf %4000s | tr " " y)"\r')); // long lines: as fast as the box prints
    ok(await until(() => flooded > 1 << 20, 10_000), 'yes prints: ' + flooded + ' bytes');
    t3.conn.socket.pause(); // the browser stops reading
    await sleep(1000);
    const rss0 = process.memoryUsage().rss;
    let rssMax = rss0;
    for (let i = 0; i < 25; i++) { await sleep(200); rssMax = Math.max(rssMax, process.memoryUsage().rss); }
    const grew = rssMax - rss0;
    ok(grew < 16 * 1024 * 1024, `the runner’s memory stays bounded while nobody reads: grew ${(grew / 1048576).toFixed(1)} MB in 5 s`);
    t3.conn.sendBinary(Buffer.from('\x03'));
    t3.conn.socket.resume();
    await sleep(500);
    t3.seen.text = '';
    ok(await t3.type('echo after-$((6*7))', /after-42/), 'Ctrl-C reached the shell and the terminal answers again');
    t3.conn.close(1000, '');
    // review 2 S2 (the reviewer's inflood.mjs): input to a program that reads none (sleep). The browser sends as fast as
    // its own socket takes it; once the TTY is full the runner reads the browser no more, so what it sent waits in the
    // sockets' buffers between (a few MB), not in the runner's memory (1.4 GB in 8 s before)
    const fi = await bus.call('code.open_workspace', { activityId: 'git-first-commit', workspaceId: fresh.value.data.workspace.id }, me);
    const t4 = await terminal(fi.value.data.path);
    ok(await t4.type('echo flood-$((5*5))', /flood-25/), 'a terminal for the input flood');
    t4.conn.sendBinary(Buffer.from('sleep 600\r'));
    await sleep(1000);
    const chunk = Buffer.alloc(32 * 1024, 0x61);
    let sent = 0, stop = false;
    const pump = () => { while (!stop) { sent += chunk.length; if (!t4.conn.sendBinary(chunk)) return; } };
    t4.conn.socket.on('drain', pump);
    // the TTY echoes what it takes (and drops what does not fit a line): that echo is the test's to forget, not the runner's
    require('v8').setFlagsFromString('--expose-gc');
    const gc = require('vm').runInNewContext('gc');
    t4.seen.text = '';
    gc();
    const in0 = process.memoryUsage().rss;
    let inMax = in0;
    pump();
    for (let i = 0; i < 40; i++) {
      await sleep(200);
      t4.seen.text = '';
      if (i % 5 === 4) { gc(); inMax = Math.max(inMax, process.memoryUsage().rss); }
    }
    stop = true;
    const inGrew = inMax - in0;
    // before the fix the runner took 1.4 GB in 8 s and grew 1.7 GB; now it takes what the TTY takes (gVisor's echoes and
    // drops some 6 MB/s) and holds no more than the sockets' buffers
    ok(sent < 256 * 1024 * 1024 && inGrew < 96 * 1024 * 1024,
      `input to a shell that reads none: ${(sent / 1048576).toFixed(1)} MB taken in 8 s (as fast as the TTY takes it), the process grew ${(inGrew / 1048576).toFixed(1)} MB`);
    t4.conn.socket.destroy();
    await bus.call('code.close_workspace', { workspaceId: fresh.value.data.workspace.id }, me);
  } finally {
    await running.close();
    api.close();
  }
  await sleep(500);
  const left = sh('docker', ['ps', '-aq', '--filter', 'label=noema.run/kind=workspace', '--filter', `label=noema.run/runner=test-${process.pid}`]).stdout.trim();
  ok(left === '', 'every workspace container removed' + (left ? ': ' + left : ''));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
