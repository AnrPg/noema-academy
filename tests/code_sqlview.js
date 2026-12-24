/* The code workshop's SQL view (src/runtimes/code/sqlview.ts + sandbox.ts sqlInfo; docs/INTERACTIVE_CODE.md) in a real browser.
     node tests/code_sqlview.js [chromium] [firefox] [webkit]      (default: chromium)
   A small page bundles the sandbox runner and the view (esbuild, in memory), runs SQL on the vendored sql.js in the sealed frame and
   draws the Result · Plan · Schema tabs with the English catalog (i18n/engine/en.arb). What it checks, per browser:
     A a join over an index: the plan shows SCAN s and SEARCH g USING INDEX …, each with its plain-language hint; the earlier
       statements of the query ran first (a CREATE INDEX in the query is used by the last statement's plan and listed in the schema)
     B a query without an index shows SCAN; ORDER BY shows the temporary B-tree with its sort hint
     C the schema lists tables, columns with type / primary key / NOT NULL / foreign key, indexes and row counts
     D the tabs follow the ARIA tabs pattern and work from the keyboard (arrows, Home, End; one tab stop)
     E with an insert callback, a click on a table or column name inserts it at the editor's cursor
     F a broken query: a clear message on the Result and Plan tabs, the schema still there; a broken setup is said as such
     G Run and its result are what they were (sqlInfo does not touch run)
     I Stop ends a sqlInfo that is still working (SandboxRunner.stop and an AbortSignal): it answers fail "stopped" at once
     J the Result's header row is a <thead> with th scope="col"; a run that ended without a database to read (timed out, stopped)
       says why on Plan and Schema instead of waiting, and a stopped sqlInfo says "Stopped."
     H at 320 px nothing scrolls sideways on any tab; a screenshot at 320 px and at 1280 px (SHOTS=<dir>, default the temp folder) */
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
let pw; try { pw = require(process.env.PW || 'playwright'); } catch (e) { console.log('SKIP: Playwright is not installed'); process.exit(0); }
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '..');
const want = process.argv.slice(2).filter(a => !a.startsWith('-'));
const BROWSERS = want.length ? want : ['chromium'];
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'noema-sqlview-'));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓ ' + m); else { fails++; console.log('  ✗ ' + m); } };

