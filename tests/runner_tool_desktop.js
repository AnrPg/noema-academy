/* What tests/runner_blender.js and tests/runner_wireshark.js share (docs/adr/072 "Phase 5: Blender and Wireshark"): a
   published desktop task of a phase 5 image run end to end on a real Docker Engine under gVisor, with the real runner and
   the API's pieces in this process:
   • the image: built from this tree (the desktop first, then the program FROM it: noema-run-desktop:local,
     noema-run-<id>:local) unless NOEMA_TEST_<ID>_IMAGE names one already built;
   • a packs server on the loopback, routed as NOEMA_PACKS_URL is: <base>/<publisher>/<subject>.json (the published pack)
     and <base>/<publisher>/<subject>/tool-files/<sha256> (its blobs), read by the API's own adapters (publicToolTasks,
     publicToolFiles);
   • the runner (docker backend, runsc), code.open_workspace over its signed HTTP adapter (NOEMA_RUNNER_DESKTOPS published),
     code.stream_ticket and the API's stream proxy (KasmVNC), learn.check_tool_task with the tool registry of api.ts.
   Not a test by itself: node tests/runner_blender.js, node tests/runner_wireshark.js. */
const cp = require('child_process'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; return !!c; };
const failures = () => fails;
const sh = (cmd, args, o = {}) => cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 1_800_000, maxBuffer: 64 << 20, ...o });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15_000, every = 50) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await f()) return true; await sleep(every); }
  return !!(await f());
};
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

