/* Desktop workspaces on a real Docker Engine under gVisor (docs/adr/072 "Phase 4c: streamed programs"):
   • builds the desktop image (cloud/runner/images/desktop, tagged noema-run-desktop:local) unless NOEMA_TEST_DESKTOP_IMAGE
     names one already built;
   • an internal Docker network (no route out) with coturn 4.19.2 on it, as the desktops' stream network;
   • the Workspaces contract against the Docker adapter with the desktop image (its tunnel to KasmVNC's web server);
   • the runner service (docker backend, runsc) and the API's pieces in this process: code.open_workspace (kind desktop) on
     the bus over the signed HTTP adapter, code.stream_ticket, the API's stream proxy (src/composition/api-stream.ts):
       – KasmVNC: through API ⇄ runner ⇄ tunnel ⇄ KasmVNC's WebSocket, the RFB handshake to the end (version, security
         None, ServerInit with the screen's size) and a first framebuffer update: pixels come;
       – Selkies: its signalling WebSocket the same way: HELLO, then the desktop's SDP offer, whose candidates are on the
         one UDP port 59000;
   • code.stream_ice's TURN REST credentials against the real coturn: an allocation relays to a peer in the desktops'
     range; a wrong password and a peer outside (8.8.8.8) are refused;
   • the desktop reaches nothing outside (no DNS, no TCP to the internet);
   • every container is removed at the end, and the network.
   Skipped, with a message, when no Docker daemon answers. Run: node tests/runner_desktop.js */
const cp = require('child_process'), path = require('path'), http = require('http');
const ROOT = path.resolve(__dirname, '..');

if (!process.features.typescript) {
  const r = cp.spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const sh = (cmd, args, o = {}) => cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 900_000, ...o });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await sleep(50); } return f(); };
const COTURN = 'coturn/coturn:4.19.2@sha256:ccdbc51e6f072130b0fc9eebda21f8d026d0a25581746c52557e887818011a3f';
const NET = 'noema-desktop-test', SUBNET = '172.31.251', TURN_IP = `${SUBNET}.2`, PEER_IP = `${SUBNET}.3`;