// the two modules, bundled for the page (window.SQLV)
const entry = `import { createSandboxRunner } from ${JSON.stringify(path.join(ROOT, 'src/runtimes/code/sandbox.ts'))};
import { mountSqlView } from ${JSON.stringify(path.join(ROOT, 'src/runtimes/code/sqlview.ts'))};
window.SQLV = { createSandboxRunner, mountSqlView };`;
const BUNDLE = esbuild.buildSync({ stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' }, bundle: true, format: 'iife', write: false, target: 'es2022' }).outputFiles[0].text;
const EN = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/engine/en.arb'), 'utf8'))).filter(([k]) => /^engine\.act\.code\./.test(k)));
const CSS = fs.readFileSync(path.join(ROOT, 'engine', 'src', '32_activities.css'), 'utf8');
const HOST = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SQL view</title>
<style>:root{--line:#e3e1da;--bg:#fafaf7;--bg2:#f2f1ec;--card:#fff;--ink:#222;--ink2:#555;--ink3:#777;--ok:#2f8f5b;--bad:#c0483f;--warn:#b7791f;--c:#4a6fa5}
body{margin:8px;font-family:system-ui;background:var(--bg)} #ed{width:100%;box-sizing:border-box;height:5em;font:13px ui-monospace,monospace}
${CSS}</style><body><textarea id="ed" aria-label="editor"></textarea><div id="box"></div><div id="frames"></div>
<script>${BUNDLE.replace(/<\/script/gi, '<\\/script')}</script>
<script>
const EN = ${JSON.stringify(EN)};
const t = (k, v) => { let s = EN[k]; if (s == null) return '«' + k + '»'; for (const [n, x] of Object.entries(v || {})) s = s.split('{' + n + '}').join(String(x)); return s; };
const num = n => n.toLocaleString('en');
window.runner = SQLV.createSandboxRunner({ asset: p => '/engine/' + p, warn: (...a) => console.warn(...a) }, document.getElementById('frames'));
const ed = document.getElementById('ed');
const insert = text => { const a = ed.selectionStart, b = ed.selectionEnd; ed.value = ed.value.slice(0, a) + text + ed.value.slice(b); ed.selectionStart = ed.selectionEnd = a + text.length; };
window.view = null;
/** runs the query as Run does, then sqlInfo, and draws (or updates) the view */
window.show = async (setup, query) => {
  const result = await runner.run({ mode: 'run', language: 'sql', files: { 'query.sql': query }, entry: 'query.sql', stdin: '', setup: '', sqlSetup: setup, tests: [], timeMs: 5000 });
  const info = await runner.sqlInfo(setup, query);
  const data = 'fail' in info ? { result, infoFail: info.fail } : { result, plan: info.plan, schema: info.schema, planError: info.planError };
  if (window.view) window.view.update(data); else window.view = SQLV.mountSqlView(document.getElementById('box'), data, { t, num, insert });
  return { result, info };
};
</script>`;

const MIME = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/host.html') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(HOST); }
  if (u.startsWith('/engine/vendor/sqljs/')) {
    const f = path.join(ROOT, path.normalize(u));
    if (f.startsWith(path.join(ROOT, 'engine', 'vendor')) && fs.existsSync(f)) { r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); return r.end(fs.readFileSync(f)); }
  }
  r.writeHead(404); r.end();
});

const SETUP = `CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT NOT NULL, year INTEGER);
CREATE TABLE grades (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES students(id), course TEXT, score REAL);
CREATE INDEX idx_grades_student ON grades(student_id);
CREATE TABLE "order items" (sku TEXT UNIQUE, qty INTEGER);
INSERT INTO students (name, year) VALUES ('Ana', 2), ('Ben', 1), ('Chen', 2), ('Dara', 1);
INSERT INTO grades (student_id, course, score) VALUES (1, 'math', 88), (1, 'art', 80), (2, 'math', 71), (3, 'math', 95), (3, 'art', 88), (4, 'art', 60);`;
const JOIN = `-- average score of second-year students
SELECT s.name, round(avg(g.score), 1) AS avg_score
FROM students s JOIN grades g ON g.student_id = s.id
WHERE s.year = 2 GROUP BY s.id ORDER BY avg_score DESC;`;

(async () => {
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const name of BROWSERS) {
    console.log(`\n${name}`);
    let browser;
    try { browser = await pw[name].launch(); } catch (e) { console.log('  SKIP: ' + name + ' does not start (' + String(e.message).split('\n')[0] + ')'); continue; }
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(base + '/host.html');
    const tab = async n => { await page.click(`[role=tab]:nth-child(${n})`); };
    const panel = () => page.$eval('[role=tabpanel]', e => e.innerText);

    // A + B + C
    let r = await page.evaluate(([s, q]) => show(s, q).then(x => ({ rows: x.result.tables?.[0]?.rows, info: x.info })), [SETUP, JOIN]);
    ok(JSON.stringify(r.rows) === '[["Chen",91.5],["Ana",84]]', 'A Run: the join\'s rows (' + JSON.stringify(r.rows) + ')');
    ok(Array.isArray(r.info.plan) && r.info.plan.some(n => /^SCAN s\b/.test(n.detail)) && r.info.plan.some(n => /^SEARCH g USING INDEX idx_grades_student/.test(n.detail)), 'A sqlInfo: SCAN s and SEARCH g USING INDEX idx_grades_student');
    let txt = await panel();
    ok(/Rows: 2/.test(txt) && /Chen/.test(txt), 'A the Result tab shows the rows and "Rows: 2"');
    await tab(2); txt = await panel();
    ok(/SEARCH g USING INDEX idx_grades_student/.test(txt) && /Jumps straight to the matching rows of g through the index idx_grades_student\./.test(txt), 'A Plan: SEARCH … USING INDEX with its hint');
    ok(/SCAN s/.test(txt) && /Reads every row of s\./.test(txt), 'A Plan: SCAN s with its hint');
    ok(/USE TEMP B-TREE FOR ORDER BY/.test(txt) && /Sorts the rows for ORDER BY\./.test(txt), 'B Plan: ORDER BY shows the temporary B-tree and the sort hint');
    ok(await page.$$eval('.code-sql-kind', a => a.map(e => e.textContent).join('|')).then(s => /Full read/.test(s) && /Index/.test(s) && /Sort/.test(s)), 'A the steps carry their kind (Full read, Index, Sort)');

    r = await page.evaluate(([s]) => show(s, 'SELECT * FROM grades WHERE score > 70 ORDER BY score').then(x => x.info.plan.map(n => n.detail)), [SETUP]);
    ok(r[0] === 'SCAN grades' && r.includes('USE TEMP B-TREE FOR ORDER BY'), 'B no index on score: SCAN grades, then the sort (' + r.join(' / ') + ')');
    ok(await page.$eval('[role=tab][aria-selected=true]', e => e.id.endsWith('-plan')), 'the chosen tab stays chosen across update()');

    // a nested plan folds (details/summary)
    await page.evaluate(([s]) => show(s, 'SELECT name FROM students UNION SELECT course FROM grades'), [SETUP]);
    const nested = await page.$$eval('.code-sql-plan details', d => d.length);
    ok(nested >= 2, 'the plan is a tree: a compound query nests its parts in <details> (' + nested + ')');
    await page.click('.code-sql-plan > details > summary');
    ok(await page.$eval('.code-sql-plan > details', d => !d.open), 'a branch of the plan folds');

    // earlier statements run first; the last one is planned
    r = await page.evaluate(([s]) => show(s, 'CREATE INDEX idx_year ON students(year);\nSELECT name FROM students WHERE year = 2; -- the last').then(x => ({ plan: x.info.plan.map(n => n.detail), ix: x.info.schema.find(t => t.name === 'students').indexes.map(i => i.name) })), [SETUP]);
    ok(r.plan.some(d => /SEARCH students USING (COVERING )?INDEX idx_year/.test(d)), 'A the query\'s earlier CREATE INDEX ran before the last statement was planned (' + r.plan.join(' / ') + ')');
    ok(r.ix.includes('idx_year'), 'A the schema lists the index the query made');

    // C schema
    await page.evaluate(([s, q]) => show(s, q), [SETUP, JOIN]);
    await tab(3); txt = await panel();
    ok(/students/.test(txt) && /grades/.test(txt) && /order items/.test(txt), 'C the schema lists the tables');
    ok(/Rows: 4/.test(txt) && /Rows: 6/.test(txt) && /Rows: 0/.test(txt), 'C with their row counts');
    ok(/integer · primary key/.test(txt) && /text · not null/.test(txt), 'C columns with type, primary key and NOT NULL');
    ok(/refers to students\.id/.test(txt), 'C a foreign key says where it points');
    ok(/Index idx_grades_student on student_id/.test(txt), 'C the index with its column');
    ok(/Unique, kept by SQLite on sku/.test(txt), 'C a UNIQUE constraint\'s automatic index');
    ok(!/«/.test(txt) && !/engine\.act/.test(txt), 'every word comes from the catalog (no raw key)');

    // D keyboard
    await page.focus('[role=tab][aria-selected=true]');
    const sel = () => page.evaluate(() => ({ sel: document.querySelector('[role=tab][aria-selected=true]').id.split('-').pop(), focus: document.activeElement.id.split('-').pop(), lab: document.querySelector('[role=tabpanel]').getAttribute('aria-labelledby').split('-').pop() }));
    await page.keyboard.press('ArrowRight'); let s = await sel();
    ok(s.sel === 'result' && s.focus === 'result' && s.lab === 'result', 'D ArrowRight from the last tab wraps to the first');
    await page.keyboard.press('ArrowRight'); s = await sel();
    ok(s.sel === 'plan' && s.focus === 'plan', 'D ArrowRight moves to Plan');
    await page.keyboard.press('End'); s = await sel();
    ok(s.sel === 'schema' && s.focus === 'schema', 'D End moves to Schema');
    await page.keyboard.press('Home'); s = await sel();
    ok(s.sel === 'result' && s.focus === 'result', 'D Home moves to Result');
    await page.keyboard.press('ArrowLeft'); s = await sel();
    ok(s.sel === 'schema', 'D ArrowLeft wraps to Schema');
    ok(await page.$$eval('[role=tab]', a => a.filter(e => e.tabIndex === 0).length === 1 && a.every(e => e.getAttribute('aria-controls'))), 'D one tab stop (roving tabindex), each tab controls the panel');
    await page.keyboard.press('Tab');
    ok(await page.evaluate(() => document.activeElement.getAttribute('role') === 'tabpanel'), 'D Tab goes from the tabs into the panel');

    // E insert
    await page.fill('#ed', 'SELECT  FROM ');
    await page.evaluate(() => { const e = document.getElementById('ed'); e.focus(); e.selectionStart = e.selectionEnd = 7; });
    await page.click('.code-sql-col .code-sql-name >> text=score');
    await page.evaluate(() => { const e = document.getElementById('ed'); e.selectionStart = e.selectionEnd = e.value.length; });
    await page.click('.code-sql-thead .code-sql-name >> text=grades');
    ok((await page.inputValue('#ed')) === 'SELECT score FROM grades', 'E a click on a column and a table inserts them at the cursor');
    await page.evaluate(() => { const e = document.getElementById('ed'); e.value = ''; });
    await page.click('.code-sql-thead .code-sql-name >> text=order items');
    ok((await page.inputValue('#ed')) === '"order items"', 'E a name that is not a plain word is inserted in double quotes');
    ok(await page.$eval('.code-sql-name', b => b.tagName === 'BUTTON' && /Insert .* into the editor/.test(b.title)), 'E the names are buttons with a title');

    // F broken query / setup
    r = await page.evaluate(([s]) => show(s, 'SELECT name FROM students;\nSELEC * FROM grades'), [SETUP]);
    await tab(1); txt = await panel();
    ok(/SQLite stopped at an error: near "SELEC": syntax error/.test(txt), 'F Result: a clear message (' + txt.split('\n').pop() + ')');
    await tab(2); txt = await panel();
    ok(/No plan: near "SELEC": syntax error/.test(txt), 'F Plan: "No plan" with SQLite\'s message');
    await tab(3); txt = await panel();
    ok(/students/.test(txt) && /Rows: 4/.test(txt), 'F Schema: the tables are still shown');
    r = await page.evaluate(() => show('CREATE TABLE a (x);\nINSERT INTO nope VALUES (1);', 'SELECT 1').then(x => x.info));
    ok(r.fail === 'setup', 'F a broken setup: sqlInfo answers fail "setup"');
    txt = await panel();
    ok(/The starting tables have an error/.test(txt), 'F … and the Schema tab says so');
    r = await page.evaluate(() => show('', 'SELECT 1 AS one').then(x => x.info));
    await tab(2); txt = await panel();
    ok(r.plan?.[0]?.detail === 'SCAN CONSTANT ROW' && /Reads no table: computes a single row\./.test(txt), 'a SELECT with no table: SCAN CONSTANT ROW explained');
    r = await page.evaluate(() => show('', 'CREATE TABLE t (a INTEGER)').then(x => x.info));
    txt = await panel();
    ok(/This statement has no plan/.test(txt) && r.schema.some(t => t.name === 't'), 'a CREATE TABLE: no plan, and the new table in the schema');

    // G run unchanged; a slow statement in sqlInfo stops at its budget
    r = await page.evaluate(([s]) => runner.run({ mode: 'test', language: 'sql', files: { 'q.sql': 'SELECT name FROM students WHERE year = 1 ORDER BY name' }, entry: 'q.sql', stdin: '', setup: '', sqlSetup: s, tests: [{ rows: [['Ben'], ['Dara']], ordered: true }, { query: 'SELECT count(*) = 4 FROM students' }], timeMs: 5000 }), [SETUP]);
    ok(r.tests?.length === 2 && r.tests.every(x => x.ok), 'G a SQL test run passes as before');
    const t0 = Date.now();
    r = await page.evaluate(() => runner.sqlInfo('', 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c WHERE x < 0;\nSELECT 1'));
    ok(r.fail === 'timeout' && Date.now() - t0 < 6000, 'G an endless earlier statement: sqlInfo stops at its budget (' + JSON.stringify(r) + ', ' + (Date.now() - t0) + ' ms)');

    // I Stop ends a pending sqlInfo (stop() and an AbortSignal), at once
    const SLOW = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c WHERE x < 0;\nSELECT 1';
    r = await page.evaluate(q => { const t0 = performance.now(); const p = runner.sqlInfo('', q); setTimeout(() => runner.stop(), 300); return p.then(x => ({ x, ms: performance.now() - t0 })); }, SLOW);
    ok(r.x.fail === 'stopped' && r.ms < 1500, 'I stop() ends a pending sqlInfo at once (' + JSON.stringify(r.x) + ', ' + Math.round(r.ms) + ' ms)');
    r = await page.evaluate(q => { const t0 = performance.now(); const c = new AbortController(); const p = runner.sqlInfo('', q, { signal: c.signal }); setTimeout(() => c.abort(), 300); return p.then(x => ({ x, ms: performance.now() - t0 })); }, SLOW);
    ok(r.x.fail === 'stopped' && r.ms < 1500, 'I an aborted signal ends a pending sqlInfo at once (' + JSON.stringify(r.x) + ', ' + Math.round(r.ms) + ' ms)');
    r = await page.evaluate(() => { const c = new AbortController(); c.abort(); return runner.sqlInfo('', 'SELECT 1', { signal: c.signal }); });
    ok(r.fail === 'stopped', 'I a signal aborted before the call: fail "stopped"');
    r = await page.evaluate(([s]) => runner.sqlInfo(s, 'SELECT count(*) FROM students'), [SETUP]);
    ok(Array.isArray(r.plan) && r.schema?.length === 3, 'I after a stop, the next sqlInfo works (' + (r.fail || 'plan + schema') + ')');

    // J the result table's head; Plan and Schema after a run that left nothing to read
    await page.evaluate(([s, q]) => show(s, q), [SETUP, JOIN]);
    await tab(1);
    ok(await page.$eval('.code-sql-result table', t => t.tHead && t.tHead.rows.length === 1 && [...t.tHead.rows[0].cells].every(c => c.scope === 'col') && t.tBodies[0]?.rows.length === 2), 'J the header row is a <thead>, its cells scope="col"');
    await page.evaluate(() => view.update({ result: { stdout: '', stderr: '', timeout: true } }));
    await tab(2); txt = await panel();
    ok(/ran past the time limit/.test(txt) && !/Reading the plan/.test(txt), 'J a run that timed out: Plan says so instead of "Reading the plan…" (' + txt + ')');
    await tab(3); txt = await panel();
    ok(/ran past the time limit/.test(txt) && !/Reading the tables/.test(txt), 'J … and so does Schema');
    await page.evaluate(() => view.update({ result: { stdout: '', stderr: '', tables: [] }, infoFail: 'stopped' }));
    txt = await panel();
    ok(txt.trim() === 'Stopped.', 'J a stopped sqlInfo: "Stopped." (' + txt + ')');
    ok(await page.$eval('[role=tab][aria-selected=true]', e => e.id.endsWith('-schema')), 'J update() keeps the chosen tab (Schema)');

    // H 320 px + screenshots
    await page.evaluate(([s, q]) => show(s, q), [SETUP, JOIN]);
    await tab(2);
    await page.screenshot({ path: path.join(SHOTS, name + '-1280-plan.png'), fullPage: true });
    await page.setViewportSize({ width: 320, height: 720 });
    for (const n of [1, 2, 3]) {
      await tab(n);
      const w = await page.evaluate(() => document.scrollingElement.scrollWidth);
      ok(w <= 320, `H 320 px: tab ${n} does not scroll sideways (${w})`);
    }
    await page.screenshot({ path: path.join(SHOTS, name + '-320-schema.png'), fullPage: true });
    await tab(1);
    await page.screenshot({ path: path.join(SHOTS, name + '-320-result.png'), fullPage: true });
    await tab(2);
    await page.screenshot({ path: path.join(SHOTS, name + '-320-plan.png'), fullPage: true });
    ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
    await page.evaluate(() => runner.close());
    await browser.close();
  }
  server.close();
  console.log('\nscreenshots: ' + SHOTS);
  if (fails) { console.log(`\n✖ ${fails} check(s) failed`); process.exit(1); }
  console.log('\n✔ the SQL view works');
})().catch(e => { console.error(e); process.exit(1); });