/** the docker daemon and its runtime; null (with a message) when none answers */
function docker(name) {
  if (sh('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) {
    console.log(`${name}: skipped — no Docker daemon answers (start one: sudo -n dockerd >/tmp/dockerd.log 2>&1 &)`);
    return null;
  }
  const runtimes = sh('docker', ['info', '--format', '{{json .Runtimes}}']).stdout || '';
  const runtime = /"runsc"/.test(runtimes) ? 'runsc' : '';
  console.log(`${name}: runtime ${runtime || 'runc (no gVisor here)'}`);
  return { runtime };
}

/** the image of `id` (blender, wireshark): NOEMA_TEST_<ID>_IMAGE, or built here FROM this tree's desktop */
function image(id) {
  const given = process.env[`NOEMA_TEST_${id.toUpperCase()}_IMAGE`];
  if (given) return given;
  const common = ['build', '-q'];
  const ca = process.env.NOEMA_BUILD_CA;
  if (ca) common.push('--secret', `id=build-ca,src=${ca}`, '--network', 'host');
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY']) if (process.env[k]) common.push('--build-arg', `${k}=${process.env[k]}`);
  for (const [img, args] of [
    ['noema-run-desktop:local', ['cloud/runner/images/desktop']],
    [`noema-run-${id}:local`, ['--build-arg', 'BASE=noema-run-desktop:local', `cloud/runner/images/${id}`]],
  ]) {
    const t0 = Date.now();
    const built = sh('docker', [...common, '-t', img, ...args], { cwd: ROOT });
    ok(built.status === 0, `docker build ${img} (${Math.round((Date.now() - t0) / 1000)} s)` + (built.status === 0 ? '' : ': ' + built.stderr.slice(-800)));
    if (built.status !== 0) process.exit(1);
  }
  return `noema-run-${id}:local`;
}

/** a packs server on the loopback: put(path, bytes) serves a file at <base>/<path>; `asked` lists the paths asked for */
async function packsServer() {
  const files = new Map();
  const asked = [];
  const srv = http.createServer((q, s) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/packs\//, '');
    asked.push(p);
    const b = files.get(p);
    if (!b) return s.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}');
    s.writeHead(200, { 'content-length': String(b.length), etag: `"${sha256(b).slice(0, 16)}"` }).end(b);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return {
    base: `http://127.0.0.1:${srv.address().port}/packs`,
    put: (p, b) => files.set(p, Buffer.isBuffer(b) ? b : Buffer.from(typeof b === 'string' ? b : JSON.stringify(b))),
    asked,
    close: () => srv.close(),
  };
}

/** a published pack with one tool task (the registry {format, items} that tools/noema_lib.py builds) */
const packOf = (subject, task) => ({
  id: subject, version: '1.0.0', title: subject,
  activities: { format: 1, items: [{ runtime: 'tool-task@1', steps: [], ...task }] },
});

/** the runner and the API's pieces in this process, for the image `id` (its reference `ref`) and the packs at `packsBase` */
async function compose({ id, ref, runtime, packsBase }) {
  const imp = p => import(path.join(ROOT, p));
  const { startRunner } = await imp('src/composition/runner-node.ts');
  const { workspacesHttp, runnerStream } = await imp('src/adapters/runner-http/workspaces-http.ts');
  const { streamProxy } = await imp('src/composition/api-stream.ts');
  const { createTickets } = await imp('src/features/code-runner/application/ticket.ts');
  const { handleWorkspaceOperations } = await imp('src/features/code-runner/application/workspace-ops.ts');
  const { handleToolTaskOperations } = await imp('src/features/tool-tasks/application/check.ts');
  const { createToolRegistry } = await imp('src/composition/tool-tasks.ts');
  const { publicToolTasks } = await imp('src/adapters/storage/public-tool-tasks.ts');
  const { publicToolFiles } = await imp('src/adapters/storage/public-tool-files.ts');
  const { createOperationBus } = await imp('src/features/platform/application/operation-bus.ts');
  const { defaultRegistry } = await imp('src/contracts/operations/index.ts');
  const { memoryOutbox } = await imp('src/adapters/memory/dispatch.ts');
  const { memoryTenancy } = await imp('src/adapters/memory/tenancy.ts');
  const { WsConn, clientHandshake, upgradeVia } = await imp('src/adapters/websocket/websocket.ts');
  const { ownerKey } = await imp('src/contracts/workspaces.ts');

  const SECRET = `runner-${id}-test-only-`.padEnd(48, 'q');
  const instance = `test-${id}-${process.pid}`;
  const running = startRunner(
    { PORT: '0', NOEMA_RUNNER_SECRET: SECRET, NOEMA_RUNNER_INSTANCE: instance, NOEMA_RUNNER_BACKEND: 'docker', NOEMA_RUNNER_DOCKER_RUNTIME: runtime,
      NOEMA_RUNNER_IMAGES: `ws-${id}=${ref}` },
    { log: () => undefined },
  );
  const url = `http://127.0.0.1:${await running.port}`;
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => Math.random().toString(36).slice(2) });
  let n = 0;
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => `op${++n}` });
  const runner = workspacesHttp({ url, secret: SECRET, now: Date.now });
  // the API's own adapters of the public bucket (api.ts packsFrom, toolFilesFrom), on the packs server
  const fetchOf = async (u, init) => {
    const r = await fetch(u, { ...(init.signal ? { signal: init.signal } : {}), ...(init.headers ? { headers: init.headers } : {}), redirect: 'error' });
    return { status: r.status, header: h => r.headers.get(h), body: r.body, text: () => r.text() };
  };
  const published = publicToolTasks({ baseUrl: packsBase, fetch: fetchOf });
  const transact = memoryTenancy(memoryOutbox(Date.now)).transact;
  handleWorkspaceOperations(bus, {
    runner, tickets, transact, now: Date.now, newId: () => `ev${++n}`,
    published, toolFiles: publicToolFiles({ baseUrl: packsBase, fetch: fetchOf }), sleep,
    // the deployment's default (the owner's rule): desktops only for a task of a published course
    desktops: 'published',
  });
  handleToolTaskOperations(bus, {
    tools: createToolRegistry({ fetch: () => { throw new Error('no network here'); }, now: Date.now, workspaces: runner }),
    transact, now: Date.now, newId: () => `ev${++n}`, published, deadlineMs: 25_000,
  });
  const upgrade = streamProxy({ tickets, connect: runnerStream({ url, secret: SECRET, now: Date.now }), origins: [] });
  const api = http.createServer((q, s) => s.writeHead(404).end());
  api.on('upgrade', (req, socket, head) => { if (!upgrade(req, socket, head)) socket.destroy(); });
  await new Promise(r => api.listen(0, '127.0.0.1', r));
  const apiPort = api.address().port;
  const me = { principal: { id: 'learner-one', kind: 'learner', scopes: ['code:write', 'learn:write'] } };
  const stream = async (p, protocols) => {
    const r = await clientHandshake(upgradeVia(h => http.request({ host: '127.0.0.1', port: apiPort, path: p, headers: h, agent: false })), protocols ? { protocols } : {});
    if (!('socket' in r)) throw new Error('refused: ' + r.status + ' ' + r.body);
    const conn = new WsConn(r.socket, { role: 'client', maxBytes: 64 << 20, head: r.head });
    const got = { bytes: Buffer.alloc(0) };
    conn.onMessage(m => { if (m.kind === 'binary') got.bytes = Buffer.concat([got.bytes, m.bytes]); });
    return { conn, got, protocol: r.protocol };
  };
  return {
    bus, me, runner, owner: ownerKey(me.principal.id), instance, stream,
    async close() { await running.close(); api.close(); },
  };
}