(async () => {
  if (sh('docker', ['version', '--format', '{{.Server.Version}}']).status !== 0) {
    console.log('runner_desktop: skipped — no Docker daemon answers (start one: sudo -n dockerd >/tmp/dockerd.log 2>&1 &)');
    return;
  }
  const runtimes = sh('docker', ['info', '--format', '{{json .Runtimes}}']).stdout || '';
  const runtime = /"runsc"/.test(runtimes) ? 'runsc' : '';
  console.log(`runner_desktop: runtime ${runtime || 'runc (no gVisor here)'}`);

  let IMAGE = process.env.NOEMA_TEST_DESKTOP_IMAGE || '';
  if (!IMAGE) {
    IMAGE = 'noema-run-desktop:local';
    console.log('the desktop image');
    const args = ['build', '-q', '-t', IMAGE];
    const ca = process.env.NOEMA_BUILD_CA;
    if (ca) args.push('--secret', `id=build-ca,src=${ca}`, '--network', 'host');
    for (const k of ['HTTPS_PROXY', 'HTTP_PROXY']) if (process.env[k]) args.push('--build-arg', `${k}=${process.env[k]}`);
    const t0 = Date.now();
    const built = sh('docker', [...args, 'cloud/runner/images/desktop'], { cwd: ROOT });
    ok(built.status === 0, `docker build ${IMAGE} (${Math.round((Date.now() - t0) / 1000)} s)` + (built.status === 0 ? '' : ': ' + built.stderr.slice(-800)));
    if (built.status !== 0) process.exit(1);
  }
  const size = sh('docker', ['image', 'inspect', IMAGE, '--format', '{{.Size}}']).stdout.trim();
  console.log(`  image size: ${Math.round(Number(size) / 1e6)} MB uncompressed`);

  // the stream network: internal (no route out); coturn and a UDP echo peer on it, as the desktops' TURN server
  sh('docker', ['rm', '-f', 'noema-test-turn', 'noema-test-peer']);
  sh('docker', ['network', 'rm', NET]);
  ok(sh('docker', ['network', 'create', '--internal', '--subnet', `${SUBNET}.0/24`, NET]).status === 0, `the internal network ${NET}`);
  const TURN_SECRET = 'runner-desktop-test-only-turn-'.padEnd(48, 't');
  const conf = require('fs').readFileSync(path.join(ROOT, 'cloud/runner/k8s/components/turn/configmap.yaml'), 'utf8')
    .split('turnserver.conf: |\n')[1].split('\n').map(l => l.slice(4)).join('\n')
    .replace(/^allowed-peer-ip=.*$/m, `allowed-peer-ip=${SUBNET}.0-${SUBNET}.255`);
  const confFile = path.join(require('os').tmpdir(), `noema-turnserver-${process.pid}.conf`);
  require('fs').writeFileSync(confFile, conf);
  const turn = sh('docker', ['run', '-d', '--name', 'noema-test-turn', '--network', NET, '--ip', TURN_IP, '--read-only', '--tmpfs', '/var/tmp',
    '--user', '65534:65534', '--cap-drop', 'ALL', '--cap-add', 'NET_BIND_SERVICE', '--security-opt', 'no-new-privileges',
    '-v', `${confFile}:/etc/coturn/turnserver.conf:ro`, COTURN, '-c', '/etc/coturn/turnserver.conf', `--static-auth-secret=${TURN_SECRET}`]);
  ok(turn.status === 0, 'coturn (the component’s turnserver.conf) on the network' + (turn.status === 0 ? '' : ': ' + turn.stderr.slice(-300)));
  sh('docker', ['run', '-d', '--name', 'noema-test-peer', '--network', NET, '--ip', PEER_IP, '--entrypoint', 'turnutils_peer', COTURN, '-L', PEER_IP, '-p', '59000']);

  console.log('the Workspaces contract on Docker with the desktop image');
  const contract = sh(process.execPath, ['--test', '--experimental-strip-types', '--no-warnings', 'src/adapters/sandboxes/workspaces.test.ts'], {
    cwd: ROOT,
    env: { ...process.env, NOEMA_TEST_DESKTOP_IMAGE: IMAGE, NOEMA_TEST_RUNTIME: runtime },
  });
  const fail = /# fail (\d+)/.exec(contract.stdout);
  ok(contract.status === 0 && fail && fail[1] === '0' && /Workspaces contract: docker desktop/.test(contract.stdout),
    'workspaces.test.ts with the desktop on Docker (tunnel included)' + (contract.status === 0 ? '' : '\n' + contract.stdout.slice(-2500)));

  console.log('a learner on a desktop, through the API');
  const imp = p => import(path.join(ROOT, p));
  const { startRunner } = await imp('src/composition/runner-node.ts');
  const { workspacesHttp, runnerStream } = await imp('src/adapters/runner-http/workspaces-http.ts');
  const { streamProxy } = await imp('src/composition/api-stream.ts');
  const { createTickets } = await imp('src/features/code-runner/application/ticket.ts');
  const { handleWorkspaceOperations } = await imp('src/features/code-runner/application/workspace-ops.ts');
  const { createOperationBus } = await imp('src/features/platform/application/operation-bus.ts');
  const { defaultRegistry } = await imp('src/contracts/operations/index.ts');
  const { memoryOutbox } = await imp('src/adapters/memory/dispatch.ts');
  const { memoryTenancy } = await imp('src/adapters/memory/tenancy.ts');
  const { turnRest } = await imp('src/adapters/turn/rest.ts');
  const { WsConn, clientHandshake, upgradeVia } = await imp('src/adapters/websocket/websocket.ts');

  const SECRET = 'runner-desktop-test-only-'.padEnd(48, 'q');
  const running = startRunner(
    { PORT: '0', NOEMA_RUNNER_SECRET: SECRET, NOEMA_RUNNER_BACKEND: 'docker', NOEMA_RUNNER_DOCKER_RUNTIME: runtime,
      NOEMA_RUNNER_IMAGES: `ws-desktop=${IMAGE}`, NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK: NET },
    { log: () => undefined },
  );
  const url = `http://127.0.0.1:${await running.port}`;
  const tickets = createTickets({ secret: SECRET, now: Date.now, nonce: () => Math.random().toString(36).slice(2) });
  let n = 0;
  const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId: () => `op${++n}` });
  handleWorkspaceOperations(bus, {
    runner: workspacesHttp({ url, secret: SECRET, now: Date.now }), tickets,
    transact: memoryTenancy(memoryOutbox(Date.now)).transact, now: Date.now, newId: () => `ev${++n}`,
    turn: turnRest({ secret: TURN_SECRET, urls: [`turn:${TURN_IP}:3478?transport=udp`] }),
  });
  const upgrade = streamProxy({ tickets, connect: runnerStream({ url, secret: SECRET, now: Date.now }), origins: [] });
  const api = http.createServer((q, s) => s.writeHead(404).end());
  api.on('upgrade', (req, socket, head) => { if (!upgrade(req, socket, head)) socket.destroy(); });
  await new Promise(r => api.listen(0, '127.0.0.1', r));
  const apiPort = api.address().port;
  const me = { principal: { id: 'learner-one', kind: 'learner', scopes: ['code:write'] } };
  const stream = async (p, protocols) => {
    const r = await clientHandshake(upgradeVia(h => http.request({ host: '127.0.0.1', port: apiPort, path: p, headers: h, agent: false })), protocols ? { protocols } : {});
    if (!('socket' in r)) throw new Error('refused: ' + r.status + ' ' + r.body);
    const conn = new WsConn(r.socket, { role: 'client', maxBytes: 16 << 20, head: r.head });
    const got = { bytes: Buffer.alloc(0), texts: [] };
    conn.onMessage(m => { if (m.kind === 'binary') got.bytes = Buffer.concat([got.bytes, m.bytes]); else got.texts.push(m.text); });
    return { conn, got, protocol: r.protocol };
  };
  try {
    const t0 = Date.now();
    const opened = await bus.call('code.open_workspace', { activityId: 'desktop-demo', kind: 'desktop', image: 'desktop' }, me);
    ok(opened.ok, `open a desktop: ${opened.ok ? `${Date.now() - t0} ms, streams ${opened.value.data.streams}` : opened.error.code + ' ' + opened.error.message}`);
    if (!opened.ok) throw new Error('no desktop');
    const ws = opened.value.data.workspaceId;
    ok(JSON.stringify(opened.value.data.streams) === '["selkies","kasmvnc"]', 'both streams offered (TURN and the stream network are there)');
    const box = `noema-ws-${ws}`;
    const inspect = JSON.parse(sh('docker', ['inspect', box]).stdout || '[{}]')[0] || {};
    ok(inspect.HostConfig?.Runtime === (runtime || 'runc') || (!runtime && !inspect.HostConfig?.Runtime), `the runtime is ${inspect.HostConfig?.Runtime}`);
    ok(inspect.HostConfig?.ReadonlyRootfs === true && inspect.Config?.User === '65532:65532' && (inspect.HostConfig?.CapDrop || []).includes('ALL'), 'read-only root, user 65532, no capabilities');
    const ip = inspect.NetworkSettings?.Networks?.[NET]?.IPAddress || '';
    ok(ip.startsWith(SUBNET + '.'), `on the stream network only: ${Object.keys(inspect.NetworkSettings?.Networks || {}).join(', ')} ${ip}`);

    // KasmVNC: the whole RFB handshake through the proxy, then a framebuffer update
    const tk = await bus.call('code.stream_ticket', { workspaceId: ws, purpose: 'kasmvnc' }, me);
    ok(tk.ok, 'a KasmVNC ticket');
    const vnc = await stream(tk.value.data.path, ['binary']);
    ok(vnc.protocol === 'binary', `the sub-protocol KasmVNC chose comes back: ${vnc.protocol}`);
    ok(await until(() => vnc.got.bytes.length >= 12), `the RFB greeting: ${JSON.stringify(vnc.got.bytes.subarray(0, 12).toString('latin1'))}`);
    ok(vnc.got.bytes.subarray(0, 12).toString('latin1') === 'RFB 003.008\n', 'RFB 003.008');
    const take = async (len, what) => { const okk = await until(() => vnc.got.bytes.length >= len, 10_000); const b = vnc.got.bytes.subarray(0, len); vnc.got.bytes = vnc.got.bytes.subarray(len); if (!okk) throw new Error('no ' + what + ': ' + vnc.got.bytes.length); return b; };
    await take(12, 'greeting');
    vnc.conn.sendBinary(Buffer.from('RFB 003.008\n'));
    const nsec = (await take(1, 'security types'))[0];
    const types = [...(await take(nsec, 'security list'))];
    ok(types.includes(1), `security types offered: ${types} (1 = None: the tunnel is the only way in)`);
    vnc.conn.sendBinary(Buffer.from([1]));
    const result = (await take(4, 'security result')).readUInt32BE(0);
    ok(result === 0, 'security result OK');
    vnc.conn.sendBinary(Buffer.from([1])); // ClientInit: shared
    const init = await take(24, 'ServerInit');
    const w = init.readUInt16BE(0), h = init.readUInt16BE(2), nameLen = init.readUInt32BE(20);
    const name = (await take(nameLen, 'name')).toString('utf8');
    ok(w === 1280 && h === 800, `ServerInit: the screen is ${w}×${h}, "${name}"`);
    // FramebufferUpdateRequest (not incremental) of the whole screen → a FramebufferUpdate (type 0) with rectangles
    const req = Buffer.alloc(10); req[0] = 3; req[1] = 0; req.writeUInt16BE(w, 6); req.writeUInt16BE(h, 8);
    vnc.conn.sendBinary(req);
    ok(await until(() => vnc.got.bytes.length >= 4, 10_000) && vnc.got.bytes[0] === 0 && vnc.got.bytes.readUInt16BE(2) > 0,
      `a framebuffer update: ${vnc.got.bytes.length} bytes, ${vnc.got.bytes.length >= 4 ? vnc.got.bytes.readUInt16BE(2) : 0} rectangle(s)`);
    vnc.conn.close(1000, '');

    // Selkies 2.3.1: its signalling, through the proxy, as its own web client speaks it: HELLO client <JSON metadata>,
    // HELLO back, SESSION server, SESSION_OK <server peer>, then "<server peer> {"sdp":{"type":"offer",…}}", its candidates
    // on the one UDP port 59000
    const sk = await bus.call('code.stream_ticket', { workspaceId: ws, purpose: 'selkies' }, me);
    ok(sk.ok, 'a Selkies ticket');
    const sig = await stream(sk.value.data.path);
    sig.conn.sendText(`HELLO client ${JSON.stringify({ client_type: 'controller', display_id: 'primary', display_position: 'right', client_tab_id: 'runner-desktop-test', resume_key: 'runner-desktop-test' })}`);
    ok(await until(() => sig.got.texts.includes('HELLO'), 10_000), `Selkies answers HELLO: ${JSON.stringify(sig.got.texts.slice(0, 2)).slice(0, 200)}`);
    sig.conn.sendText('SESSION server');
    ok(await until(() => sig.got.texts.some(t => t.startsWith('SESSION_OK ')), 10_000), 'SESSION server → SESSION_OK');
    ok(await until(() => sig.got.texts.some(t => /"type":"offer"/.test(t)), 20_000), 'the desktop’s SDP offer (Selkies’ WebRTC pipeline started under gVisor)');
    const offerText = sig.got.texts.find(t => /"type":"offer"/.test(t)) || '';
    const offer = JSON.parse(offerText.slice(offerText.indexOf(' ') + 1)).sdp.sdp;
    const cands = offer.split(/\r?\n/).filter(l => l.startsWith('a=candidate:'));
    ok(cands.length > 0 && cands.every(c => / 59000 typ /.test(c)) && cands.some(c => c.includes(ip)),
      `its candidates are on ${ip}:59000: ${cands.slice(0, 2).join(' | ').slice(0, 300)}`);
    sig.conn.close(1000, '');

    // the TURN credentials of code.stream_ice against the real coturn
    const ice = await bus.call('code.stream_ice', {}, me);
    ok(ice.ok && ice.value.data.iceTransportPolicy === 'relay', 'code.stream_ice');
    const s = ice.value.data.iceServers[0];
    const uclient = (user, pass, peer, port) => sh('docker', ['run', '--rm', '--network', NET, '--entrypoint', 'turnutils_uclient', COTURN,
      '-u', user, '-w', pass, '-e', peer, '-r', String(port), '-n', '5', '-m', '1', '-l', '100', TURN_IP], { timeout: 60_000 });
    const relayed = r => /start_mclient: tot_send_msgs=[1-9]\d*, tot_recv_msgs=[1-9]/.test(r.stdout + r.stderr) && /Total lost packets 0 \(/.test(r.stdout + r.stderr);
    const good = uclient(s.username, s.credential, PEER_IP, 59000);
    ok(relayed(good), 'coturn takes the credentials: messages relayed to a peer in the desktops’ range and back, none lost' +
      (relayed(good) ? '' : ': ' + (good.stdout + good.stderr).slice(-600)));
    const bad = uclient(s.username, 'wrong-password', PEER_IP, 59000);
    ok(/Cannot complete Allocation/.test(bad.stdout + bad.stderr), 'a wrong password: no allocation');
    const out = uclient(s.username, s.credential, '8.8.8.8', 53);
    ok(/error 403/.test(out.stdout + out.stderr), 'a peer outside the desktops’ range (8.8.8.8): 403, the TURN server is no way out');

    // the desktop reaches nothing outside
    const net = sh('docker', ['exec', box, 'bash', '-c', 'getent hosts example.com && echo dns; (exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo tcp; echo done']);
    ok(/^done\s*$/.test(net.stdout.trim()), 'the desktop: no DNS, no TCP to the internet');
    await bus.call('code.close_workspace', { workspaceId: ws }, me);
  } catch (e) {
    ok(false, String(e && e.stack || e));
  } finally {
    await running.close();
    api.close();
    sh('docker', ['rm', '-f', 'noema-test-turn', 'noema-test-peer']);
  }
  await sleep(800);
  const left = sh('docker', ['ps', '-aq', '--filter', 'label=noema.run/kind=workspace']).stdout.trim();
  ok(left === '', 'every workspace container removed' + (left ? ': ' + left : ''));
  ok(sh('docker', ['network', 'rm', NET]).status === 0, 'the network removed');
  require('fs').rmSync(confFile, { force: true });
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
