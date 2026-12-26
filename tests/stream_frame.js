/* tool-task@1's streamed-program screen in a real browser (desktop@1: src/runtimes/tool-task/desktop.ts, docs/TOOL_TASKS.md §20;
   the owner's picks 4 B "A floating pill over the picture; phone: view only" and 5 A "Settings › Advanced: three choices" with
   "Test my connection"):
     node tests/stream_frame.js        (needs `node tools/esbuild.mjs` and `node tools/i18n/build.js`; Playwright, chromium)
   A routed API (POST /v1/code/open-workspace, /v1/code/stream-ticket, /v1/code/stream-ice, /v1/code/close-workspace, /v1/code/stream-test,
   /v1/learn/check-tool-task) and the streams' WebSockets on the suite's own server (the `ws` package):
     · a fake Selkies signalling server: it refuses (ERROR), or relays to a second page that plays the desktop's side — an
       RTCPeerConnection with a canvas's video and the data channel "input" — so the real WebRTC client is exercised;
     · a fake KasmVNC: a tiny RFB 3.8 server (no security, a 64 × 40 frame buffer, one raw update) that records the client's
       messages.
   It checks:
     A Selkies refused → KasmVNC takes over: "Trying a compatible stream…", then Connected with the toast "Switched to a
       compatible stream" (ⓘ); build/vnc.js (noVNC) loaded only then, once; the pill (state, kind, Full screen, ⋮); a click
       reaches the program (an RFB PointerEvent); Esc in the picture keeps the task; full screen; the connection lost →
       "Connection lost", reconnects by itself (KasmVNC again, no second try of Selkies); Check my work → desktop@1, scope;
     B Selkies works (auto): no toast, Connected, the delay in ms; mouse and keys reach the data channel ("m,…", "kd,…");
     C a forced KasmVNC (Settings) never asks for a Selkies ticket; a forced Selkies that fails says so, with Stream settings;
     D 320 px: the stream at once, view only (banner, chip, no input reaches the program), nothing scrolls sideways; a tablet
       (a touch screen, 1024 px) starts view only too and ⋮ › Use anyway lets its input through; a narrow window on a
       computer (600 px, a mouse) is not a phone: no view only (review R21);
     E Settings › Advanced (the piece's page in the host): three radio cards, picked → saved, Test my connection → Selkies
       blocked, KasmVNC works, what Auto will use; at 320 px nothing scrolls sideways;
    F the app: Settings has Advanced as its last item only where streamed programs are on (and not where the server opens
       no desktops, tools.desktops "off"); #/me/advanced saves the choice in the account's settings;
     G fresh TURN credentials before they expire (review R4; code.stream_ice answers credentials good a few seconds): the
       screen asks code.stream_ice again and restarts ICE in place (the desktop answers the browser's offer); a desktop that
       does not answer gets a fresh Selkies stream swapped in at its first picture, and later renewals go straight to that;
       the picture never shows Connection lost.
   Screenshots in $SHOTS (default /tmp/noema_shots): stream_*.png. */
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'build', 'vnc.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'esbuild.mjs')], { stdio: 'inherit' });
if (!fs.existsSync(path.join(ROOT, 'engine', 'i18n', 'en.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'i18n', 'build.js')], { stdio: 'inherit' });
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

/* ---------- a desktop task, in its pack form ---------- */
const TASK = {
  id: 'blender-mug', runtime: 'tool-task@1', stateVersion: 1, capabilities: ['state', 'events', 'result'],
  tool: 'desktop@1', environments: ['workspace'], title: 't.title', goal: 't.goal',
  workspace: { image: 'desktop', files: { 'mug/notes.txt': 'A mug 8 cm high.\n' }, cwd: 'mug' },
  steps: [
    { id: 'model', text: 's.model', hints: ['h.model'], checks: ['saved'] },
    { id: 'export', text: 's.export', hints: [], checks: ['exported'] },
  ],
  checks: [
    { id: 'saved', label: 'c.saved', path: 'files[path=mug/mug.blend]', op: 'exists' },
    { id: 'exported', label: 'c.exported', path: 'files[path=mug/mug.stl]', op: 'exists' },
  ],
  strings: { en: {
    't.title': 'Model a mug', 't.goal': 'Model a simple mug and save it.',
    's.model': 'Add a cylinder, scale it to 8 cm high and save the file as mug.blend.', 'h.model': 'Add › Mesh › Cylinder, then S and Z to scale.',
    's.export': 'Export the mug as mug.stl.', 'c.saved': 'mug.blend is saved', 'c.exported': 'mug.stl is exported',
  } },
};

const CSS = [...['engine/tokens.css', 'src/ui/styles/base.css'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')), require('./actp.js').css()].join('\n');
const js = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--');
const HOST = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>desktop task host</title>
<style>body{margin:0;padding:12px;font-family:var(--font);background:var(--bg);color:var(--ink)} .lesson{max-width:760px;margin:0 auto}
${CSS}</style><body><div class="lesson"><p>Lesson text before the task.</p><div id="box" class="act-box"></div><div id="adv"></div></div>
<script>window.NOEMA_CONFIG = { apiUrl: 'https://api.noema.test', activities: { 'tool-task@1': true } };
window.S = { settings: {} };
window.Noema = { account: { id: 'acc-1' }, subject: { id: 'blender-course' } };
</script>
<script>${js('engine/vendor/intl-messageformat.iife.js')}</script>
<script>${js('build/app.js')}</script>
<script>NoemaCore.cloud.token = function () { return Promise.resolve('tok-1'); };</script>
<script>${js('engine/i18n/en.js')}</script>
<script>${require('./actp.js').page()}
window.ACTP = ACTP;</script>
<script src="/build/runtimes.js"></script>
<script>
window.LOG = []; window.H = null; window.RT = null; window.SETTINGS = {};
var ITEMS = ${JSON.stringify({ [TASK.id]: TASK })};
var host = {
  t: function (k, v) { return NoemaI18n.t(k, v); },
  message: ACTP.out, setting: function (k) { return SETTINGS[k]; }, setSetting: function (k, v) { SETTINGS[k] = v; }, flags: function () { return {}; },
  warn: function () { console.warn.apply(console, arguments); }, now: function () { return Date.now(); }, check: ACTP.check,
  asset: function (p) { return '/engine/' + p; }, compute: null, items: function () { return ITEMS; }, expr: function () { return null; },
  loadedRuntime: function () { return null; }, config: function (k) { return (window.NOEMA_CONFIG || {})[k]; },
  num: function (n) { return String(n); }, simView: function () { return null; }, subject: function () { return 'blender-course'; }
};
window.READY = __noemaRuntimesPiece.plugins.find(function (p) { return p.manifest.id === 'tool-task@1'; }).entry().then(function (m) { window.RT = m.create(host); });
window.mount = function (act) {
  if (window.H) window.H.close();
  var box = document.getElementById('box'); box.innerHTML = '';
  window.H = RT.mount(box, { act: act, title: act.id,
    init: { activityId: act.id, locale: 'en', strings: act.strings.en, stateVersion: 1, state: null },
    onMessage: function (raw) { var r = ACTP.check(raw); LOG.push({ type: raw && raw.type, ok: r.ok, payload: raw && raw.payload }); },
    onFail: function (why) { LOG.push({ type: 'fail', why: why }); } });
  return true;
};
window.advanced = function () {
  var box = document.getElementById('adv'); box.innerHTML = '';
  return __noemaToolsPiece.advanced(box, { t: function (k, v) { return NoemaI18n.t(k, v); },
    settings: { get: function (k) { return SETTINGS[k]; }, set: function (k, v) { SETTINGS[k] = v; } } });
};
</script>`;

/* the desktop's side of Selkies: a canvas's video and the data channel "input" (a page of its own, driven by the suite) */
const PEER = `<!doctype html><meta charset="utf-8"><title>selkies peer</title><body><script>
window.INPUT = []; window.pc = null;
window.makeOffer = async function () {
  pc = new RTCPeerConnection({ iceServers: [] });
  var c = document.createElement('canvas'); c.width = 640; c.height = 400; document.body.append(c);
  var g = c.getContext('2d'), f = 0;
  setInterval(function () { g.fillStyle = '#2a2c32'; g.fillRect(0, 0, 640, 400); g.fillStyle = '#e8a656'; g.fillRect(100 + (f++ % 300), 150, 140, 100); }, 33);
  var s = c.captureStream(30); s.getTracks().forEach(function (t) { pc.addTrack(t, s); });
  var dc = pc.createDataChannel('input'); dc.onmessage = function (e) { INPUT.push(e.data); };
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise(function (r) { if (pc.iceGatheringState === 'complete') return r(); pc.onicegatheringstatechange = function () { if (pc.iceGatheringState === 'complete') r(); }; setTimeout(r, 3000); });
  return pc.localDescription.toJSON();
};
window.setAnswer = function (a) { return pc.setRemoteDescription(a); };
window.OFFERS = 0;
window.answerOffer = async function (o) {
  OFFERS++;
  await pc.setRemoteDescription(o);
  await pc.setLocalDescription(await pc.createAnswer());
  await new Promise(function (r) { if (pc.iceGatheringState === 'complete') return r(); pc.onicegatheringstatechange = function () { if (pc.iceGatheringState === 'complete') r(); }; setTimeout(r, 3000); });
  return pc.localDescription.toJSON();
};
window.addIce = function (c) { return pc.addIceCandidate(c).catch(function () {}); };
window.closePeer = function () { if (pc) pc.close(); };
</script>`;

const LOADS = {};
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/host.html' || u === '/peer.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return r.end(u === '/host.html' ? HOST : PEER); }
  if (['/build/runtimes.js', '/build/tools.js', '/build/vnc.js', '/build/terminal.js'].includes(u)) {
    LOADS[u] = (LOADS[u] || 0) + 1;
    r.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    return r.end(fs.readFileSync(path.join(ROOT, u.slice(1))));
  }
  r.writeHead(404); r.end('no');
});

/* ---------- the API and the streams, faked ---------- */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-expose-headers': '*' };
const API = { calls: [], n: 0, ws: null, closed: new Set(), selkies: 'error', kasm: 'rfb', rfb: [], signals: [], peer: null, iceLife: 600000, restart: 'answer', saved: null, checkError: null };
const wsId = () => ('dk' + String(++API.n).padStart(18, '0'));
async function routes(ctx) {
  await ctx.route('https://api.noema.test/**', async route => {
    const q = route.request();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const input = JSON.parse(q.postData() || '{}');
    const op = new URL(q.url()).pathname;
    API.calls.push({ op, input });
    const send = data => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
    const problem = (status, code) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/problem+json' }, body: JSON.stringify({ type: 'about:blank', title: code, status, code, detail: code, retryable: false }) });
    if (op === '/v1/code/open-workspace') {
      if (input.workspaceId && API.closed.has(input.workspaceId)) return problem(410, 'workspace.closed');
      const id = input.workspaceId || wsId();
      API.ws = id;
      return send({ workspace: { id, kind: 'desktop', streams: ['selkies', 'kasmvnc'] }, workspaceId: id, streams: ['selkies', 'kasmvnc'], reused: !!input.workspaceId });
    }
    const at = () => API.vnc;
    // the API's answers as the catalogue has them: a path on the API with the ticket in it (here an absolute ws:// address,
    // the suite's own server: the API's origin is a routed https one)
    const tk = (id, extra) => { const t = 'tk-' + API.calls.length; return send({ path: `${at()}/${input.purpose}/${id}?ticket=${t}`, ticket: t, expiresAt: Date.now() + 30000, purpose: input.purpose, workspaceId: API.ws || 'dk' + '0'.repeat(18), ...extra }); };
    if (op === '/v1/code/stream-ticket') return tk(input.workspaceId, {});
    if (op === '/v1/code/stream-test') return tk('test', { streams: ['selkies', 'kasmvnc'] });
    // G: a STUN server nobody answers (host candidates still connect the two pages) with credentials good API.iceLife
    if (op === '/v1/code/stream-ice') return send(API.iceLife < 600000 ? { iceServers: [{ urls: ['stun:127.0.0.1:9'] }], iceTransportPolicy: 'all', expiresAt: Date.now() + API.iceLife } : { iceServers: [], iceTransportPolicy: 'all', expiresAt: Date.now() + 600000 });
    if (op === '/v1/code/close-workspace') { API.closed.add(input.workspaceId); return send({ closed: true }); }
    if (op === '/v1/learn/check-tool-task') {
      // review P13: an image probe's refusal, with its reason
      // (review 2 P13: 'dependency.timeout:<reason>' is a timeout, with that reason or none)
      if (API.checkError) {
        const [code, reason] = API.checkError.startsWith('dependency.timeout:') ? API.checkError.split(':') : ['workspace.probe', API.checkError];
        return route.fulfill({ status: 502, headers: { ...CORS, 'content-type': 'application/problem+json' }, body: JSON.stringify({ type: 'about:blank', title: code, status: 502, code, detail: 'x', params: reason ? { reason } : {}, retryable: true }) });
      }
      const results = (input.assertions || []).map(a => ({ id: a.id, label: a.label ?? null, ok: true, weight: 1, found: 1 }));
      // Q2 A of phase 5: a program's check names the saved file it read (API.saved: {file, at?, problem?})
      return send({ score: 1, passed: true, detail: '', results, observedAt: new Date().toISOString(), assertionsFrom: 'device', ...(API.saved ? { saved: API.saved } : {}) });
    }
    return problem(404, 'state.not_found');
  });
}

/* Selkies' signalling: HELLO, then the desktop's offer (from the peer page), the client's answer and candidates back to it */
function selkiesServer(sock, req) {
  {
    // a message that comes after its test closed the peer page (a late candidate) is dropped, not a crash
    const ws = { send: t => sock.send(t), onMessage: f => sock.on('message', (d, bin) => { Promise.resolve(f(bin ? d : String(d))).catch(e => { if (!/closed/.test(String(e && e.message))) console.log('  ✗ the fake Selkies: ' + e); }); }) };
    const s = { url: new URL(req.url, 'ws://127.0.0.1'), got: [], open: true };
    sock.on('close', () => { s.open = false; });
    API.signals.push(s);
    ws.onMessage(async m => {
      const text = typeof m === 'string' ? m : Buffer.from(m).toString('utf8');
      s.got.push(text);
      if (text.startsWith('HELLO ')) {
        if (API.selkies === 'error') { ws.send('ERROR peer 0 not found'); return; }
        if (API.selkies === 'silent') return;
        ws.send('HELLO');
        return;
      }
      if (text === 'SESSION server') {
        ws.send('SESSION_OK 1');
        const offer = await API.peer.evaluate(() => window.makeOffer());
        ws.send('1 ' + JSON.stringify({ sdp: offer }));
        return;
      }
      // the client speaks to the desktop's peer as `1 {json}`
      if (!text.startsWith('1 ')) return;
      let msg = null; try { msg = JSON.parse(text.slice(2)); } catch { return; }
      // the browser's ICE restart: answered by the desktop's peer, or (API.restart 'ignore') never
      if (msg.sdp && msg.sdp.type === 'offer') {
        s.offers = (s.offers || 0) + 1;
        if (API.restart === 'answer') ws.send('1 ' + JSON.stringify({ sdp: await API.peer.evaluate(o => window.answerOffer(o), msg.sdp) }));
        return;
      }
      if (msg.sdp) await API.peer.evaluate(a => window.setAnswer(a), msg.sdp);
      else if (msg.ice) await API.peer.evaluate(c => window.addIce(c), msg.ice);
    });
  }
}

/* KasmVNC: a real WebSocket server (noVNC checks the browser's own WebSocket, which Playwright's routeWebSocket replaces in every page of the context):
   RFB 3.8, security None, 64 × 40, one raw update */
function rfbServer(sock, req) {
  {
    const ws = { send: b => sock.send(b), close: o => (o && o.code === 1006 ? sock.terminate() : sock.close((o && o.code) || 1000)), onClose: f => sock.on('close', f), onMessage: f => sock.on('message', (d, bin) => f(bin ? d : String(d))) };
    const c = { url: new URL(req.url, 'ws://127.0.0.1'), types: [], ws, open: true };
    API.rfb.push(c);
    if (API.kasm === 'close') { ws.close({ code: 1011 }); return; }
    let buf = Buffer.alloc(0), st = 'version';
    const W = 64, H = 40;
    ws.send(Buffer.from('RFB 003.008\n'));
    ws.onClose(() => { c.open = false; });
    ws.onMessage(m => {
      buf = Buffer.concat([buf, Buffer.isBuffer(m) ? m : Buffer.from(m)]);
      for (;;) {
        if (st === 'version') { if (buf.length < 12) return; buf = buf.subarray(12); ws.send(Buffer.from([1, 1])); st = 'sec'; continue; }
        if (st === 'sec') { if (buf.length < 1) return; buf = buf.subarray(1); ws.send(Buffer.from([0, 0, 0, 0])); st = 'init'; continue; }
        if (st === 'init') {
          if (buf.length < 1) return; buf = buf.subarray(1);
          const name = Buffer.from('noema-desktop');
          const si = Buffer.alloc(24 + name.length);
          si.writeUInt16BE(W, 0); si.writeUInt16BE(H, 2);
          Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]).copy(si, 4);
          si.writeUInt32BE(name.length, 20); name.copy(si, 24);
          ws.send(si); st = 'run'; continue;
        }
        // client messages: 0 SetPixelFormat (20), 2 SetEncodings (4 + 4n), 3 FBUpdateRequest (10), 4 KeyEvent (8), 5 PointerEvent (6), 6 CutText (8 + n)
        if (buf.length < 1) return;
        const t = buf[0];
        let len = { 0: 20, 3: 10, 4: 8, 5: 6, 150: 10, 248: 16, 251: 0 }[t];
        if (t === 2) { if (buf.length < 4) return; len = 4 + 4 * buf.readUInt16BE(2); }
        if (t === 6) { if (buf.length < 8) return; len = 8 + buf.readUInt32BE(4); }
        if (t === 251) { if (buf.length < 8) return; len = 8 + 16 * buf[6]; }
        if (len === undefined) { buf = Buffer.alloc(0); return; }
        if (buf.length < len) return;
        c.types.push(t);
        buf = buf.subarray(len);
        if (t === 3) {
          const px = Buffer.alloc(W * H * 4);
          for (let i = 0; i < W * H; i++) { px[i * 4] = 0x56; px[i * 4 + 1] = 0xa6; px[i * 4 + 2] = 0xe8; }
          const hd = Buffer.alloc(16);
          hd[0] = 0; hd.writeUInt16BE(1, 2); hd.writeUInt16BE(0, 4); hd.writeUInt16BE(0, 6); hd.writeUInt16BE(W, 8); hd.writeUInt16BE(H, 10); hd.writeInt32BE(0, 12);
          if (!c.sent) { c.sent = true; ws.send(Buffer.concat([hd, px])); }
        }
      }
    });
  }
}

const noSideways = p => p.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('.tt-fs, .tt-main, .tt-stepbar, .tt-foot, .tt-fs-top, .tt-advgroup, .ns-view')].every(e => !e || e.scrollWidth <= e.clientWidth + 1));
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const shot = async (p, name) => { await p.mouse.move(2, 2); await sleep(80); await p.screenshot({ path: SHOTS + name }); };
const pillText = p => p.evaluate(() => { const e = document.querySelector('.tt-pill'); return e && !e.hidden ? (e.getAttribute('aria-label') || '') + ' | ' + e.innerText : ''; });
const waitFor = (p, fn, arg, ms = 10000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const connected = (p, ms) => waitFor(p, () => { const e = document.querySelector('.tt-pill'); return !!e && !e.hidden && /Connected|Slow/.test(e.getAttribute('aria-label') + e.innerText) && document.querySelector('.tt-termover').hidden; }, null, ms);
const lastRfb = () => API.rfb[API.rfb.length - 1];
const opsOf = op => API.calls.filter(c => c.op === op);

async function open(ctx, base, settings = {}) {
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  if (process.env.DBG) p.on('console', m => console.log('    [page] ' + m.text()));
  await p.goto(base + '/host.html');
  await p.evaluate(() => window.READY);
  await p.evaluate(s => { Object.assign(window.SETTINGS, s); }, settings);
  await p.evaluate(a => window.mount(a), TASK);
  await p.waitForSelector('.tt-card');
  return { p, errs };
}
const start = async p => { await p.locator('.tt-card button', { hasText: 'Start task' }).click(); await p.waitForSelector('.tt-fs.tt-desk[role=dialog]'); };

async function fallback(browser, base) {
  console.log('A · Selkies refused → KasmVNC (1280 × 820)');
  API.selkies = 'error'; API.kasm = 'rfb';
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  const { p, errs } = await open(ctx, base);
  ok(/Model a mug/.test(await text(p, '.tt-card')) && /Workspace on our server/.test(await text(p, '.tt-card')), 'the card: the title and the workspace chip');
  ok(!LOADS['/build/vnc.js'], 'build/vnc.js is not loaded before the task opens');
  await start(p);
  ok(await connected(p, 15000), 'Selkies refused → KasmVNC → Connected');
  const o = opsOf('/v1/code/open-workspace')[0];
  ok(o && o.input.kind === 'desktop' && o.input.image === 'desktop' && o.input.cwd === 'mug' && o.input.files.some(f => f.path === 'mug/notes.txt'), 'workspace.open {kind: desktop} with the task’s image, files and folder');
  const tickets = opsOf('/v1/code/stream-ticket').map(c => c.input.purpose);
  ok(tickets.join(',') === 'selkies,kasmvnc' && API.signals[0] && /^HELLO client \{"client_type":"controller"/.test(API.signals[0].got[0] || ''), 'tickets for Selkies then KasmVNC; Selkies said HELLO client <meta>: ' + tickets.join(','));
  ok(/ticket=tk-/.test(API.signals[0].url.search) && /ticket=tk-/.test(lastRfb().url.search), 'each stream’s address carries its one-time ticket');
  ok(LOADS['/build/vnc.js'] === 1, 'build/vnc.js (noVNC) loaded once, when KasmVNC was needed');
  ok(/Switched to a compatible stream/.test(await text(p, '.tt-sttoast')) && await p.evaluate(() => !!document.querySelector('.tt-sttoast .tt-infob[data-tip*="KasmVNC"]')), 'the toast “Switched to a compatible stream”, its ⓘ says why');
  ok(await p.evaluate(() => !!document.querySelector('.tt-streambox .st-vnc canvas')), 'the picture is noVNC’s canvas');
  await p.hover('.tt-pill');
  const pt = await pillText(p);
  ok(/KasmVNC/.test(pt) && /Connected/.test(pt) && (await p.$('.tt-pill [data-k=full]')) && (await p.$('.tt-pill [data-k=menu]')), 'the pill: the state, opened on hover with the kind, Full screen and ⋮ — ' + pt.replace(/\s+/g, ' '));
  await shot(p, '/stream_desktop_fallback.png');
  // a click on the picture reaches the program
  const before = lastRfb().types.filter(t => t === 5).length;
  const cv = await p.$('.tt-streambox canvas');
  const bb = await cv.boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await sleep(300);
  ok(lastRfb().types.filter(t => t === 5).length > before, 'a click reaches the program (RFB PointerEvent)');
  await p.keyboard.press('Escape');
  ok(await p.evaluate(() => !!document.querySelector('.tt-fs')), 'Esc in the picture belongs to the program: the task stays');
  // the toast goes when dismissed
  await p.click('[data-k=toast-close]');
  ok(await p.evaluate(() => document.querySelector('.tt-sttoast').hidden), 'the toast can be dismissed');
  // the ⋮ menu
  await p.hover('.tt-pill');
  await p.click('.tt-pill [data-k=menu]');
  const mi = await p.$$eval('.tt-pill [role=menuitem]', b => b.map(x => x.textContent.trim()));
  ok(mi.includes('Reconnect') && mi.some(x => /Restart workspace/.test(x)), '⋮: Reconnect, Restart workspace… — ' + mi.join(' · '));
  await shot(p, '/stream_desktop_menu.png');
  await p.keyboard.press('Escape');
  // full screen
  await p.hover('.tt-pill');
  await p.click('.tt-pill [data-k=full]');
  ok(await waitFor(p, () => document.querySelector('.tt-stwrap').classList.contains('full') && !document.querySelector('[data-k=exit-full]').hidden, null, 3000), 'Full screen: the picture alone, with Exit full screen');
  await shot(p, '/stream_desktop_full.png');
  await p.click('[data-k=exit-full]');
  ok(await waitFor(p, () => !document.querySelector('.tt-stwrap').classList.contains('full'), null, 3000), 'Exit full screen');
  // the connection lost: Connection lost, then it reconnects by itself, with KasmVNC (no second Selkies)
  const nSel = opsOf('/v1/code/stream-ticket').filter(c => c.input.purpose === 'selkies').length;
  lastRfb().ws.close({ code: 1006 });
  ok(await waitFor(p, () => /Connection lost/.test(document.querySelector('.tt-termover').innerText), null, 5000), 'the stream lost: “Connection lost”, with Reconnect now');
  await shot(p, '/stream_desktop_lost.png');
  ok(await connected(p, 12000), 'it reconnects by itself after a few seconds');
  const re = opsOf('/v1/code/open-workspace').pop();
  ok(re.input.workspaceId === API.ws && opsOf('/v1/code/stream-ticket').filter(c => c.input.purpose === 'selkies').length === nSel, 'the same workspace, and KasmVNC straight away (Selkies is not tried again)');
  // Check my work
  await p.click('[data-k=foot-check]');
  ok(/files you saved/.test(await text(p, '.tt-checkarea')), 'the Check view says what Noema looks at');
  await p.click('.tt-checkarea [data-k=check]');
  await waitFor(p, () => /2 of 2|All/.test(document.querySelector('.tt-checkarea').innerText), null, 8000);
  const chk = opsOf('/v1/learn/check-tool-task').pop();
  ok(chk && chk.input.tool === 'desktop@1' && chk.input.environment === 'workspace' && chk.input.scope === API.ws, 'the check: desktop@1, environment workspace, the workspace as scope');
  ok(/mug.blend is saved/.test(await text(p, '.tt-checkarea')), 'the result list names the conditions');
  ok(!(await p.$('.tt-checkarea .tt-saved')), 'no “Checked … as saved at” line when the answer names no saved file');
  // Q2 A: “Checked <file> as saved at <time>” at the top of the result, shaded when that save is old; a file not saved yet says so
  const checkAgain = async () => {
    const n = opsOf('/v1/learn/check-tool-task').length;
    await p.click('.tt-checkarea [data-k=check]');
    for (let i = 0; i < 80 && opsOf('/v1/learn/check-tool-task').length === n; i++) await sleep(100);
    await sleep(150);
    await waitFor(p, () => !document.querySelector('.tt-checkarea .tt-live[aria-busy=true]') && !!document.querySelector('.tt-checkarea .tt-saved'), null, 8000);
    return { line: await text(p, '.tt-checkarea .tt-saved'), old: await p.evaluate(() => document.querySelector('.tt-checkarea .tt-saved').classList.contains('old')), tip: await p.evaluate(() => document.querySelector('.tt-checkarea .tt-saved .tt-infob')?.getAttribute('data-tip') || ''), lines: await p.evaluate(() => document.querySelectorAll('.tt-checkarea .tt-saved').length) };
  };
  API.saved = { file: 'mug/mug.blend', at: new Date(Date.now() - 60000).toISOString() };
  let sv = await checkAgain();
  ok(/^Checked mug\/mug\.blend as saved at .+\.$/.test(sv.line.trim()) && !sv.old && sv.lines === 1, 'a fresh save: one line “Checked mug/mug.blend as saved at …”, not shaded — ' + sv.line.trim());
  ok(/file on disk, not the program window/.test(sv.tip), 'its ⓘ says the check reads the saved file, not the window');
  await shot(p, '/stream_desktop_saved.png');
  // an old save is told in words too, not by the shading alone (review 2 Q7); a save of today names its time only
  const today = new Date();
  const earlier = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 5).getTime();
  API.saved = { file: 'mug/mug.blend', at: new Date(Math.min(earlier, Date.now() - 11 * 60000)).toISOString() };
  sv = await checkAgain();
  ok(/^Checked mug\/mug\.blend as saved (at|on) .+\. This save is over 10 minutes old: if you changed the file since, save it, then check again\.$/.test(sv.line.trim()) && sv.old, 'an old save: shaded, and its line says it is over 10 minutes old — ' + sv.line.trim());
  // review 2 Q8: a save of another day names its date and its time apart
  API.saved = { file: 'mug/mug.blend', at: new Date(Date.now() - 2 * 86400000).toISOString() };
  sv = await checkAgain();
  ok(/^Checked mug\/mug\.blend as saved on .+ at .+\. This save is over 10 minutes old/.test(sv.line.trim()) && sv.old, 'a save of another day: “… as saved on <date> at <time>.” — ' + sv.line.trim());
  API.saved = { file: 'mug/mug.blend', problem: 'missing' };
  sv = await checkAgain();
  ok(sv.line.trim() === 'We found no saved mug/mug.blend. Save it in the program, then check again.' && sv.old, 'no saved file: “We found no saved mug/mug.blend. Save it in the program, then check again.”');
  // review 2 P13: the other targets that could not be read get a line each
  API.saved = { file: 'mug/mug.blend', at: new Date(Date.now() - 60000).toISOString(), others: [{ file: 'big.blend', problem: 'too-big' }, { file: 'exports/x.pcapng', problem: 'not-read' }] };
  sv = await checkAgain();
  const others = await p.evaluate(() => [...document.querySelectorAll('.tt-checkarea .tt-saved')].map(e => e.textContent.trim()));
  ok(sv.lines === 3 && /^big\.blend is too large to check here/.test(others[1]) && /^There was no time to read exports\/x\.pcapng in this check/.test(others[2]), 'the other targets: “big.blend is too large…”, “There was no time to read exports/x.pcapng…” — ' + others.join(' | '));
  API.saved = null;
  // review P13: a probe whose output was cut is “too large to check”, never “save it again”; its other refusals say so
  const errorOf = async reason => {
    API.checkError = reason;
    const n = opsOf('/v1/learn/check-tool-task').length;
    await p.click('.tt-checkarea [data-k=check]');
    for (let i = 0; i < 80 && opsOf('/v1/learn/check-tool-task').length === n; i++) await sleep(100);
    await sleep(300);
    await waitFor(p, () => !document.querySelector('.tt-checkarea .tt-live[aria-busy=true]'), null, 8000);
    API.checkError = null;
    return (await text(p, '.tt-checkarea')).replace(/\s+/g, ' ');
  };
  let et = await errorOf('truncated');
  ok(/Your saved work is too large to check here/.test(et) && !/Save it again/.test(et), 'a cut probe output: “Your saved work is too large to check here…”');
  et = await errorOf('missing');
  ok(/Your saved work could not be checked on our server/.test(et), 'a probe that gave no line: “…could not be checked on our server…”, not “save it again”');
  // review 2 P13: a probe out of its time is the saved work taking long; any other timeout is the server's
  et = await errorOf('dependency.timeout:probe');
  ok(/Reading your saved work took too long/.test(et), 'a probe out of its time: “Reading your saved work took too long…”');
  et = await errorOf('dependency.timeout:');
  ok(/Our server took too long to answer this check/.test(et) && !/Reading your saved work/.test(et), 'another timeout: “Our server took too long to answer this check…”');
  await p.click('.tt-checkarea [data-k=check]');
  await waitFor(p, () => /All checks pass|2 of 2/.test(document.querySelector('.tt-checkarea').innerText), null, 8000);
  await shot(p, '/stream_desktop_check.png');
  await p.click('[data-k=to-program]');
  await p.click('[data-k=close]');
  ok(!(await p.$('.tt-fs')) && !opsOf('/v1/code/close-workspace').length, 'Back to the lesson closes the screen; the workspace stays');
  await sleep(300);
  ok(!lastRfb().open, 'and its stream is closed');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function selkies(browser, base) {
  console.log('B · Selkies works (auto)');
  API.selkies = 'peer';
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  API.peer = await ctx.newPage();
  await API.peer.goto(base + '/peer.html');
  const { p, errs } = await open(ctx, base);
  const nRfb = API.rfb.length;
  await start(p);
  ok(await connected(p, 15000), 'Selkies (WebRTC) → Connected');
  { const sg = API.signals[API.signals.length - 1].got; ok(sg[1] === 'SESSION server' && sg.slice(2).every(t => t.startsWith('1 {')), 'the signalling of Selkies 2.3: HELLO client, SESSION server, then everything addressed to the desktop’s peer — ' + JSON.stringify(sg.map(t => t.slice(0, 24)))); }
  ok(await p.evaluate(() => { const v = document.querySelector('.tt-streambox video'); return !!v && v.videoWidth === 640; }), 'the desktop’s video is drawn (640 × 400)');
  ok(API.rfb.length === nRfb && (await p.evaluate(() => document.querySelector('.tt-sttoast').hidden)), 'no KasmVNC, no toast');
  ok(await waitFor(p, () => /\d+ ms/.test(document.querySelector('.tt-pill').innerText), null, 6000), 'the pill shows the delay in ms — ' + (await pillText(p)).replace(/\s+/g, ' '));
  await p.hover('.tt-pill');
  ok(/Selkies/.test(await pillText(p)) && /frames a second|delay/.test(await pillText(p)), 'its tooltip: Selkies, the delay and frames a second');
  await shot(p, '/stream_desktop_selkies.png');
  const v = await (await p.$('.tt-streambox video')).boundingBox();
  await p.mouse.move(v.x + v.width / 2, v.y + v.height / 2);
  await p.mouse.down(); await p.mouse.up();
  await p.keyboard.press('a');
  await sleep(400);
  const input = await API.peer.evaluate(() => window.INPUT.slice());
  ok(input.some(x => /^m,\d+,\d+,1,0$/.test(x)) && input.some(x => /^m,\d+,\d+,0,0$/.test(x)), 'mouse down and up reach the data channel (m,x,y,1,0 · m,x,y,0,0)');
  ok(input.includes('kd,97') && input.includes('ku,97'), 'the key a reaches it as its keysym (kd,97 · ku,97)');
  await p.click('[data-k=close]');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
  API.peer = null;
}

async function forced(browser, base) {
  console.log('C · the setting forces a kind');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  API.selkies = 'error';
  let { p } = await open(ctx, base, { streamMode: 'kasmvnc' });
  const before = opsOf('/v1/code/stream-ticket').length;
  await start(p);
  ok(await connected(p, 15000), 'KasmVNC forced → Connected');
  ok(opsOf('/v1/code/stream-ticket').slice(before).every(c => c.input.purpose === 'kasmvnc') && (await p.evaluate(() => document.querySelector('.tt-sttoast').hidden)), 'no Selkies ticket, no toast');
  await p.click('[data-k=close]');
  await p.close();
  ({ p } = await open(ctx, base, { streamMode: 'selkies' }));
  await start(p);
  ok(await waitFor(p, () => /Selkies could not connect/.test(document.querySelector('.tt-termover').innerText), null, 15000), 'Selkies forced and refused: “Selkies could not connect on this network…”');
  ok(!!(await p.$('.tt-termover [data-k=retry]')), 'with Try again');
  await shot(p, '/stream_desktop_forced_failed.png');
  await ctx.close();
}

async function phone(browser, base) {
  console.log('D · 320 px: view only');
  API.selkies = 'peer';
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  await routes(ctx);
  API.peer = await ctx.newPage();
  await API.peer.goto(base + '/peer.html');
  const { p, errs } = await open(ctx, base);
  await start(p);
  ok(await connected(p, 15000), 'Connected at 320 px, at once');
  ok(/View only on a phone/.test(await text(p, '.tt-vobar')) && (await p.evaluate(() => !document.querySelector('.tt-vochip').hidden)), 'the banner and the View only chip');
  ok(await noSideways(p), 'nothing scrolls sideways at 320 px');
  const box = await p.evaluate(() => { const r = document.querySelector('.tt-stwrap').getBoundingClientRect(); return { w: r.width, h: r.height }; });
  ok(box.w <= 320 && box.h >= 150, 'the picture fills the width: ' + JSON.stringify(box));
  await shot(p, '/stream_320_viewonly.png');
  const v = await (await p.$('.tt-streambox video')).boundingBox();
  await p.touchscreen.tap(v.x + v.width / 2, v.y + v.height / 2);
  await p.mouse.click(v.x + v.width / 2, v.y + v.height / 2);
  await sleep(400);
  ok((await API.peer.evaluate(() => window.INPUT.length)) === 0, 'no input reaches the program from a phone');
  await p.click('[data-k=fold]');
  ok(await noSideways(p), 'the unfolded step at 320 px: nothing scrolls sideways');
  await shot(p, '/stream_320_unfolded.png');
  await p.click('[data-k=foot-check]');
  ok(await noSideways(p), 'the Check view at 320 px: nothing scrolls sideways');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
  API.peer = null;
}

async function tablet(browser, base) {
  console.log('D2 · a tablet (touch, 1024 px): view only, ⋮ › Use anyway; a narrow window with a mouse is not a phone (review R21)');
  API.selkies = 'peer';
  let ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true });
  await routes(ctx);
  API.peer = await ctx.newPage();
  await API.peer.goto(base + '/peer.html');
  let { p, errs } = await open(ctx, base);
  await start(p);
  ok(await connected(p, 15000), 'Connected on a tablet');
  ok(/View only on a touch screen/.test(await text(p, '.tt-vobar')) && (await p.evaluate(() => !document.querySelector('.tt-vochip').hidden)), 'the touch screen’s banner and the View only chip — ' + (await text(p, '.tt-vobar')));
  await shot(p, '/stream_tablet_viewonly.png');
  let v = await (await p.$('.tt-streambox video')).boundingBox();
  await p.touchscreen.tap(v.x + v.width / 2, v.y + v.height / 2);
  await sleep(300);
  ok((await API.peer.evaluate(() => window.INPUT.length)) === 0, 'no input reaches the program yet');
  await p.focus('.tt-pill');
  await p.click('.tt-pill [data-k=menu]');
  const mi = await p.$$eval('.tt-pill [role=menuitem]', b => b.map(x => x.textContent.trim()));
  ok(mi.includes('Use anyway'), '⋮ offers Use anyway — ' + mi.join(' · '));
  await p.click('.tt-pill [data-k=mi-input]');
  ok(await p.evaluate(() => document.querySelector('.tt-vobar').hidden && document.querySelector('.tt-vochip').hidden), 'Use anyway: no banner, no chip');
  v = await (await p.$('.tt-streambox video')).boundingBox();
  await p.mouse.click(v.x + v.width / 2, v.y + v.height / 2);
  await sleep(400);
  ok((await API.peer.evaluate(() => window.INPUT.filter(x => /^m,/.test(x)).length)) > 0, 'and the taps reach the program');
  await p.focus('.tt-pill');
  await p.click('.tt-pill [data-k=menu]');
  ok((await p.$$eval('.tt-pill [role=menuitem]', b => b.map(x => x.textContent.trim()))).includes('Back to view only'), '⋮ then offers Back to view only');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();

  ctx = await browser.newContext({ viewport: { width: 600, height: 700 } });
  await routes(ctx);
  API.peer = await ctx.newPage();
  await API.peer.goto(base + '/peer.html');
  ({ p, errs } = await open(ctx, base));
  await start(p);
  ok(await connected(p, 15000), 'Connected in a 600 px window with a mouse');
  ok(await p.evaluate(() => document.querySelector('.tt-vobar').hidden && document.querySelector('.tt-vochip').hidden), 'a narrow window on a computer is not a phone: no view only');
  v = await (await p.$('.tt-streambox video')).boundingBox();
  await p.mouse.click(v.x + v.width / 2, v.y + v.height / 2);
  await sleep(400);
  ok((await API.peer.evaluate(() => window.INPUT.filter(x => /^m,/.test(x)).length)) > 0, 'its clicks reach the program');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
  API.peer = null;
}

async function renewal(browser, base) {
  for (const mode of ['answer', 'ignore']) {
    console.log(`G · fresh TURN credentials before they expire (review R4): the desktop ${mode === 'answer' ? 'answers the ICE restart' : 'does not answer: a fresh stream is swapped in'}`);
    API.selkies = 'peer'; API.iceLife = 6000; API.restart = mode;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    await routes(ctx);
    API.peer = await ctx.newPage();
    await API.peer.goto(base + '/peer.html');
    const { p, errs } = await open(ctx, base);
    const t0 = opsOf('/v1/code/stream-ticket').length, i0 = opsOf('/v1/code/stream-ice').length, s0 = API.signals.length;
    await start(p);
    ok(await connected(p, 15000), 'Selkies connected');
    await p.evaluate(() => {
      window.SAW_LOST = false;
      new MutationObserver(() => { const o = document.querySelector('.tt-termover'); if (o && /Connection lost/.test(o.innerText)) window.SAW_LOST = true; })
        .observe(document.querySelector('.tt-stwrap'), { subtree: true, childList: true, characterData: true });
    });
    const sel = () => opsOf('/v1/code/stream-ticket').slice(t0).filter(c => c.input.purpose === 'selkies').length;
    if (mode === 'answer') {
      ok(await waitFor(p, () => true, null, 1).then(async () => { for (let i = 0; i < 40 && opsOf('/v1/code/stream-ice').length - i0 < 2; i++) await sleep(250); return opsOf('/v1/code/stream-ice').length - i0 >= 2; }), 'code.stream_ice is asked again before the credentials expire');
      for (let i = 0; i < 40 && !(API.signals[s0] && API.signals[s0].offers); i++) await sleep(250);
      ok(API.signals[s0] && API.signals[s0].offers >= 1 && (await API.peer.evaluate(() => window.OFFERS)) >= 1, 'the browser offers an ICE restart over the same signalling; the desktop answers');
      await sleep(1500);
      ok(sel() === 1, 'no second Selkies ticket: renewed in place');
      const iceAsks = opsOf('/v1/code/stream-ice').slice(i0).map(c => c.input.workspaceId);
      ok(iceAsks.every(w => w === API.ws), 'each code.stream_ice names the desktop: ' + iceAsks.join(','));
    } else {
      for (let i = 0; i < 60 && sel() < 2; i++) await sleep(250);
      ok(sel() >= 2 && API.signals[s0] && API.signals[s0].offers >= 1, 'no answer to the ICE restart → a second Selkies ticket (a fresh stream)');
      ok(await waitFor(p, () => document.querySelectorAll('.tt-streambox').length === 1 && !document.querySelector('.tt-renew') && document.querySelectorAll('.tt-streambox video').length === 1, null, 12000), 'swapped in: one picture box, one video, no hidden one left');
      ok(await waitFor(p, () => { const v = document.querySelector('.tt-streambox video'); return !!v && v.videoWidth === 640; }, null, 5000), 'the fresh stream’s picture is drawn');
      await sleep(500);
      ok(!API.signals[s0].open, 'the old stream’s signalling is closed');
      const offers = API.signals.slice(s0).reduce((n, x) => n + (x.offers || 0), 0);
      for (let i = 0; i < 60 && sel() < 3; i++) await sleep(250);
      ok(sel() >= 3 && API.signals.slice(s0).reduce((n, x) => n + (x.offers || 0), 0) === offers, 'the next renewal opens a fresh stream straight away (no second restart offer)');
    }
    ok(await waitFor(p, () => { const e = document.querySelector('.tt-pill'); return !!e && !e.hidden && /Connected|Slow|\d+ ms/.test(e.getAttribute('aria-label') + e.innerText) && document.querySelector('.tt-termover').hidden; }, null, 3000), 'still connected — ' + (await pillText(p)).replace(/\s+/g, ' ') + ' | overlay: ' + (await p.evaluate(() => { const o = document.querySelector('.tt-termover'); return o.hidden ? 'hidden' : o.innerText; })));
    ok(!(await p.evaluate(() => window.SAW_LOST)), 'the picture never showed Connection lost');
    await shot(p, `/stream_renew_${mode}.png`);
    await p.click('[data-k=close]');
    ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await ctx.close();
    API.peer = null;
  }
  API.iceLife = 600000; API.restart = 'answer';
}

async function advanced(browser, base) {
  console.log('E · Settings › Advanced (the piece’s page)');
  API.selkies = 'error'; API.kasm = 'rfb';
  for (const vp of [{ width: 1280, height: 820 }, { width: 320, height: 640 }]) {
    const ctx = await browser.newContext({ viewport: vp });
    await routes(ctx);
    const { p, errs } = await open(ctx, base);
    await p.evaluate(() => window.advanced());
    await p.waitForSelector('.tt-advgroup .tt-opt');
    const opts = await p.$$eval('.tt-opt', os => os.map(o => ({ v: o.dataset.v, on: o.getAttribute('aria-checked'), t: o.innerText.replace(/\s+/g, ' ') })));
    ok(opts.length === 3 && opts[0].v === 'auto' && opts[0].on === 'true' && /Recommended/.test(opts[0].t) && /Tries Selkies first/.test(opts[0].t), 'three radio cards, Auto (Recommended) checked: ' + opts.map(o => o.t).join(' | '));
    ok(await p.evaluate(() => document.querySelectorAll('.tt-opt .tt-infob[data-tip]').length === 3), 'each with an ⓘ');
    await p.click('.tt-opt[data-v=kasmvnc]');
    ok((await p.evaluate(() => window.SETTINGS.streamMode)) === 'kasmvnc' && /Saved/.test(await text(p, '.tt-saveok')), 'picked → saved at once (streamMode kasmvnc), “Saved”');
    await p.keyboard.press('ArrowUp');
    ok((await p.evaluate(() => window.SETTINGS.streamMode)) === 'selkies', 'the arrow keys move the choice (a radio group)');
    await p.click('.tt-opt[data-v=auto]');
    ok((await p.evaluate(() => window.SETTINGS.streamMode)) === undefined, 'Auto is the setting left out');
    await p.click('[data-k=test]');
    ok(await waitFor(p, () => !!document.querySelector('[data-k=test-verdict]'), null, 20000), 'Test my connection ends');
    const res = await text(p, '.tt-tests');
    ok(/Selkies: blocked on this network/.test(res) && /KasmVNC: works/.test(res) && /Auto will use KasmVNC on this network/.test(res), 'Selkies blocked, KasmVNC works, what Auto will use — ' + res.replace(/\s+/g, ' '));
    ok(opsOf('/v1/code/stream-test').slice(-2).map(c => c.input.purpose).join(',') === 'selkies,kasmvnc', 'the test asks for a test stream of each kind');
    await p.click('.tt-opt[data-v=selkies]');
    ok(/Programs will not open with Selkies here/.test(await text(p, '.tt-tests')), 'with Selkies chosen, the verdict says programs will not open');
    ok(await noSideways(p), `nothing scrolls sideways at ${vp.width} px`);
    await p.click('.tt-opt[data-v=auto]');
    await shot(p, `/stream_advanced_${vp.width}.png`);
    ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await ctx.close();
  }
}

async function shellApp(browser) {
  console.log('F · the app: Settings › Advanced (#/me/advanced)');
  const { appUrl } = require('./serve');
  const url = await appUrl(ROOT);
  // 'off': streams on, but the server opens no desktops (NOEMA_RUNNER_DESKTOPS=off → tools.desktops, review 2 S11)
  for (const on of [false, 'off', true]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    const cfg = "window.NOEMA_CONFIG.onboarding = false; window.NOEMA_CONFIG.activities = Object.assign({}, window.NOEMA_CONFIG.activities, { 'tool-task@1': true });" + (on ? " window.NOEMA_CONFIG.tools = Object.assign({}, window.NOEMA_CONFIG.tools, { streams: true" + (on === 'off' ? ", desktops: 'off'" : '') + " });" : '');
    await ctx.route('**/config.local.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: cfg }));
    const p = await ctx.newPage();
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await p.reload();
    await p.waitForFunction(() => !!(window.Noema && Noema.account && Noema.account.id), null, { timeout: 20000 });
    await p.goto(url + '#/me');
    await p.locator('.ns-view .ns-list .ns-item').first().waitFor({ timeout: 15000 });
    const items = await p.$$eval('.ns-view .ns-list .ns-item b', bs => bs.map(b => b.textContent.trim()));
    if (!on) { ok(!items.includes('Advanced') && items.includes('Accounts'), 'streamed programs off: no Advanced item — ' + items.join(' · ')); await ctx.close(); continue; }
    if (on === 'off') { ok(!items.includes('Advanced') && items.includes('Accounts'), 'the server opens no desktops: no Advanced item — ' + items.join(' · ')); await ctx.close(); continue; }
    ok(items[items.length - 1] === 'Advanced' && items.indexOf('Accounts') >= 0 && items.indexOf('Accounts') < items.length - 1, 'streamed programs on: Advanced is the last item, after Accounts; the others in their places — ' + items.join(' · '));
    await shot(p, '/stream_shell_settings.png');
    await p.locator('.ns-view .ns-item', { hasText: 'Advanced' }).click();
    await p.waitForSelector('.tt-advgroup .tt-opt', { timeout: 20000 });
    const page = await p.evaluate(() => ({ hash: location.hash, h1: document.querySelector('.ns-view h1')?.textContent.trim(), crumbs: [...document.querySelectorAll('.ns-crumbs > *')].map(x => x.textContent.trim()).filter(x => x && x !== '›') }));
    ok(page.hash === '#/me/advanced' && page.h1 === 'Advanced' && page.crumbs.join(' › ') === 'Settings › Advanced', 'the page: Settings › Advanced — ' + JSON.stringify(page));
    await p.click('.tt-opt[data-v=kasmvnc]');
    await sleep(300);
    const kept = await p.evaluate(() => { const k = Object.keys(localStorage).find(x => /:a:settings$/.test(x)); return k ? JSON.parse(localStorage.getItem(k)).streamMode : null; });
    ok(kept === 'kasmvnc', 'the choice is in the account’s settings (a:settings streamMode): ' + kept);
    await p.reload();
    await p.waitForSelector('.tt-advgroup .tt-opt', { timeout: 20000 });
    ok((await p.getAttribute('.tt-opt[data-v=kasmvnc]', 'aria-checked')) === 'true', 'and still chosen after a reload');
    await shot(p, '/stream_shell_advanced.png');
    ok(errs.length === 0, 'no page errors in the shell' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await ctx.close();
  }
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  API.vnc = 'ws://127.0.0.1:' + server.address().port;
  const { WebSocketServer } = require('ws');
  new WebSocketServer({ server }).on('connection', (sock, req) => (/^\/selkies\//.test(req.url) ? selkiesServer : rfbServer)(sock, req));
  // host candidates as addresses (not mDNS names), so the two pages' peers find each other in one headless browser
  const browser = await pw.chromium.launch({ args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const only = process.argv[2] || '';
  try {
    if (!only || only.includes('A')) await fallback(browser, base);
    if (!only || only.includes('B')) await selkies(browser, base);
    if (!only || only.includes('C')) await forced(browser, base);
    if (!only || only.includes('D')) await phone(browser, base);
    if (!only || only.includes('D')) await tablet(browser, base);
    if (!only || only.includes('E')) await advanced(browser, base);
    if (!only || only.includes('F')) await shellApp(browser);
    if (!only || only.includes('G')) await renewal(browser, base);
  } catch (e) { fails++; console.log('  ✗ ' + (e && e.stack || e)); }
  await browser.close();
  server.close();
  console.log(fails ? `stream_frame: ${fails} failed` : 'stream_frame: all passed');
  process.exit(fails ? 1 : 0);
})();
