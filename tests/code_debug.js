/* code@1's debugger (src/runtimes/code/debug: trace.ts, view.ts; the trace step of src/runtimes/code/python.ts) on the pinned Pyodide,
   in a real browser.
     node tests/code_debug.js [--shots <dir>]   (needs Playwright's chromium and Pyodide: tools/fetch_pyodide.py, cached; no network →
                                                 SKIP; the Python files come from $NOEMA_PYODIDE_SITE, else ~/.cache/noema-pyodide-site)
   The page is a small host built here with esbuild from the sources (the Python service, the runner, the debugger, the editor door).
   What it checks:
     A a recursive factorial: the steps (call, line, return per call), the frames of the recursion each with its n, the return values,
       the line marked in the editor moves with the slider, the buttons and the arrow keys, the slider's aria-valuetext, the
       timeline's green marks where it prints and "printed …" per step, the text alternative lists the frames
     B a linked list of instances: an object per node, arrows from the names and from every node's next to the next node, a changed
       object marked
     C the cap: an endless loop stops at 1,000 steps and says so (and does not time out)
     D an exception: the last step is an error step with the line marked as an error, the message shown
     E input() reads the input; a syntax error gives no steps and says why; the runner still runs a plain Run after a trace
     G a deep recursion shows at most 40 frames and counts the rest; a list of 200,000 items and a long string are cut; a learner's
       own __repr__ (an endless loop) is not called
     H (review W1, W12, W29, W11, W22) memory: after a Debug of a program that makes 150 lists of 8 MB the next Run finds one alive
       (the trace let go of them), and while the trace runs it keeps a bounded number; big values: a 30 MB bytes object and
       3,000 globals trace quickly, cut and counted ("more"); a trace past its size comes back with its steps and stop "size"
       (not a failure); learner code is not run by the tracer: a class whose __repr__, __getattribute__, __len__, __iter__,
       __str__ (and a metaclass's __getattribute__, a __class__ property) loop is shown without calling them; the picture: 40
       objects with arrows drawn in under 16 ms a step (median), far references as chips "→ n" and their arrows behind "Show all
       arrows"; the Memory heading keeps its 12 px under the page's h3 style; (review 2: X3, X4, X9) an error of the tracer's own
       never becomes the program's (an int subclass past 4,300 digits): Debug's output is Run's; a trace Python turned off (the
       program at its recursion limit, or its own sys.settrace(None)) stops "cut" and says so, a program followed to its end
       (or ended by an error or exit()) does not; __del__, weakref.finalize and a WeakValueDictionary print in Debug what they
       print in Run (the trace holds those objects weakly), and a new object at a dead one's id is a new object of the picture;
       a 20,000,000-character attribute name and a 5,000,000-character class name are cut before their repr and the trace
       takes less than a plain one + 600 ms
     F 320 px: the page never scrolls sideways (the picture scrolls inside itself); screenshots at 320 px and 1100 px */
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), cp = require('child_process');
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// the wall-clock budgets are checked only with NOEMA_PERF=1 (a quiet machine): on a busy CI runner they would make the suite flaky;
// every other check is deterministic (the steps, the stops, the output, the caps), and the times are always printed
const PERF = process.env.NOEMA_PERF === '1';
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

// the pinned Python files, as tests/activities_code_py_review.js finds them
const CACHE = process.env.NOEMA_PYODIDE_CACHE || path.join(os.homedir(), '.cache', 'noema-pyodide');
const SITE = path.resolve(process.env.NOEMA_PYODIDE_SITE || CACHE + '-site');
const siteOk = () => {
  try {
    const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'pyodide_manifest.json'), 'utf8'));
    const man = JSON.parse(fs.readFileSync(path.join(SITE, 'vendor', 'pyodide', 'manifest.json'), 'utf8'));
    const dir = path.join(SITE, 'vendor', 'pyodide', man.version);
    return man.version === pin.version && Object.entries(man.files).every(([f, x]) => fs.existsSync(path.join(dir, f)) && fs.statSync(path.join(dir, f)).size === x.bytes);
  } catch (e) { return false; }
};
if (!siteOk()) {
  try { cp.execFileSync('python3', [path.join(ROOT, 'tools', 'fetch_pyodide.py'), '--site', SITE, '--cache', CACHE], { stdio: 'inherit' }); }
  catch (e) { console.log('SKIP: tools/fetch_pyodide.py could not fetch Pyodide (network?)'); process.exit(0); }
}

