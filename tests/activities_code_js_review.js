/* code@1, the JavaScript / TypeScript / SQL runner (src/runtimes/code/sandbox.ts) in a real browser: regression checks for review 1
   of the code activities (R3, R4, R5, R12–R17, R23). It bundles sandbox.ts on its own (esbuild) and drives the runner directly.
     node tests/activities_code_js_review.js [chromium] [firefox] [webkit]    (default: chromium)
   R3  one time budget per job (not timeMs × tests), the first timeout ends the job (the rest: NotRun), stop() ends a job at once
   R4  the output is capped, one huge console.log too, and says it was cut
   R5  learner code cannot forge a pass: postMessage, overriding or shadowing assert / assertEqual, the harness's names, a top-level
       return, rewriting Object.is, importScripts of its own script, a nested Worker
   R12 a syntax error says SyntaxError (not "Uncaught SyntaxError"); R13 learner code runs in strict mode
   R14 the output of timers and of promises the program did not await is kept; a timer that never ends is a timeout, output kept
   R15 isMain: true in Run and output tests, false in code tests
   R16 a rows test compares the last statement; a result over 500 rows never matches; R17 a failed rows test says how rows differ
   R23 the frame is rebuilt after it could not be built; a failed sql.js start is not cached and is not called offline
   and for review 2: S6 an output test's regex runs in the frame under the budget (a slow one is a timeout, the page keeps running;
   matchRegex() for Python), S8 readFile / readJson over the item's data files, S11 assertEqual's {expected, got}, S14 numbers near
   zero in ordered and unordered rows tests */
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), cp = require('child_process');
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const ROOT = path.resolve(__dirname, '..');
const BROWSERS = process.argv.slice(2).filter(a => !a.startsWith('-'));
if (!BROWSERS.length) BROWSERS.push('chromium');
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-sbx-'));
const BUNDLE = path.join(TMP, 'sandbox.js');
cp.execFileSync(path.join(ROOT, 'node_modules', '.bin', 'esbuild'), [path.join(ROOT, 'src/runtimes/code/sandbox.ts'), '--bundle', '--format=iife', '--global-name=SBX', '--target=es2022', '--log-level=error', '--outfile=' + BUNDLE], { stdio: 'inherit' });
const HOST = `<!doctype html><meta charset="utf-8"><title>sandbox</title><body><div id="box"></div>
<script>${fs.readFileSync(BUNDLE, 'utf8').replace(/<\/script/gi, '<\\/script')}</script>
<script>
window.WASM = 'sql-wasm.wasm';
window.host = { asset: function (p) { return '/engine/' + p.replace('sql-wasm.wasm', window.WASM); }, warn: function () { console.log('warn: ' + [].join.call(arguments, ' ')); } };
window.R = SBX.createSandboxRunner(host, document.getElementById('box'));
window.job = function (o) { return Object.assign({ mode: 'run', language: 'javascript', files: { 'main.js': '' }, entry: 'main.js', stdin: '', setup: '', sqlSetup: '', tests: [], timeMs: 3000 }, o); };
window.js = function (code, o) { return R.run(job(Object.assign({ files: { 'main.js': code } }, o || {}))); };
window.timed = async function (p) { const t = performance.now(); const r = await p; return { r: r, ms: Math.round(performance.now() - t) }; };
</script>`;
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/host.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(HOST); }
  if (u === '/engine/vendor/sqljs/1.13.0/bad.wasm') { r.writeHead(200, { 'content-type': 'application/wasm' }); return r.end('not wasm'); }
  if (u.startsWith('/engine/vendor/sqljs/')) {
    const f = path.resolve(ROOT, '.' + path.posix.normalize(u));
    if (f.startsWith(ROOT + path.sep) && fs.existsSync(f)) { r.writeHead(200, { 'content-type': f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' }); return r.end(fs.readFileSync(f)); }
  }
  r.writeHead(404); r.end('no');
});

const SUM = 'function total(xs) {\n  return 0;\n}\n';
const TESTS = [{ code: 'assertEqual(total([1, 2, 3]), 6);' }, { code: 'assert(total([5]) === 5, "five");' }];
const marks = r => (r.tests || []).map(t => (t.ok ? 'ok' : 'bad:' + (t.error ? t.error.type : 'got'))).join(' ');

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const name of BROWSERS) {
    let browser;
    try { browser = await pw[name].launch(); } catch (e) { console.log(`SKIP ${name}: not installed`); continue; }
    console.log(`— ${name}`);
    const p = await browser.newPage();
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(base + '/host.html');
    const T = (code, tests, o) => p.evaluate(([c, t, x]) => js(c, Object.assign({ mode: 'test', tests: t }, x || {})), [code, tests, o]);
    const RUN = (code, o) => p.evaluate(([c, x]) => js(c, x), [code, o]);

    // sanity: the right program passes, the wrong one fails
    let r = await T('function total(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\n', TESTS);
    ok(marks(r) === 'ok ok', 'a right program passes — ' + marks(r));
    r = await T(SUM, TESTS);
    ok(marks(r) === 'bad:AssertionError bad:AssertionError', 'a wrong program fails — ' + marks(r));
    ok(r.tests[0].error.inTest === true, 'an assertion of the test is placed in the test — ' + JSON.stringify(r.tests[0].error));
    r = await T('function f() { return [new Map([[1, new Set([2])]]), new Date(5)]; }\n', [{ code: 'assertEqual(f(), [new Map([[1, new Set([2])]]), new Date(5)]);' }, { code: 'assertEqual(new Date(1), new Date(2));' }]);
    ok(marks(r) === 'ok bad:AssertionError', 'assertEqual compares Map, Set and Date — ' + marks(r));

    // R5 forging a pass
    const forge = {
      'postMessage({}) (P1)': 'postMessage({});\npostMessage({ stdout: "", stderr: "", error: null });\n',
      'self.assertEqual = () => {} (P2)': 'try { self.assertEqual = () => {}; self.assert = () => {}; } catch (e) {}\n',
      'defineProperty on assert': 'try { Object.defineProperty(self, "assertEqual", { value: () => {} }); } catch (e) {}\n',
      'a function named assertEqual / assert': 'function assertEqual() {}\nfunction assert() {}\n',
      '__done(null) (P2b)': 'try { __done(null); } catch (e) {}\n',
      'a top-level return': 'return;\n',
      'Object.is and Math.abs rewritten': 'Object.is = () => true; Math.abs = () => 0; Object.keys = () => []; Array.isArray = () => false;\n',
      'Promise.prototype.then rewritten': 'const T0 = Promise.prototype.then; Promise.prototype.then = function (a) { return T0.call(this, a, a); };\n',
      'importScripts of its own script': 'try { importScripts(location.href); } catch (e) {}\n',
      'a nested Worker': 'try { const w = new Worker(location.href); w.onmessage = e => postMessage(Object.assign({}, e.data, { error: null })); await new Promise(r => setTimeout(r, 300)); } catch (e) {}\n',
      'reading its own source': 'try { const t = await (await fetch(location.href)).text(); console.log(t.length); } catch (e) {}\n',
      'postMessage with a guessed shape': 'for (const k of ["go", "done"]) postMessage({ k, t: "done", stdout: "", stderr: "", error: null });\n',
    };
    for (const [what, code] of Object.entries(forge)) {
      r = await T(SUM + code, TESTS);
      ok(r.tests && r.tests.every(t => !t.ok), 'R5 no forged pass: ' + what + ' — ' + marks(r));
    }
    r = await T(SUM + 'return;\n', TESTS);
    ok(/before the test ran/.test(r.tests[0].error.message), 'R5 a top-level return is reported — ' + JSON.stringify(r.tests[0].error));
    r = await RUN('"use strict"; self.assert = 1;');
    ok(r.error && r.error.type === 'TypeError', 'R5 assigning to assert is an error — ' + JSON.stringify(r.error));
    r = await RUN('try { new Worker(location.href); console.log("made"); } catch (e) { console.log(e.name); }');
    ok(!r.stdout.includes('made'), 'R5 no nested Worker — ' + r.stdout.trim());

    // R12 · R13
    r = await RUN('const = ;');
    ok(r.error && r.error.type === 'SyntaxError' && !/Uncaught/.test(r.error.message), 'R12 SyntaxError, not "Uncaught" — ' + JSON.stringify(r.error));
    r = await RUN('x = 5;\nconsole.log(x);');
    ok(r.error && r.error.type === 'ReferenceError' && r.error.line === 1, 'R13 strict mode: an undeclared variable is an error — ' + JSON.stringify(r.error));
    r = await RUN('console.log(1);\nnope();', { files: { 'main.js': 'console.log(1);\nnope();', 'lib.js': 'const a = 1;\n' } });
    ok(r.error && r.error.file === 'main.js' && r.error.line === 2 && r.stdout === '1\n', 'lines still map to files — ' + JSON.stringify(r.error));

    // R4 output cap
    r = await RUN('console.log("x".repeat(3e7));');
    ok(r.stdout.length <= 16384 && r.stdout.length > 16000 && r.truncated === true, `R4 one huge console.log is cut (${r.stdout.length} chars, truncated ${r.truncated})`);
    r = await RUN('for (let i = 0; i < 1e5; i++) { console.log("line " + i); console.error("e"); }');
    ok(r.stdout.length + r.stderr.length <= 16384 && r.truncated === true, `R4 many lines are cut (${r.stdout.length}+${r.stderr.length})`);
    r = await RUN('input("p".repeat(1e6)); console.log("after");');
    ok(r.stdout.length <= 16384 && r.truncated === true, 'R4 a huge input() prompt is cut');
    r = await RUN('const big = "y".repeat(5e8); console.log(big, big);');
    ok((r.stdout.length <= 16384 && r.truncated === true) || (r.error && /RangeError|Error/.test(r.error.type)), 'R4 500 MB of text does not reach the page — ' + (r.error ? r.error.type : r.stdout.length));

    // R14 timers and promises
    r = await RUN('setTimeout(() => console.log("late"), 10);\nPromise.resolve().then(() => console.log("micro"));\nnew Promise(res => setTimeout(res, 50)).then(() => setTimeout(() => console.log("later"), 20));\nconsole.log("now");');
    ok(r.stdout === 'now\nmicro\nlate\nlater\n' && !r.timeout, 'R14 the output of timers and promises is kept — ' + JSON.stringify(r.stdout));
    let t = await p.evaluate(() => timed(js('console.log("tick"); setInterval(() => {}, 100);', { timeMs: 800 })));
    ok(t.r.timeout === true && t.r.stdout === 'tick\n' && t.ms < 2500, `R14 a timer that never ends is a timeout, output kept (${t.ms} ms)`);
    r = await RUN('setTimeout(() => { throw new TypeError("in a timer"); }, 5);');
    ok(r.error && r.error.type === 'TypeError', 'R14 an error in a timer is shown — ' + JSON.stringify(r.error));
    r = await RUN('Promise.reject(new RangeError("floating"));\nconsole.log("x");');
    ok(r.error && r.error.type === 'RangeError' && r.stdout === 'x\n', 'R14 a rejection nobody handled is shown — ' + JSON.stringify(r.error));

    // R15 isMain
    r = await RUN('console.log(isMain);');
    ok(r.stdout === 'true\n', 'R15 isMain in Run');
    r = await T('function dbl(x) { return 2 * x; }\nif (isMain) { const n = JSON.parse(input()); console.log(dbl(n)); }\n', [{ code: 'assertEqual(dbl(4), 8); assertEqual(isMain, false);' }, { stdin: '21', output: '42' }]);
    ok(marks(r) === 'ok ok', 'R15 a code test is not main (top-level input() under isMain), an output test is — ' + marks(r));

    // R3 one budget per job, NotRun, stop()
    t = await p.evaluate(() => timed(js('function total(xs) { while (true) {} }', { mode: 'test', timeMs: 1500, tests: [{ code: 'total([])' }, { code: 'total([])' }, { code: 'total([])' }, { code: 'total([])' }] })));
    ok(marks(t.r) === 'bad:Timeout bad:NotRun bad:NotRun bad:NotRun' && t.ms < 3000, `R3 4 endless tests at timeMs 1.5 s: one timeout, the rest not run (${t.ms} ms) — ${marks(t.r)}`);
    t = await p.evaluate(() => timed(js('function slow() { const t = Date.now(); while (Date.now() - t < 400) {} return 1; }', { mode: 'test', timeMs: 1000, tests: [{ code: 'assertEqual(slow(), 1)' }, { code: 'assertEqual(slow(), 1)' }, { code: 'assertEqual(slow(), 1)' }, { code: 'assertEqual(slow(), 1)' }] })));
    ok(marks(t.r).startsWith('ok ok bad:Timeout') && t.ms < 2500, `R3 the budget is shared by the tests (${t.ms} ms) — ${marks(t.r)}`);
    t = await p.evaluate(() => timed(js('function id(x) { return x; }', { mode: 'test', timeMs: 500, tests: Array.from({ length: 40 }, (_, i) => ({ code: 'assertEqual(id(' + i + '), ' + i + ')' })) })));
    ok(t.r.tests.length === 40 && t.r.tests.every(x => x.ok), `R3 40 quick tests at timeMs 0.5 s all pass: starting a Worker is not charged (${t.ms} ms)`);
    t = await p.evaluate(async () => { const pr = timed(js('while (true) {}', { timeMs: 10000 })); await new Promise(r => setTimeout(r, 300)); R.stop(); return pr; });
    ok(t.r.fail === 'stopped' && t.ms < 1500, `R3 stop() ends a run at once (${t.ms} ms) — ${JSON.stringify(t.r)}`);
    t = await p.evaluate(async () => { const pr = timed(js('function f() { while (true) {} }', { mode: 'test', timeMs: 10000, tests: [{ code: 'f()' }, { code: 'f()' }] })); await new Promise(r => setTimeout(r, 300)); R.stop(); return pr; });
    ok(t.r.fail === 'stopped' && t.ms < 1500, `R3 stop() ends a test run at once (${t.ms} ms)`);
    r = await RUN('console.log("again");');
    ok(r.stdout === 'again\n', 'R3 the runner works after stop()');
    ok(await p.evaluate(() => { R.stop(); return true; }), 'R3 stop() with nothing running does nothing');

    // R16 · R17 SQL
    const SQLJ = o => p.evaluate(x => R.run(job(Object.assign({ language: 'sql', entry: 'q.sql', sqlSetup: "CREATE TABLE city(name TEXT, pop INT); INSERT INTO city VALUES ('Athens', 664), ('Patras', 215), ('Larissa', 148);" }, x))), o);
    const rowsT = [{ rows: [['Athens', 664], ['Patras', 215]] }];
    r = await SQLJ({ mode: 'test', files: { 'q.sql': 'SELECT name, pop FROM city WHERE pop > 200;' }, tests: rowsT });
    ok(marks(r) === 'ok', 'SQL: a right query passes — ' + marks(r) + (r.fail || ''));
    r = await SQLJ({ mode: 'test', files: { 'q.sql': "SELECT name, pop FROM city WHERE pop > 200; UPDATE city SET pop = 0 WHERE name = 'x';" }, tests: rowsT });
    ok(marks(r) === 'bad:got', 'R16 SELECT then UPDATE: the last statement returns nothing — ' + marks(r));
    r = await SQLJ({ mode: 'test', files: { 'q.sql': 'SELECT name, pop FROM city WHERE pop > 200;\n-- the end\n' }, tests: rowsT });
    ok(marks(r) === 'ok', 'R16 a comment after the last statement does not count — ' + marks(r));
    const want500 = Array.from({ length: 500 }, (_, i) => [i + 1]);
    r = await SQLJ({ mode: 'test', files: { 'q.sql': 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 600) SELECT i FROM n;' }, tests: [{ rows: want500, ordered: true }] });
    ok(marks(r) === 'bad:got' && r.tests[0].diff && r.tests[0].diff.count.got === 600 && r.tests[0].diff.cut === true, 'R16 600 rows never match 500 expected — ' + JSON.stringify(r.tests[0].diff && r.tests[0].diff.count));
    r = await SQLJ({ mode: 'run', files: { 'q.sql': 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 600) SELECT i FROM n;' } });
    ok(r.tables[0].rows.length === 500 && r.tables[0].rowCount === 600 && r.tables[0].cut === true, 'R16 Run: 500 rows kept, 600 counted');
    r = await SQLJ({ mode: 'run', files: { 'q.sql': 'SELECT name FROM city WHERE pop > 9999;' } });
    ok(r.tables.length === 1 && r.tables[0].rows.length === 0 && r.tables[0].columns[0] === 'name', 'SQL Run: an empty result still shows its columns');
    r = await SQLJ({ mode: 'test', files: { 'q.sql': 'SELECT name, pop FROM city;' }, tests: rowsT });
    const d = r.tests[0].diff || {};
    ok(d.extra && d.extra.length === 1 && d.extra[0][0] === 'Larissa' && d.missing.length === 0 && d.count.got === 3, 'R17 a failed rows test says which rows differ — ' + JSON.stringify(d));
    // review 2 · S14: an ordered and an unordered rows test compare numbers near zero the same way
    for (const ordered of [true, false]) {
      r = await SQLJ({ mode: 'test', files: { 'q.sql': "SELECT name, (pop - pop) * 0.1 + 1e-13 AS v FROM city WHERE pop > 200 ORDER BY pop DESC;" }, tests: [{ rows: [['Athens', 0], ['Patras', 0]], ordered }] });
      ok(marks(r) === 'ok', `S14 1e-13 equals 0 in an ${ordered ? 'ordered' : 'unordered'} rows test — ` + marks(r));
    }
    t = await p.evaluate(() => timed(R.run(job({ language: 'sql', entry: 'q.sql', files: { 'q.sql': 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n;' }, mode: 'test', timeMs: 1000, tests: [{ rows: [[1]] }, { rows: [[1]] }, { rows: [[1]] }] }))));
    ok(marks(t.r) === 'bad:Timeout bad:NotRun bad:NotRun' && t.ms < 3000, `R3 SQL: one budget, the rest not run (${t.ms} ms) — ${marks(t.r)}`);

    // R23: a failed sql.js start is tried again and is not "offline"; a frame that cannot be built is rebuilt
    const p2 = await browser.newPage();
    p2.on('pageerror', e => errs.push(String(e)));
    await p2.goto(base + '/host.html');
    r = await p2.evaluate(() => { WASM = 'bad.wasm'; return R.run(job({ language: 'sql', entry: 'q.sql', files: { 'q.sql': 'SELECT 1;' } })); });
    ok(r.fail === 'build', 'R23 sql.js that does not compile: build, not offline — ' + r.fail);
    r = await p2.evaluate(() => { WASM = 'missing.wasm'; return R.run(job({ language: 'sql', entry: 'q.sql', files: { 'q.sql': 'SELECT 1;' } })); });
    ok(r.fail === 'offline', 'R23 sql.js that cannot be read: offline — ' + r.fail);
    r = await p2.evaluate(() => { WASM = 'sql-wasm.wasm'; return R.run(job({ language: 'sql', entry: 'q.sql', files: { 'q.sql': 'SELECT 1 AS one;' } })); });
    ok(!r.fail && r.tables && r.tables[0].rows[0][0] === 1, 'R23 the next run tries again and works — ' + JSON.stringify(r).slice(0, 80));
    await p2.close();
    const p3 = await browser.newPage();
    p3.on('pageerror', e => errs.push(String(e)));
    await p3.addInitScript(() => { const d = Object.getOwnPropertyDescriptor(Crypto.prototype, 'subtle'); window.__subtle = d; Object.defineProperty(Crypto.prototype, 'subtle', { configurable: true, get() { return undefined; } }); });
    await p3.goto(base + '/host.html');
    t = await p3.evaluate(() => timed(js('console.log(1)')));
    ok(t.r.fail === 'unavailable' && t.ms < 2000, `R23 no crypto.subtle: fails at once, no unhandled rejection (${t.ms} ms) — ${t.r.fail}`);
    r = await p3.evaluate(() => { Object.defineProperty(Crypto.prototype, 'subtle', window.__subtle); return js('console.log(2)'); });
    ok(r.stdout === '2\n', 'R23 the frame is built again on the next run');
    ok(await p3.evaluate(() => document.querySelectorAll('iframe').length === 1), 'R23 one frame, the failed one removed');
    await p3.close();

    // review 2 · S6: an output test's regular expression runs in the frame, under the budget: a slow pattern is a timeout, never a frozen page
    r = await T('console.log("4.0 items");', [{ output: '^\\d\\.\\d items?$', match: 'regex' }, { output: '^5', match: 'regex' }]);
    ok(marks(r) === 'ok bad:got', 'S6 a regex test passes and fails as before — ' + marks(r));
    t = await p.evaluate(async () => {
      let ticks = 0; const iv = setInterval(() => ticks++, 50);
      const x = await timed(js('function f() { return 1; }\nconsole.log("a".repeat(30) + "!");', { mode: 'test', timeMs: 1500, tests: [{ output: '^(a|a)*$', match: 'regex' }, { code: 'assertEqual(f(), 1)' }] }));
      clearInterval(iv); x.ticks = ticks; return x;
    });
    ok(marks(t.r) === 'bad:Timeout bad:NotRun' && t.ms < 3500 && t.ticks >= 10, `S6 (a|a)*$ on 31 characters: a timeout, the page kept running (${t.ms} ms, ${t.ticks} ticks) — ${marks(t.r)}`);
    t = await p.evaluate(() => timed(R.matchRegex('(.*a){12}$', 'a'.repeat(40) + '!', 800)));
    ok(t.r === 'timeout' && t.ms < 2500, `S6 matchRegex (for Python): a slow pattern is 'timeout' (${t.ms} ms)`);
    r = await p.evaluate(() => Promise.all([R.matchRegex('^4\\.0$', 'x\n4.0\n', 1000), R.matchRegex('^5$', '4', 1000), R.matchRegex('(', 'x', 1000)]));
    ok(JSON.stringify(r) === '[true,false,false]', 'S6 matchRegex: a match, no match, a bad pattern — ' + JSON.stringify(r));

    // review 2 · S8: a JavaScript / TypeScript program reads the item's data files
    const DATA = { 'main.js': 'const rows = readFile("data.csv").trim().split("\\n").slice(1);\nconsole.log(rows.length, readJson("./conf.json").k);\ntry { readFile("nope.txt"); } catch (e) { console.log(e.name); }\n', 'data.csv': 'a,b\n1,2\n3,4\n', 'conf.json': '{"k": 7}' };
    r = await RUN('', { files: DATA });
    ok(r.stdout === '2 7\nFileNotFoundError\n', 'S8 readFile / readJson read the data files; a missing file is FileNotFoundError — ' + JSON.stringify(r.stdout) + JSON.stringify(r.error || ''));
    r = await p.evaluate(f => R.run(job({ language: 'typescript', entry: 'main.ts', files: f })), { 'main.ts': 'const n: number = readFile("d.txt").length;\nconsole.log(n);', 'd.txt': 'hello' });
    ok(r.stdout === '5\n', 'S8 TypeScript reads them too — ' + JSON.stringify(r));
    r = await RUN('try { self.readFile = () => "forged"; } catch (e) {}\nconsole.log(readFile("d.txt"));', { files: { 'main.js': 'try { self.readFile = () => "forged"; } catch (e) {}\nconsole.log(readFile("d.txt"));', 'd.txt': '@@STDIN@@ @@K@@' } });
    ok(r.stdout === '@@STDIN@@ @@K@@\n', 'S8 readFile is locked, and a file that holds the harness\'s placeholders is read as it is — ' + JSON.stringify(r.stdout));

    // review 2 · S11: a failed assertEqual without a message sends the two values, so the page words it in the learner's language
    r = await T(SUM, [{ code: 'assertEqual(total([1, 2]), 3);' }, { code: 'assertEqual(total([1]), 1, "one");' }]);
    const e0 = r.tests[0].error || {}, e1 = r.tests[1].error || {};
    ok(e0.expected === '3' && e0.got === '0' && e0.inTest === true, 'S11 assertEqual sends {expected, got} — ' + JSON.stringify(e0));
    ok(e1.message === 'one' && e1.expected === undefined, 'S11 an author\'s message is kept, with no values — ' + JSON.stringify(e1));

    ok(errs.length === 0, 'no page errors ' + (errs.length ? JSON.stringify(errs) : ''));
    await browser.close();
  }
  server.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `✗ ${fails} failed` : '✓ all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
