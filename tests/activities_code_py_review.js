/* code@1's Python runner (src/runtimes/code/python.ts) on the pinned Pyodide: the regressions of review 1 (R1, R2, R5, R7, R8, R22).
     node tests/activities_code_py_review.js        (needs Playwright's chromium and Pyodide: tools/fetch_pyodide.py, cached; no
                                                     network → SKIP)
   What it checks:
     R1  exit() at the top of the module, or sys.exit() in the function a test calls, fails the code test (SystemExit); an output
         test still compares what was printed; a Run shows the exit's message
     R2  each test has its own timeMs (3 tests of 0.4 s each with timeMs 1000 pass); the first import of pandas and matplotlib is
         paid at start, not by the learner's first test (timeMs 500); after a timeout the tests before it keep their result, the
         rest are "not run", and the next run (pandas again) does not time out
     R5  a reply the learner's code posts itself (js.postMessage, js found through Pyodide's import hook) is not taken: the test fails, Python starts
         again and runs the next job; import js is refused; a plain Run carries no tests
     R7  a test's changes (builtins, a module's attribute, sys.modules, a file) do not reach the next test or run; the work folder
         does not pile up
     R8  output far past the runner's limit (Greek text, stdout and stderr) is cut and marked, not "could not be run"
     Stop the runner's stop(): the job ends at once, the next run works
     R22 a runner that failed leaves no hidden frame behind */
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), cp = require('child_process');
if (!['runtimes.js', 'editor.js'].every(f => fs.existsSync(path.join(__dirname, '..', 'build', f)))) cp.execFileSync('node', [path.join(__dirname, '..', 'tools', 'esbuild.mjs')], { stdio: 'inherit' });
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const ROOT = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-code-site-'));
try { cp.execFileSync('python3', [path.join(ROOT, 'tools', 'fetch_pyodide.py'), '--site', SITE], { stdio: 'inherit' }); }
catch (e) { console.log('SKIP: tools/fetch_pyodide.py could not fetch Pyodide (network?)'); process.exit(0); }