/** KasmVNC through the API's stream proxy, as the app's noVNC client (src/adapters/stream/kasmvnc.ts) speaks it: the RFB
    handshake, SetEncodings (Raw and ExtendedDesktopSize), full framebuffer updates in the server's pixel format; the first
    update is measured as it comes (`before`), then the session is resized to the viewer's box (resizeSession: SetDesktopSize
    1280×720, as a browser box does) and updates are asked until one is lit (not all black, more than 8 colours) or `ms`
    pass → { ms, w, h, bpp, colours, nonBlack, before: {colours, nonBlack}, timedOut? }. `o.beforeMs`: how long the frame
    before any resize may take to light up (incremental updates are asked until then; review W8 of phase 5: the program's
    first paint must reach the screen without a resize) */
async function firstFrame(c, ws, ms = 60_000, o = {}) {
  const t0 = Date.now();
  const tk = await c.bus.call('code.stream_ticket', { workspaceId: ws, purpose: 'kasmvnc' }, c.me);
  if (!tk.ok) throw new Error('no KasmVNC ticket: ' + tk.error.code);
  const vnc = await c.stream(tk.value.data.path, ['binary']);
  const take = async (len, what, wait = 15_000) => {
    if (!(await until(() => vnc.got.bytes.length >= len, wait, 10))) throw new Error(`no ${what}: ${vnc.got.bytes.length} of ${len} bytes`);
    const b = vnc.got.bytes.subarray(0, len); vnc.got.bytes = vnc.got.bytes.subarray(len); return b;
  };
  try {
    if ((await take(12, 'greeting')).toString('latin1') !== 'RFB 003.008\n') throw new Error('not RFB 003.008');
    vnc.conn.sendBinary(Buffer.from('RFB 003.008\n'));
    const types = [...(await take((await take(1, 'security types'))[0], 'security list'))];
    if (!types.includes(1)) throw new Error('no security None: ' + types);
    vnc.conn.sendBinary(Buffer.from([1]));
    if ((await take(4, 'security result')).readUInt32BE(0) !== 0) throw new Error('security refused');
    vnc.conn.sendBinary(Buffer.from([1]));
    const init = await take(24, 'ServerInit');
    let w = init.readUInt16BE(0), h = init.readUInt16BE(2);
    const bpp = init[4], Bpp = bpp / 8;
    await take(init.readUInt32BE(20), 'name');
    // SetEncodings: Raw, ExtendedDesktopSize (-308)
    const enc = Buffer.alloc(12); enc[0] = 2; enc.writeUInt16BE(2, 2); enc.writeInt32BE(0, 4); enc.writeInt32BE(-308, 8);
    vnc.conn.sendBinary(enc);
    let screen = null;
    /** one FramebufferUpdate (other server messages skipped: Bell, ServerCutText) → its pixel statistics */
    // the first request is not incremental (the whole screen; KasmVNC answers it with the session's size first, and the
    // pixels on the next, incremental, request); later ones are incremental: an update comes when something changed, and
    // none within 5 s is an unchanged screen
    const update = async (incremental = 1) => {
      const req = Buffer.alloc(10); req[0] = 3; req[1] = incremental; req.writeUInt16BE(w, 6); req.writeUInt16BE(h, 8);
      vnc.conn.sendBinary(req);
      for (;;) {
        if (!(await until(() => vnc.got.bytes.length >= 1, 5_000, 10))) return { colours: 0, nonBlack: 0, pixels: 0 };
        const type = (await take(1, 'a server message'))[0];
        if (type === 2) continue; // Bell
        if (type === 3) { const t = await take(7, 'ServerCutText'); await take(t.readUInt32BE(3), 'cut text'); continue; }
        if (type !== 0) throw new Error(`server message ${type}`);
        break;
      }
      const head = await take(3, 'FramebufferUpdate');
      const colours = new Set();
      let nonBlack = 0, pixels = 0;
      for (let i = head.readUInt16BE(1); i > 0; i--) {
        const r = await take(12, 'rectangle');
        const rw = r.readUInt16BE(4), rh = r.readUInt16BE(6), e = r.readInt32BE(8);
        if (e === -308) {
          // ExtendedDesktopSize: the session's size and screens
          const n = (await take(4, 'screens'))[0];
          const sc = await take(16 * n, 'screen list');
          if (n) screen = { id: sc.readUInt32BE(0), flags: sc.readUInt32BE(12) };
          w = rw; h = rh;
          continue;
        }
        if (e !== 0) throw new Error(`encoding ${e}, not Raw`);
        const px = await take(rw * rh * Bpp, 'pixels', 30_000);
        pixels += rw * rh;
        for (let o = 0; o + Bpp <= px.length; o += Bpp * 7) {
          const v = Bpp === 4 ? px.readUInt32LE(o) & 0xffffff : px.readUIntLE(o, Bpp);
          if (v) nonBlack++;
          if (colours.size < 4096) colours.add(v);
        }
      }
      return { colours: colours.size, nonBlack, pixels };
    };
    const lit = f => f.nonBlack > 0 && f.colours > 8;
    let before = await update(0);
    for (let i = 0; i < 3 && !before.pixels; i++) before = await update();
    // the program's own paint, before any resize: an incremental update comes when something is drawn
    const until0 = Date.now() + (o.beforeMs ?? 0);
    while (!lit(before) && Date.now() < until0) {
      const next = await update();
      if (next.pixels) before = next.nonBlack >= before.nonBlack ? next : before;
    }
    if (lit(before)) return { ms: Date.now() - t0, w, h, bpp, ...before, before };
    // the viewer's box: SetDesktopSize (251) as noVNC's resizeSession sends it
    if (screen) {
      const sz = Buffer.alloc(24); sz[0] = 251; sz.writeUInt16BE(1280, 2); sz.writeUInt16BE(720, 4); sz[6] = 1;
      sz.writeUInt32BE(screen.id, 8); sz.writeUInt16BE(1280, 16); sz.writeUInt16BE(720, 18); sz.writeUInt32BE(screen.flags, 20);
      vnc.conn.sendBinary(sz);
    }
    let last = before;
    while (Date.now() - t0 < ms) {
      await sleep(500);
      last = await update();
      if (lit(last)) return { ms: Date.now() - t0, w, h, bpp, ...last, before, resized: !!screen };
    }
    return { ms: Date.now() - t0, w, h, bpp, ...last, before, resized: !!screen, timedOut: true };
  } finally {
    vnc.conn.close(1000, '');
  }
}

