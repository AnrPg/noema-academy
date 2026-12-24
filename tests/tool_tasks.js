/* tool-task@1's screens in a real browser (src/runtimes/tool-task; docs/TOOL_TASKS.md §16, docs/adr/057 "The screens"):
     node tests/tool_tasks.js            (needs `node tools/esbuild.mjs` and `node tools/i18n/build.js`; Playwright, chromium)
   A sample AWS task of a course runs against LocalStack answers replayed from src/adapters/aws/fixtures/localstack.json (a
   routed http://localhost:4566: an empty account, then the learner's work done) and against a routed API for the learner's own
   account (POST /v1/learn/check-tool-task, which checks that the key comes only in the Noema-Tool-Credential header). It checks:
     A the card, Start task → full screen (a dialog), the course's question (LocalStack or my AWS, asked once, with the course's
       counts and the authors' cost notes), the step rail with Check as its last stop, a hint (×0.85, count in its tooltip), the
       watched step (needs a real account: shown with its expected result, not graded), a check that fails then passes (the list
       of conditions, found · want, the score bar, a dot per attempt, an aria-live region), Back to the lesson and the card;
     B ⋮ › where I do the tasks → my AWS → the inline linking helper (1 get the key, 2 paste and test): a wrong key id refused, a
       key tested and kept, the check through the API with the key in the header only, never in the body;
     C Settings › Accounts (its section Linked tools): the list, the AWS page (masked key, last use, used by), the LocalStack address, the course's place,
       unlink (asked first, Keep then Remove) → not linked; the key never lies in IndexedDB as plain text;
     D at 320 px nothing scrolls sideways (card, place, step, result, link, Settings); the rail shows the current stop's
       label only, each stop keeps its own name; where the browser cannot draw a text field as dots, the key is a password
       field outside any form, with the managers' opt-outs (review 2 U9);
     E the app's own shell (index.html, tests/serve.js): Settings › Accounts through #/me and #/me/tools, its crumbs and the
       tool's page (review T23); the linked tools of an account leave the device on a real sign-out (engine/cloud.js's
       noema:signout, records named u_<uid>|…), on Log out of a local profile and when a profile is deleted (review 2 U1).
   Review phase 3 (reviews/tool-tasks/phase3-review-1.md) also: build/tools.js is loaded only when a tool task needs it, its
   styles put in by it (T22); the choice lands in the account's settings record on Noema.kv, other settings kept, the open
   lesson's copy told (T30); the page behind is inert, Tab stays inside, focus goes to the verdict after Check and the
   verdict is said in one aria-live region (T8, T24); no password field and no form, so no password manager offers to save
   the key (T11); Esc asks before a typed key is dropped (T24); a check names the published pack (T3) and its copy's version, and a newer published course gets a note (U6); a part that could
   not be read is said next to its conditions (T9); a refused key is told from a missing permission, with Replace key
   inline (T10); LocalStack running but refusing this site gets the docker command with this site's origin (T5); the last
   result comes back with the saved state (T17).
   Review 2 (reviews/tool-tasks/phase3-review-2.md) also: while a check runs, or beside an error, the earlier result is dimmed
   and named as the earlier one; an open ⋮ menu stays open when a check ends; the live region is never detached and the
   verdict is said once (the focused heading; the region adds the score) (U3, U17); the kept result holds no value read from
   the account (U7); the hidden key's field says so and cannot be copied (U9); a published course's refused check has its own
   words, without "Try again" (U5). Every wait after a check waits for the check to end first (the flake of U3).
   Screenshots in $SHOTS (default /tmp/noema_shots): tt_desktop_*.png and tt_320_*.png. The fake tool (src/adapters/fake) is
   covered by src/composition/tool-tasks-device.test.ts: a task of the runtime names a tool of TOOL_CATALOG. */
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(ROOT, 'build', 'runtimes.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'esbuild.mjs')], { stdio: 'inherit' });
if (!fs.existsSync(path.join(ROOT, 'engine', 'i18n', 'en.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'i18n', 'build.js')], { stdio: 'inherit' });
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

/* ---------- LocalStack, replayed: the answers of a real LocalStack 3.8 (src/adapters/aws/fixtures/localstack.json) ---------- */
const REC = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'adapters', 'aws', 'fixtures', 'localstack.json'), 'utf8')).tests;
const keyOf = (method, url, target, body) => {
  const action = /(?:^|&)Action=([A-Za-z]+)/.exec(body || '');
  return [method, url, target || '', action ? action[1] : ''].join(' ');
};
const table = exchanges => { const m = new Map(); for (const e of exchanges) if (/^(GET|POST)$/.test(e.method)) m.set(keyOf(e.method, e.url, e.target, e.body), e); return m; };
// test 1: a fresh LocalStack (nothing there); test 4: a bucket noema-logs with versioning on, a table orders and a user alice
const EMPTY = table(REC[1]), DONE = table(REC[4].slice(5));
let LS = { state: EMPTY, calls: 0, up: true, cors: true, delay: 0 };
/* token-shaped strings are made at run time (GitHub's push protection refuses AKIA… literals) */
const KID = ['AK', 'IA', 'IOSFODNN7EXAMPLE'].join('');
const PUBLISHER = '0f8fad5b-d9cb-469f-a165-70867728950e';

/* ---------- the page ---------- */
// tool-task@1's own styles are not here: build/tools.js puts them into the page (review T22)
const CSS = [...['engine/tokens.css', 'src/ui/styles/base.css'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')), require('./actp.js').css()].join('\n');
const js = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--');
const ACTP_SRC = require('./actp.js').page();   // the app's protocol checks (src/features/activities/domain/protocol.ts)

const S = (o) => ({ en: o });
const TASK = {
  id: 'tt-logs', runtime: 'tool-task@1', tool: 'aws@1', stateVersion: 1,
  environments: ['localstack', 'real'], costNote: 'cost', goal: 'goal', title: 'title', region: 'us-east-1',
  steps: [
    { id: 'bucket', text: 's1', hints: ['h1a', 'h1b'], checks: ['bucket', 'versioned'] },
    { id: 'table', text: 's2', hints: ['h2'], checks: ['table'] },
    { id: 'user', text: 's3', hints: ['h3'], checks: ['user'], needs: 'real', expected: 'e3' },
  ],
  checks: [
    { id: 'bucket', label: 'c1', path: 's3.buckets[name=noema-logs]', op: 'exists' },
    { id: 'versioned', label: 'c2', path: 's3.buckets[name=noema-logs].versioning', op: 'equals', value: 'Enabled' },
    { id: 'table', label: 'c3', path: 'dynamodb.tables[name=orders].billingMode', op: 'equals', value: 'PAY_PER_REQUEST' },
    { id: 'user', label: 'c4', path: 'iam.users[name=alice]', op: 'exists' },
  ],
  pass: 1,
  strings: S({
    title: 'Logs that keep every version', goal: 'A versioned bucket for the logs and a table for the orders',
    cost: 'A bucket and a table on the free tier cost nothing in the first year; an IAM user is free.',
    s1: 'Create the bucket noema-logs and turn on versioning', h1a: 'S3 › Create bucket', h1b: 'Properties › Bucket Versioning › Enable',
    s2: 'Create the DynamoDB table orders, on demand', h2: 'DynamoDB › Create table, capacity: On-demand',
    s3: 'Create the IAM user alice for the reports', h3: 'IAM › Users › Create user', e3: 'The user alice appears in IAM › Users, with no access keys yet.',
    c1: 'The bucket noema-logs exists', c2: 'Versioning is on', c3: 'The table orders is billed on demand', c4: 'The user alice exists',
  }),
};
// a second AWS task of the course, all of it runs on LocalStack (the course's counts: 1 of 2 fully)
const TASK2 = {
  id: 'tt-fn', runtime: 'tool-task@1', tool: 'aws@1', stateVersion: 1, environments: ['localstack', 'real'], costNote: 'cost', goal: 'goal', title: 'title',
  steps: [{ id: 'fn', text: 's1', hints: ['h'], checks: ['fn'] }],
  checks: [{ id: 'fn', path: 'lambda.functions[name=hello].runtime', op: 'matches', pattern: '^python3' }],
  strings: S({ title: 'A function that answers', goal: 'A Lambda function hello', cost: 'A Lambda call is free for the first million a month.', s1: 'Create the function', h: 'Lambda › Create function' }),
};

const HOST = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>tool-task host</title>
<style>:root{--line:#e3e1da;--bg:#fafaf7;--bg2:#f2f1ec;--card:#fff;--ink:#222;--ink2:#555;--ink3:#888;--ok:#2f8f5b;--ok-bg:#e8f4ec;--bad:#c0483f;--bad-bg:#f9e9e7;--warn:#a86a12;--warn-bg:#fbf1df;--info:#3d6fa8;--info-bg:#e9f0f8;--c:#4a6fa5;--c-bg:#eef2f8;--c-ink:#2c4a73;--c-fill:#4a6fa5;--c-on:#fff;--shadow:0 1px 3px rgba(0,0,0,.08);--mono:ui-monospace,monospace;--font:system-ui,sans-serif;--z-overlay:300;--ease:cubic-bezier(.2,.7,.2,1)}
body{margin:0;padding:12px;font-family:var(--font);background:var(--bg);color:var(--ink)} .lesson{max-width:760px;margin:0 auto}
${CSS}</style><body><div class="lesson"><p>Lesson text before the task.</p><div id="box" class="act-box"></div><div id="set"></div></div>
<script>window.NOEMA_CONFIG = { apiUrl: 'https://api.noema.test', activities: { 'tool-task@1': true } };
window.KV = { 'noema1:acc-1:a:settings': JSON.stringify({ theme: 'dark' }) };
window.S = { settings: { theme: 'dark' } };
window.Noema = { account: { id: 'acc-1' },
  kv: { get: function (k) { return k in KV ? KV[k] : null; }, set: function (k, v) { KV[k] = String(v); }, accountKey: function (n) { return 'noema1:acc-1:a:' + n; } },
  subject: { id: 'aws-course' }, subjectMeta: { id: 'aws-course', publicFrom: '${PUBLISHER}', publicId: 'aws-basics' }, pack: { version: '1.3.0' } };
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
var ITEMS = ${JSON.stringify({ [TASK.id]: TASK, [TASK2.id]: TASK2 })};
var host = {
  t: function (k, v) { return NoemaI18n.t(k, v); },
  message: ACTP.out, setting: function (k) { return SETTINGS[k]; }, setSetting: function (k, v) { SETTINGS[k] = v; }, flags: function () { return {}; },
  warn: function () { console.warn.apply(console, arguments); }, now: function () { return Date.now(); }, check: ACTP.check,
  asset: function (p) { return '/engine/' + p; }, compute: null, items: function () { return ITEMS; }, expr: function () { return null; },
  loadedRuntime: function () { return null; }, config: function (k) { return (window.NOEMA_CONFIG || {})[k]; },
  num: function (n) { return NoemaI18n.fmt ? NoemaI18n.fmt.number(n) : String(n); }, simView: function () { return null; },
  subject: function () { return 'aws-course'; }
};
window.BEFORE = { piece: typeof window.__noemaToolsPiece, style: !!document.getElementById('noema-tool-task-css') };
window.READY = __noemaRuntimesPiece.plugins.find(function (p) { return p.manifest.id === 'tool-task@1'; }).entry().then(function (m) { window.RT = m.create(host); });
window.mount = function (act, state) {
  if (window.H) window.H.close();
  var box = document.getElementById('box'); box.innerHTML = '';
  window.H = RT.mount(box, { act: act, title: act.id,
    init: { activityId: act.id, locale: 'en', strings: act.strings.en, stateVersion: 1, state: state || null },
    onMessage: function (raw) { var r = ACTP.check(raw); LOG.push({ type: raw && raw.type, ok: r.ok, payload: raw && raw.payload }); },
    onFail: function (why) { LOG.push({ type: 'fail', why: why }); } });
  return true;
};
window.lastState = function () { var s = LOG.filter(function (l) { return l.type === 'state'; }).pop(); return s ? s.payload.data : null; };
window.settingsPage = function (tool) {
  if (window.UNSET) window.UNSET();
  var box = document.getElementById('set'); box.innerHTML = '';
  __noemaToolsPiece.useSettings({ get: function (k) { return SETTINGS[k]; }, set: function (k, v) { SETTINGS[k] = v; } });
  window.UNSET = __noemaToolsPiece.settings(box, { t: function (k, v) { return NoemaI18n.t(k, v); }, tool: tool || null,
    go: function (hash) { var m = /^#\\/me\\/tools(?:\\/(.+))?$/.exec(hash); window.settingsPage(m && m[1] ? decodeURIComponent(m[1]) : null); },
    when: function (ms) { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); },
    subjectName: function (id) { return id === 'aws-course' ? 'AWS for data engineers' : id; } });
};
</script>`;

const LOADS = {};
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u === '/host.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return r.end(HOST); }
  if (u === '/build/runtimes.js' || u === '/build/tools.js') {
    LOADS[u] = (LOADS[u] || 0) + 1;
    r.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    return r.end(fs.readFileSync(path.join(ROOT, u.slice(1))));
  }
  r.writeHead(404); r.end('no');
});

/* ---------- the routes: LocalStack and our API ---------- */
const API = { calls: [], fail: false, mode: 'ok' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,HEAD,OPTIONS', 'access-control-expose-headers': '*' };
async function routes(ctx) {
  await ctx.route('http://localhost:4566/**', async route => {
    const q = route.request();
    if (!LS.up) return route.abort('connectionrefused');
    const u0 = new URL(q.url());
    // LocalStack's health answers anyone (read with mode no-cors: an opaque answer is enough)
    if (u0.pathname === '/_localstack/health') return route.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"services":{}}' });
    // LocalStack running, but this site is not among its allowed origins: the browser refuses the answer, and the page sees
    // only a TypeError, as for a CORS refusal (a routed answer is not CORS-checked, so the request fails here)
    if (!LS.cors) return route.abort('failed');
    if (LS.delay) await sleep(LS.delay);
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    LS.calls++;
    const u = new URL(q.url());
    const hit = LS.state.get(keyOf(q.method(), u.pathname + u.search, q.headers()['x-amz-target'], q.postData() || ''));
    if (hit) return route.fulfill({ status: hit.status, headers: { ...CORS, 'content-type': hit.response.startsWith('{') ? 'application/x-amz-json-1.0' : 'text/xml' }, body: hit.response });
    // a call not recorded (a PUT of prepare, a list the account answers empty)
    return route.fulfill({ status: 200, headers: CORS, body: '' });
  });
  await ctx.route('https://api.noema.test/**', async route => {
    const q = route.request();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const body = q.postData() || '';
    const hdr = q.headers()['noema-tool-credential'] || '';
    let cred = null; try { cred = JSON.parse(Buffer.from(hdr.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')); } catch (e) { /* none */ }
    const input = JSON.parse(body || '{}');
    API.calls.push({ url: q.url(), body, cred, input });
    const problem = (status, code, params) => route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/problem+json' }, body: JSON.stringify({ type: 'about:blank', title: code, status, code, detail: code, params, retryable: false }) });
    // AWS refused the key itself (InvalidClientTokenId), or the key works but lacks a permission (AccessDenied)
    if (API.mode === 'refused') return problem(403, 'tool.denied', { service: 's3', aws: 'InvalidClientTokenId' });
    if (API.mode === 'denied') return problem(403, 'tool.denied', { service: 's3', aws: 'AccessDenied' });
    // the course's published checks cannot be read (src/features/tool-tasks/application/check.ts, rule tool.published: U5)
    if (API.mode === 'unpublished') return problem(422, 'input.constraint', { rule: 'tool.published', reason: 'no-task' });
    if (API.mode === 'no-source') return problem(422, 'input.constraint', { rule: 'tool.published', reason: 'no-source' });
    const assertions = input.assertions || [];
    const okAll = !API.fail && cred && cred.kind === 'aws-keys' && cred.id === KID;
    // partial: IAM could not be read (the key may not list users): its condition is not read, the others hold
    const unread = a => API.mode === 'partial' && /^iam/.test(a.path);
    const results = assertions.map(a => { const y = !!okAll && !unread(a); return { id: a.id, label: a.label ?? null, ok: y, weight: a.weight || 1, found: y ? 1 : 0, ...(y ? { got: a.value ?? 'alice' } : {}) }; });
    const held = results.filter(r => r.ok).length;
    const data = { score: assertions.length ? held / assertions.length : 0, passed: held === assertions.length, detail: results.map(r => (r.ok ? '+' : '-') + r.id).join(' '), results, observedAt: new Date().toISOString(), assertionsFrom: 'device',
      ...(API.mode === 'partial' ? { partial: [{ key: 'iam', code: 'tool.denied' }] } : {}),
      // newer: the course was published again since this copy was added (U6): graded with the published pack, which differs
      ...(API.mode === 'newer' ? { assertionsFrom: 'published', pack: { sha256: 'f'.repeat(64), version: '1.4.0', differs: true } } : {}) };
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
  });
}

const noSideways = p => p.evaluate(() => {
  const els = [document.scrollingElement, ...document.querySelectorAll('.tt-fs')];
  return els.every(e => !e || e.scrollWidth <= e.clientWidth + 1);
});
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const fsText = p => text(p, '.tt-fs');
const clickText = async (p, sel, words, { during = false } = {}) => {
  const loc = p.locator(sel, { hasText: words }).first();
  await loc.click();
  // a check runs on: wait for it to end (its button is aria-disabled while it runs), so the next read is of its own result, not
  // the one before it still on screen, and a redraw at its end cannot close a menu opened next (a busy CI runner showed both);
  // `during` reads the screen while the check still runs (U3)
  if (!during && /^Check|Done, check/.test(words)) await idle(p);
};
const idle = p => p.waitForFunction(() => !document.querySelector('.tt-fs [aria-disabled="true"], .tt-box [aria-disabled="true"]'), null, { timeout: 20000 });
/** a screenshot with the pointer out of the way (a hovered button shows its tooltip) */
const shot = async (p, name, full) => { await p.mouse.move(2, 2); await sleep(60); await p.screenshot({ path: SHOTS + name, ...(full ? { fullPage: true } : {}) }); };
/** a check has ended: its button is no longer busy (a wait for result text alone can see the previous result: U3) */
const checkEnded = p => p.waitForFunction(() => !document.querySelector('.tt-fs [data-k=check][aria-disabled=true]') && !document.querySelector('.tt-live[aria-busy=true]'), null, { timeout: 15000 });
/** after a click on Check: the check ended, then its result (or error) */
const afterCheck = async (p, fn) => { await checkEnded(p); await p.waitForFunction(fn, null, { timeout: 15000 }); };
const resultsOf = p => p.evaluate(() => LOG.filter(l => l.type === 'result').map(l => ({ ok: l.ok, ...l.payload })));

async function desktop(browser, base) {
  console.log('A · the task in full screen (1280 × 820)');
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  await routes(ctx);
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(base + '/host.html');
  const before = await p.evaluate(() => window.BEFORE);
  ok(before.piece === 'undefined' && !before.style, 'build/runtimes.js alone: no tool-task code, no tool-task styles (T22)');
  ok(!/tt-rail|noema-device-secrets/.test(fs.readFileSync(path.join(ROOT, 'build', 'runtimes.js'), 'utf8')), 'build/runtimes.js holds none of tool-task@1 (T22)');
  await p.evaluate(() => window.READY);
  ok(LOADS['/build/tools.js'] === 1 && (await p.evaluate(() => !!document.getElementById('noema-tool-task-css'))), 'tool-task@1 loads build/tools.js once, which puts in its styles (T22)');
  await p.evaluate(a => window.mount(a), TASK);
  await p.waitForSelector('.tt-card');
  const card = await text(p, '.tt-card');
  ok(/Logs that keep every version/.test(card) && /Tool task · 3 steps/.test(card) && /Start task/.test(card), 'the card: title, "Tool task · 3 steps", Start task');
  await shot(p, '/tt_desktop_card.png');

  await clickText(p, '.tt-card button', 'Start task');
  await p.waitForSelector('.tt-fs[role=dialog][aria-modal=true]');
  ok(await p.evaluate(() => document.documentElement.classList.contains('tt-open')), 'Start task opens the task over the page (a modal dialog)');
  ok(await p.evaluate(() => document.querySelector('.lesson').inert === true || !!document.querySelector('.lesson').closest('[inert]')), 'the page behind the task is inert (T24)');
  let t = await fsText(p);
  ok(/Where will you do the AWS tasks\?/.test(t), 'the course is asked once where its AWS tasks run');
  ok(/1 of 2 tasks fully/.test(t) && /1 task: you watch the steps that need a real account/.test(t) && /All 2 tasks for real/.test(t), 'the counts come from the course’s tasks: 1 of 2 fully, 1 with watched steps');
  ok(await p.evaluate(() => document.activeElement && document.activeElement.tagName === 'H3'), 'focus moves to the view’s heading');
  await p.click('.tt-fold summary');
  t = await fsText(p);
  ok(/A bucket and a table on the free tier cost nothing/.test(t) && /A Lambda call is free/.test(t), 'the authors’ cost notes are listed as written');
  await shot(p, '/tt_desktop_place.png');
  await clickText(p, '.tt-foot button', 'Continue');
  await p.waitForSelector('.tt-rail');
  const kept = await p.evaluate(() => ({ rec: JSON.parse(KV['noema1:acc-1:a:settings']), copy: S.settings.toolPlaces, page: SETTINGS.toolPlaces }));
  ok(JSON.stringify(kept.rec.toolPlaces) === '{"aws-course":{"aws@1":"emulator"}}' && kept.rec.theme === 'dark', 'the choice is written per course into the account’s settings record (toolPlaces), the other settings kept (T30) — ' + JSON.stringify(kept.rec));
  ok(JSON.stringify(kept.copy) === '{"aws-course":{"aws@1":"emulator"}}' && kept.page === undefined, 'the open lesson’s copy of the settings is told at once; nothing goes the page’s own way');
  const rail = await p.evaluate(() => [...document.querySelectorAll('.tt-rail button')].map(b => b.className + '|' + b.innerText.replace(/\s+/g, ' ')));
  ok(rail.length === 4 && /Check$/.test(rail[3]) && /watch/.test(rail[2]), 'the rail: 3 steps, the third watched, Check as the last stop');
  ok(/LocalStack/.test(await text(p, '.tt-fs-top')), 'the place chip shows LocalStack');
  const box = await p.evaluate(() => { const r = document.querySelector('.tt-rail').getBoundingClientRect(), m = document.querySelector('.tt-main').getBoundingClientRect(); return { rail: r.right, main: m.left }; });
  ok(box.rail <= box.main + 1, 'on a wide screen the rail is on the left of the step');

  // a hint
  const tip = await p.evaluate(() => [...document.querySelectorAll('.tt-main button')].find(b => /Hint/.test(b.innerText))?.getAttribute('data-tip'));
  ok(/×0.85/.test(tip || '') && /2 hints left/.test(tip || ''), 'Hint’s tooltip: ×0.85 and how many are left — ' + tip);
  await clickText(p, '.tt-main button', 'Hint');
  ok(/S3 › Create bucket/.test(await fsText(p)), 'Hint shows the step’s first hint');
  ok((await p.evaluate(() => lastState().hints.bucket)) === 1, 'the hint is saved with the state');
  await shot(p, '/tt_desktop_step.png');

  await clickText(p, '.tt-foot button', 'Done, next');
  ok(/Step 2 of 3/.test(await fsText(p)), 'Done, next → step 2');
  await clickText(p, '.tt-foot button', 'Done, next');
  t = await fsText(p);
  ok(/Shown, not done: LocalStack can['’]t run this step/.test(t) && /The user alice appears in IAM › Users/.test(t) && /Not graded/.test(t), 'the third step is watched: its expected result, not graded');
  await shot(p, '/tt_desktop_watch.png');
  await clickText(p, '.tt-foot button', 'Done, check');
  t = await fsText(p);
  ok(/Check your work/.test(t) && /1 step is only shown here and left out of the score/.test(t), 'the check view says the watched step leaves the score');

  // a check that fails: an empty LocalStack
  LS.state = EMPTY;
  await clickText(p, '.tt-main button', 'Check my work');
  await p.waitForSelector('.tt-live .tt-cond, .tt-live li', { timeout: 15000 });
  t = await text(p, '.tt-live');
  ok(/0 of 3 checks pass/.test(t) || /Does not hold/.test(t), 'an empty account: the conditions do not hold');
  ok(!/The user alice exists/.test(t), 'the watched step’s check is not in the list');
  ok(/found/.test(t), 'each condition says what was found');
  const wants = await p.evaluate(() => [...document.querySelectorAll('.tt-live li.bad')].map(li => !!li.querySelector('.want')));
  ok(wants.includes(true) && wants.includes(false), 'what a condition wants shows only after a hint of its step (the bucket’s, not the others’) — ' + JSON.stringify(wants));
  const live = await p.evaluate(() => [...document.querySelectorAll('.tt-fs [aria-live]')].map(e => e.className + '|' + e.getAttribute('aria-live')));
  ok(live.length === 1 && /tt-announce\|polite/.test(live[0]), 'one aria-live region in the task (T8) — ' + live.join(', '));
  await p.waitForFunction(() => /Score/.test(document.querySelector('.tt-announce')?.textContent || ''), null, { timeout: 3000 }).catch(() => {});
  const said = await p.evaluate(() => document.querySelector('.tt-announce').textContent);
  ok(/Score 0/.test(said) && !/of 3/.test(said), 'the verdict is said once: the focused heading reads it, the region adds only the score (U17) — ' + said);
  await p.evaluate(() => { window.__live = document.querySelector('.tt-announce'); });
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'tt-v-tt-logs' && document.activeElement.closest('.tt-fs')), 'after Check the focus is on the verdict, inside the task (T8)');
  // Tab stays inside the task
  let outside = 0;
  for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); if (!(await p.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.tt-fs')))) outside++; }
  for (let i = 0; i < 5; i++) { await p.keyboard.press('Shift+Tab'); if (!(await p.evaluate(() => !!document.activeElement && !!document.activeElement.closest('.tt-fs')))) outside++; }
  ok(outside === 0, 'Tab and Shift+Tab stay inside the task (' + outside + ' outside)');
  let res = await resultsOf(p);
  ok(res.length === 1 && res[0].ok && res[0].passed === false && res[0].score === 0, 'reported: score 0, not passed');
  await shot(p, '/tt_desktop_fail.png');

  // the learner does the work; the check passes
  LS.state = DONE;
  LS.delay = 1200;
  await clickText(p, '.tt-main button', 'Check again', { during: true });
  // while it runs: the earlier result is dimmed and named as the earlier one (U3)
  await p.waitForSelector('.tt-live.stale[aria-busy=true]', { timeout: 3000 }).catch(() => {});
  const during = await p.evaluate(() => ({ stale: !!document.querySelector('.tt-live.stale[aria-busy=true]'), line: document.querySelector('.tt-live .tt-stale')?.innerText || '', heading: !!document.querySelector('.tt-live #tt-v-tt-logs') }));
  ok(during.stale && /Last result \(.+\) · checking again/.test(during.line) && !during.heading, 'while a check runs, the earlier result is dimmed under “Last result (…) · checking again…” (U3) — ' + JSON.stringify(during));
  // the ⋮ menu opened while it runs stays open when the check ends (U3: the redraw closed it, and the test's click timed out)
  await p.click('.tt-menuwrap button');
  await checkEnded(p);
  const menu = await p.evaluate(() => ({ open: !!document.querySelector('.tt-menu:not([hidden])'), expanded: document.querySelector('.tt-menuwrap button')?.getAttribute('aria-expanded'), focus: !!document.activeElement?.closest('.tt-menu') }));
  ok(menu.open && menu.expanded === 'true' && menu.focus, 'a ⋮ menu opened during the check is still open, its item focused, when the check ends (U3) — ' + JSON.stringify(menu));
  await p.keyboard.press('Escape');
  LS.delay = 0;
  await p.waitForFunction(() => /All checks pass/.test(document.querySelector('.tt-live')?.innerText || ''), null, { timeout: 15000 });
  ok(await p.evaluate(() => window.__live === document.querySelector('.tt-announce') && window.__live.isConnected), 'the live region is the same node after every redraw (U17)');
  res = await resultsOf(p);
  const last = res[res.length - 1];
  ok(last.passed === true && Math.abs(last.score - 0.85) < 1e-9 && last.detail === '+bucket +versioned +table', 'the work done: passed, score 1 × 0.85 for the hint, the watched check left out — ' + JSON.stringify(last));
  const dots = await p.evaluate(() => [...document.querySelectorAll('.tt-live .tt-attempts i')].length);
  ok(dots >= 2, 'a dot per attempt (' + dots + ')');
  const math = await p.evaluate(() => [...document.querySelectorAll('.tt-live [data-tip]')].map(e => e.getAttribute('data-tip')).find(s => /×/.test(s) || /hint/.test(s)) || '');
  ok(/3 of 3 checks hold/.test(math) && /0.85/.test(math) && /= 85%/.test(math), 'the score’s sum in a tooltip — ' + math);
  const api = await p.evaluate(() => [...document.querySelectorAll('.tt-live [data-tip]')].map(e => e.getAttribute('data-tip')).filter(s => /^Read with/.test(s)));
  ok(api.some(s => /ListBuckets|GetBucketVersioning|DescribeTable/.test(s)), 'the API call it read in a tooltip — ' + api.slice(0, 2).join(' · '));
  ok(await noSideways(p), 'nothing scrolls sideways');
  await shot(p, '/tt_desktop_pass.png');

  // the tooltip shows on hover
  await p.locator('.tt-live [data-tip]').first().hover();
  await sleep(250);
  ok(await p.evaluate(() => [...document.querySelectorAll('.tt-tip')].some(x => !x.hidden && x.innerText.length > 3)), 'a detail shows in a tooltip on hover');

  // Back to the lesson
  await p.keyboard.press('Escape');
  await p.waitForSelector('.tt-fs', { state: 'detached' });
  ok(/All checks pass/.test(await text(p, '.tt-card')) && /Continue the task/.test(await text(p, '.tt-card')), 'Esc: back to the lesson; the card shows the last result and Continue the task');
  ok(await p.evaluate(() => document.activeElement && /Continue the task/.test(document.activeElement.innerText)), 'focus returns to the card’s button');
  ok(await p.evaluate(() => !document.querySelector('[inert]')), 'the page behind is given back (no inert left)');
  const saved = await p.evaluate(() => lastState());
  ok(saved && saved.last && saved.last.passed === true && typeof saved.last.at === 'number', 'the last result is saved with the task’s state (T17)');
  ok(!/"got"|Enabled|PAY_PER_REQUEST/.test(JSON.stringify(saved)) && saved.last.results.every(r => typeof r.ok === 'boolean' && typeof r.found === 'number'), 'the kept result holds ok and found per condition, no value read from the account (U7)');
  await p.evaluate(([a, st]) => window.mount(a, st), [TASK, saved]);
  await p.waitForSelector('.tt-card');
  const again = await text(p, '.tt-card');
  ok(/All checks pass/.test(again) && (await p.evaluate(() => !!document.querySelector('.tt-card time[datetime]'))), 'a new visit (the state restored): the card shows the last result and its time — ' + again.replace(/\s+/g, ' '));

  // LocalStack down: a clear error
  LS.up = false;
  await clickText(p, '.tt-card button', 'Continue');
  await p.waitForSelector('.tt-fs');
  await clickText(p, '.tt-rail button', 'Check');
  t = await text(p, '.tt-live');
  ok(/All checks pass/.test(t) && !/Enabled|PAY_PER_REQUEST/.test(t), 'the result read back from the state: what held, without the values (U7) — ' + t.replace(/\s+/g, ' ').slice(0, 120));
  await clickText(p, '.tt-main button', 'Check again');
  await checkEnded(p);
  await p.waitForSelector('.tt-err', { timeout: 15000 });
  const beside = await p.evaluate(() => ({ stale: !!document.querySelector('.tt-live.stale:not([aria-busy=true])'), line: document.querySelector('.tt-live .tt-stale')?.innerText || '' }));
  ok(beside.stale && /from before this error/.test(beside.line), 'beside an error the earlier result is dimmed and named “… from before this error” (U3) — ' + JSON.stringify(beside));
  ok(/LocalStack does not answer at http:\/\/localhost:4566\. Is LocalStack running\?/.test(await text(p, '.tt-err')), 'LocalStack down: “LocalStack does not answer at http://localhost:4566. Is LocalStack running?”');
  ok(await p.evaluate(() => !!document.querySelector('.tt-err .tt-lshelp')), 'with how to start it next to the error');
  LS.up = true; LS.cors = false;
  await clickText(p, '.tt-main button', 'Check again');
  await checkEnded(p);
  await p.waitForFunction(() => /refuses this site/.test(document.querySelector('.tt-err')?.innerText || ''), null, { timeout: 15000 }).catch(async () => console.log('    (the error: ' + (await text(p, '.tt-err')) + ')'));
  await p.evaluate(() => { const d = document.querySelector('.tt-err .tt-lshelp'); if (d) d.open = true; });
  const cmd = await text(p, '.tt-err .tt-cmd');
  ok(cmd.includes('EXTRA_CORS_ALLOWED_ORIGINS=' + base) && /LOCALSTACK_AUTH_TOKEN/.test(cmd) && /localstack\/localstack/.test(cmd), 'LocalStack running but refusing this site: the command allows this site’s origin (T5) — ' + cmd);
  ok(/local network/.test(await text(p, '.tt-err')), 'and says the browser may ask about the local network');
  ok(await p.evaluate(() => document.activeElement && !!document.activeElement.closest('.tt-fs')), 'after an error the focus stays in the task (T8)');
  await shot(p, '/tt_desktop_ls_cors.png');
  LS.cors = true;

  console.log('B · my AWS: the inline link, the check through the API');
  await p.click('.tt-menuwrap button');
  await clickText(p, '.tt-menu [role=menuitem]', 'Where I do the AWS tasks');
  await p.click('.tt-pc:has(input[value=account])');
  await clickText(p, '.tt-foot button', 'Continue');
  await p.waitForSelector('.tt-linkhelp');
  t = await fsText(p);
  ok(/First time with AWS: link your account/.test(t) && /1 Get the key/.test(t) && /IAM › Users/.test(t), 'the linking helper, step 1: how to get a read-only key');
  await shot(p, '/tt_desktop_link1.png');
  await clickText(p, '.tt-linkhelp button', 'I have it');
  const pm = await p.evaluate(() => ({ pw: document.querySelectorAll('input[type=password]').length, form: document.querySelectorAll('.tt-fs form').length,
    ign: [...document.querySelectorAll('.tt-linkhelp input')].every(i => i.getAttribute('data-1p-ignore') !== null && i.getAttribute('data-lpignore') === 'true' && i.getAttribute('autocomplete') === 'off') }));
  ok(pm.pw === 0 && pm.form === 0 && pm.ign, 'no password field and no form; the fields tell password managers to keep out (T11) — ' + JSON.stringify(pm));
  await p.getByLabel('Access key ID').fill('nope');
  await p.getByLabel('Secret access key').fill('wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
  await clickText(p, '.tt-linkhelp button', 'Test and link');
  await p.waitForFunction(() => /does not look right/.test(document.querySelector('.tt-linkhelp .tt-err')?.innerText || ''));
  ok(API.calls.length === 0, 'a key id that is not one is refused before any call');
  await p.getByLabel('Access key ID').fill(KID);
  await shot(p, '/tt_desktop_link2.png');
  // Esc with a key typed: asked first (T24)
  await p.keyboard.press('Escape');
  await p.waitForSelector('.tt-ask', { timeout: 3000 }).catch(() => {});
  ok(/Discard the key you typed\?/.test(await fsText(p)), 'Esc with a key typed asks before discarding it');
  await shot(p, '/tt_desktop_discard.png');
  await clickText(p, '.tt-ask button', 'Keep typing');
  ok((await p.getByLabel('Access key ID').inputValue()) === KID && (await p.locator('.tt-fs').count()) === 1, 'Keep typing: still here, the key as typed');
  await p.getByLabel('Secret access key').click();
  const shown = await p.evaluate(() => { const i = document.querySelector('.tt-linkhelp input.tt-secret'); return !!i && i.type === 'text'; });
  ok(shown, 'the secret is a text field drawn as dots (not a password field)');
  const hid = await p.evaluate(() => {
    const i = document.querySelector('.tt-linkhelp input.tt-secret');
    const copy = new Event('copy', { bubbles: true, cancelable: true }), cut = new Event('cut', { bubbles: true, cancelable: true });
    i.dispatchEvent(copy); i.dispatchEvent(cut);
    return { name: i.getAttribute('aria-label') || '', copy: copy.defaultPrevented, cut: cut.defaultPrevented };
  });
  ok(/^Secret access key \(hidden\)$/.test(hid.name) && hid.copy && hid.cut, 'while hidden, the field’s name says so and the key cannot be copied or cut (U9) — ' + JSON.stringify(hid));
  await p.locator('.tt-linkhelp .tt-in button').last().click();
  const open = await p.evaluate(() => { const i = document.querySelectorAll('.tt-linkhelp .tt-in input')[1]; const e = new Event('copy', { bubbles: true, cancelable: true }); i.dispatchEvent(e); return { name: i.getAttribute('aria-label'), dots: i.classList.contains('tt-secret'), copy: e.defaultPrevented }; });
  ok(open.name === null && !open.dots && !open.copy, 'Show: plain text, named by its label, copyable — ' + JSON.stringify(open));
  await p.locator('.tt-linkhelp .tt-in button').last().click();
  await clickText(p, '.tt-linkhelp button', 'Test and link');
  await p.waitForSelector('.tt-rail', { timeout: 15000 });
  ok(API.calls.length === 1 && API.calls[0].cred && API.calls[0].cred.id === KID, 'the key is tested once through the API, in the header');
  ok(API.calls.every(c => !c.body.includes('wJalrXUtnFEMI') && !c.body.includes(KID)), 'the key is never in a request body');
  ok(API.calls[0].input.probe === true && API.calls[0].input.publisher === undefined, 'the link test is a light probe that names no published pack (T19)');
  ok(/My AWS/.test(await text(p, '.tt-fs-top')), 'the chip now says My AWS');
  const rail2 = await p.evaluate(() => [...document.querySelectorAll('.tt-rail button.watch')].length);
  ok(rail2 === 0, 'in the learner’s own account no step is watched');
  await clickText(p, '.tt-rail button', 'Check');
  await clickText(p, '.tt-main button', 'Check');
  await afterCheck(p, () => /All checks pass/.test(document.querySelector('.tt-live')?.innerText || ''));
  const call = API.calls[API.calls.length - 1];
  ok(/\/v1\/learn\/check-tool-task$/.test(call.url) && call.input.environment === 'real' && call.input.assertions.length === 4, 'the check goes to learn.check_tool_task with all 4 assertions (none watched)');
  ok(call.input.publisher === PUBLISHER && call.input.subject === 'aws-basics', 'with the published pack (T3)');
  ok(call.input.packVersion === '1.3.0', 'and the version of this copy of the course (U6) — ' + call.input.packVersion);
  await shot(p, '/tt_desktop_account.png');

  // a part not read (T9): said above the list and next to its condition
  API.mode = 'partial';
  await clickText(p, '.tt-main button', 'Check again');
  await checkEnded(p);
  await p.waitForSelector('.tt-live .tt-partial', { timeout: 15000 });
  t = await text(p, '.tt-live');
  ok(/Your key may not read iam/.test(t), 'a part not read: the note says which and what to do — ' + (await text(p, '.tt-live .tt-partial')).replace(/\s+/g, ' '));
  ok(await p.evaluate(() => [...document.querySelectorAll('.tt-live li.unread')].length === 1 && /Not allowed to read/.test(document.querySelector('.tt-live li.unread').innerText)), 'its condition says “Not allowed to read”, not just “does not hold”');
  await shot(p, '/tt_desktop_partial.png', true);

  // the published course is newer than this copy (U6): a calm note above the list, update the course
  API.mode = 'newer';
  await clickText(p, '.tt-main button', 'Check again');
  await checkEnded(p);
  await p.waitForSelector('.tt-live .tt-outdated', { timeout: 15000 });
  ok(/This course has a newer version: update it to check this task\./.test(await text(p, '.tt-live .tt-outdated')), 'a published pack that differs from this copy: “This course has a newer version…” (U6)');

  // the key refused (T10): told apart from a missing permission, Replace key inline
  API.mode = 'refused';
  await clickText(p, '.tt-main button', 'Check again');
  await checkEnded(p);
  await p.waitForSelector('.tt-err', { timeout: 15000 });
  ok(/Your key was refused: it is wrong, revoked or has expired/.test(await text(p, '.tt-err')) && (await p.locator('.tt-err button', { hasText: 'Replace key' }).count()) === 1, 'a refused key: said so, with Replace key');
  // the live region is cleared, then set on the next frame (the same words twice are announced twice): wait for it
  ok(await p.waitForFunction(() => /refused/.test(document.querySelector('.tt-announce')?.textContent || ''), null, { timeout: 5000 }).then(() => true, () => false), 'and said in the aria-live region');
  await shot(p, '/tt_desktop_refused.png');
  API.mode = 'denied';
  await clickText(p, '.tt-main button', 'Check again');
  await afterCheck(p, () => /may not read what this task needs/.test(document.querySelector('.tt-err')?.innerText || ''));
  ok((await p.locator('.tt-err button', { hasText: 'Replace key' }).count()) === 0, 'a missing permission: “Your key works, but it may not read…”, no Replace key');
  // a published course whose checks cannot be read: its own words, never "Try again" (U5)
  API.mode = 'unpublished';
  await clickText(p, '.tt-main button', 'Check again');
  await afterCheck(p, () => /could not be read from its publisher/.test(document.querySelector('.tt-err')?.innerText || ''));
  t = await text(p, '.tt-err');
  ok(/Update the course, or ask its author/.test(t) && !/Try again/i.test(t) && (await p.locator('.tt-err button').count()) === 0, 'a course whose published checks cannot be read: “… Update the course, or ask its author.”, no Try again (U5) — ' + t);
  API.mode = 'no-source';
  await clickText(p, '.tt-main button', 'Check again');
  await afterCheck(p, () => /cannot read published courses/.test(document.querySelector('.tt-err')?.innerText || ''));
  ok(!/Try again/i.test(await text(p, '.tt-err')), 'a server that reads no published courses says so, no Try again (U5)');
  API.mode = 'refused';
  await clickText(p, '.tt-main button', 'Check again');
  await checkEnded(p);
  await p.waitForSelector('.tt-err button:has-text("Replace key")', { timeout: 15000 });
  await clickText(p, '.tt-err button', 'Replace key');
  await p.waitForSelector('.tt-linkhelp');
  ok((await p.getByLabel('Access key ID').count()) === 1, 'Replace key opens the helper at “paste and test”');
  API.mode = 'ok';
  await p.getByLabel('Access key ID').fill(KID);
  await p.getByLabel('Secret access key').fill('wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
  await clickText(p, '.tt-linkhelp button', 'Test and link');
  await p.waitForFunction(() => /Check your work/.test(document.querySelector('.tt-main')?.innerText || ''), null, { timeout: 15000 });
  ok(true, 'the new key tested: back at Check');
  await p.keyboard.press('Escape');

  console.log('C · Settings › Accounts (its section Linked tools)');
  await p.evaluate(() => window.settingsPage(null));
  await p.waitForSelector('.tt-set .tt-tl');
  t = await text(p, '#set');
  ok(/AWS/.test(t) && /Databricks/.test(t) && /Fabric/.test(t) && /Foundry/.test(t), 'the list: AWS, Databricks, Fabric, Foundry — ' + t.replace(/\s+/g, ' ').slice(0, 160));
  ok((await text(p, '.tt-set h2.tt-sech')) === 'Linked tools' && (await p.evaluate(() => document.querySelector('.tt-tl').getAttribute('aria-labelledby') === 'tt-set-linked')), 'its section heading is “Linked tools”, which names the list (U4)');
  ok(/Linked · AKIA…MPLE/.test(t) || /AKIA…/.test(t), 'AWS is linked, its key masked');
  ok(/Logging out removes them from this device/.test(t), 'the list says logging out removes the keys from this device (T12)');
  ok(!/wJalrXUtnFEMI/.test(await p.content()), 'the secret is nowhere in the page');
  await p.evaluate(() => document.getElementById('box').remove());
  await shot(p, '/tt_desktop_settings.png');
  await p.click('.tt-tl a[href="#/me/tools/aws%401"]').catch(() => p.evaluate(() => window.settingsPage('aws@1')));
  await p.evaluate(() => window.settingsPage('aws@1'));
  await p.waitForSelector('.tt-dl');
  t = await text(p, '#set');
  ok(/Last used/.test(t) && /Used by/.test(t) && /1 task/.test(t), 'the AWS page: last use and the tasks that used it');
  ok(/LocalStack address/.test(t) && /Where each course['’]s AWS tasks run/.test(t) && /AWS for data engineers/.test(t), 'AWS also holds the LocalStack address and each course’s place');
  await p.getByLabel('LocalStack address').fill('http://localhost:4566/path');
  await clickText(p, '#set button', 'Save');
  ok(/no path/.test(await text(p, '#set')), 'a LocalStack address with a path is refused');
  await p.getByLabel('LocalStack address').fill('http://127.0.0.1:4566');
  await clickText(p, '#set button', 'Save');
  await sleep(100);
  await p.getByLabel('LocalStack address').fill('http://localhost:4566');
  await clickText(p, '#set button', 'Save');
  await shot(p, '/tt_desktop_settings_aws.png', true);
  // the secret in IndexedDB: never plain text
  const raw = await p.evaluate(() => new Promise(res => {
    const q = indexedDB.open('noema-device-secrets');
    q.onsuccess = () => { const db = q.result; const tx = db.transaction(['secrets', 'key'], 'readonly'); const out = []; const st = tx.objectStore('secrets'); const c = st.getAll(); c.onsuccess = () => { out.push(...c.result); const ids = st.getAllKeys(); ids.onsuccess = () => { const k = tx.objectStore('key').getAll(); k.onsuccess = () => res({ ids: ids.result.map(String), rows: out.map(r => JSON.stringify(r, (key, v) => v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? Array.from(new Uint8Array(v.buffer || v)).length + 'B' : v)), keys: k.result.map(x => x && x.key ? x.key.extractable : (x && x.extractable)) }); }; }; };
    q.onerror = () => res({ ids: [], rows: [], keys: [] });
  }));
  ok(raw.rows.length >= 1 && raw.rows.every(r => !r.includes('wJalrXUtnFEMI') && !r.includes(KID)), 'IndexedDB holds the key encrypted only (' + raw.rows.length + ' record(s))');
  ok(raw.ids.length >= 1 && raw.ids.every(k => k.startsWith('acc-1|')), 'every record is named by the account (T12) — ' + raw.ids.join(', '));
  ok(raw.keys.length === 1 && raw.keys[0] === false, 'the AES-GCM key is not extractable');
  await clickText(p, '#set button', 'Unlink');
  t = await text(p, '#set');
  ok(/Remove the key from this device\?/.test(t), 'Unlink asks first');
  await clickText(p, '#set .tt-confirm button', 'Keep');
  ok(/Linked/.test(await text(p, '#set')), 'Keep: still linked');
  await clickText(p, '#set button', 'Unlink');
  await clickText(p, '#set .tt-confirm button', 'Remove');
  await p.waitForFunction(() => /is unlinked/.test(document.getElementById('set').innerText) || /Not linked/.test(document.getElementById('set').innerText));
  const left = await p.evaluate(() => new Promise(res => { const q = indexedDB.open('noema-device-secrets'); q.onsuccess = () => { const c = q.result.transaction('secrets').objectStore('secrets').getAllKeys(); c.onsuccess = () => res(c.result.map(String)); }; }));
  ok(!left.some(k => /tool:aws@1/.test(k)), 'Remove wipes the key from the device (left: ' + left.join(', ') + ')');
  await shot(p, '/tt_desktop_unlinked.png', true);
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

async function phone(browser, base) {
  console.log('D · 320 px');
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, hasTouch: true });
  await routes(ctx);
  await ctx.addInitScript(() => { const was = CSS.supports.bind(CSS); CSS.supports = (a, b) => (/text-security/.test(String(a)) ? false : b === undefined ? was(a) : was(a, b)); });
  const p = await ctx.newPage();
  await p.goto(base + '/host.html');
  await p.evaluate(() => window.READY);
  await p.evaluate(a => window.mount(a), TASK);
  await p.waitForSelector('.tt-card');
  ok(await noSideways(p), 'the card fits 320 px');
  await shot(p, '/tt_320_card.png');
  await clickText(p, '.tt-card button', 'Start task');
  await p.waitForSelector('.tt-pick');
  ok(await noSideways(p), 'the course’s question fits 320 px');
  await shot(p, '/tt_320_place.png');
  await clickText(p, '.tt-foot button', 'Continue');
  await p.waitForSelector('.tt-rail');
  const across = await p.evaluate(() => { const r = document.querySelector('.tt-rail').getBoundingClientRect(), m = document.querySelector('.tt-main').getBoundingClientRect(); return r.bottom <= m.top + 1; });
  ok(across, 'on a phone the rail runs across the top');
  const labels = await p.evaluate(() => [...document.querySelectorAll('.tt-rail button')].map(b => ({ on: b.classList.contains('on'), name: (b.getAttribute('aria-label') || b.innerText).trim(), seen: (() => { const l = b.querySelector('.rl'); return l ? l.getBoundingClientRect().width > 2 : false; })() })));
  ok(labels.filter(l => l.seen).length === 1 && labels.find(l => l.on)?.seen && new Set(labels.map(l => l.name)).size === labels.length, 'on a phone only the current stop shows its label; each stop keeps its own name (T24) — ' + labels.map(l => l.name).join(' | '));
  ok(await noSideways(p), 'a step fits 320 px');
  await shot(p, '/tt_320_step.png');
  await p.locator('.tt-rail button').nth(2).click();
  ok(await noSideways(p), 'the watched step fits 320 px');
  await shot(p, '/tt_320_watch.png');
  LS.state = EMPTY;
  await p.locator('.tt-rail button').nth(3).click();
  await clickText(p, '.tt-main button', 'Check my work');
  await p.waitForSelector('.tt-live li', { timeout: 15000 });
  ok(await noSideways(p), 'the failed result fits 320 px');
  await shot(p, '/tt_320_fail.png');
  LS.state = DONE;
  await clickText(p, '.tt-main button', 'Check again');
  await afterCheck(p, () => /All checks pass/.test(document.querySelector('.tt-live')?.innerText || ''));
  ok(await noSideways(p), 'the passed result fits 320 px');
  await shot(p, '/tt_320_pass.png');
  LS.cors = false;
  await clickText(p, '.tt-main button', 'Check again');
  await afterCheck(p, () => /refuses this site/.test(document.querySelector('.tt-err')?.innerText || ''));
  await p.evaluate(() => { const d = document.querySelector('.tt-err .tt-lshelp'); if (d) d.open = true; });
  ok(await noSideways(p), 'LocalStack refusing this site, with the command open, fits 320 px (the command scrolls in its own box)');
  await shot(p, '/tt_320_ls_cors.png', true);
  LS.cors = true;
  await clickText(p, '.tt-main button', 'Check again');
  await afterCheck(p, () => /All checks pass/.test(document.querySelector('.tt-live')?.innerText || ''));
  await p.click('.tt-menuwrap button');
  await clickText(p, '.tt-menu [role=menuitem]', 'Where I do the AWS tasks');
  await p.click('.tt-pc:has(input[value=account])');
  await clickText(p, '.tt-foot button', 'Continue');
  await p.waitForSelector('.tt-linkhelp');
  await clickText(p, '.tt-linkhelp button', 'I have it');
  ok(await noSideways(p), 'the linking helper fits 320 px');
  // this context's browser "cannot" draw a text field as dots (CSS.supports answers no, as older Firefox): a password field (U9)
  const fb = await p.evaluate(() => { const i = document.querySelectorAll('.tt-linkhelp .tt-in input'); const s = [...i].find(x => x.type === 'password'); return { pw: [...i].filter(x => x.type === 'password').length, form: !!(s && s.closest('form')), ign: !!s && s.getAttribute('autocomplete') === 'off' && s.getAttribute('data-1p-ignore') === 'true' && s.getAttribute('data-lpignore') === 'true', name: s ? s.getAttribute('aria-label') : null }; });
  ok(fb.pw === 1 && !fb.form && fb.ign && /\(hidden\)/.test(fb.name || ''), 'without -webkit-text-security the key is a password field, in no form, with the managers’ opt-outs (U9) — ' + JSON.stringify(fb));
  await p.locator('.tt-linkhelp .tt-in button').last().click();
  ok(await p.evaluate(() => document.querySelectorAll('.tt-linkhelp .tt-in input[type=password]').length === 0), 'Show turns it into a text field');
  await shot(p, '/tt_320_link.png');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { document.getElementById('box').remove(); window.settingsPage('aws@1'); });
  await p.waitForSelector('.tt-set');
  ok(await noSideways(p), 'Settings › Accounts › AWS fits 320 px');
  await shot(p, '/tt_320_settings.png', true);
  await ctx.close();
}

/* ---------- E · the app's own shell ---------- */
const UID = '3f1c2b9e-6d1a-4c55-9f00-00000000abcd';
/** the device's store of secrets as the page sees it: put raw records (sealed values are opaque: their shape is enough here) */
const putRecords = (p, names) => p.evaluate(names => new Promise((res, rej) => {
  const q = indexedDB.open('noema-device-secrets', 1);
  q.onupgradeneeded = () => { q.result.createObjectStore('key'); q.result.createObjectStore('secrets'); };
  q.onerror = () => rej(q.error);
  q.onsuccess = () => { const tx = q.result.transaction('secrets', 'readwrite'); for (const n of names) tx.objectStore('secrets').put({ iv: new Uint8Array(12), data: new Uint8Array(8) }, n); tx.oncomplete = () => { q.result.close(); res(true); }; };
}), names);
const recordNames = p => p.evaluate(() => new Promise(res => {
  const q = indexedDB.open('noema-device-secrets', 1);
  q.onupgradeneeded = () => { q.result.createObjectStore('key'); q.result.createObjectStore('secrets'); };
  q.onsuccess = () => { const c = q.result.transaction('secrets').objectStore('secrets').getAllKeys(); c.onsuccess = () => { q.result.close(); res(c.result.map(String).sort()); }; };
  q.onerror = () => res(null);
}));
const untilNames = async (p, test, ms = 8000) => { const t = Date.now(); let n = null; while (Date.now() - t < ms) { n = await recordNames(p); if (n && test(n)) return n; await sleep(150); } return n; };

async function shellApp(browser) {
  console.log('E · the app shell: Settings › Accounts (#/me/tools), and the linked tools leaving the device with their account');
  const { appUrl } = require('./serve');
  const url = await appUrl(ROOT);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  // tool tasks on (opt-in, ADR 057) and no first-time questions, as a deployment's config.local.js would say
  await ctx.route('**/config.local.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.NOEMA_CONFIG.onboarding = false; window.NOEMA_CONFIG.activities = Object.assign({}, window.NOEMA_CONFIG.activities, { 'tool-task@1': true });" }));
  // the auth server's log out (engine/cloud.js signOut posts /auth/v1/logout)
  await ctx.route('**/auth/v1/logout', r => r.fulfill({ status: 204, body: '' }));
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(url); await p.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await p.reload();
  await p.waitForFunction(() => !!(window.Noema && Noema.account && Noema.account.id), null, { timeout: 20000 });
  const local = await p.evaluate(() => Noema.account.id);
  await p.goto(url + '#/me');
  const item = p.locator('.ns-view a, .ns-view button', { hasText: 'Accounts' }).first();
  await item.waitFor({ timeout: 15000 });
  ok(/Your own accounts for tool tasks/.test(await item.innerText()), 'Settings has its own Accounts item (the owner’s pick) — ' + (await item.innerText()).replace(/\s+/g, ' '));
  await item.click();
  await p.waitForSelector('.tt-set .tt-tl', { timeout: 20000 });
  const page = await p.evaluate(() => ({ hash: location.hash, h1: document.querySelector('.ns-view h1')?.textContent.trim(), h2: document.querySelector('.tt-set h2.tt-sech')?.textContent.trim(), crumbs: [...document.querySelectorAll('.ns-crumbs > *')].map(x => x.textContent.trim()).filter(x => x && x !== '›') }));
  ok(page.hash === '#/me/tools' && page.h1 === 'Accounts' && page.h2 === 'Linked tools', 'the Accounts item opens #/me/tools: the page “Accounts”, its section “Linked tools” (U4, T23) — ' + JSON.stringify(page));
  ok(page.crumbs.join(' › ') === 'Settings › Accounts', 'its crumbs: Settings › Accounts — ' + page.crumbs.join(' › '));
  await p.click('.tt-tl a[href="#/me/tools/aws%401"]');
  await p.waitForSelector('.tt-set .tt-setbody', { timeout: 15000 });
  const tool = await p.evaluate(() => ({ hash: location.hash, h1: document.querySelector('.ns-view h1')?.textContent.trim(), crumbs: [...document.querySelectorAll('.ns-crumbs > *')].map(x => x.textContent.trim()).filter(x => x && x !== '›') }));
  ok(tool.hash === '#/me/tools/aws%401' && tool.h1 === 'AWS' && tool.crumbs.join(' › ') === 'Settings › Accounts › AWS', 'a tool’s page: Settings › Accounts › AWS — ' + JSON.stringify(tool));
  await shot(p, '/tt_shell_accounts_aws.png');

  // a real sign-out (engine/cloud.js signOut: its noema:signout names the raw uid; the records are named u_<uid>|…)
  await putRecords(p, [`u_${UID}|tool:aws@1`, `u_${UID}|pref:localstack`, `u_${UID}0|tool:aws@1`, `${local}|tool:aws@1`, `${local}|pref:localstack`, 'p-other|tool:aws@1']);
  const detail = await p.evaluate(async uid => {
    NoemaCore.storage.kv.set('noema1:cloud:session', JSON.stringify({ access_token: 'x.e30.y', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: uid, email: 'a@example.org', user_metadata: {} } }));
    let seen = null;
    addEventListener('noema:signout', e => { seen = e.detail; }, { once: true });
    await NoemaCloud.signOut();
    return seen;
  }, UID);
  ok(detail && detail.person === UID && detail.account === 'u_' + UID, 'the sign-out event names the person and the account id — ' + JSON.stringify(detail));
  let names = await untilNames(p, n => !n.some(x => x.startsWith(`u_${UID}|`)));
  ok(names && !names.some(x => x.startsWith(`u_${UID}|`)) && names.includes(`u_${UID}0|tool:aws@1`) && names.includes('p-other|tool:aws@1') && names.includes(`${local}|tool:aws@1`), 'signing out removes that account’s key and LocalStack address, and no one else’s (U1) — left: ' + (names || []).join(', '));
  ok(await p.evaluate(() => localStorage.getItem('noema-tools-wipe') === null), 'nothing is left noted to remove');

  // a deleted profile (Noema.wipeAccountData) takes its linked tools with it
  await p.evaluate(() => Noema.wipeAccountData('p-other'));
  names = await untilNames(p, n => !n.includes('p-other|tool:aws@1'));
  ok(names && !names.includes('p-other|tool:aws@1') && names.includes(`${local}|tool:aws@1`), 'deleting a profile removes its linked tools (U1) — left: ' + (names || []).join(', '));

  // Log out of the local profile (Settings › Log out): its linked tools leave the device too; the page then reloads
  await p.goto(url + '#/me');
  await p.locator('.ns-logout').first().click();
  await p.waitForLoadState('load');
  names = await untilNames(p, n => !n.some(x => x.startsWith(`${local}|`)));
  ok(names && !names.some(x => x.startsWith(`${local}|`)), 'Log out of a local profile removes its key and LocalStack address — the promise on the page holds (U1) — left: ' + (names || []).join(', '));
  ok(errs.length === 0, 'no page errors in the shell' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await pw.chromium.launch();
  try { await desktop(browser, base); await phone(browser, base); await shellApp(browser); }
  catch (e) { fails++; console.log('  ✗ ' + (e && e.stack || e)); }
  finally { await browser.close(); server.close(); }
  console.log(fails ? `✖ tool_tasks: ${fails} failed` : '✔ tool_tasks: all passed' + ` (screenshots in ${SHOTS})`);
  process.exit(fails ? 1 : 0);
})();
