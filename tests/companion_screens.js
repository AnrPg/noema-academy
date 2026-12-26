/* tool-task@1's screens for a program on the learner's computer (src/runtimes/tool-task/local.ts, helper.ts, devices.ts;
   docs/adr/084 "The screens", the owner's picks of the phase-6 mockups M1 A, M2 C, M3 A, M4 B, M5 A, M7 B):
     node tests/companion_screens.js   (needs `node tools/esbuild.mjs` and `node tools/i18n/build.js`; Playwright, chromium)
   The Noema Helper is the memory Companion app (src/adapters/memory/companion.ts memoryCompanionApp, a debug build that takes
   this local page's origin), run in this process and served at http://127.0.0.1:47613 by routing the browser's requests (the
   other loopback ports refuse, as when nothing listens); the page's own code is the real one (build/runtimes.js → build/tools.js:
   the loopback adapter, the device gateway and the screens).
   It checks:
     A Fusion, desktop: the card's chip "This computer"; the three steps (download for this system, I have it already, Connect
       with nothing answering, Connect, a wrong code and the tries left, the right code); every blocker card with its one fix,
       Try again and the way out (skip; Do it now): the add-in to install (the Helper asks; allowed), Fusion to open, the
       add-in out of date, Fusion missing, the Helper stopped (its deep link), out of date (the download), blocked by the
       browser (the drawing); ready: the strip "Fusion on this computer · connected", the rail; Check my work → "Checked the
       design open in Fusion, Bracket v3, at …" with "has unsaved changes"; Pop out (Document Picture-in-Picture, stubbed)
       from ⋮: the small window's step and Check, Back to this page; nothing scrolls sideways;
     B the same at 320 px: the setup card, a blocker, the strip with Pop out in it, nothing scrolls sideways;
     C Blender: the course's question (On this computer is off until the Helper is paired; On our server), asked once; on the
       computer: the folder blocker (the Helper asks; allowed), the save-in line, a check; ⋮ › Where I do the Blender tasks…;
       a blocker's way out "Do it on our server" moves the course to our server;
     D Settings › Devices: this computer, its programs and the add-in's state, Unpair… asked first, Add this computer; at
       320 px and on desktop, nothing scrolls sideways.
     E Fusion on a Linux computer: said first (Fusion runs on Windows and macOS), with Skip and no download (review C20);
     F the app's own shell (index.html, tests/serve.js): Settings › Devices through #/me and #/me/devices, its crumbs, and a
       pairing there (review C10);
     G the pairing through Chrome's REAL Local Network Access (review C10, review 2): the page's origin is made public
       (--ip-address-space-overrides), the Helper is a real HTTP server on 127.0.0.1:47613 (the memory app, signed hello), and
       the browser's permission is the learner's answer, set through the DevTools protocol: while it would ask, nothing
       reaches the Helper before the click; a request the learner did not allow never arrives; denied is "blocked" with the
       browser's words; allowed, Connect → the code → paired. Then the Helper's key changes (review 2 D1): the page says
       "has a new key: pair again", never "start the Helper", and pairs again; the Unpair button names this computer (D12).
   Since review 1 of phase 6: the Helper signs its hello (C4); a Helper that does not serve this site is its own blocker
   (refused, C9), the browser's switch is the loopback permission (blocked); Blender's starting file is downloaded into the
   task folder and opened in Blender (C3); the folder's answer is read from the Helper's events (C24).
   Screenshots in $SHOTS (default /tmp/noema_shots): companion_*.png. */
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'build', 'tools.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'esbuild.mjs')], { stdio: 'inherit' });
if (!fs.existsSync(path.join(ROOT, 'engine', 'i18n', 'en.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'i18n', 'build.js')], { stdio: 'inherit' });
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const esbuild = require('esbuild');
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

/* ---------- the memory Companion app, bundled for this process ---------- */
const APPJS = esbuild.buildSync({
  stdin: { contents: "export { memoryCompanionApp } from './src/adapters/memory/companion.ts'; export * as C from './src/contracts/companion.ts';", resolveDir: ROOT, loader: 'ts' },
  bundle: true, format: 'cjs', platform: 'node', write: false, target: 'node18',
}).outputFiles[0].text;
const appMod = { exports: {} };
new Function('module', 'exports', 'require', APPJS)(appMod, appMod.exports, require);
const { memoryCompanionApp, C } = appMod.exports;
/** the Helper's own Ed25519 key: its hello is signed (review C4, src/contracts/companion.ts companionHelloMessage), as the
    Rust Helper's and the http adapter's fake (src/adapters/testing/fake-companion.ts) are */
const b64url = b => Buffer.from(new Uint8Array(b)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const newKey = () => crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']).then(async pair => ({ pair, pub: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)) }));
/** the Helper's key; a case may make it again (the Helper lost its key: review 2 D1) */
let KEY = newKey();
async function signHello(body, origin, port, nonce) {
  if (typeof C.companionHelloMessage !== 'function' || !body || typeof body !== 'object') return body;
  const h = C.readHello(body); if (!h) return body;
  const k = await KEY;
  const out = { ...body, key: k.pub };
  if (nonce) out.sig = b64url(await crypto.subtle.sign({ name: 'Ed25519' }, k.pair.privateKey, new TextEncoder().encode(C.companionHelloMessage(h, origin, port, nonce))));
  return out;
}
const BRACKET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/fusion/first-bracket.json'), 'utf8'));
const FUSION = { id: 'fusion', found: true, version: '2.0.21', bridge: 'absent' };
const BLENDER = { id: 'blender', found: true, version: '4.5.0' };
/** the Helper of a test: a fresh app, the hello's api to lie about (outdated), a 403 origin for every call (a Helper that does
    not serve this site: refused), the published starting files it may download */
const H = { app: null, api: null, forbid: false, pairings: [], calls: [] };
const MUG = 'BLENDER-v402 the starter mug of a test';
const MUG_SHA = require('crypto').createHash('sha256').update(MUG).digest('hex');
function newHelper(programs) {
  H.app = memoryCompanionApp({
    now: () => Date.now(), debug: true, version: '1.0.2', os: 'mac', programs, blobs: { [MUG_SHA]: MUG },
    probe: r => r.program === 'fusion'
      ? `NOEMA-PROBE ${r.nonce} ${JSON.stringify(BRACKET)}\n`
      : `NOEMA-PROBE ${r.nonce} ${JSON.stringify({ files: [{ path: 'starter-mug.blend', ok: true }], objects: [] })}\n`,
  });
  H.api = null; H.forbid = false; H.pairings = []; H.calls = [];
}

/* ---------- the tasks, in their pack form ---------- */
const example = id => {
  const dir = path.join(ROOT, 'tools/activities_examples', id);
  const a = JSON.parse(fs.readFileSync(path.join(dir, 'activity.json'), 'utf8'));
  const t = JSON.parse(fs.readFileSync(path.join(dir, 'task.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(dir, 'strings.en.json'), 'utf8'));
  const { entry, fallback, origin, credit, license, ...rest } = a;
  return { ...rest, ...t, strings: { en } };
};
const FTASK = example('fusion-first-bracket');
// the built pack's form: noema_lib puts the files of activities/<id>/files/ into workspace.blobs and local.blobs (by sha256)
const BTASK = (b => ({ ...b, local: { ...b.local, blobs: { 'starter-mug.blend': { sha256: MUG_SHA, bytes: MUG.length } } } }))(example('blender-first-mug'));
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';

const CSS = [...['engine/tokens.css', 'src/ui/styles/base.css'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')), require('./actp.js').css()].join('\n');
const js = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--');
const HOST = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>companion task host</title>
<style>body{margin:0;padding:12px;font-family:var(--font);background:var(--bg);color:var(--ink)} .lesson{max-width:760px;margin:0 auto}
${CSS}</style><body><div class="lesson"><p>Lesson text before the task.</p><div id="box" class="act-box"></div><div id="dev"></div></div>
<script>window.NOEMA_CONFIG = { apiUrl: 'https://api.noema.test', activities: { 'tool-task@1': true } };
window.S = { settings: {} };
window.Noema = { account: { id: 'acc-1' }, subject: { id: 'cad-course' } };
// the course is published (Explore): its tasks' starting files come from the packs host, through the Helper
window.Noema.subjectMeta = { id: 'cad-course', publicFrom: '${PUBLISHER}', publicId: 'cad-course' };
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
var ITEMS = ${JSON.stringify({ [FTASK.id]: FTASK, [BTASK.id]: BTASK })};
var host = {
  t: function (k, v) { return NoemaI18n.t(k, v); },
  message: ACTP.out, setting: function (k) { return SETTINGS[k]; }, setSetting: function (k, v) { SETTINGS[k] = v; }, flags: function () { return {}; },
  warn: function () { console.warn.apply(console, arguments); }, now: function () { return Date.now(); }, check: ACTP.check,
  asset: function (p) { return '/engine/' + p; }, compute: null, items: function () { return ITEMS; }, expr: function () { return null; },
  loadedRuntime: function () { return null; }, config: function (k) { return (window.NOEMA_CONFIG || {})[k]; },
  num: function (n) { return String(n); }, simView: function () { return null; }, subject: function () { return 'cad-course'; }
};
window.READY = __noemaRuntimesPiece.plugins.find(function (p) { return p.manifest.id === 'tool-task@1'; }).entry().then(function (m) {
  window.RT = m.create(host);
  __noemaToolsPiece.useSettings({ get: function (k) { return SETTINGS[k]; }, set: function (k, v) { SETTINGS[k] = v; } });
});
window.mount = function (id) {
  if (window.H) window.H.close();
  var act = ITEMS[id];
  var box = document.getElementById('box'); box.innerHTML = '';
  window.H = RT.mount(box, { act: act, title: act.id,
    init: { activityId: act.id, locale: 'en', strings: act.strings.en, stateVersion: 1, state: null },
    onMessage: function (raw) { var r = ACTP.check(raw); LOG.push({ type: raw && raw.type, ok: r.ok, payload: raw && raw.payload }); },
    onFail: function (why) { LOG.push({ type: 'fail', why: why }); } });
  return true;
};
window.devices = function () {
  var box = document.getElementById('dev'); box.innerHTML = '';
  return __noemaToolsPiece.devices(box, { t: function (k, v) { return NoemaI18n.t(k, v); }, subjectName: function (s) { return s === 'cad-course' ? 'CAD for makers' : s; } });
};
</script>`;

const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/host.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return r.end(HOST); }
  if (['/build/runtimes.js', '/build/tools.js', '/build/vnc.js', '/build/terminal.js'].includes(u)) {
    r.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    return r.end(fs.readFileSync(path.join(ROOT, u.slice(1))));
  }
  r.writeHead(404); r.end('no');
});

/* ---------- the Helper on loopback and our API, routed ---------- */
const API = { calls: [] };
async function routes(ctx) {
  await ctx.route(/^http:\/\/127\.0\.0\.1:4761[3-6]\//, async route => {
    const q = route.request();
    const u = new URL(q.url());
    const origin = q.headers()['origin'] || '';
    const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-allow-private-network': 'true', vary: 'Origin' };
    if (u.port !== '47613' || !H.app.control.running) return route.abort('connectionrefused');
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    H.calls.push(q.method() + ' ' + u.pathname);
    if (H.forbid) return route.fulfill({ status: 403, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'origin', message: 'not this site' } }) });
    const auth = q.headers()['authorization'] || '';
    const body = q.postData();
    const r = H.app.handle({
      method: q.method(), path: u.pathname, query: Object.fromEntries(u.searchParams), origin, host: u.host,
      ...(auth.startsWith('Bearer ') ? { token: auth.slice(7) } : {}),
      ...(body ? { body: JSON.parse(body) } : {}),
    });
    let out = r.body;
    if (u.pathname === '/v1/hello' && H.api !== null && out && typeof out === 'object') out = { ...out, api: H.api };
    if (u.pathname === '/v1/hello' && r.status === 200) out = await signHello(out, origin, Number(u.port), u.searchParams.get('nonce'));
    if (u.pathname === '/v1/pair/start' && out && out.pairingId) H.pairings.push(out.pairingId);
    return route.fulfill({ status: r.status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(out ?? null) });
  });
  // our API: a workspace on our server cannot start here (the place question only needs to send the task there)
  await ctx.route('https://api.noema.test/**', async route => {
    const q = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    API.calls.push(new URL(q.url()).pathname);
    return route.fulfill({ status: 503, headers: { ...cors, 'content-type': 'application/problem+json' }, body: JSON.stringify({ type: 'about:blank', title: 'x', status: 503, code: 'dependency.unavailable', detail: 'x', retryable: true }) });
  });
  await ctx.route('https://github.com/**', route => route.abort());
}

const noSideways = p => p.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('.tt-fs, .tt-main, .tt-localbody, .tt-stepbar, .tt-foot, .tt-fs-top, .tt-set, .tt-setup, .tt-blk, .tt-drow')].every(e => !e || e.scrollWidth <= e.clientWidth + 1));
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const shot = async (p, name) => { await p.mouse.move(2, 2); await sleep(80); await p.screenshot({ path: SHOTS + '/companion_' + name + '.png' }); };
const waitFor = (p, fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const blocker = (p, b, ms) => waitFor(p, x => { const e = document.querySelector('[data-k=blocker]'); return !!e && e.dataset.b === x; }, b, ms);
const has = (p, sel) => p.evaluate(s => !!document.querySelector(s), sel);
const tryAgain = async p => { await p.click('[data-k=blocker] [data-k=try]'); };

async function open(ctx, base, pip, os = 'mac') {
  const p = await ctx.newPage();
  // the browser's system (detectOs): macOS unless a case is on Linux (Fusion does not run there, review C20)
  if (os === 'mac')
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
      Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'macOS' }) });
    });
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  if (process.env.DBG) p.on('console', m => console.log('    [page] ' + m.text()));
  // the browser's loopback permission (Chrome's Local Network Access): it would ask (prompt), unless a case sets window.LNA ('denied')
  await p.addInitScript(() => {
    const q = navigator.permissions && navigator.permissions.query.bind(navigator.permissions);
    if (q) navigator.permissions.query = d => (d && d.name === 'loopback-network' ? Promise.resolve({ state: window.LNA || 'prompt' }) : q(d));
  });
  if (pip)
    // Document Picture-in-Picture, as Chrome has it: a small window of the page's own (here a popup)
    await p.addInitScript(() => {
      window.PIPS = 0;
      window.documentPictureInPicture = { requestWindow: async () => { window.PIPS++; const w = window.open('', 'pip' + window.PIPS, 'width=320,height=340'); w.document.write('<!doctype html><html><head></head><body></body></html>'); w.document.close(); return w; } };
    });
  await p.goto(base + '/host.html');
  await p.evaluate(() => window.READY);
  return { p, errs };
}
const mountTask = async (p, id) => { await p.evaluate(x => window.mount(x), id); await p.waitForSelector('.tt-card'); };
const start = async p => { await p.locator('.tt-card button', { hasText: /Start task|Continue the task/ }).click(); await p.waitForSelector('.tt-fs[role=dialog]'); };
const closeTask = async p => { await p.click('.tt-fs [data-k=close]'); await waitFor(p, () => !document.querySelector('.tt-fs')); };

/** the three steps (M1 A), from the card: I have it already, Connect, a wrong code, the right code */
async function pairFromCard(p, say) {
  await p.click('[data-k=setup] [data-k=have-it]');
  ok(await waitFor(p, () => !!document.querySelector('[data-k=setup] [data-k=connect]')), say + 'step 2: Connect');
  await p.click('[data-k=setup] [data-k=connect]');
  ok(await waitFor(p, () => !!document.querySelector('[data-k=setup] .tt-codein')), say + 'step 3: the code field');
  const id = H.pairings[H.pairings.length - 1];
  const right = H.app.control.codeOf(id);
  const wrong = right === '000000' ? '111111' : '000000';
  await p.fill('[data-k=setup] .tt-codein', wrong);
  await p.click('[data-k=setup] [data-k=pair]');
  ok(await waitFor(p, () => /tries left/.test((document.querySelector('[data-k=setup] .tt-lerr') || {}).innerText || '')), say + 'a wrong code: "' + (await text(p, '[data-k=setup] .tt-lerr')) + '"');
  await p.fill('[data-k=setup] .tt-codein', right);
  await p.click('[data-k=setup] [data-k=pair]');
  ok(await waitFor(p, () => !document.querySelector('[data-k=setup]')), say + 'the right code: paired, the setup card goes');
  ok(H.app.control.paired() === 1, say + 'the Helper has this site paired');
}

async function fusionDesktop(browser, base) {
  console.log('A · Fusion on this computer (1280 × 820)');
  newHelper([FUSION]);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  const { p, errs } = await open(ctx, base, true);
  await mountTask(p, FTASK.id);
  ok(/This computer/.test(await text(p, '.tt-card')), 'the card: the chip "This computer"');
  ok(H.calls.length === 0, 'nothing asks the Helper before the learner opens the task and clicks (the browser may ask)');
  await start(p);
  ok(await waitFor(p, () => !!document.querySelector('.tt-fs.tt-local [data-k=setup]')), 'first time: the setup card in the task (M1 A)');
  const st = await text(p, '[data-k=setup]');
  ok(/Use Fusion on this computer/.test(st) && /Download the Noema Helper for/.test(st) && /Open it and press Connect/.test(st) && /Type the 6-digit code/.test(st), 'its three steps: download, open and Connect, the code');
  ok(await p.evaluate(() => document.querySelector('.tt-rail').hidden), 'no rail while the Helper is set up');
  ok(await p.evaluate(() => /releases/.test(document.querySelector('[data-k=download]').href) && document.querySelector('[data-k=download]').target === '_blank'), 'Download goes to the releases (a new tab)');
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, 'setup_desktop');
  // nothing answers: the learner is told where to look
  H.app.control.stop();
  await p.click('[data-k=setup] [data-k=have-it]');
  await p.click('[data-k=setup] [data-k=connect]');
  ok(await waitFor(p, () => /No Noema Helper answered/.test((document.querySelector('[data-k=setup] .tt-lerr') || {}).innerText || '')), 'Connect with no Helper running: "No Noema Helper answered… menu bar"');
  H.app.control.start();
  await p.click('[data-k=setup] [data-k=connect]');
  ok(await waitFor(p, () => !!document.querySelector('[data-k=setup] .tt-codein')), 'Connect: the code field');
  const id = H.pairings[H.pairings.length - 1];
  const right = H.app.control.codeOf(id);
  await p.fill('[data-k=setup] .tt-codein', right === '000000' ? '111111' : '000000');
  await p.click('[data-k=setup] [data-k=pair]');
  ok(await waitFor(p, () => /tries left/.test((document.querySelector('[data-k=setup] .tt-lerr') || {}).innerText || '')), 'a wrong code: "' + (await text(p, '[data-k=setup] .tt-lerr')) + '"');
  await p.fill('[data-k=setup] .tt-codein', right);
  await p.click('[data-k=setup] [data-k=pair]');
  ok(await blocker(p, 'noaddin'), 'paired; Fusion has no add-in yet: the blocker "Install the Noema add-in for Fusion" (M4 B)');
  ok(/This computer is paired/.test(await text(p, '.tt-localbody')), 'the green bar: "This computer is paired. You can see it in Settings › Devices."');
  ok(await has(p, '[data-k=blocker] [data-k=fix]') && await has(p, '[data-k=blocker] [data-k=try]') && await has(p, '[data-k=blocker] [data-k=skip]'), 'one fix, Try again, and the way out: Skip this task');
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, 'blocker_addin');
  // install the add-in: the Helper asks the learner, who allows it
  await p.click('[data-k=blocker] [data-k=fix]');
  await waitFor(p, () => /Restart Fusion once/.test(document.querySelector('[data-k=blocker]').innerText));
  ok(/Restart Fusion once/.test(await text(p, '[data-k=blocker]')), 'Install the add-in → "Installed. Restart Fusion once, then press Try again."');
  H.app.control.answer('allowed');
  await tryAgain(p);
  ok(await blocker(p, 'fusionClosed'), 'allowed in the Helper, Try again → "Open Fusion" (the add-in connects when Fusion runs)');
  H.app.control.setBridge('connected');
  await tryAgain(p);
  ok(await waitFor(p, () => /Fusion on this computer/.test((document.querySelector('[data-k=strip]') || {}).innerText || '') && /connected/.test(document.querySelector('[data-k=strip]').innerText)), 'Fusion open: the strip "Fusion on this computer · connected" (M2 C)');
  ok(await p.evaluate(() => !document.querySelector('.tt-rail').hidden && document.querySelectorAll('.tt-rail button').length >= 4), 'the rail of steps, as every task');
  ok(/Work in Fusion on this computer/.test(await text(p, '.tt-localbody')) && /Nothing is streamed/.test(await text(p, '.tt-localbody')), 'the panel where the picture would be');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('[data-k=pop]') || document.body).display === 'none' || !document.querySelector('[data-k=pop]')), 'wide screen: Pop out is in ⋮, not in the strip');
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, 'ready_desktop');
  // Check my work: the result line of a live design (M7 B)
  await p.click('[data-k=foot-check]');
  await p.waitForSelector('.tt-checkarea:not([hidden]) [data-k=check]');
  ok(/saved or not/.test(await text(p, '.tt-checkarea')), 'the check says it reads the design as it is now, saved or not');
  await p.click('.tt-checkarea [data-k=check]');
  ok(await waitFor(p, () => !!document.querySelector('.tt-checkarea [data-k=saved]'), null, 10000), 'a result');
  const line = await text(p, '.tt-checkarea [data-k=saved]');
  ok(/Checked the design open in Fusion, Bracket v3, at \d/.test(line) && /has unsaved changes/.test(line), 'the result line: "' + line.replace(/\s+/g, ' ').trim() + '"');
  ok(H.calls.includes('POST /v1/observe'), 'the Helper was asked to observe Fusion');
  ok(await p.evaluate(() => document.querySelectorAll('.tt-checkarea .tt-res li, .tt-checkarea li').length >= 8), 'each condition of the task listed');
  ok(await p.evaluate(() => window.LOG.some(m => m.type === 'result' && m.ok)), 'a result message to the lesson, well formed');
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, 'result');
  // Pop out from ⋮ (Document Picture-in-Picture)
  await p.click('[data-k=to-steps]');
  await p.click('.tt-fs-top [data-k=top-menu]');
  const popup = p.waitForEvent('popup');
  await p.click('[data-k=mi-pop]');
  const w = await popup;
  ok(await waitFor(p, () => !!document.querySelector('[data-k=popped]')), 'popped out: the page says the task is in a small window on top of Fusion');
  ok(await w.evaluate(() => !!document.querySelector('.tt-mini [data-k=mini-check]') && /Step 1 of 4/.test(document.querySelector('.tt-mini').innerText)), 'the small window: the step, Back, Next and Check my work');
  await w.click('[data-k=mini-next]');
  ok(await w.evaluate(() => /Step 2 of 4/.test(document.querySelector('.tt-mini').innerText)), 'Next in the small window moves the step');
  await p.click('[data-k=pop-back]');
  ok(await waitFor(p, () => !document.querySelector('[data-k=popped]') && !!document.querySelector('[data-k=strip]')), 'Back to this page: the small window closes, the task is here again');
  // every other blocker, read again when the task opens (a stale reading is read again)
  const reopen = async () => { await closeTask(p); await start(p); };
  const cases = [
    ['addinOld', () => H.app.control.setBridge('outdated'), 'Update the Noema add-in for Fusion'],
    ['noprog', () => H.app.control.setPrograms([]), 'Install Autodesk Fusion'],
    ['stopped', () => { H.app.control.setPrograms([{ ...FUSION, bridge: 'connected' }]); H.app.control.stop(); }, 'Start the Noema Helper'],
    ['outdated', () => { H.app.control.start(); H.api = 99; }, 'Update the Noema Helper'],
    ['refused', () => { H.api = null; H.forbid = true; }, 'This Noema Helper does not work with this site'],
    ['blocked', () => { H.forbid = false; return p.evaluate(() => { window.LNA = 'denied'; }); }, 'Allow this site to reach the Noema Helper'],
  ];
  for (const [b, set, title] of cases) {
    await set();
    await reopen();
    const there = await blocker(p, b);
    ok(there && (await text(p, '[data-k=blocker] h4')).includes(title), `the blocker "${title}" (${b}) with one fix and Try again`);
    if (b === 'noprog') ok(await p.evaluate(() => /autodesk/.test(document.querySelector('[data-k=blocker] [data-k=fix]').href)), '  its fix: Get Fusion');
    if (b === 'stopped') ok(await p.evaluate(() => document.querySelector('[data-k=blocker] [data-k=fix]').href.startsWith('noema-companion:')), '  its fix opens the Helper (noema-companion://)');
    if (b === 'outdated') ok(await p.evaluate(() => /releases/.test(document.querySelector('[data-k=blocker] [data-k=fix]').href)), '  its fix: Download the update');
    if (b === 'refused') {
      ok(await p.evaluate(() => /releases/.test(document.querySelector('[data-k=blocker] [data-k=fix]').href)) && !(await has(p, '[data-k=blocker] .tt-lnapic')), '  a Helper that does not serve this site (403 origin, review C9): its fix is the download, not the browser’s switch');
      await shot(p, 'blocker_refused');
    }
    if (b === 'blocked') {
      ok(await has(p, '[data-k=blocker] .tt-lnapic') && /Apps and services on this device/.test(await text(p, '[data-k=blocker] .tt-lnapic')), '  the drawing of where to allow it');
      await shot(p, 'blocker_blocked');
    }
    ok(await noSideways(p), '  nothing scrolls sideways');
  }
  // Try again still blocked: says so; then the way out (skip) and back
  await tryAgain(p);
  ok(await waitFor(p, () => /Still not working/.test(document.querySelector('[data-k=blocker]').innerText)), 'Try again, still blocked: "Still not working…"');
  await p.click('[data-k=blocker] [data-k=skip]');
  ok(await waitFor(p, () => !!document.querySelector('[data-k=skipped]')) && /does not count toward your score/.test(await text(p, '[data-k=skipped]')), 'Skip this task: "You skipped this task. It does not count toward your score."');
  ok(await p.evaluate(() => document.querySelector('[data-k=foot-check]').disabled || document.querySelector('[data-k=foot-check]').getAttribute('aria-disabled') === 'true'), 'a skipped task cannot be checked');
  await p.click('[data-k=unskip]');
  ok(await blocker(p, 'blocked'), 'Do it now: back to the blocker');
  await p.evaluate(() => { window.LNA = 'prompt'; });
  await tryAgain(p);
  ok(await waitFor(p, () => !!document.querySelector('[data-k=strip]') && !document.querySelector('[data-k=blocker]')), 'fixed, Try again: the task is ready again');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function fusionPhone(browser, base) {
  console.log('B · Fusion at 320 px');
  newHelper([{ ...FUSION, bridge: 'installed' }]);
  const ctx = await browser.newContext({ viewport: { width: 320, height: 700 }, hasTouch: false });
  await routes(ctx);
  const { p, errs } = await open(ctx, base, true);
  await mountTask(p, FTASK.id);
  await start(p);
  ok(await waitFor(p, () => !!document.querySelector('[data-k=setup]')), 'the setup card');
  ok(await noSideways(p), 'the setup card: nothing scrolls sideways at 320 px');
  await shot(p, 'setup_320');
  await pairFromCard(p, '320 px: ');
  ok(await blocker(p, 'fusionClosed'), 'the blocker "Open Fusion"');
  ok(await noSideways(p), 'the blocker: nothing scrolls sideways at 320 px');
  await shot(p, 'blocker_320');
  H.app.control.setBridge('connected');
  await tryAgain(p);
  ok(await waitFor(p, () => !!document.querySelector('[data-k=strip] [data-k=pop]')), 'ready: the strip has Pop out on a narrow screen (M2 C)');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('[data-k=strip] [data-k=pop]')).display !== 'none'), 'Pop out is shown under 700 px');
  ok(await noSideways(p), 'the task: nothing scrolls sideways at 320 px');
  await shot(p, 'ready_320');
  await p.click('[data-k=foot-check]');
  await p.click('.tt-checkarea [data-k=check]');
  ok(await waitFor(p, () => !!document.querySelector('.tt-checkarea [data-k=saved]'), null, 10000), 'a check at 320 px');
  ok(await noSideways(p), 'the result: nothing scrolls sideways at 320 px');
  await shot(p, 'result_320');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function blenderPlace(browser, base) {
  console.log('C · Blender: where to do this course’s tasks (1280 × 820)');
  newHelper([BLENDER]);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  const { p, errs } = await open(ctx, base, false);
  await mountTask(p, BTASK.id);
  await start(p);
  ok(await waitFor(p, () => !!document.querySelector('[data-k=where-computer]') && !!document.querySelector('[data-k=where-server]')), 'the question at the course’s first Blender task: this computer or our server (M5 A)');
  ok(/Where do you want to do this course’s Blender tasks/.test(await text(p, '.tt-fs')), 'its words: "Where do you want to do this course’s Blender tasks?"');
  ok(await p.evaluate(() => document.querySelector('[data-k=where-computer]').classList.contains('dis') && document.querySelector('[data-k=where-server]').classList.contains('on')), 'no Helper paired: On this computer is off ("Set up the Noema Helper first"), our server is picked');
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, 'place_unpaired');
  await p.click('[data-k=where-go]');
  ok(await waitFor(p, () => !!document.querySelector('.tt-fs.tt-desk')), 'Continue: the task opens on our server (a streamed Blender)');
  ok(await p.evaluate(() => JSON.stringify(window.SETTINGS.toolPlaces || {}).includes('"server"')), 'the course’s place is kept: server');
  await closeTask(p);
  // pair from Settings › Devices, then change the place from ⋮
  await p.evaluate(() => window.devices());
  ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=none]') || !!document.querySelector('#dev [data-k=add]')), 'Settings › Devices before pairing: "This computer is not paired.", Add this computer');
  await p.click('#dev [data-k=add]');
  await p.waitForSelector('#dev [data-k=setup]');
  await pairFromCard(p, 'Devices › Add this computer: ');
  ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=device]')), 'the computer’s row after pairing');
  const row = await text(p, '#dev [data-k=device]');
  ok(/macOS|Windows|Linux/.test(row) && /1\.0\.2/.test(row) && /Blender 4\.5\.0/.test(row) && /Fusion: not found/.test(row), 'its system, the Helper’s version, the programs: ' + row.replace(/\s+/g, ' ').slice(0, 160));
  ok(/CAD for makers/.test(await text(p, '#dev')), 'where the course does its Blender tasks, by the course’s name');
  await start(p);
  ok(await waitFor(p, () => !!document.querySelector('.tt-fs.tt-desk')), 'the place is asked once: the task opens where the course does it (our server)');
  await p.click('.tt-fs-top [data-k=menu]').catch(() => null);
  const changed = await p.evaluate(() => { const b = [...document.querySelectorAll('.tt-menu [role=menuitem], .tt-menu button')].find(x => /Where I do the Blender tasks/.test(x.innerText)); if (b) b.click(); return !!b; });
  ok(changed, '⋮ › Where I do the Blender tasks…');
  ok(await waitFor(p, () => !!document.querySelector('[data-k=where-computer]') && !document.querySelector('[data-k=where-computer]').classList.contains('dis')), 'paired now: On this computer can be picked ("Blender 4.5.0 found · free…")');
  await p.click('[data-k=where-computer]');
  await p.click('[data-k=where-go]');
  ok(await blocker(p, 'folder'), 'on this computer: the blocker "Choose a folder for Noema tasks"');
  ok(await has(p, '[data-k=blocker] [data-k=to-server]'), 'its way out: Do it on our server');
  await p.click('[data-k=blocker] [data-k=fix]');
  await sleep(200);
  ok(H.calls.includes('POST /v1/grants'), 'the Helper was asked for a folder');
  H.app.control.answer('allowed', { label: '~/Noema', purpose: 'blender-tasks' });
  // the page reads the Helper's events while its window asks (review C24): the answer moves on without Try again
  ok(await waitFor(p, () => !!document.querySelector('[data-k=strip]') && /Blender on this computer/.test(document.querySelector('[data-k=strip]').innerText), null, 10000), 'the folder chosen in the Helper: the page reads its answer and shows the strip "Blender on this computer · connected"');
  ok(/Save starter-mug\.blend in ~\/Noema\/cad-course\//.test(await text(p, '[data-k=savein]')), 'where to save: "' + (await text(p, '[data-k=savein]')) + '"');
  // the starting files: downloaded by the Helper into the task folder before the learner starts (review C3)
  ok(await waitFor(p, () => /The starting files are in ~\/Noema\/cad-course\/blender-first-mug: starter-mug\.blend/.test((document.querySelector('[data-k=files]') || {}).innerText || '')), 'the starting files are put into the task folder: "' + (await text(p, '[data-k=files]')) + '"');
  ok(Object.keys(H.app.control.files()).some(k => k.endsWith('/cad-course/blender-first-mug/starter-mug.blend')) && H.calls.includes('POST /v1/files'), 'the Helper downloaded starter-mug.blend (by its sha256) into <grant>/cad-course/blender-first-mug');
  await p.click('[data-k=open]');
  ok(await waitFor(p, () => true) && (await (async () => { for (let i = 0; i < 40 && !H.app.control.opened().length; i++) await sleep(100); return H.app.control.opened().some(x => x.startsWith('blender:') && x.endsWith('/starter-mug.blend')); })()), 'Open in Blender: the Helper opens starter-mug.blend in Blender');
  await shot(p, 'blender_ready');
  await p.click('[data-k=foot-check]');
  ok(/exact checks, no AI/.test(await text(p, '.tt-checkarea')), 'the check: Blender on this computer reads the saved files, exact checks, no AI');
  await p.click('.tt-checkarea [data-k=check]');
  ok(await waitFor(p, () => !!document.querySelector('.tt-checkarea .tt-live li, .tt-checkarea .tt-err'), null, 10000), 'a result (or the Helper’s words)');
  // the Helper goes away: the way out moves the course to our server
  H.app.control.stop();
  await closeTask(p);
  await start(p);
  ok(await blocker(p, 'stopped'), 'the Helper stopped: "Start the Noema Helper"');
  ok(/Blender in the browser, nothing to install/.test(await text(p, '[data-k=blocker]')), 'the way out of a Blender task: Do it on our server');
  await p.click('[data-k=blocker] [data-k=to-server]');
  ok(await waitFor(p, () => !!document.querySelector('.tt-fs.tt-desk')), 'Do it on our server: the task opens there');
  ok(await p.evaluate(() => JSON.stringify(window.SETTINGS.toolPlaces || {}).includes('"server"')), 'and the course does its Blender tasks on our server from now on');
  H.app.control.start();
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function devicesPage(browser, base) {
  for (const [w, hgt, name] of [[1280, 820, 'desktop'], [320, 700, '320']]) {
    console.log(`D · Settings › Devices (${w} px)`);
    newHelper([{ ...FUSION, bridge: 'connected' }, BLENDER]);
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt } });
    await routes(ctx);
    const { p, errs } = await open(ctx, base, false);
    await p.evaluate(() => window.devices());
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=none]')), 'not paired yet: "This computer is not paired."');
    ok(H.calls.length === 0, 'the page asks the Helper only after a click');
    await p.click('#dev [data-k=add]');
    await p.waitForSelector('#dev [data-k=setup]');
    ok(/Add this computer/.test(await text(p, '#dev [data-k=setup]')) && /such as Fusion and Blender/.test(await text(p, '#dev [data-k=setup]')), 'Add this computer: the same three steps, for any program');
    await pairFromCard(p, '');
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=device]')), 'this computer’s row');
    const row = await text(p, '#dev [data-k=device]');
    ok(/This computer/.test(row) && /Fusion 2\.0\.21/.test(row) && /Add-in connected/.test(row) && /Blender 4\.5\.0/.test(row), 'its programs and the add-in’s state (the Helper’s own words): ' + row.replace(/\s+/g, ' ').slice(0, 160));
    ok(/How it works and what it reads/.test(await text(p, '#dev')), 'How it works and what it reads');
    ok(await noSideways(p), 'nothing scrolls sideways');
    await shot(p, 'devices_' + name);
    await p.click('#dev [data-k=unpair]');
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=unpair-go]')) && /Your work and scores stay/.test(await text(p, '#dev .tt-confirm')), 'Unpair… asks first: "Unpair this computer?"');
    await p.click('#dev [data-k=unpair-cancel]');
    ok(await waitFor(p, () => !document.querySelector('#dev [data-k=unpair-go]')) && H.app.control.paired() === 1, 'Cancel: still paired');
    await p.click('#dev [data-k=unpair]');
    await p.click('#dev [data-k=unpair-go]');
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=none]')) && H.app.control.paired() === 0, 'Unpair: the Helper forgets this site, the page shows Add this computer');
    ok(await noSideways(p), 'nothing scrolls sideways');
    ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await ctx.close();
  }
}

async function fusionOnLinux(browser, base) {
  console.log('E · Fusion on a Linux computer (review C20)');
  newHelper([FUSION]);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  const { p, errs } = await open(ctx, base, false, 'linux');
  await mountTask(p, FTASK.id);
  await start(p);
  ok(await blocker(p, 'os'), 'the blocker "Fusion does not run on Linux" comes first');
  const b = await text(p, '[data-k=blocker]');
  ok(/Fusion does not run on Linux/.test(b) && /Windows and macOS only/.test(b), 'its words: "' + b.split('\n').filter(Boolean).slice(0, 2).join(' · ') + '"');
  ok(!(await has(p, '[data-k=setup]')) && !(await has(p, '[data-k=blocker] [data-k=fix]')) && !(await has(p, '[data-k=blocker] [data-k=try]')), 'no download, no pairing, no Try again');
  ok(await has(p, '[data-k=blocker] [data-k=skip]'), 'the way out: Skip this task');
  ok(H.calls.length === 0, 'the Helper is never asked');
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, 'blocker_os');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function shellDevices(browser) {
  console.log('F · the app shell: Settings › Devices through #/me (review C10)');
  newHelper([BLENDER]);
  const { appUrl } = require('./serve');
  const url = await appUrl(ROOT);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  // tool tasks on (opt-in, ADR 057) and no first-time questions, as a deployment's config.local.js would say
  await ctx.route('**/config.local.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.NOEMA_CONFIG.onboarding = false; window.NOEMA_CONFIG.activities = Object.assign({}, window.NOEMA_CONFIG.activities, { 'tool-task@1': true });" }));
  await routes(ctx);
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await p.reload();
  await p.waitForFunction(() => !!(window.Noema && Noema.account && Noema.account.id), null, { timeout: 20000 });
  await p.goto(url + '#/me');
  const item = p.locator('.ns-view a, .ns-view button', { hasText: 'Devices' }).first();
  await item.waitFor({ timeout: 15000 });
  ok(/Computers where you use your own programs/.test(await item.innerText()), 'Settings has its Devices item — ' + (await item.innerText()).replace(/\s+/g, ' '));
  await item.click();
  ok(await waitFor(p, () => !!document.querySelector('.ns-devices [data-k=add], .ns-devices [data-k=none], .ns-devices [data-k=device]'), null, 20000), 'the page draws this computer (tool-task@1’s piece, loaded by the page)');
  const page = await p.evaluate(() => ({ hash: location.hash, h1: document.querySelector('.ns-view h1')?.textContent.trim(), crumbs: [...document.querySelectorAll('.ns-crumbs > *')].map(x => x.textContent.trim()).filter(x => x && x !== '›') }));
  ok(page.hash === '#/me/devices' && page.h1 === 'Devices' && page.crumbs.join(' › ') === 'Settings › Devices', 'the item opens #/me/devices: "Devices", crumbs Settings › Devices — ' + JSON.stringify(page));
  ok(/This computer is not paired/.test(await text(p, '.ns-devices')) && (await has(p, '.ns-devices [data-k=add]')), 'not paired yet: Add this computer');
  ok(H.calls.length === 0, 'the Helper is asked only after a click');
  await p.click('.ns-devices [data-k=add]');
  await p.waitForSelector('.ns-devices [data-k=setup]');
  await p.click('.ns-devices [data-k=have-it]');
  await p.click('.ns-devices [data-k=connect]');
  ok(await waitFor(p, () => !!document.querySelector('.ns-devices .tt-codein')), 'Connect in the app: the code field (the Helper answered this origin)');
  const key = await text(p, '.ns-devices [data-k=key]');
  ok(!key || /The Noema Helper’s key: [0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}/.test(key), 'step 3 shows the Helper’s key when the Helper signs its hello (review C4): "' + key + '"');
  const id = H.pairings[H.pairings.length - 1];
  await p.fill('.ns-devices .tt-codein', H.app.control.codeOf(id));
  await p.click('.ns-devices [data-k=pair]');
  ok(await waitFor(p, () => !!document.querySelector('.ns-devices [data-k=device]')), 'paired from the app’s own Settings › Devices: this computer’s row');
  await shot(p, 'shell_devices');
  ok(errs.length === 0, 'no page errors in the shell' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

/* ---------- G: the pairing through Chrome's real Local Network Access (review C10) ---------- */
async function realLna(base) {
  console.log('G · pairing through Chrome’s real Local Network Access (a public page, the Helper on 127.0.0.1:47613)');
  newHelper([{ ...FUSION, bridge: 'connected' }, BLENDER]);
  // the Helper as a real loopback HTTP server: the memory app, its hello signed, CORS for the page's origin
  const helper = http.createServer((q, r) => {
    let raw = '';
    q.on('data', c => { raw += c; });
    q.on('end', async () => {
      const u = new URL(q.url, 'http://' + q.headers.host);
      const origin = q.headers.origin || '';
      const cors = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-allow-private-network': 'true', vary: 'Origin' };
      if (q.method === 'OPTIONS') { r.writeHead(204, cors); return r.end(); }
      H.calls.push(q.method + ' ' + u.pathname);
      const auth = q.headers.authorization || '';
      const res = H.app.handle({
        method: q.method, path: u.pathname, query: Object.fromEntries(u.searchParams), origin, host: q.headers.host || '',
        ...(auth.startsWith('Bearer ') ? { token: auth.slice(7) } : {}), ...(raw ? { body: JSON.parse(raw) } : {}),
      });
      let out = res.body;
      if (u.pathname === '/v1/hello' && res.status === 200) out = await signHello(out, origin, 47613, u.searchParams.get('nonce'));
      if (u.pathname === '/v1/pair/start' && out && out.pairingId) H.pairings.push(out.pairingId);
      r.writeHead(res.status, { ...cors, 'content-type': 'application/json' });
      r.end(JSON.stringify(out ?? null));
    });
  });
  const bound = await new Promise(res => { helper.once('error', () => res(false)); helper.listen(47613, '127.0.0.1', () => res(true)); });
  if (!bound) { console.log('  - SKIP: 127.0.0.1:47613 is taken on this machine'); return; }
  const pagePort = Number(new URL(base).port);
  // the test page (127.0.0.1) is made a PUBLIC page, so Chrome applies Local Network Access to its requests to loopback
  const browser = await pw.chromium.launch({ args: [`--ip-address-space-overrides=127.0.0.1:${pagePort}=public`] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
    await ctx.route('https://github.com/**', route => route.abort());
    const p = await ctx.newPage();
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' });
      Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'macOS' }) });
    });
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(base + '/host.html');
    await p.evaluate(() => window.READY);
    const cdp = await ctx.newCDPSession(p);
    const { targetInfo } = await cdp.send('Target.getTargetInfo');
    /** the learner's answer to the browser's prompt (the DevTools protocol sets it, as a click on Allow or Block would) */
    const answer = async setting => {
      for (const name of ['loopback-network', 'local-network', 'local-network-access'])
        await cdp.send('Browser.setPermission', { permission: { name }, setting, origin: base, browserContextId: targetInfo.browserContextId }).catch(() => undefined);
    };
    const perm = () => p.evaluate(() => navigator.permissions.query({ name: 'loopback-network' }).then(s => s.state, () => 'unknown'));
    ok(await perm() === 'prompt', 'the browser would ask (loopback-network: prompt): Local Network Access is on for this public page');
    ok(await p.evaluate(async () => { try { await fetch('http://127.0.0.1:47613/v1/hello', { targetAddressSpace: 'loopback' }); return false; } catch { return true; } }) && H.calls.length === 0,
      'a request the learner did not allow never reaches the Helper');
    await p.evaluate(() => window.devices());
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=none]')), 'Settings › Devices: not paired yet');
    ok(H.calls.length === 0, 'nothing asks the Helper before the learner’s click');
    await p.click('#dev [data-k=add]');
    await p.waitForSelector('#dev [data-k=setup]');
    await p.click('#dev [data-k=have-it]');
    // the learner blocks it in the browser's prompt
    await answer('denied');
    await p.click('#dev [data-k=connect]');
    ok(await waitFor(p, () => /blocked it/.test((document.querySelector('#dev [data-k=setup] .tt-lerr') || {}).innerText || '')), 'blocked in the browser: "Your browser blocked it…" — ' + (await text(p, '#dev [data-k=setup] .tt-lerr')));
    ok(H.calls.length === 0, 'blocked: still nothing reached the Helper');
    // the learner allows it
    await answer('granted');
    await p.click('#dev [data-k=connect]');
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=setup] .tt-codein')), 'allowed: Connect reaches the Helper through the browser’s own check, the code field');
    ok(/[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}/.test(await text(p, '#dev [data-k=key]')), 'the Helper’s key beside the code field (its hello verified with WebCrypto)');
    await p.fill('#dev .tt-codein', H.app.control.codeOf(H.pairings[H.pairings.length - 1]));
    await p.click('#dev [data-k=pair]');
    ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=device]')), 'paired over real loopback HTTP: this computer’s row');
    ok(H.app.control.paired() === 1 && H.calls.includes('POST /v1/pair/finish'), 'the Helper keeps one pairing; the requests went over the network');
    const label = await p.evaluate(() => document.querySelector('#dev [data-k=unpair]')?.getAttribute('aria-label') || '');
    ok(/^Unpair this computer \(macOS\)$/.test(label), 'Unpair… names what it unpairs for a screen reader (review 2 D12): "' + label + '"');
    // the Helper's key is made again (a keychain error, a reinstall): never "start the Helper", pair again (review 2 D1)
    KEY = newKey();
    H.app.control.rekey();
    await p.evaluate(() => window.devices());
    await p.click('#dev [data-k=add]').catch(() => undefined);
    ok(await waitFor(p, () => /has a new key/.test(document.querySelector('#dev').innerText)), 'a new key: "The Noema Helper on this computer has a new key… Pair again" — ' + (await text(p, '#dev [data-k=rekeyed]')).slice(0, 90));
    ok(!/Start the Noema Helper|isn’t running|not running/.test(await text(p, '#dev')), 'not "start the Helper" (it runs)');
    await shot(p, 'rekeyed');
    if (await has(p, '#dev [data-k=setup] [data-k=connect]')) {
      await p.click('#dev [data-k=setup] [data-k=connect]');
      ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=setup] .tt-codein')), 'pair again: the code field, with the new key');
      await p.fill('#dev .tt-codein', H.app.control.codeOf(H.pairings[H.pairings.length - 1]));
      await p.click('#dev [data-k=pair]');
      ok(await waitFor(p, () => !!document.querySelector('#dev [data-k=device]')), 'paired again with the new key');
    } else ok(false, 'the pairing steps after a new key');
    ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await ctx.close();
  } finally {
    KEY = newKey();
    await browser.close();
    await new Promise(r => helper.close(r));
  }
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await pw.chromium.launch();
  try {
    await fusionDesktop(browser, base);
    await fusionPhone(browser, base);
    await blenderPlace(browser, base);
    await devicesPage(browser, base);
    await fusionOnLinux(browser, base);
    await shellDevices(browser);
    await realLna(base);
  } catch (e) {
    fails++;
    console.log('  ✗ ' + (e && e.stack || e));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(fails ? `\n${fails} FAILED` : '\nall passed');
  process.exit(fails ? 1 : 0);
})();