// the host's script: the sources bundled as one IIFE (window.DBG); the editor's CodeMirror piece inline, as the one-file app has it
const BUNDLE = esbuild.buildSync({
  stdin: {
    contents: `import { createPyService } from './src/runtimes/py-module/runner.ts';
import { createPythonRunner } from './src/runtimes/code/python.ts';
import { createEditor } from './src/runtimes/code/editor-door.ts';
import { traceRun, mountDebugger } from './src/runtimes/code/debug/index.ts';
window.DBG = { createPyService, createPythonRunner, createEditor, traceRun, mountDebugger };`,
    resolveDir: ROOT, loader: 'ts', sourcefile: 'code-debug-host.ts',
  },
  bundle: true, format: 'iife', write: false, target: 'es2022', tsconfig: path.join(ROOT, 'tsconfig.json'), logLevel: 'silent',
}).outputFiles[0].text;
if (!fs.existsSync(path.join(ROOT, 'build', 'editor.js'))) cp.execFileSync('node', [path.join(ROOT, 'tools', 'esbuild.mjs'), '--quiet'], { stdio: 'inherit' });
const ACTP_SRC = require('./actp.js').page();   // the app's protocol checks (src/features/activities/domain/protocol.ts)
const esc = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\x21--');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'engine', 'en.arb'), 'utf8'));
const CSS = [require('./actp.js').css(), fs.readFileSync(path.join(ROOT, 'src/runtimes/code/debug.css'), 'utf8')].join('\n');
const HOST = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>debugger host</title>
<style>:root{--line:#e3e1da;--bg:#fafaf7;--bg2:#f2f1ec;--card:#fff;--ink:#222;--ink2:#555;--ink3:#8a877f;--ok:#2f8f5b;--bad:#c0483f;--warn:#b7791f;--c:#4a6fa5;--c-bg:#e6ecf5;--c-ink:#2c4f80;--mono:ui-monospace,Menlo,Consolas,monospace;--font:system-ui,sans-serif}
body{margin:8px;font-family:var(--font);color:var(--ink);background:var(--bg)} h3{font-size:18px;font-weight:750} body.ns-on h3{font-family:Georgia,serif;font-size:1.05rem} .btn{border:1px solid var(--line);background:var(--card);border-radius:8px;color:var(--ink2);cursor:pointer} .btn:disabled{opacity:.4}
#wrap{display:grid;gap:10px;max-width:1100px;grid-template-columns:minmax(0,1fr)} #left,#box{min-width:0} @media (min-width:760px){#wrap{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr)}}
${CSS}</style><body class="ns-on"><div id="wrap"><div id="left"><div id="tl"></div><div id="ed" class="code-ed"></div></div><div id="box"></div></div><div id="hidden" hidden></div>
<script>window.NOEMA_CONFIG = { py: { sw: false } }; window.EN = ${JSON.stringify(EN)};
${ACTP_SRC}
window.ACTP = ACTP;</script>
<script>${esc(BUNDLE)}</script>
<script type="text/plain" id="noema-lazy:editor">${esc(fs.readFileSync(path.join(ROOT, 'build', 'editor.js'), 'utf8'))}</script>
<script>
// t: the English words of en.arb with {name} filled (and the plural form "other" / "one" of an ICU plural), as the app's t does
function t(k, v) {
  var s = EN[k]; if (typeof s !== 'string') return '[' + k + ']';
  s = s.replace(/\\{(\\w+), plural, one \\{([^}]*)\\} other \\{([^}]*)\\}\\}/g, function (_, n, one, other) { var x = v && v[n]; return (Number(x) === 1 ? one : other).replace(/#/g, String(x)); });
  return s.replace(/\\{(\\w+)\\}/g, function (m, n) { return v && v[n] != null ? String(v[n]) : m; });
}
function num(n) { return n.toLocaleString('en'); }
var py = null, runner = null, view = null, editor = null;
window.MARKS = [];
window.trace = async function (files, entry, stdin, timeMs) {
  if (view) { view.destroy(); view = null; }
  if (!py) py = DBG.createPyService({ config: function (k) { return NOEMA_CONFIG[k]; }, message: ACTP.out, warn: function () { console.warn.apply(console, arguments); } });
  if (!runner) runner = DBG.createPythonRunner(py, { id: 'dbg', timeMs: timeMs || 10000, packages: [] }, document.getElementById('hidden'));
  var t0 = performance.now();
  var tr = await DBG.traceRun(runner, { files: files, entry: entry, stdin: stdin || '' });
  window.TR = tr; window.MS = performance.now() - t0;
  if (!editor) editor = DBG.createEditor(document.getElementById('ed'), { lang: 'python', label: 'main.py', onChange: function () {}, onRun: function () {} });
  editor.set(files[entry], true);
  var spy = { mark: function (l, k) { MARKS.push([l, k || 'step']); editor.mark(l, k); } };
  window.MARKS = [];
  view = DBG.mountDebugger(document.getElementById('box'), tr, { editor: Object.assign(Object.create(editor), spy), t: t, num: num, timelineBox: document.getElementById('tl') });
  window.VIEW = view;
  return { steps: tr.steps.length, stop: tr.stop || null, error: tr.error || null, fail: tr.fail || null, timeout: !!tr.timeout, ms: window.MS };
};
window.traceSetup = async function (files, entry, setup) {
  if (view) { view.destroy(); view = null; }
  var t0 = performance.now();
  var tr = await DBG.traceRun(runner, { files: files, entry: entry, stdin: '', setup: setup });
  window.TR = tr; window.MS = performance.now() - t0;
  editor.set(files[entry], true);
  view = DBG.mountDebugger(document.getElementById('box'), tr, { editor: editor, t: t, num: num, timelineBox: document.getElementById('tl') });
  window.VIEW = view;
  return { steps: tr.steps.length, stop: tr.stop || null, error: tr.error || null, fail: tr.fail || null, timeout: !!tr.timeout, ms: window.MS, stdout: tr.stdout };
};
window.plainRun = function (code) {
  return runner.run({ mode: 'run', language: 'python', files: { 'main.py': code }, entry: 'main.py', stdin: '', setup: '', sqlSetup: '', tests: [], timeMs: 5000 });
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

const FACT = `def fact(n):
    if n <= 1:
        return 1
    return n * fact(n - 1)

r = fact(4)
print("fact(4) =", r)
print("done")
`;
const LINKED = `class Node:
    def __init__(self, val, nxt=None):
        self.val = val
        self.next = nxt

head = None
for v in [3, 2, 1]:
    head = Node(v, head)
nums = [head.val, head.next.val]
head.next.val = 20
print(nums)
`;
const LOOP = `i = 0\nwhile True:\n    i += 1\n`;
const ERR = `def inv(x):\n    return 1 / x\n\nvals = [2, 1, 0]\nfor v in vals:\n    print(inv(v))\n`;

const st = p => p.evaluate(() => (VIEW.flush(), {
  step: VIEW.step,
  value: document.querySelector('.dbg-slider').value,
  valuetext: document.querySelector('.dbg-slider').getAttribute('aria-valuetext'),
  now: document.querySelector('.dbg-now').textContent,
  frames: [...document.querySelectorAll('.dbg-frame')].map(f => f.innerText.replace(/\s+/g, ' ').trim()),
  objs: document.querySelectorAll('.dbg-obj').length,
  arrows: Number(document.querySelector('svg.dbg-arrows').dataset.n || 0),
  dots: document.querySelectorAll('.dbg-pic .dbg-dot[data-to]:not(.dbg-far)').length,
  trail: [...document.querySelectorAll('.dbg-trail li')].map(l => l.textContent),
  sr: document.querySelector('.dbg-sr').innerText,
  mark: MARKS[MARKS.length - 1] || null,
  cmMark: (() => { const ls = [...document.querySelectorAll('#ed .cm-line')]; const i = ls.findIndex(l => l.classList.contains('code-mark-line')); return i < 0 ? (document.querySelector('#ed textarea') || {}).dataset?.mark || null : i + 1; })(),
}));
const frame = () => new Promise(r => setTimeout(r, 60));

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try { browser = await pw.chromium.launch(); } catch (e) { console.log('SKIP chromium: not installed'); process.exit(0); }
  const p = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = []; p.on('pageerror', e => { errs.push(String(e)); console.log('  page error: ' + e); });
  if (process.env.DEBUG_CONSOLE) p.on('console', m => console.log('  console: ' + m.text()));
  await p.goto(base + '/host.html');

  // A the recursive factorial
  console.log('A recursive factorial');
  let r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), FACT);
  ok(!r.fail && !r.timeout && !r.error, 'traced without failure — ' + JSON.stringify(r));
  const ev = await p.evaluate(() => TR.steps.map(s => s.event[0] + s.line + ':' + s.frames.length).join(' '));
  const calls = await p.evaluate(() => TR.steps.filter(s => s.event === 'call').length);
  const rets = await p.evaluate(() => TR.steps.filter(s => s.event === 'return').map(s => { const f = s.frames[s.frames.length - 1]; return f.ret && f.ret.text; }));
  ok(calls === 4, 'four calls of fact (n = 4, 3, 2, 1) — ' + calls);
  ok(JSON.stringify(rets) === JSON.stringify(['1', '2', '6', '24']), 'each call of fact returns n! (the module has no return step) — ' + JSON.stringify(rets));
  ok(r.steps >= 20 && r.steps <= 30, 'a sensible number of steps (' + r.steps + '): ' + ev);
  const deepest = await p.evaluate(() => Math.max(...TR.steps.map(s => s.frames.length)));
  ok(deepest === 5, 'the stack goes 5 deep (global + 4 calls) — ' + deepest);
  let s = await st(p);
  ok(s.step === 0 && s.mark && s.mark[0] === 1, 'starts at step 1, line 1 marked — ' + JSON.stringify(s.mark));
  ok(/^Step 1 of \d+, line 1$/.test(s.valuetext), 'the slider says "' + s.valuetext + '"');
  // to the deepest point with the arrow keys from the slider
  await p.focus('.dbg-slider');
  const deepAt = await p.evaluate(() => TR.steps.findIndex(s => s.frames.length === 5));
  for (let i = 0; i < deepAt; i++) await p.keyboard.press('ArrowRight');
  await frame();
  s = await st(p);
  ok(s.step === deepAt && s.frames.length === 5, 'the arrow keys move to step ' + (deepAt + 1) + ', five frames shown');
  ok(s.frames.filter(f => /^fact n \d/.test(f)).map(f => f.match(/n (\d)/)[1]).join('') === '4321', 'each call of fact its own n: ' + s.frames.join(' | '));
  ok(s.trail.join(' ') === 'Global frame fact fact fact fact', 'the trail of calls — ' + s.trail.join(' › '));
  ok(s.cmMark != null && String(s.cmMark) === String(s.mark[0]), 'the editor marks line ' + s.mark[0] + ' (editor: ' + s.cmMark + ')');
  ok(/fact/.test(s.valuetext) && /line 1/.test(s.valuetext), 'a call step says so — ' + s.valuetext);
  ok(/Global frame/.test(s.sr) && /n = 1/.test(s.sr) && /fact = object 1/.test(s.sr), 'the text alternative lists the frames and variables — ' + s.sr.replace(/\n/g, ' / '));
  // the buttons
  const before = s.mark[0];
  await p.click('[data-dbg="forward"]'); await frame();
  s = await st(p);
  ok(s.step === deepAt + 1 && s.mark[0] !== before, 'Forward moves to the next step and line ' + s.mark[0]);
  await p.click('[data-dbg="back"]'); await frame();
  ok((await st(p)).step === deepAt, 'Back goes back');
  await p.click('[data-dbg="last"]'); await frame();
  s = await st(p);
  ok(s.step === r.steps - 1 && /Global frame/.test(s.frames[0]) && s.frames.length === 1, 'Last: the global frame alone');
  ok(await p.evaluate(() => document.querySelector('[data-dbg="forward"]').disabled), 'Forward is off at the last step');
  // printing steps
  const ticks = await p.evaluate(() => (document.querySelector('.dbg-tick')?.getAttribute('d').match(/M/g) || []).length);
  ok(ticks === 2, 'two green marks on the timeline (two prints) — ' + ticks);
  const printAt = await p.evaluate(() => TR.steps.findIndex((s, i) => s.out > (i ? TR.steps[i - 1].out : 0)));
  await p.evaluate(i => VIEW.go(i), printAt); await frame();
  s = await st(p);
  ok(/fact\(4\) = 24/.test(s.now) && /Printed/.test(s.now), 'the step after the print says what it printed: "' + s.now + '"');
  await p.evaluate(i => VIEW.go(i - 1), printAt); await frame();
  ok(/Nothing printed/.test((await st(p)).now), 'the step before prints nothing');
  const outTxt = await p.evaluate(() => { document.querySelector('.dbg-out').open = true; return document.querySelector('.dbg-out-b').textContent; });
  ok(outTxt === 'Nothing printed yet', 'the output so far is empty before the print — ' + JSON.stringify(outTxt));
  // the slider dragged by value
  await p.evaluate(() => { const s = document.querySelector('.dbg-slider'); s.value = '3'; s.dispatchEvent(new Event('input')); }); await frame();
  ok((await st(p)).step === 3, 'the slider moves the step');
  // a press on the bars
  const bb = await p.evaluate(() => { const r = document.querySelector('.dbg-bars-wrap').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  await p.mouse.click(bb[0] + bb[2] - 2, bb[1] + bb[3] / 2); await frame();
  ok((await st(p)).step === r.steps - 1, 'a press at the end of the bars goes to the last step');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.evaluate(i => VIEW.go(i), deepAt + 2); await frame(); await p.screenshot({ path: path.join(SHOTS, 'debug-fact-1100.png'), fullPage: true }); }

  // B the linked list
  console.log('B linked list');
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), LINKED);
  ok(!r.fail && !r.error && r.steps > 20, 'traced — ' + JSON.stringify(r));
  const lastLine = await p.evaluate(() => TR.steps.findIndex(s => s.event === 'line' && s.line === 11));
  await p.evaluate(i => VIEW.go(i), lastLine); await frame(); await sleep(100);
  s = await st(p);
  const objTypes = await p.evaluate(() => [...document.querySelectorAll('.dbg-obj-t')].map(e => e.textContent));
  ok(objTypes.filter(x => x === 'Node').length === 3, 'three Node objects — ' + objTypes.join(', '));
  ok(objTypes.includes('class') && objTypes.includes('list'), 'the class and the list are objects too');
  ok(s.arrows === s.dots && s.arrows === 5, 'an arrow from every name and every next that refers to an object (' + s.arrows + ' arrows, ' + s.dots + ' dots)');
  const nodeArrows = await p.evaluate(() => [...document.querySelectorAll('.dbg-obj .dbg-dot[data-to]')].length);
  ok(nodeArrows >= 2, 'arrows leave from the nodes (next) — ' + nodeArrows);
  const valChanged = await p.evaluate(i => { VIEW.go(i + 1); return new Promise(r => setTimeout(() => r(document.querySelectorAll('.dbg-obj.chg').length), 60)); }, await p.evaluate(() => TR.steps.findIndex(s => s.line === 10)));
  ok(valChanged === 1, 'head.next.val = 20 marks that node as changed — ' + valChanged);
  ok(/Node: val = 20, next = object \d/.test((await st(p)).sr), 'the text alternative lists the objects — ' + (await st(p)).sr.split('\n').slice(-4).join(' / '));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'debug-linked-1100.png'), fullPage: true });

  // C the cap
  console.log('C 1,000 steps');
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py', '', 5000), LOOP);
  ok(r.steps === 1000 && r.stop === 'steps' && !r.timeout, 'an endless loop stops at 1,000 steps — ' + JSON.stringify(r));
  const capNote = await p.evaluate(() => [...document.querySelectorAll('.dbg-note')].map(e => e.textContent).join(' '));
  ok(/1,000 steps/.test(capNote), 'and says so: "' + capNote + '"');
  ok(!PERF || r.ms < 8000, 'in ' + Math.round(r.ms) + ' ms');

  // D an exception
  console.log('D exception');
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), ERR);
  ok(r.error && r.error.type === 'ZeroDivisionError', 'the trace has the error — ' + JSON.stringify(r.error));
  await p.click('[data-dbg="last"]'); await frame();
  s = await st(p);
  ok(s.mark && s.mark[1] === 'error' && s.mark[0] === 2, 'the last step marks line 2 as an error — ' + JSON.stringify(s.mark));
  ok(/ZeroDivisionError: division by zero/.test(s.now), 'and shows the message: "' + s.now + '"');
  ok(/stopped with an error/.test(s.valuetext) || /error/i.test(s.valuetext), 'the slider says it: ' + s.valuetext);
  const exc = await p.evaluate(() => TR.steps.filter(s => s.event === 'exception').length);
  ok(exc >= 1, 'the exception is a step (' + exc + ')');
  const outAll = await p.evaluate(() => TR.stdout);
  ok(outAll === '0.5\n1.0\n', 'what it printed before — ' + JSON.stringify(outAll));

  // E input, a syntax error, a plain run afterwards
  console.log('E input, syntax error, Run after');
  r = await p.evaluate(() => trace({ 'main.py': 'name = input()\nprint("hi", name)\n' }, 'main.py', 'Ada\n'));
  ok(await p.evaluate(() => TR.stdout) === 'hi Ada\n', 'input() reads the input');
  r = await p.evaluate(() => trace({ 'main.py': 'x = (\n' }, 'main.py'));
  const note = await p.evaluate(() => document.querySelector('.dbg-note')?.textContent || '');
  ok(r.steps === 0 && r.error && r.error.type === 'SyntaxError' && /SyntaxError/.test(note), 'a syntax error: no steps, it says why — ' + note);
  const run = await p.evaluate(() => plainRun('print(6 * 7)'));
  ok(run.stdout === '42\n' && !run.error, 'a plain Run still works after the traces — ' + JSON.stringify(run));

  // G deep recursion, big values, a learner's own __repr__
  console.log('G deep recursion, big values, own __repr__');
  r = await p.evaluate(() => trace({ 'main.py': 'import sys\nsys.setrecursionlimit(500)\ndef down(n):\n    if n == 0:\n        return 0\n    return down(n - 1)\n\nbig = list(range(200000))\ntext = "x" * 100000\nclass Loop:\n    def __repr__(self):\n        while True: pass\n    def __call__(self):\n        return 1\nloop = Loop()\ndown(120)\n' }, 'main.py'));
  ok(!r.fail && !r.timeout && !r.error && (!PERF || r.ms < 6000), 'traced in ' + Math.round(r.ms) + ' ms — ' + JSON.stringify(r));
  const deep = await p.evaluate(() => { const i = TR.steps.reduce((b, s, j) => (s.frames.length + (s.hidden || 0) > TR.steps[b].frames.length + (TR.steps[b].hidden || 0) ? j : b), 0); VIEW.go(i); return { frames: TR.steps[i].frames.length, hidden: TR.steps[i].hidden || 0, note: document.querySelector('.dbg-hidden')?.textContent || '' }; });
  ok(deep.frames === 40 && deep.hidden === 82 && /Calls not shown: 82/.test(deep.note), 'at most 40 frames, the rest counted — ' + JSON.stringify(deep));
  const big = await p.evaluate(() => { const o = [...TR.steps[TR.steps.length - 1].heap.values()].find(o => o.kind === 'list'); return o && { items: o.items.length, more: o.more }; });
  ok(big && big.items === 40 && big.more === 199960, 'a list of 200,000 items: 40 drawn, the rest counted — ' + JSON.stringify(big));
  const strv = await p.evaluate(() => { const f = TR.steps[TR.steps.length - 1].frames[0]; const v = f.vars.find(([k]) => k === 'text'); const l = f.vars.find(([k]) => k === 'loop'); return [v && v[1].text.length, l && l[1].text]; });
  ok(strv[0] <= 80 && strv[1] === '<Loop object>', 'a long string is cut, a learner’s __repr__ is not called — ' + JSON.stringify(strv));

  // H memory, big values, learner code not run, the picture's speed (review W1, W12, W29, W11, W22)
  console.log('H memory after a Debug, big values, no learner code, speed');
  const W1 = 'import gc\nfor i in range(150):\n    x = [i] * 1000000\nprint(sum(1 for o in gc.get_objects() if type(o) is list and len(o) == 1000000))\n';
  const before1 = await p.evaluate(c => plainRun(c), W1);
  r = await p.evaluate(() => traceSetup({ 'main.py': 'for i in range(150):\n    x = [i] * 1000000\nprint(big())\n' }, 'main.py',
    'import gc\ndef big():\n    return sum(1 for o in gc.get_objects() if type(o) is list and len(o) == 1000000)\n'));
  ok(!r.fail && !r.timeout && !r.error && r.steps > 300, 'a program that makes 150 lists of 8 MB traces — ' + JSON.stringify(r));
  ok(Number(r.stdout) >= 1 && Number(r.stdout) <= 12, 'while it is followed, at most a dozen of them are alive (the trace lets go of what only it holds): ' + r.stdout.trim());
  const after1 = await p.evaluate(c => plainRun(c), W1);
  ok(before1.stdout === '1\n' && after1.stdout === '1\n', 'after the Debug, a Run finds one such list alive, as before it (W1) — before ' + JSON.stringify(before1.stdout) + ', after ' + JSON.stringify(after1.stdout));
  // W12: a 30 MB bytes value, 3,000 globals
  r = await p.evaluate(() => traceSetup({ 'main.py': 'def f():\n    b = bytes(30_000_000)\n    ba = bytearray(b)\n    for i in range(100):\n        x = i\n    return len(ba)\n\nf()\n' }, 'main.py',
    'for i in range(3000):\n    globals()["v%d" % i] = i\n'));
  ok(!r.fail && !r.timeout && !r.error && !r.stop && r.steps > 200 && (!PERF || r.ms < 6000), 'a 30 MB bytes value and 3,000 globals trace in ' + Math.round(r.ms) + ' ms — ' + JSON.stringify({ ...r, stdout: undefined }));
  const g12 = await p.evaluate(() => { const f = TR.steps[TR.steps.length - 1].frames[0]; const s = TR.steps.find(s => s.event === 'return'); const b = s && s.frames[1].vars.find(([k]) => k === 'b'); return { vars: f.vars.length, more: f.more, b: b && b[1].text.length }; });
  ok(g12.vars === 60 && g12.more > 2900 && g12.b <= 80, 'at most 60 names a frame, the rest counted; the bytes cut before their repr — ' + JSON.stringify(g12));
  const moreRow = await p.evaluate(() => { VIEW.go(TR.steps.length - 1); VIEW.flush(); return document.querySelector('.dbg-frame .dbg-more')?.textContent || ''; });
  ok(/^[\d,]+ more$/.test(moreRow), 'and the frame says so: "' + moreRow + '"');
  // W12: past its size the trace comes back with its steps
  r = await p.evaluate(() => traceSetup({ 'main.py': 'for i in range(400):\n    s = "x" * 75 + str(i)\n    L[i % 30][i % 40] = L[(i + 7) % 30][i % 40] = L[(i + 13) % 30][i % 40] = s\n' }, 'main.py',
    'L = [[0] * 40 for _ in range(30)]\n'));
  ok(r.stop === 'size' && !r.fail && r.steps > 100, 'a trace past its size: its steps come back, stopped at "size" — ' + JSON.stringify({ ...r, stdout: undefined }));
  const sizeNote = await p.evaluate(() => [...document.querySelectorAll('.dbg-note')].map(e => e.textContent).join(' '));
  ok(/holds too much/.test(sizeNote), 'and says so: "' + sizeNote + '"');
  // W29: no code of the learner's runs while the trace reads objects
  const W29 = [
    'class Loop:',
    '    def __repr__(self):\n        while True: pass',
    '    def __str__(self):\n        while True: pass',
    '    def __getattribute__(self, k):\n        while True: pass',
    '    def __len__(self):\n        while True: pass',
    '    def __iter__(self):\n        while True: pass',
    'class Meta(type):\n    def __getattribute__(cls, k):\n        while True: pass',
    'class W(metaclass=Meta):\n    pass',
    'class P:\n    __slots__ = ("a", "b")\n    def __init__(self):\n        self.a = 1\n    @property\n    def __class__(self):\n        while True: pass',
    'class L(list):\n    def __len__(self):\n        while True: pass\n    def __iter__(self):\n        while True: pass',
    'class E(Exception):\n    def __str__(self):\n        while True: pass',
    'x = Loop()\nw = W()\np = P()\nl = L([1, 2, 3])\nd = {x: 1}\nkeys = d.keys()',
    'try:\n    raise E(x)\nexcept E as e:\n    err = e',
    'print("done")',
  ].join('\n') + '\n';
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), W29);
  ok(!r.fail && !r.timeout && !r.error && (!PERF || r.ms < 5000) && await p.evaluate(() => TR.stdout) === 'done\n', 'looping __repr__, __str__, __getattribute__, __len__, __iter__, a metaclass and a __class__ property: traced in ' + Math.round(r.ms) + ' ms — ' + JSON.stringify(r));
  const g29 = await p.evaluate(() => {
    const s = TR.steps[TR.steps.length - 1], f = s.frames[0];
    const v = k => { const e = f.vars.find(([n]) => n === k); return e && e[1]; };
    const o = k => { const x = v(k); return x && x.kind === 'ref' ? s.heap.get(x.ref) : null; };
    return { x: o('x') && o('x').type + '/' + o('x').kind, p: o('p') && (o('p').pairs || []).map(([a, b]) => a.text + '=' + b.text).join(','),
      l: o('l') && (o('l').items || []).map(i => i.text).join(','), err: v('err') && v('err').text,
      exc: (TR.steps.find(s => s.event === 'exception') || {}).exception || '' };
  });
  ok(g29.x === 'Loop/instance' && g29.p === "'a'=1" && g29.l === '1,2,3' && g29.err === 'E: <Loop object>' && g29.exc === 'E: <Loop object>',
    'each shown from its own data, none of its methods called — ' + JSON.stringify(g29));
  // X3: an error of the tracer's own never becomes the program's (an int subclass past 4,300 digits); a trace Python turned off
  // (the tracer at the recursion limit, the program's own sys.settrace(None)) says so; Debug's output and error are Run's
  const X3 = 'class Big(int):\n    pass\nx = Big(10**6000)\nn = Big(-10**6000)\ny = 1\nprint("ok", y)\n';
  const runX3 = await p.evaluate(c => plainRun(c), X3);
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), X3);
  const g3 = await p.evaluate(() => { const f = TR.steps[TR.steps.length - 1].frames[0]; const v = k => { const e = f.vars.find(([n]) => n === k); return e && e[1].type + ' ' + e[1].text; }; return { x: v('x'), n: v('n'), out: TR.stdout }; });
  ok(!r.error && !r.fail && !r.stop && runX3.stdout === 'ok 1\n' && g3.out === runX3.stdout && g3.x === 'Big ≈10^6000' && g3.n === 'Big -≈10^6000',
    'an int subclass past 4,300 digits: no ValueError, shown by its size, the output is Run\'s — ' + JSON.stringify({ r, g3, run: runX3.stdout }));
  const REC = 'import sys\nsys.setrecursionlimit(120)\ndef down(n):\n    try:\n        return down(n + 1)\n    except RecursionError:\n        return n\nd = down(0)\nprint("deep", d > 50)\nafter = 1\n';
  const runRec = await p.evaluate(c => plainRun(c), REC);
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), REC);
  const gRec = await p.evaluate(() => ({ out: TR.stdout, note: [...document.querySelectorAll('.dbg-note')].map(e => e.textContent).join(' ') }));
  ok(!r.error && !r.fail && r.stop === 'cut' && runRec.stdout === 'deep True\n' && gRec.out === runRec.stdout && /stopped following the program/.test(gRec.note),
    'the tracer at the recursion limit: the program goes on as in a Run; Python turned the trace off, and the trace says so — ' + JSON.stringify({ r, gRec, run: runRec.stdout }));
  r = await p.evaluate(() => trace({ 'main.py': 'import sys\nx = 1\nsys.settrace(None)\ny = 2\nprint(x + y)\n' }, 'main.py'));
  ok(r.stop === 'cut' && !r.error && await p.evaluate(() => TR.stdout) === '3\n', 'a program that turns the trace off: cut, said so, its output whole — ' + JSON.stringify(r));
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), FACT);
  ok(!r.stop && !r.error, 'a program followed to its end has no stop — ' + JSON.stringify(r));
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), ERR);
  const r2 = await p.evaluate(() => trace({ 'main.py': 'x = 1\nexit(0)\ny = 2\n' }, 'main.py'));
  ok(!r.stop && r.error && !r2.stop, 'nor one that ends with an error or exit() — ' + JSON.stringify([r, r2]));
  // X4: the trace does not keep the learner's objects alive: __del__, weakref.finalize and a WeakValueDictionary behave as in a Run
  const X4 = 'import weakref\nclass D:\n    def __init__(self, k):\n        self.k = k\n    def __del__(self):\n        print("del", self.k)\nfor i in range(3):\n    d = D(i)\nclass F:\n    pass\nf = F()\nweakref.finalize(f, print, "finalized")\nf = None\ncache = weakref.WeakValueDictionary()\ncache["a"] = F()\nprint("cached", len(cache))\ndef make():\n    t = D("t")\n    return 1\nmake()\nprint("end")\n';
  const runX4 = await p.evaluate(c => plainRun(c), X4);
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), X4);
  const g4 = await p.evaluate(() => {
    const refs = new Set();
    for (const s of TR.steps) { const e = s.frames[0] && s.frames[0].vars.find(([k]) => k === 'd'); if (e && e[1].kind === 'ref') refs.add(e[1].ref); }
    return { out: TR.stdout, dRefs: refs.size, del0: TR.steps.findIndex(s => s.event === 'line' && s.line === 8 && TR.stdout.slice(0, s.out).includes('del 0')) };
  });
  ok(!r.error && !r.fail && runX4.stdout === 'del 0\ndel 1\nfinalized\ncached 0\ndel t\nend\n' && g4.out === runX4.stdout,
    '__del__, weakref.finalize and a WeakValueDictionary: Debug prints what Run prints — ' + JSON.stringify({ debug: g4.out, run: runX4.stdout }));
  ok(g4.dRefs === 3, 'each new D (perhaps at a dead one\'s id) is a new object of the picture — ' + g4.dRefs + ' numbers');
  ok(g4.del0 > 0, '"del 0" shows at the step after d is rebound, as in a Run (step ' + g4.del0 + ')');
  // X9: a huge attribute name, a huge class name: cut before their repr, the trace about as fast as a plain one
  const X9P = 'class C: pass\nc = C()\nfor i in range(30):\n    j = i\n';
  const X9 = 'class C: pass\nc = C()\nsetattr(c, "k" * 20000000, 1)\nW = type("W" * 5000000, (), {})\nw = W()\nfor i in range(30):\n    j = i\n';
  const base9 = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), X9P);
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), X9);
  const g9 = await p.evaluate(() => { const s = TR.steps[TR.steps.length - 1], f = s.frames[0]; const o = k => { const e = f.vars.find(([n]) => n === k); return e && e[1].kind === 'ref' ? s.heap.get(e[1].ref) : null; };
    return { key: o('c') && o('c').pairs[0][0].text.length, type: o('w') && o('w').type.length }; });
  ok(!r.error && !r.fail && r.steps > 60 && (!PERF || r.ms < base9.ms + 600) && g9.key <= 80 && g9.type <= 60,
    'a 20,000,000-character attribute name and a 5,000,000-character class name: cut, traced in ' + Math.round(r.ms) + ' ms (a plain trace ' + Math.round(base9.ms) + ' ms) — ' + JSON.stringify(g9));
  // W11: 40 objects, arrows each step in under 16 ms (median); far references as chips; "Show all arrows"
  const GRAPH = 'nodes = [{"id": i} for i in range(39)]\nfor i in range(39):\n    nodes[i]["next"] = nodes[(i + 1) % 39]\n    nodes[i]["far"] = nodes[(i * 7 + 3) % 39]\nt = 0\nfor k in range(40):\n    t += k\n';
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), GRAPH);
  ok(!r.fail && !r.error && r.steps > 60, 'a graph of 40 objects traces — ' + JSON.stringify(r));
  const perf = await p.evaluate(() => {
    const from = TR.steps.findIndex(s => s.heap.size >= 40);
    const ms = [];
    for (let i = from; i < TR.steps.length; i++) { const t0 = performance.now(); VIEW.go(i); VIEW.flush(); ms.push(performance.now() - t0); }
    ms.sort((a, b) => a - b);
    return { from, n: ms.length, objs: document.querySelectorAll('.dbg-obj').length, median: ms[ms.length >> 1], max: ms[ms.length - 1],
      arrows: Number(document.querySelector('svg.dbg-arrows').dataset.n), chips: document.querySelectorAll('.dbg-chip').length,
      nums: document.querySelectorAll('.dbg-obj-n:not([hidden])').length, allHidden: document.querySelector('.dbg-all').hidden };
  });
  ok(perf.from >= 0 && perf.objs === 40 && (!PERF || perf.median < 16), '40 objects: a step with its arrows in ' + perf.median.toFixed(1) + ' ms (median; max ' + perf.max.toFixed(1) + ') — ' + JSON.stringify(perf));
  ok(perf.chips > 0 && perf.nums > 0 && perf.arrows > 0 && !perf.allHidden, 'far references are chips "→ n" (their objects numbered), near ones arrows; "Show all arrows" is offered');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'debug-graph-chips-1100.png'), fullPage: true });
  await p.click('.dbg-all'); await frame();
  const allOn = await p.evaluate(() => (VIEW.flush(), { n: Number(document.querySelector('svg.dbg-arrows').dataset.n), pressed: document.querySelector('.dbg-all').getAttribute('aria-pressed') }));
  ok(allOn.pressed === 'true' && allOn.n === perf.arrows + perf.chips, 'Show all arrows draws the chips\' arrows too — ' + JSON.stringify(allOn));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'debug-graph-1100.png'), fullPage: true });
  await p.click('.dbg-all');
  // W22: the heading keeps its size; the controls name the picture they move
  const look = await p.evaluate(() => ({ h: getComputedStyle(document.querySelector('.dbg-mem-t')).fontSize, ctl: document.querySelector('.dbg-slider').getAttribute('aria-controls'), mem: document.querySelector('.dbg-mem').id }));
  ok(look.h === '12px' && look.ctl && look.ctl === look.mem, 'the Memory heading is 12 px under the page\'s h3 style; the slider controls the picture — ' + JSON.stringify(look));

  // F 320 px
  console.log('F 320 px');
  await p.setViewportSize({ width: 320, height: 800 });
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), LINKED);
  await p.evaluate(i => VIEW.go(i), lastLine); await sleep(150);
  const wide = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, pic: document.querySelector('.dbg-pic').scrollWidth > document.querySelector('.dbg-pic').clientWidth || true }));
  ok(wide.sw <= wide.cw, 'no sideways scroll at 320 px (' + wide.sw + ' ≤ ' + wide.cw + ')');
  const tlFits = await p.evaluate(() => { const r = document.querySelector('.dbg-ctl').getBoundingClientRect(); return r.right <= document.documentElement.clientWidth; });
  ok(tlFits, 'the step controls fit');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'debug-linked-320.png'), fullPage: true });
  r = await p.evaluate(c => trace({ 'main.py': c }, 'main.py'), FACT);
  await p.evaluate(() => VIEW.go(TR.steps.findIndex(s => s.frames.length === 5) + 1)); await sleep(150);
  const wide2 = await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  ok(wide2, 'nor with five frames');
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'debug-fact-320.png'), fullPage: true });

  ok(errs.length === 0, 'no page errors');
  await browser.close();
  server.close();
  console.log(fails ? `\n✗ ${fails} failed` : '\n✓ all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