/** a command run in the workspace as the learner (uid 65532, in the home), as the learner's own terminal would */
const asLearner = (box, cmd, o = {}) =>
  sh('docker', ['exec', ...(o.input !== undefined ? ['-i'] : []), '-u', '65532:65532', '-w', '/home/learner', '-e', 'HOME=/home/learner', box, 'bash', '-c', cmd],
    { ...(o.input !== undefined ? { input: o.input } : {}), timeout: o.timeout ?? 180_000 });

/** the container's seals: runtime, user, read-only root, capabilities, network */
function seals(box, runtime) {
  const inspect = JSON.parse(sh('docker', ['inspect', box]).stdout || '[{}]')[0] || {};
  ok(inspect.HostConfig?.Runtime === (runtime || 'runc') || (!runtime && !inspect.HostConfig?.Runtime), `the runtime is ${inspect.HostConfig?.Runtime}`);
  ok(inspect.HostConfig?.ReadonlyRootfs === true && inspect.Config?.User === '65532:65532' && (inspect.HostConfig?.CapDrop || []).includes('ALL'),
    `read-only root, user ${inspect.Config?.User}, no capabilities`);
  const nets = Object.keys(inspect.NetworkSettings?.Networks || {});
  ok(inspect.HostConfig?.NetworkMode === 'none' || nets.every(x => x === 'none'), `no network: NetworkMode ${inspect.HostConfig?.NetworkMode} (${nets.join(', ')})`);
  const id = asLearner(box, 'id -u; getent hosts example.com && echo dns; (exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo tcp; echo done');
  ok(/^65532\s+done$/.test(id.stdout.trim()), `the learner is uid 65532 and reaches nothing outside (no DNS, no TCP): ${JSON.stringify(id.stdout.trim())}`);
  return inspect;
}

/** what a check answered, in one line */
const told = r => r.ok
  ? `passed ${r.value.data.passed}, score ${r.value.data.score}, ${r.value.data.detail}`
  : `${r.error.code} ${r.error.message}`.slice(0, 300);

/** the workspace containers this test's runner left */
const leftovers = instance => sh('docker', ['ps', '-aq', '--filter', 'label=noema.run/kind=workspace', '--filter', `label=noema.run/runner=${instance}`]).stdout.trim();

module.exports = { ROOT, ok, failures, sh, sleep, until, sha256, docker, image, packsServer, packOf, compose, firstFrame, asLearner, seals, told, leftovers };
