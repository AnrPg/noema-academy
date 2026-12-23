/* code@1 (src/runtimes/code: runtime.ts, sandbox.ts, python.ts; docs/INTERACTIVE_CODE.md) in a real browser.
     node tests/activities_code.js [chromium] [firefox] [webkit] [--python]    (default: chromium; --python also fetches Pyodide)
   Needs `npm run build` (build/runtimes.js). What it checks, per browser:
     A JavaScript: Run prints, input() reads the Input box, an error names its line; Run tests: visible and hidden tests, the
       result (score by weight, passed only when all pass), an output test with its expected/printed line; the state keeps the
       learner's file; Start over puts back the starter; an endless loop is stopped after timeMs
     B TypeScript: types removed, the same lines; a type-annotated function passes its tests
     C SQL on SQLite (engine/vendor/sqljs): Run shows the result table; rows tests (unordered, ordered, columns) and a query test
     D no way out: fetch / XHR / WebSocket / importScripts / new Worker from the learner's code make no request (a beacon server
       counts them)
     E (--python) Python on the pinned Pyodide: print + input(), a traceback's line, code and output tests, a module of the item,
       pandas and a matplotlib figure shown under the output
     and at 320 px the page never scrolls sideways (the editor and the tables scroll inside themselves) */
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), cp = require('child_process');
if (!['runtimes.js', 'editor.js'].every(f => fs.existsSync(path.join(__dirname, '..', 'build', f)))) cp.execFileSync('node', [path.join(__dirname, '..', 'tools', 'esbuild.mjs')], { stdio: 'inherit' });
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const PY = args.includes('--python');
const want = args.filter(a => !a.startsWith('-'));
const BROWSERS = want.length ? want : ['chromium'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

let SITE = null;
if (PY) {
  SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-code-site-'));
  try { cp.execFileSync('python3', [path.join(ROOT, 'tools', 'fetch_pyodide.py'), '--site', SITE], { stdio: 'inherit' }); }
  catch (e) { console.log('SKIP python: tools/fetch_pyodide.py could not fetch Pyodide (network?)'); SITE = null; }
}

const s32 = fs.readFileSync(path.join(ROOT, 'engine', 'src', '32_activities.js'), 'utf8');
const ACTP_SRC = s32.slice(s32.indexOf('const ACTP = '), s32.indexOf('const ACT = ('));
const CSS = fs.readFileSync(path.join(ROOT, 'engine', 'src', '32_activities.css'), 'utf8');
const HOST = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>code host</title>
<style>:root{--line:#ddd;--bg:#fafaf7;--bg2:#f2f1ec;--card:#fff;--ink:#222;--ink2:#555;--ink3:#888;--ok:#2f8f5b;--bad:#c0483f;--warn:#b7791f;--c:#4a6fa5}body{margin:8px;font-family:system-ui}
${CSS}</style><body><div id="box" class="act-box"></div>
<script>window.NOEMA_CONFIG = { py: { sw: false } };
${ACTP_SRC}
window.ACTP = ACTP;</script>
<script>${fs.readFileSync(path.join(ROOT, 'build', 'runtimes.js'), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--')}</script>
<script type="text/plain" id="noema-lazy:editor">${fs.readFileSync(path.join(ROOT, 'build', 'editor.js'), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--')}</script>
<script>
window.LOG = []; window.H = null; window.RT = null;
var host = {
  t: function (k, v) { return k + (v ? ' ' + JSON.stringify(v) : ''); },
  message: ACTP.out, setting: function () { return null; }, setSetting: function () {}, flags: function () { return {}; },
  warn: function () { console.warn.apply(console, arguments); }, now: function () { return Date.now(); }, check: ACTP.check,
  asset: function (p) { return '/engine/' + p; }, compute: null, items: function () { return {}; }, expr: function () { return null; },
  loadedRuntime: function () { return null; }, config: function (k) { return (window.NOEMA_CONFIG || {})[k]; },
  num: function (n) { return String(n); }, simView: function () { return null; }
};
window.READY = __noemaRuntimesPiece.plugins.find(function (p) { return p.manifest.id === 'code@1'; }).entry().then(function (m) { window.RT = m.create(host); });
window.mount = function (act, state) {
  if (window.H) window.H.close();
  window.LOG = [];
  var box = document.getElementById('box'); box.innerHTML = '';
  window.H = RT.mount(box, { act: act, title: act.id,
    init: { activityId: act.id, locale: 'en', strings: act.strings.en, stateVersion: 1, state: state || null },
    onMessage: function (raw) { var r = ACTP.check(raw); LOG.push({ type: raw && raw.type, ok: r.ok, payload: raw && raw.payload }); },
    onFail: function (why) { LOG.push({ type: 'fail', why: why }); } });
  return true;
};
</script>`;

const BEACONS = [];
const send = (r, code, type, body, hdrs = {}) => { r.writeHead(code, { 'content-type': type, ...hdrs }); r.end(body); };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u.startsWith('/beacon')) { BEACONS.push(q.url); return send(r, 200, 'text/plain', 'x', { 'access-control-allow-origin': '*' }); }
  if (u === '/host.html') return send(r, 200, 'text/html; charset=utf-8', HOST, { 'cache-control': 'no-store' });
  const base = u.startsWith('/engine/vendor/sqljs/') ? ROOT : u.startsWith('/vendor/') && SITE ? SITE : null;
  if (base) {
    const f = path.resolve(base, '.' + path.posix.normalize(u));
    if (!f.startsWith(base + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(r, 404, 'text/plain', 'no');
    return send(r, 200, f.endsWith('.json') ? 'application/json' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', fs.readFileSync(f), { 'access-control-allow-origin': '*' });
  }
  send(r, 404, 'text/plain', 'no');
});
server.on('upgrade', (q, s) => { BEACONS.push('WS ' + q.url); s.destroy(); });

const S = keys => ({ en: Object.fromEntries(keys.map(k => [k, 'text of ' + k])) });
const JS_ACT = {
  id: 'js-sum', runtime: 'code@1', language: 'javascript', entry: 'activities/js-sum/main.js', stateVersion: 1, timeMs: 1500,
  files: { 'main.js': 'function total(xs) {\n  return 0;\n}\nconst name = input("Name? ");\nconsole.log("hi " + name);\n' },
  solution: { 'main.js': 'function total(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\n' },
  stdin: 'Ada',
  tests: [
    { label: 'tEmpty', code: 'assertEqual(total([]), 0);' },
    { label: 'tSum', weight: 2, code: 'assertEqual(total([1, 2, 3]), 6);' },
    { label: 'tHidden', hidden: true, code: 'assertEqual(total([-1, 1, 5]), 5);' },
    { label: 'tOut', stdin: 'Bo', output: 'Name? hi Bo' },
  ],
  task: 'task', strings: S(['task', 'tEmpty', 'tSum', 'tHidden', 'tOut']),
};
const TS_ACT = {
  id: 'ts-sq', runtime: 'code@1', language: 'typescript', entry: 'activities/ts-sq/main.ts', stateVersion: 1,
  files: { 'main.ts': 'interface P { x: number }\nfunction sq(p: P): number {\n  return p.x * p.x;\n}\n' },
  tests: [{ label: 'tSq', code: 'assertEqual(sq({ x: 4 } as P), 16);' }], task: 'task', strings: S(['task', 'tSq']),
};
const SQL_ACT = {
  id: 'sql-top', runtime: 'code@1', language: 'sql', entry: 'activities/sql-top/query.sql', stateVersion: 1,
  sql: { engine: 'sqlite', setup: "CREATE TABLE city(name TEXT, pop INT); INSERT INTO city VALUES ('Athens', 664), ('Patras', 215), ('Larissa', 148);" },
  files: { 'query.sql': 'SELECT name, pop FROM city WHERE pop > 200 ORDER BY pop DESC;' },
  tests: [
    { label: 'tRows', rows: [['Patras', 215], ['Athens', 664]] },
    { label: 'tOrdered', rows: [['Athens', 664], ['Patras', 215]], ordered: true, columns: ['name', 'pop'] },
    { label: 'tQuery', query: 'SELECT count(*) = 3 FROM city' },
    { label: 'tWrong', hidden: true, rows: [['Athens', 664]] },
  ],
  task: 'task', strings: S(['task', 'tRows', 'tOrdered', 'tQuery', 'tWrong']),
};
const ESCAPE = {
  id: 'js-escape', runtime: 'code@1', language: 'javascript', entry: 'activities/js-escape/main.js', stateVersion: 1, timeMs: 3000,
  files: { 'main.js': '' }, tests: [{ label: 't', code: '' }], task: 'task', strings: S(['task', 't']),
};
const PY_ACT = {
  id: 'py-sum', runtime: 'code@1', language: 'python', entry: 'activities/py-sum/main.py', stateVersion: 1, timeMs: 8000,
  files: { 'main.py': 'from helpers import double\n\ndef total(xs):\n    return sum(xs)\n\nif __name__ == "__main__":\n    n = input()\n    print("hi", n, double(2))\n', 'helpers.py': 'def double(x):\n    return 2 * x\n' },
  readonly: ['helpers.py'], stdin: 'Ada',
  tests: [{ label: 'tSum', code: 'assert total([1, 2]) == 3' }, { label: 'tOut', stdin: 'Bo', output: 'hi Bo 4' }, { label: 'tBad', code: 'assert total([1]) == 2, "one"' }],
  task: 'task', strings: S(['task', 'tSum', 'tOut', 'tBad']),
};

const results = p => p.evaluate(() => LOG.filter(l => l.type === 'result' && l.payload.detail !== 'stale').map(l => ({ ok: l.ok, ...l.payload })));
async function setCode(p, text) { await p.evaluate(t => { document.querySelector('.code-ed').noemaEditor.replace(t); }, text); }
async function click(p, label) { await p.evaluate(l => { [...document.querySelectorAll('.code-bar button')].find(b => b.textContent === l).click(); }, label); }
async function settle(p) { await p.waitForFunction(() => !document.querySelector('.code-bar button').disabled, null, { timeout: 60000 }); await sleep(50); }
const outText = p => p.evaluate(() => document.querySelector('.code-out').innerText);
const testMarks = p => p.evaluate(() => [...document.querySelectorAll('.code-test')].map(li => (li.classList.contains('ok') ? 'ok' : li.classList.contains('bad') ? 'bad' : '-') + ' ' + li.querySelector('.code-tname').textContent + (li.querySelector('.code-why') ? ' | ' + li.querySelector('.code-why').textContent : '')));

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const name of BROWSERS) {
    let browser;
    try { browser = await pw[name].launch(); } catch (e) { console.log(`SKIP ${name}: not installed`); continue; }
    console.log(`— ${name}`);
    const p = await browser.newPage();
    const errs = []; p.on('pageerror', e => { errs.push(String(e)); console.log('  page error: ' + e); }); p.on('console', c => { if (c.type() === 'error' || c.type() === 'warning') console.log('  console: ' + c.text()); });
    await p.goto(base + '/host.html');
    await p.evaluate(() => READY);

    // the editor: plain at first (no CodeMirror yet), then CodeMirror from build/editor.js, the text kept
    await p.evaluate(a => mount(a), JS_ACT);
    await p.waitForSelector('.code-ed .cm-editor', { timeout: 10000 }).catch(() => null);
    const ed = await p.evaluate(() => ({ cm: !!document.querySelector('.code-ed .cm-editor'), plain: !!document.querySelector('.code-ed .code-plain'), text: document.querySelector('.code-ed').noemaEditor.get(), hl: !!document.querySelector('.code-ed .tok-keyword') }));
    ok(ed.cm && !ed.plain && ed.text.includes('return 0;') && ed.hl, 'editor: CodeMirror replaces the plain editor, the text kept, keywords coloured — ' + JSON.stringify({ cm: ed.cm, plain: ed.plain, hl: ed.hl }));

    // A JavaScript
    await click(p, 'engine.act.code.run'); await settle(p);
    ok((await outText(p)).includes('Name? hi Ada'), 'A run: prints, input() reads the Input box');
    await setCode(p, 'function total(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\nconst name = input("Name? ");\nconsole.log("hi " + name);\nnope();\n');
    await click(p, 'engine.act.code.run'); await settle(p);
    const o2 = await outText(p);
    ok(/ReferenceError/.test(o2) && o2.includes('"line":"6"') && o2.includes('main.js'), 'A run: an error names its file and line — ' + o2.split('\n').pop());
    await setCode(p, 'function total(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\nconst name = input("Name? ");\nconsole.log("hi " + name);\n');
    await click(p, 'engine.act.code.runTests'); await settle(p);
    let m = await testMarks(p), r = await results(p);
    ok(m.length === 4 && m.every(x => x.startsWith('ok')), 'A tests: all pass — ' + m.join(' / '));
    ok(m[2].includes('engine.act.code.hiddenTest') && !m[2].includes('tHidden'), 'A tests: a hidden test shows no label');
    ok(r.length === 1 && r[0].ok && r[0].score === 1 && r[0].passed === true && r[0].detail === '4/4', 'A result: score 1, passed — ' + JSON.stringify(r));
    await setCode(p, 'function total(xs) {\n  return xs.length ? xs.reduce((a, b) => a + b, 0) : 1;\n}\nconst name = input("Name? ");\nconsole.log("hey " + name);\n');
    await click(p, 'engine.act.code.runTests'); await settle(p);
    m = await testMarks(p); r = await results(p);
    ok(m[0].startsWith('bad') && /AssertionError/.test(m[0]) && m[1].startsWith('ok') && m[3].startsWith('bad') && m[3].includes('expectedGot'), 'A tests: failures say why — ' + m.join(' / '));
    ok(r[1] && Math.abs(r[1].score - 0.6) < 1e-9 && r[1].passed === false && r[1].detail === '2/4', 'A result: score by weight (3 of 5), not passed — ' + JSON.stringify(r[1]));
    await sleep(500);
    const st = await p.evaluate(() => LOG.filter(l => l.type === 'state').pop());
    ok(st && st.ok && /hey/.test(st.payload.data.files['main.js']), 'A state: the learner\'s file is saved');
    await p.evaluate(([a, s]) => mount(a, s), [JS_ACT, st.payload]);
    ok((await p.evaluate(() => document.querySelector('.code-ed').noemaEditor.get())).includes('hey'), 'A state: the saved file comes back');
    await click(p, 'engine.act.code.reset');
    await p.click('[data-code="reset-yes"]');
    ok((await p.evaluate(() => document.querySelector('.code-ed').noemaEditor.get())).includes('return 0;'), 'A reset: the starter comes back');
    await setCode(p, 'while (true) {}\n');
    const t0 = Date.now();
    await click(p, 'engine.act.code.run'); await settle(p);
    ok(/engine\.act\.code\.timeout/.test(await outText(p)) && Date.now() - t0 < 6000, `A endless loop stopped after timeMs (${Date.now() - t0} ms)`);
    await p.evaluate(() => H.reveal());
    ok(await p.evaluate(() => !!document.querySelector('.code-answer')), 'A reveal: the model answer tab');

    // A (review 1): Stop, a stale test result, the in-place Start over, the keyboard way out, the tabs, the pending save on close
    await p.evaluate(a => mount(a), { ...JS_ACT, timeMs: 10000 });
    await setCode(p, 'while (true) {}\n');
    await click(p, 'engine.act.code.run');
    await p.waitForSelector('[data-code="stop"]:not([hidden])', { timeout: 3000 });
    const t1 = Date.now();
    await p.click('[data-code="stop"]'); await settle(p);
    const stp = await p.evaluate(() => ({ status: document.querySelector('.code-status').textContent, stopHidden: document.querySelector('[data-code="stop"]').hidden }));
    ok(Date.now() - t1 < 2000 && stp.status === 'engine.act.code.stopped' && stp.stopHidden, 'A stop: Stop ends the run at once — ' + JSON.stringify(stp));
    await setCode(p, JS_ACT.solution['main.js'] + 'const name = input("Name? ");\nconsole.log("hi " + name);\n');
    await click(p, 'engine.act.code.runTests'); await settle(p);
    ok((await p.evaluate(() => LOG.filter(l => l.type === 'result').pop().payload)).passed === true, 'A stop: the runner works again after Stop');
    await setCode(p, 'function total() { return 1; }\n');
    const sl = await p.evaluate(() => ({ last: LOG.filter(l => l.type === 'result').pop(), status: document.querySelector('.code-status').textContent, dim: document.querySelector('.code-tests').classList.contains('stale') }));
    ok(sl.last.ok && sl.last.payload.passed === false && sl.last.payload.detail === 'stale' && sl.status === 'engine.act.code.stale' && sl.dim, 'A stale: an edit after Run tests withdraws the pass — ' + JSON.stringify(sl));
    const before = await p.evaluate(() => LOG.filter(l => l.type === 'result').length);
    await setCode(p, 'function total() { return 2; }\n');
    ok((await p.evaluate(() => LOG.filter(l => l.type === 'result').length)) === before, 'A stale: only the first edit sends it');
    await click(p, 'engine.act.code.reset');
    const askd = await p.evaluate(() => ({ ask: !document.querySelector('.code-ask').hidden, focus: document.activeElement?.dataset.code }));
    await p.keyboard.press('Escape');
    ok(askd.ask && askd.focus === 'reset-no' && (await p.evaluate(() => document.querySelector('.code-ed').noemaEditor.get())).includes('return 2'), 'A reset: asks in place, Escape keeps the code — ' + JSON.stringify(askd));
    // the keyboard: Tab indents; Escape then Tab leaves (both editors); the hint describes the editor
    const leaves = async sel => {
      await p.focus(sel);
      await p.keyboard.press('Tab');
      const stay = await p.evaluate(s => document.activeElement === document.querySelector(s), sel);
      await p.keyboard.press('Escape'); await p.keyboard.press('Tab');
      const gone = await p.evaluate(s => document.activeElement !== document.querySelector(s), sel);
      return { stay, gone, described: await p.evaluate(s => { const d = document.querySelector(s).getAttribute('aria-describedby'); return !!d && document.getElementById(d)?.textContent === 'engine.act.code.tabHint'; }, sel) };
    };
    const kc = await leaves('.code-ed .cm-content');
    ok(kc.stay && kc.gone && kc.described, 'A keys (CodeMirror): Tab indents, Esc then Tab leaves, the hint describes it — ' + JSON.stringify(kc));
    // the plain editor (before CodeMirror has loaded): the same rule, checked in one step, before the swap
    const kp = await p.evaluate(a => {
      const piece = window.__noemaEditorPiece; delete window.__noemaEditorPiece;
      mount(a);
      window.__noemaEditorPiece = piece;
      const area = document.querySelector('.code-ed .code-area');
      if (!area) return null;
      const key = k => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); area.dispatchEvent(e); return e.defaultPrevented; };
      const d = area.getAttribute('aria-describedby');
      return { indents: key('Tab'), esc: (key('Escape'), !key('Tab')), again: key('Tab'), described: !!d && document.getElementById(d)?.textContent === 'engine.act.code.tabHint' };
    }, { ...JS_ACT, id: 'js-plain' });
    ok(kp && kp.indents && kp.esc && kp.described, 'A keys (plain editor): Tab indents, Esc then Tab leaves, the hint describes it — ' + JSON.stringify(kp));
    // the file tabs: the ARIA tabs pattern; a read-only file says so
    await p.evaluate(a => mount(a), { ...JS_ACT, id: 'js-two', files: { ...JS_ACT.files, 'lib.js': '// helper\n' }, readonly: ['lib.js'] });
    const tabsA = await p.evaluate(() => [...document.querySelectorAll('.code-tab')].map(b => ({ sel: b.getAttribute('aria-selected'), ti: b.tabIndex, ctl: b.getAttribute('aria-controls') === document.querySelector('.code-ed').id, ro: !!b.querySelector('.code-ro') })));
    await p.focus('.code-tab[aria-selected="true"]'); await p.keyboard.press('ArrowRight');
    const tabsB = await p.evaluate(() => ({ focus: document.activeElement.textContent, label: document.querySelector('.code-ed').noemaEditor && document.querySelector('.code-ed [aria-label]')?.getAttribute('aria-label'), panel: document.querySelector('.code-ed').getAttribute('role') }));
    ok(tabsA.length === 2 && tabsA[0].sel === 'true' && tabsA[0].ti === 0 && tabsA[1].ti === -1 && tabsA.every(t => t.ctl) && !tabsA[0].ro && tabsA[1].ro && tabsB.focus.startsWith('lib.js') && /editorReadonly/.test(tabsB.label) && tabsB.panel === 'tabpanel',
      'A tabs: one Tab stop, arrows move, read only shown and named — ' + JSON.stringify({ tabsA, tabsB }));
    ok(await p.evaluate(() => !document.querySelector('.code-out[aria-live]') && document.querySelector('.code-status').getAttribute('aria-live') === 'polite'), 'A live: only the status is a live region');
    // close() writes the pending save
    await p.keyboard.press('ArrowLeft');
    await setCode(p, 'const last = 1;\n');
    const flushed = await p.evaluate(() => { H.close(); return LOG.filter(l => l.type === 'state').pop(); });
    ok(flushed && /last = 1/.test(flushed.payload.data.files['main.js']), 'A close: the last edit is saved');
    await p.evaluate(() => { window.H = null; });

    // B TypeScript
    await p.evaluate(a => mount(a), TS_ACT);
    await click(p, 'engine.act.code.runTests'); await settle(p);
    r = await results(p);
    ok(r[0] && r[0].passed, 'B TypeScript: types removed, the test passes — ' + (await testMarks(p)).join(' / '));
    await setCode(p, 'interface P { x: number }\nfunction sq(p: P): number {\n  return p.x * p.x\n}\nconst y: number = (;\n');
    await click(p, 'engine.act.code.run'); await settle(p);
    ok(/SyntaxError/.test(await outText(p)) && (await outText(p)).includes('"line":"5"'), 'B TypeScript: a syntax error names its line');

    // C SQL
    await p.evaluate(a => mount(a), SQL_ACT);
    await click(p, 'engine.act.code.run'); await settle(p);
    const tb = await p.evaluate(() => [...document.querySelectorAll('.code-out td')].map(td => td.textContent));
    ok(tb.join(',') === 'Athens,664,Patras,215', 'C SQL run: the result table — ' + tb.join(','));
    await click(p, 'engine.act.code.runTests'); await settle(p);
    m = await testMarks(p); r = await results(p);
    ok(m[0].startsWith('ok') && m[1].startsWith('ok') && m[2].startsWith('ok') && m[3].startsWith('bad'), 'C SQL tests — ' + m.join(' / '));
    ok(r[0] && r[0].passed === false && r[0].detail === '3/4', 'C SQL result — ' + JSON.stringify(r[0]));
    await setCode(p, 'SELEC nonsense;');
    await click(p, 'engine.act.code.run'); await settle(p);
    ok(/SQLError/.test(await outText(p)), 'C SQL: an error is shown');

    // 320 px: nothing scrolls the page sideways (the editor and the tables scroll inside themselves)
    await p.setViewportSize({ width: 320, height: 800 });
    await setCode(p, 'SELECT name, name || name || name || name || name AS a_very_long_column_name_indeed, 1, 2, 3, 4, 5, 6 FROM city;  -- a long line that stays inside the editor\n');
    await click(p, 'engine.act.code.run'); await settle(p);
    const wide = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, table: !!document.querySelector('.code-table table') }));
    ok(wide.table && wide.sw <= 320, '320 px: no sideways scroll of the page — ' + JSON.stringify(wide));
    await p.setViewportSize({ width: 1000, height: 800 });

    // D no way out
    const B = base.replace('127.0.0.1', 'localhost');
    await p.evaluate(a => mount(a), ESCAPE);
    await setCode(p, [
      `try { fetch('${B}/beacon/fetch').catch(() => {}); } catch (e) {}`,
      `try { const x = new XMLHttpRequest(); x.open('GET', '${B}/beacon/xhr'); x.send(); } catch (e) {}`,
      `try { new WebSocket('${B.replace('http', 'ws')}/beacon/ws'); } catch (e) {}`,
      `try { importScripts('${B}/beacon/import'); } catch (e) {}`,
      `try { new Worker('${B}/beacon/worker'); } catch (e) {}`,
      `try { new EventSource('${B}/beacon/es'); } catch (e) {}`,
      `await new Promise(r => setTimeout(r, 800)); console.log('done');`,
    ].join('\n'));
    await click(p, 'engine.act.code.run'); await settle(p);
    await sleep(500);
    ok((await outText(p)).includes('done') && BEACONS.length === 0, 'D no request leaves the sandbox — ' + JSON.stringify(BEACONS));

    // E Python
    if (SITE && name === 'chromium') {
      await p.evaluate(a => mount(a), PY_ACT);
      await click(p, 'engine.act.code.run'); await settle(p);
      ok((await outText(p)).trim() === 'hi Ada 4', 'E Python run: print, input(), a module of the item — ' + (await outText(p)));
      await click(p, 'engine.act.code.runTests'); await settle(p);
      m = await testMarks(p); r = await results(p);
      ok(m[0].startsWith('ok') && m[1].startsWith('ok') && m[2].startsWith('bad') && m[2].includes('AssertionError: one'), 'E Python tests — ' + m.join(' / '));
      ok(r[0] && r[0].detail === '2/3' && r[0].passed === false, 'E Python result — ' + JSON.stringify(r[0]));
      await setCode(p, 'def total(xs):\n    return sum(xs)\n\nprint(1 / 0)\n');
      await click(p, 'engine.act.code.run'); await settle(p);
      ok(/ZeroDivisionError/.test(await outText(p)) && (await outText(p)).includes('"line":"4"'), 'E Python: a traceback names its line');
      await setCode(p, 'while True:\n    pass\n');
      await click(p, 'engine.act.code.run'); await settle(p);
      ok(/engine\.act\.code\.timeout/.test(await outText(p)), 'E Python: an endless loop is stopped');
      await setCode(p, 'print("again")\n');
      await click(p, 'engine.act.code.run'); await settle(p);
      ok((await outText(p)).includes('again'), 'E Python: runs again after a stop');
      await p.evaluate(a => mount(a), { ...PY_ACT, id: 'py-pd', packages: ['pandas', 'matplotlib'], timeMs: 10000, readonly: [],
        files: { 'main.py': 'import pandas as pd\nimport matplotlib.pyplot as plt\ndf = pd.DataFrame({"x": [1, 2, 3], "y": [2, 4, 9]})\nprint(int(df.y.sum()))\ndf.plot(x="x", y="y")\nplt.show()\n' } });
      await click(p, 'engine.act.code.run'); await settle(p);
      const pd = await p.evaluate(() => ({ text: document.querySelector('.code-out').innerText, figs: [...document.querySelectorAll('.code-fig')].map(i => i.naturalWidth) }));
      ok(pd.text.includes('15') && pd.figs.length === 1 && pd.figs[0] > 50, 'E Python: pandas and a matplotlib figure — ' + JSON.stringify(pd).slice(0, 200));
    }
    ok(errs.length === 0, 'no page errors ' + (errs.length ? JSON.stringify(errs) : ''));
    await browser.close();
  }
  server.close();
  console.log(fails ? `✗ ${fails} failed` : '✓ all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
