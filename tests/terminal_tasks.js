/* tool-task@1's terminal screen in a real browser (terminal@1: src/runtimes/tool-task/terminal.ts, docs/TOOL_TASKS.md §19,
   docs/adr/072 "Phase 4b"; the owner's pick 3 C "Terminal first, the step folded"):
     node tests/terminal_tasks.js        (needs `node tools/esbuild.mjs` and `node tools/i18n/build.js`; Playwright, chromium)
   The sample Git task (tools/activities_examples/git-first-commit) runs against a routed API (POST /v1/code/open-workspace,
   /v1/code/close-workspace, /v1/learn/check-tool-task) and a routed terminal WebSocket (Playwright's routeWebSocket: a fake
   shell that echoes, answers a few commands, and sends the session's state messages). It checks:
     A build/terminal.js (xterm.js) is loaded only when a terminal task opens; Start task → "Starting workspace…" → "Connected";
       the slim rail of numbers with Check last; the step folded into one line (Step 1/3 · …) with Show/Hide; Show → the hints
       and the command with Paste (put at the prompt, not run); what is typed reaches the shell and its output is drawn;
     B the idle warning ("Closes in 2 min" and the banner) and Stay; the runner's clock 30 min ahead of the browser's: the
       state's relative idleInMs decides, not its idleAt (review R25); the connection lost → "Disconnected" with Reconnect, which
       reconnects to the same workspace (workspaceId); the workspace closed → "Closed" and "Start a new workspace";
       ⋮ › Restart workspace… asks first (Cancel keeps it; Restart closes it and opens a new one);
     C Check my work → the check through the API with environment workspace and the workspace as scope; the result list;
     D at 320 px nothing scrolls sideways (the terminal scrolls in its own box); Esc in the terminal does not close the task.
   Screenshots in $SHOTS (default /tmp/noema_shots): term_desktop_*.png and term_320_*.png. */
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'build', 'terminal.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'esbuild.mjs')], { stdio: 'inherit' });
if (!fs.existsSync(path.join(ROOT, 'engine', 'i18n', 'en.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'i18n', 'build.js')], { stdio: 'inherit' });
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

/* ---------- the sample task, in its pack form (activity.json + task.json + strings) ---------- */
const EX = path.join(ROOT, 'tools', 'activities_examples', 'git-first-commit');
const rj = f => JSON.parse(fs.readFileSync(path.join(EX, f), 'utf8'));
const TASK = { ...rj('activity.json'), ...rj('task.json'), strings: { en: rj('strings.en.json') } };

const CSS = [...['engine/tokens.css', 'src/ui/styles/base.css'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')), require('./actp.js').css()].join('\n');
const js = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--');
const ACTP_SRC = require('./actp.js').page();
const HOST = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>terminal task host</title>
<style>body{margin:0;padding:12px;font-family:var(--font);background:var(--bg);color:var(--ink)} .lesson{max-width:760px;margin:0 auto}
${CSS}</style><body><div class="lesson"><p>Lesson text before the task.</p><div id="box" class="act-box"></div></div>
<script>window.NOEMA_CONFIG = { apiUrl: 'https://api.noema.test', activities: { 'tool-task@1': true } };
window.S = { settings: {} };
window.Noema = { account: { id: 'acc-1' }, subject: { id: 'git-course' } };
</script>
<script>${js('engine/vendor/intl-messageformat.iife.js')}</script>
<script>${js('build/app.js')}</script>
<script>NoemaCore.cloud.token = function () { return Promise.resolve('tok-1'); };</script>
<script>${js('engine/i18n/en.js')}</script>
<script>${ACTP_SRC}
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
  num: function (n) { return String(n); }, simView: function () { return null; }, subject: function () { return 'git-course'; }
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
</script>`;

const LOADS = {};
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/host.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return r.end(HOST); }
  if (['/build/runtimes.js', '/build/tools.js', '/build/terminal.js'].includes(u)) {
    LOADS[u] = (LOADS[u] || 0) + 1;
    r.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    return r.end(fs.readFileSync(path.join(ROOT, u.slice(1))));
  }
  r.writeHead(404); r.end('no');
});

/* ---------- our API and the terminal's WebSocket, faked ---------- */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-expose-headers': '*' };
const API = { calls: [], n: 0, ws: null, sockets: [], typed: '', closed: new Set(), passAll: false };
const wsId = () => ('ws' + String(++API.n).padStart(18, '0'));
const state = id => ({ id, status: 'on', image: 'workspace', activity: TASK.id, startedAt: Date.now(), lastActiveAt: Date.now(), idleAt: Date.now() + 900000, closesAt: Date.now() + 7200000 });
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
      const reuse = input.workspaceId || (API.ws && !API.closed.has(API.ws) ? API.ws : null);
      const id = reuse || wsId();
      API.ws = id;
      return send({ workspace: state(id), reused: !!reuse, ticket: 't-' + API.n + '-' + API.calls.length, path: '/v1/workspaces/terminal?ticket=t-' + API.calls.length, expiresAt: Date.now() + 30000 });
    }
    if (op === '/v1/code/close-workspace') { API.closed.add(input.workspaceId); return send({ closed: true }); }
    if (op === '/v1/learn/check-tool-task') {
      const results = (input.assertions || []).map(a => ({ id: a.id, label: a.label ?? null, ok: API.passAll, weight: 1, found: API.passAll ? 1 : 0 }));
      const held = results.filter(r => r.ok).length;
      return send({ score: results.length ? held / results.length : 0, passed: held === results.length, detail: '', results, observedAt: new Date().toISOString(), assertionsFrom: 'device' });
    }
    return problem(404, 'state.not_found');
  });
  await ctx.routeWebSocket(/wss:\/\/api\.noema\.test\/v1\/workspaces\/terminal.*/, ws => {
    const u = new URL(ws.url());
    const s = { ws, url: u, open: true };
    API.sockets.push(s);
    ws.send(JSON.stringify({ t: 'state', status: 'on', idleAt: Date.now() + 900000, closesAt: Date.now() + 7200000 }));
    ws.send(Buffer.from('\x1b[32mlearner@ws\x1b[0m:~/project$ '));
    let line = '';
    ws.onMessage(m => {
      if (typeof m === 'string') { s.last = m; return; }
      const text = Buffer.from(m).toString('utf8');
      API.typed += text;
      for (const ch of text) {
        if (ch === '\r') {
          const out = line === 'git init' ? 'Initialized empty Git repository in /home/learner/project/.git/\r\n' : line ? `ran: ${line}\r\n` : '';
          ws.send(Buffer.from('\r\n' + out + 'learner@ws:~/project$ '));
          line = '';
        } else { line += ch; ws.send(Buffer.from(ch)); }
      }
    });
    ws.onClose(() => { s.open = false; });
  });
}

const noSideways = p => p.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('.tt-fs, .tt-main, .tt-stepbar, .tt-foot, .tt-fs-top')].every(e => !e || e.scrollWidth <= e.clientWidth + 1));
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const shot = async (p, name) => { await p.mouse.move(2, 2); await sleep(80); await p.screenshot({ path: SHOTS + name }); };
const stateText = p => text(p, '.tt-termstate');
const waitState = (p, re, ms = 8000) => p.waitForFunction(r => new RegExp(r).test((document.querySelector('.tt-termstate') || {}).innerText || ''), re.source, { timeout: ms }).then(() => true, () => false);
const termText = p => p.evaluate(() => [...document.querySelectorAll('.tt-termbox .xterm-rows > div')].map(d => d.textContent).join('\n'));
const lastSocket = () => API.sockets[API.sockets.length - 1];

async function desktop(browser, base) {
  console.log('A · the terminal task (1280 × 820)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(base + '/host.html');
  await p.evaluate(() => window.READY);
  await p.evaluate(a => window.mount(a), TASK);
  await p.waitForSelector('.tt-card');
  ok(/Your first commit/.test(await text(p, '.tt-card')) && /Workspace on our server/.test(await text(p, '.tt-card')), 'the card: the title and the workspace chip');
  ok(!LOADS['/build/terminal.js'], 'build/terminal.js is not loaded before the task opens');
  await p.locator('.tt-card button', { hasText: 'Start task' }).click();
  await p.waitForSelector('.tt-fs.tt-term[role=dialog]');
  ok(await waitState(p, /Connected/), 'Starting workspace… → Connected');
  ok(LOADS['/build/terminal.js'] === 1, 'build/terminal.js (xterm.js) loaded once, when the terminal opened');
  const open = API.calls.find(c => c.op === '/v1/code/open-workspace');
  ok(open && open.input.activityId === TASK.id && open.input.image === 'workspace' && open.input.cwd === 'project' && open.input.files.some(f => f.path === 'project/README.md'),
    'code.open_workspace with the task’s image, files and folder');
  ok(/cols=\d+&rows=\d+/.test(lastSocket().url.search) && /ticket=/.test(lastSocket().url.search), 'the WebSocket carries the ticket and the terminal’s size');
  const rail = await p.$$eval('.tt-rail.slim button', bs => bs.map(b => b.innerText.trim()));
  ok(rail.length === 4 && rail[0] === '1' && rail[2] === '3', 'the slim rail: numbers 1–3 and Check last: ' + JSON.stringify(rail));
  const bar = await text(p, '.tt-stepbar');
  ok(/Step 1 of 3/.test(bar) && /Make the project folder a Git repository/.test(bar) && /Show/.test(bar), 'the step folded into one line, with Show');
  ok(await p.evaluate(() => document.querySelector('.tt-stepmore').hidden), 'folded: no hints or command shown');
  await p.waitForFunction(() => /learner@ws/.test([...document.querySelectorAll('.tt-termbox .xterm-rows > div')].map(d => d.textContent).join('')), null, { timeout: 5000 }).catch(() => null);
  ok(/learner@ws:~\/project\$/.test(await termText(p)), 'the shell’s prompt is drawn in the terminal');
  await shot(p, '/term_desktop_connected.png');
  // type in the terminal
  await p.click('.tt-termbox');
  await p.keyboard.type('git init');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => /Initialized empty Git/.test([...document.querySelectorAll('.tt-termbox .xterm-rows > div')].map(d => d.textContent).join('')), null, { timeout: 5000 }).catch(() => null);
  ok(API.typed.includes('git init\r') && /Initialized empty Git repository/.test(await termText(p)), 'what is typed reaches the shell; its output is drawn');
  // Esc in the terminal belongs to the program
  await p.keyboard.press('Escape');
  ok(await p.evaluate(() => !!document.querySelector('.tt-fs')), 'Esc in the terminal does not close the task');
  // Show: hints and the command with Paste
  await p.click('[data-k=fold]');
  ok(await p.evaluate(() => !document.querySelector('.tt-stepmore').hidden && document.querySelector('[data-k=fold]').getAttribute('aria-expanded') === 'true'), 'Show unfolds the step (aria-expanded)');
  ok(/git init/.test(await text(p, '.tt-cmd')), 'the step’s command, with Paste');
  const before = API.typed.length;
  await p.click('[data-k=paste]');
  await sleep(200);
  const pasted = API.typed.slice(before);
  ok(/git init/.test(pasted) && !/\r/.test(pasted), 'Paste puts the command at the prompt without Enter: ' + JSON.stringify(pasted));
  await p.click('[data-k=hint]');
  ok(/one Git command starts a repository/.test(await text(p, '.tt-stepmore')), 'a hint is shown in the unfolded step');
  await shot(p, '/term_desktop_unfolded.png');
  await p.click('[data-k=fold]');

  console.log('B · the session’s states');
  lastSocket().ws.send(JSON.stringify({ t: 'state', status: 'idle', idleAt: Date.now() + 120000, closesAt: Date.now() + 7000000 }));
  ok(await waitState(p, /Closes in 2 min/), 'idle: the chip says “Closes in 2 min”');
  ok(/No typing for 13 min: this workspace closes in 2 min/.test(await text(p, '.tt-idlebar')), 'the banner, with Stay');
  await shot(p, '/term_desktop_idle.png');
  await p.click('[data-k=stay]');
  await sleep(150);
  ok(lastSocket().last === '{"t":"stay"}', 'Stay sends {"t":"stay"}');
  lastSocket().ws.send(JSON.stringify({ t: 'state', status: 'on', idleAt: Date.now() + 900000, closesAt: Date.now() + 7000000 }));
  ok(await waitState(p, /Connected/), 'on again: Connected');
  // the runner's clock 30 minutes ahead of the browser's (review R25): idleAt says 32 min, idleInMs says 3 min
  lastSocket().ws.send(JSON.stringify({ t: 'state', status: 'idle', idleAt: Date.now() + 32 * 60000, closesAt: Date.now() + 9000000, idleInMs: 3 * 60000 - 500, closesInMs: 7200000 }));
  ok(await waitState(p, /Closes in 3 min/), 'a runner whose clock is not the browser’s: “Closes in 3 min” from idleInMs');
  ok(/No typing for 12 min: this workspace closes in 3 min/.test(await text(p, '.tt-idlebar')), 'the banner counts from the 15 minutes of WORKSPACE_LIM.idleMs: ' + (await text(p, '.tt-idlebar')));
  lastSocket().ws.send(JSON.stringify({ t: 'state', status: 'on', idleAt: Date.now() + 900000, closesAt: Date.now() + 7000000 }));
  ok(await waitState(p, /Connected/), 'on again');
  const firstWs = API.ws;
  await lastSocket().ws.close({ code: 1011 });
  ok(await waitState(p, /Disconnected/), 'the connection lost: Disconnected');
  ok(/Connection lost/.test(await text(p, '.tt-termover')) && /wait 15 min/.test(await text(p, '.tt-termover')), 'the overlay: Connection lost, with Reconnect');
  await shot(p, '/term_desktop_lost.png');
  await p.click('[data-k=reconnect]');
  ok(await waitState(p, /Connected/), 'Reconnect → Connected');
  const re = API.calls.filter(c => c.op === '/v1/code/open-workspace').pop();
  ok(re.input.workspaceId === firstWs, 'Reconnect asks for the same workspace (workspaceId)');
  // the workspace closes (idle)
  lastSocket().ws.send(JSON.stringify({ t: 'closed', why: 'idle' }));
  await lastSocket().ws.close({ code: 4000 });
  API.closed.add(firstWs);
  ok(await waitState(p, /Closed/), 'closed by the server: Closed');
  ok(/after 15 min without use/.test(await text(p, '.tt-termover')) && /Start a new workspace/.test(await text(p, '.tt-termover')), 'the overlay: closed after 15 min, Start a new workspace');
  await shot(p, '/term_desktop_closed.png');
  await p.click('[data-k=new]');
  ok(await waitState(p, /Connected/) && API.ws !== firstWs, 'Start a new workspace → a new one, Connected');
  // Restart workspace…
  await p.click('[data-k=menu]');
  await p.click('[data-k=mi-restart]');
  ok(/Restart the workspace\?/.test(await text(p, '.tt-restartq')) && /Everything you made in it is deleted/.test(await text(p, '.tt-restartq')), 'Restart asks first, and says what it deletes and what stays');
  await shot(p, '/term_desktop_restart.png');
  await p.click('[data-k=restart-cancel]');
  ok(!(await p.$('.tt-restartq')) && !API.calls.some(c => c.op === '/v1/code/close-workspace'), 'Cancel keeps the workspace');
  const second = API.ws;
  await p.click('[data-k=menu]');
  await p.click('[data-k=mi-restart]');
  await p.click('[data-k=restart-go]');
  ok(await waitState(p, /Connected/) && API.calls.some(c => c.op === '/v1/code/close-workspace' && c.input.workspaceId === second) && API.ws !== second, 'Restart closes the workspace and opens a new one');

  console.log('C · Check my work');
  await p.click('[data-k=foot-check]');
  ok(/Noema looks at your workspace/.test(await text(p, '.tt-checkarea')), 'the Check view says what Noema looks at');
  API.passAll = true;
  await p.click('.tt-checkarea [data-k=check]');
  await p.waitForFunction(() => !document.querySelector('.tt-checkarea [aria-disabled=true]') && /6 of 6|All/.test(document.querySelector('.tt-checkarea').innerText), null, { timeout: 8000 }).catch(() => null);
  const chk = API.calls.filter(c => c.op === '/v1/learn/check-tool-task').pop();
  ok(chk && chk.input.environment === 'workspace' && chk.input.scope === API.ws && chk.input.tool === 'terminal@1', 'the check: terminal@1, environment workspace, the workspace as scope');
  ok(/project is a Git repository/.test(await text(p, '.tt-checkarea')), 'the result list names the conditions');
  const res = await p.evaluate(() => LOG.filter(l => l.type === 'result').map(l => l.payload));
  ok(res.length === 1 && res[0].passed === true, 'the result goes out as the activity’s result');
  await shot(p, '/term_desktop_check.png');
  ok((await p.$$eval('.tt-rail.slim button.done', bs => bs.length)) === 4, 'every step and Check are ticked on the rail');
  await p.click('[data-k=to-term]');
  ok(await p.evaluate(() => !document.querySelector('.tt-termarea').hidden), 'Back to the terminal');
  await p.click('[data-k=close]');
  ok(!(await p.$('.tt-fs')) && lastSocket().open === false, 'Back to the lesson closes the screen and its connection (the workspace stays)');
  ok(!API.calls.some(c => c.op === '/v1/code/close-workspace' && c.input.workspaceId === API.ws), 'leaving does not close the workspace');
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function phone(browser, base) {
  console.log('D · 320 px');
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  await routes(ctx);
  const p = await ctx.newPage();
  await p.goto(base + '/host.html');
  await p.evaluate(() => window.READY);
  await p.evaluate(a => window.mount(a), TASK);
  await p.waitForSelector('.tt-card');
  await p.locator('.tt-card button', { hasText: 'Start task' }).click();
  ok(await waitState(p, /Connected/), 'Connected at 320 px');
  ok(await noSideways(p), 'the terminal task at 320 px: nothing scrolls sideways');
  // a long line in the terminal stays in its box
  lastSocket().ws.send(Buffer.from('x'.repeat(400) + '\r\n'));
  await sleep(200);
  ok(await noSideways(p), 'a long line stays in the terminal’s box');
  const box = await p.evaluate(() => { const r = document.querySelector('.tt-termwrap').getBoundingClientRect(); return { w: r.width, h: r.height }; });
  ok(box.w <= 320 && box.h >= 200, 'the terminal fills the width, at least 200 px high: ' + JSON.stringify(box));
  await shot(p, '/term_320_connected.png');
  await p.click('[data-k=fold]');
  ok(await noSideways(p), 'the unfolded step at 320 px: nothing scrolls sideways');
  await shot(p, '/term_320_unfolded.png');
  await p.click('[data-k=fold]');
  lastSocket().ws.send(JSON.stringify({ t: 'state', status: 'idle', idleAt: Date.now() + 120000, closesAt: Date.now() + 7000000 }));
  ok(await waitState(p, /Closes in 2 min/) && (await noSideways(p)), 'the idle banner at 320 px: nothing scrolls sideways');
  await shot(p, '/term_320_idle.png');
  await p.click('[data-k=foot-check]');
  ok(await noSideways(p), 'the Check view at 320 px: nothing scrolls sideways');
  await ctx.close();
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await pw.chromium.launch();
  try {
    await desktop(browser, base);
    await phone(browser, base);
  } catch (e) { fails++; console.log('  ✗ ' + (e && e.stack || e)); }
  await browser.close();
  server.close();
  console.log(fails ? `terminal_tasks: ${fails} failed` : 'terminal_tasks: all passed');
  process.exit(fails ? 1 : 0);
})();