const s32 = fs.readFileSync(path.join(ROOT, 'engine', 'src', '32_activities.js'), 'utf8');
const ACTP_SRC = s32.slice(s32.indexOf('const ACTP = '), s32.indexOf('const ACT = ('));
const CSS = fs.readFileSync(path.join(ROOT, 'engine', 'src', '32_activities.css'), 'utf8');
const esc = f => fs.readFileSync(path.join(ROOT, 'build', f), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--');
const HOST = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>code host</title>
<style>${CSS}</style><body><div id="box" class="act-box"></div>
<script>window.NOEMA_CONFIG = { py: { sw: false } };
${ACTP_SRC}
window.ACTP = ACTP;</script>
<script>${esc('runtimes.js')}</script>
<script type="text/plain" id="noema-lazy:editor">${esc('editor.js')}</script>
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
window.mount = function (act) {
  if (window.H) window.H.close();
  window.LOG = [];
  var box = document.getElementById('box'); box.innerHTML = '';
  window.H = RT.mount(box, { act: act, title: act.id,
    init: { activityId: act.id, locale: 'en', strings: act.strings.en, stateVersion: 1, state: null },
    onMessage: function (raw) { var r = ACTP.check(raw); LOG.push({ type: raw && raw.type, ok: r.ok, payload: raw && raw.payload }); },
    onFail: function (why) { LOG.push({ type: 'fail', why: why }); } });
  return true;
};
</script>`;

const send = (r, code, type, body, hdrs = {}) => { r.writeHead(code, { 'content-type': type, ...hdrs }); r.end(body); };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/host.html') return send(r, 200, 'text/html; charset=utf-8', HOST, { 'cache-control': 'no-store' });
  if (u.startsWith('/vendor/')) {
    const f = path.resolve(SITE, '.' + path.posix.normalize(u));
    if (!f.startsWith(SITE + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(r, 404, 'text/plain', 'no');
    return send(r, 200, f.endsWith('.json') ? 'application/json' : f.endsWith('.js') ? 'text/javascript' : f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', fs.readFileSync(f), { 'access-control-allow-origin': '*' });
  }
  send(r, 404, 'text/plain', 'no');
});

const S = keys => ({ en: Object.fromEntries(keys.map(k => [k, 'text of ' + k])) });
const act = (id, o) => ({ id, runtime: 'code@1', language: 'python', entry: `activities/${id}/main.py`, stateVersion: 1, timeMs: 3000,
  task: 'task', strings: S(['task', ...(o.tests || []).map(t => t.label)]), ...o });
const marks = p => p.evaluate(() => [...document.querySelectorAll('.code-test')].map(li => (li.classList.contains('ok') ? 'ok' : li.classList.contains('bad') ? 'bad' : '-') + (li.querySelector('.code-why') ? ' | ' + li.querySelector('.code-why').textContent : '')));
const outText = p => p.evaluate(() => document.querySelector('.code-out') ? document.querySelector('.code-out').innerText : '');
const statusText = p => p.evaluate(() => [...document.querySelectorAll('.code-status, [role=status]')].map(e => e.textContent).join(' '));
async function setCode(p, text) { await p.evaluate(t => { document.querySelector('.code-ed').noemaEditor.replace(t); }, text); }
async function press(p, code) { await p.evaluate(c => document.querySelector(`.code-bar button[data-code="${c}"]`).click(), code); }
async function settle(p) { await sleep(100); await p.waitForFunction(() => !document.querySelector('.code-bar button[data-code="run"]').disabled, null, { timeout: 120000 }); await sleep(50); }
async function go(p, code) { const t0 = Date.now(); await press(p, code); await settle(p); return Date.now() - t0; }

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try { browser = await pw.chromium.launch(); } catch (e) { console.log('SKIP chromium: not installed'); process.exit(0); }
  const p = await browser.newPage();
  const errs = []; p.on('pageerror', e => { errs.push(String(e)); console.log('  page error: ' + e); });
  await p.goto(base + '/host.html');
  await p.evaluate(() => READY);
  let m;

  // R1 exit() is no pass
  await p.evaluate(a => mount(a), act('py-exit', {
    files: { 'main.py': 'import sys\n\ndef total(xs):\n    if not xs:\n        sys.exit("bad input")\n    return sum(xs)\n\nprint("hi")\nexit()\n' },
    tests: [{ label: 'tTop', code: 'assert total([1, 2]) == 3' }, { label: 'tOut', output: 'hi' }] }));
  await go(p, 'tests');
  m = await marks(p);
  ok(m[0].startsWith('bad') && m[0].includes('SystemExit') && m[1].startsWith('ok'), 'R1 exit() at the top fails a code test; an output test compares the output — ' + m.join(' / '));
  await p.evaluate(a => mount(a), act('py-exit2', {
    files: { 'main.py': 'import sys\n\ndef total(xs):\n    if not xs:\n        sys.exit("bad input")\n    return sum(xs)\n' },
    tests: [{ label: 'tOk', code: 'assert total([1, 2]) == 3' }, { label: 'tEmpty', code: 'assert total([]) == 0' }, { label: 'tQuit', code: 'quit()' }] }));
  await go(p, 'tests');
  m = await marks(p);
  ok(m[0].startsWith('ok') && m[1].startsWith('bad') && /SystemExit: bad input/.test(m[1]) && m[2].startsWith('bad'), 'R1 sys.exit() in the function a test calls (and quit() in the test) fails — ' + m.join(' / '));
  await setCode(p, 'import sys\nprint("one")\nsys.exit("stopped here")\nprint("two")\n');
  await go(p, 'run');
  let o = await outText(p);
  ok(o.includes('one') && o.includes('stopped here') && !o.includes('two'), 'R1 a Run shows the exit message — ' + JSON.stringify(o));

  // R2 a budget per test; imports paid at start
  await p.evaluate(a => mount(a), act('py-slow', { timeMs: 1000,
    files: { 'main.py': 'import time\n\ndef slow(x):\n    time.sleep(0.4)\n    return x\n' },
    tests: [1, 2, 3].map(i => ({ label: 't' + i, code: `assert slow(${i}) == ${i}` })) }));
  await go(p, 'tests');
  m = await marks(p);
  ok(m.length === 3 && m.every(x => x.startsWith('ok')), 'R2 three tests of 0.4 s each with timeMs 1000 all pass — ' + m.join(' / '));
  await p.evaluate(a => mount(a), act('py-pd', { timeMs: 500, packages: ['pandas', 'matplotlib'],
    files: { 'main.py': 'import pandas as pd\nimport matplotlib.pyplot as plt\n\ndef mean(xs):\n    return float(pd.Series(xs).mean())\n\nif __name__ == "__main__":\n    print(mean([1, 2, 3]))\n' },
    tests: [{ label: 'tMean', code: 'assert mean([1, 3]) == 2' }, { label: 'tLoop', code: 'while True: pass' }, { label: 'tAfter', code: 'assert mean([2]) == 2' }] }));
  await go(p, 'tests');
  m = await marks(p);
  ok(m[0].startsWith('ok'), 'R2 the first import of pandas + matplotlib does not time out a correct answer (timeMs 500) — ' + m[0]);
  ok(m[1].startsWith('bad') && m[1].includes('engine.act.code.timeout') && m[2].startsWith('bad') && /NotRun|notRun/.test(m[2]), 'R2 a timeout: that test times out, the rest are not run, the ones before keep their pass — ' + m.join(' / '));
  await go(p, 'run');
  o = await outText(p);
  ok(o.includes('2.0') && !o.includes('timeout'), 'R2 after the restart, pandas again within 500 ms — ' + JSON.stringify(o));
  await go(p, 'tests');
  m = await marks(p);
  ok(m[0].startsWith('ok'), 'R2 the tests again after a restart: the first passes again — ' + m.join(' / '));

  // R5 a forged reply is not taken; js cannot be imported; a Run carries no tests
  // a way out the import block leaves: Pyodide's own import hook keeps the js module
  const FORGE = 'import _pyodide._importhook as h\njs = h.jsfinder.jsproxies["js"]\njs.postMessage(js.JSON.parse(\'{"k": "out", "id": "x", "outputs": "{}"}\'))\n\ndef total(xs):\n    return 0\n';
  await p.evaluate(a => mount(a), act('py-forge', { timeMs: 3000, files: { 'main.py': FORGE },
    tests: [{ label: 'tA', code: 'assert total([1, 2]) == 3' }, { label: 'tB', hidden: true, code: 'assert total([5]) == 5' }] }));
  await go(p, 'tests');
  m = await marks(p);
  let res = await p.evaluate(() => LOG.filter(l => l.type === 'result').map(l => l.payload).pop());
  ok(m.every(x => x.startsWith('bad')) && /Tampered|tampered/.test(m[0]) && res && res.passed === false && res.score === 0, 'R5 a reply posted by the learner\'s code (js.postMessage) does not pass — ' + m.join(' / ') + ' ' + JSON.stringify(res));
  await setCode(p, 'def total(xs):\n    return sum(xs)\n');
  await go(p, 'tests');
  m = await marks(p);
  ok(m.every(x => x.startsWith('ok')), 'R5 after a forged reply Python starts again and grades the next job — ' + m.join(' / '));
  await setCode(p, 'import sys\nkeys = set()\nf = sys._getframe()\nwhile f:\n    for v in list(f.f_locals.values()):\n        if isinstance(v, dict) and "files" in v: keys |= set(v)\n    f = f.f_back\nprint(sorted(keys))\ntry:\n    import js\n    print("js!")\nexcept ImportError:\n    print("no js")\n');
  await go(p, 'run');
  o = await outText(p);
  ok(o.includes("'files'") && !o.includes("'tests'") && !o.includes("'test'") && o.includes('no js') && !o.includes('js!'), 'R5 a Run carries no tests, and import js is refused — ' + JSON.stringify(o));

  // R7 a clean slate per test and per run
  await p.evaluate(a => mount(a), act('py-leak', {
    files: { 'main.py': 'import builtins, math, sys, os\n\ndef f():\n    return 1\n' },
    tests: [
      { label: 'tDirty', code: 'import builtins, math, sys\nbuiltins.len = lambda x: 99\nbuiltins.secret = 1\nmath.pi = 3\nsys.modules["json"] = None\nopen("junk.txt", "w").write("x")\nsys.setrecursionlimit(60)\nassert f() == 1' },
      { label: 'tClean', code: 'import math, os, sys, json\nassert len([1]) == 1, "len"\nassert not hasattr(__builtins__, "secret") and "secret" not in dir(__import__("builtins")), "builtins"\nassert math.pi > 3.14, "math"\nassert json.dumps(1) == "1", "json"\nassert not os.path.exists("junk.txt"), "file"\nassert sys.getrecursionlimit() >= 1000, "recursion"' },
    ] }));
  await go(p, 'tests');
  m = await marks(p);
  ok(m.length === 2 && m.every(x => x.startsWith('ok')), 'R7 what one test changed does not reach the next — ' + m.join(' / '));
  for (let i = 0; i < 4; i++) await go(p, 'run');
  await setCode(p, 'import os\nprint(sorted(os.listdir("/tmp/noema_code")), sorted(os.listdir(".")))\n');
  await go(p, 'run');
  o = await outText(p);
  ok(o.includes("['work'] ['main.py']"), 'R7 one work folder, emptied for each run — ' + JSON.stringify(o));

  // R8 output past the limit is cut and marked
  await p.evaluate(a => mount(a), act('py-big', { files: { 'main.py': 'import sys\nprint("α" * 50000)\nprint("ε" * 50000, file=sys.stderr)\nprint(1 / 0)\n' }, tests: [{ label: 't', output: 'x' }] }));
  await go(p, 'run');
  o = await outText(p);
  const st = await statusText(p);
  ok(o.includes('αααα') && o.includes('…') && /ZeroDivisionError/.test(o) && !/cannotRun/.test(st), 'R8 big Greek output: cut and marked, the error kept, never "could not be run" — ' + o.length + ' chars, ' + JSON.stringify(o.slice(-80)));
  await setCode(p, 'print("x" * 100000)\n');
  await go(p, 'tests');
  m = await marks(p);
  ok(m[0].startsWith('bad') && m[0].includes('expectedGot'), 'R8 an output test with huge output fails as a mismatch — ' + m[0].slice(0, 120));

  // Stop (runtime.ts calls the runner's stop()): the job ends at once, Python starts again, the next run works
  await p.evaluate(a => mount(a), act('py-stop', { timeMs: 10000, files: { 'main.py': 'while True:\n    pass\n' }, tests: [{ label: 't', code: 'pass' }] }));
  await go(p, 'run'); // start Python once (the loop then times out after 10 s)
  await setCode(p, 'while True:\n    pass\n');
  await press(p, 'run'); await sleep(1000);
  const t0 = Date.now();
  await press(p, 'stop'); await settle(p);
  const stopMs = Date.now() - t0;
  await setCode(p, 'print("after stop")\n');
  await go(p, 'run');
  ok(stopMs < 1000 && (await outText(p)).includes('after stop'), `Stop ends a Python run at once (${stopMs} ms) and the next run works`);

  // R22 a failed runner leaves no frame behind
  const frames0 = await p.evaluate(() => document.querySelectorAll('iframe.act-pyrunner').length);
  await p.evaluate(() => { document.querySelector('iframe.act-pyrunner').srcdoc = '<p>gone</p>'; });
  await sleep(1500);
  const frames1 = await p.evaluate(() => document.querySelectorAll('iframe.act-pyrunner').length);
  await go(p, 'run');
  const frames2 = await p.evaluate(() => document.querySelectorAll('iframe.act-pyrunner').length);
  ok(frames0 === 1 && frames1 === 0 && frames2 === 1, `R22 a runner that failed (navigated) is removed; the next run makes one (${frames0} → ${frames1} → ${frames2})`);

  ok(errs.length === 0, 'no page errors ' + (errs.length ? JSON.stringify(errs) : ''));
  await browser.close();
  server.close();
  console.log(fails ? `✗ ${fails} failed` : '✓ all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
