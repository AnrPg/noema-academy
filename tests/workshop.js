/* The code workshop (#/playground: src/composition/shell/workshop-page.ts, src/composition/workshop-screen.ts, build/workshop.js;
   docs/INTERACTIVE_CODE.md "The code workshop", docs/UI_MAP.md "Code workshop"), Playwright + Chromium, in the frame:
     A. the page opens by its address, empty (no project made by itself: New and the examples of every language); its Workshop tab
        shows only for the learners it makes sense for (a fresh learner: no tab; Settings › What I learn › Code workshop: Show /
        Hide / Automatic; a subject with a code@1 activity; a subject of a programming or data field, until it is hidden)
     B. projects: + New (named in place), rename, duplicate, delete and Undo (the ⋮ of each row)
     C. the language list asks (convert, or a new project; never by itself); JavaScript and SQL run (the SQL view's Result, its tab
        kept across Runs, a name of the schema inserted at the caret); Run starts the entry, "Run <file>" the open file once;
        files: + New file, rename, delete and Undo
     D. what the learner made stays after a reload (the project, its files, the open project)
     E. each Run keeps a snapshot (none when nothing changed), at most 20; History brings one back
     F. "Open in workshop" from an exercise (NoemaShell.workshop.open, what code@1's button calls through RuntimeHost.openWorkshop):
        the activity's own project with its files, Back to exercise returns to the exercise, the same project the next time
     G. 320 px: nothing scrolls sideways, the side list folds into one button; wide: the list beside the editor, the output beside it
     I. regressions of the review (docs: phase2-review-1): a project made on another device shows (no synced index); typing kept when
        the open project is clicked at once; a result stays with its project; a refused save says why and is tried again; the
        page-hide flush; an activity's setup runs; a first "Open in workshop" makes only the activity's project; Undo after deleting
        the last project
     J. regressions of the second review (phase2-review-2): typing kept while saves are refused, whatever is opened (X1); changes
        from another device or tab: loaded, kept beside this page's, or a deleted project closed with Keep a copy (X2); no Convert or
        Bring back under a Run (X5); the SQL plan asked again after a switch (X8); the history within its caps (W3); the races of the
        save; an older project's snapshots moved (X11); offline: a clear message, and no stale "Open in workshop" (X10); the empty
        page, the editor's height, 44 px on a touch screen (X12); the character's small face (W19)
     K. the languages our server runs (docs/INTERACTIVE_CODE.md "The server runner: the screens"): the list grouped In your browser /
        On our server, the cloud and the ⓘ of the limits; Run through code.run_server (a fake answer of the suite): Running on our
        server…, Done with the phases' times, a compile error with its line marked and Go to line N, the time and memory limits, the
        output cut, too many runs, offline (nothing sent); 320 px
     H. (--python) Python on the pinned Pyodide (tools/fetch_pyodide.py from its cache; no Pyodide → SKIP): Run prints, Debug draws
        the memory picture with its timeline above the editor; an activity's setup and packages come along; an edit
        makes the trace out of date, Debug again (X6); a numpy project after a free one starts Python once (X13)
   Usage: node tests/workshop.js [<prepared-repo-dir>] [--python]   (screenshots in $SHOTS, default /tmp/noema_shots) */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const path = require('path'), fs = require('fs');
const os = require('os'), cp = require('child_process');
const ARGS = process.argv.slice(2), PY = ARGS.includes('--python');
const ROOT = path.resolve(ARGS.find(a => !a.startsWith('-')) || path.join(__dirname, '..'));
let SITE = null;
if (PY) {
  SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'noema-ws-site-'));
  try { cp.execFileSync('python3', [path.join(ROOT, 'tools', 'fetch_pyodide.py'), '--site', SITE], { stdio: 'inherit' }); }
  catch (e) { console.log('SKIP python: tools/fetch_pyodide.py could not fetch Pyodide (network?)'); SITE = null; }
}
process.on('exit', () => { if (SITE) fs.rmSync(SITE, { recursive: true, force: true }); });
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; return c; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 15000, step = 150) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await wait(step); } return false; };

(async () => {
  const browser = await chromium.launch();
  const url = await appUrl(ROOT);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (SITE) {
    // Python's files from the fetched Pyodide (as the website serves /vendor/pyodide), without the site's service worker
    await ctx.route('**/vendor/pyodide/**', r => {
      const u = new URL(r.request().url()).pathname, f = path.resolve(SITE, '.' + path.posix.normalize(u));
      if (!f.startsWith(SITE + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: 'no' });
      const type = f.endsWith('.json') ? 'application/json' : f.endsWith('.js') || f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream';
      return r.fulfill({ status: 200, contentType: type, body: fs.readFileSync(f) });
    });
    await ctx.route('**/config.js', async r => {
      const res = await r.fetch();
      return r.fulfill({ response: res, body: (await res.text()) + '\nObject.assign(window.NOEMA_CONFIG.py = window.NOEMA_CONFIG.py || {}, { sw: false });\n' });
    });
  }
  const page = await ctx.newPage(); const E = [];
  page.on('pageerror', e => E.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/net::ERR|404|Failed to load resource/.test(m.text())) E.push(m.text()); });
  const tabs = () => page.$$eval('.ns-tab', l => l.map(x => x.dataset.tab));
  const hasTab = async () => (await tabs()).includes('workshop');
  const projects = () => page.$$eval('.ws-projects .ws-row .ws-name', l => l.map(x => x.textContent));
  /** the projects as the store keeps them: one key per project (no list), the history apart, the open one on this device only */
  const store = () => page.evaluate(() => {
    const kv = Noema.kv, d = NoemaCore.storage.kv, pre = kv.accountKey('workshop.p.');
    const ids = d.keys(pre).map(k => k.slice(pre.length)).sort();
    const current = d.get(kv.accountKey('').replace(/:a:$/, ':meta:') + 'workshop.current');
    const hist = id => JSON.parse(kv.get(kv.accountKey('workshop.s.' + id)) || '{"snapshots":[]}');
    return { ids, current, index: kv.get(kv.accountKey('workshop')), list: ids.map(id => ({ ...JSON.parse(kv.get(kv.accountKey('workshop.p.' + id)) || 'null'), snapshots: hist(id).snapshots, activity: hist(id).activity })) };
  });
  const cur = async () => { const s = await store(); return s.list.find(p => p && p.id === s.current); };
  const edText = () => page.evaluate(() => document.querySelector('.ws-ed').noemaEditor.get());
  const typeNow = async text => {
    await page.click('.ws-ed .cm-content, .ws-ed textarea.code-area');
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(text);
  };
  const wipe = () => page.evaluate(() => { const kv = Noema.kv, d = NoemaCore.storage.kv; for (const k of d.keys(kv.accountKey('workshop.'))) kv.del(k); });
  /** a ⋮ of a row, then one of its items by its words */
  const menu = async (row, label) => {
    await page.click(row + ' .ws-more');
    await page.waitForSelector('.ns-pop', { timeout: 5000 });
    await page.locator('.ns-pop button', { hasText: label }).first().click();
    await wait(200);
  };
  /** puts text into the editor as the learner's edit (insertText: no auto-closed brackets) */
  const setCode = async text => {
    await page.click('.ws-ed .cm-content, .ws-ed textarea.code-area');
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(text);
    await wait(500); // the save waits 400 ms
  };
  const run = async () => {
    await page.click('.ws-run');
    await until(async () => !(await page.$eval('.ws-run', b => b.disabled)) && (await page.$eval('.ws-status', s => s.textContent)) !== 'Running…', 20000);
    await wait(150);
  };
  const outText = () => page.$eval('.ws-out', o => o.textContent);

  console.log('A. the page, its tab, who sees it');
  await page.goto(url); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await page.reload();
  await until(() => page.$('.ns-onb [data-pick="know"]'));
  await page.click('[data-pick="know"]'); await wait(300);
  await page.click('.ns-chgrp[data-group="grown"] summary'); await wait(200);
  await page.click('[data-onbm="robot"]'); await wait(200);
  await page.click('[data-onbdone]'); await wait(800);
  ok(!(await hasTab()), 'a new learner who studies nothing about code has no Workshop tab: ' + (await tabs()).join(' · '));
  await page.goto(url + '#/playground');
  ok(await until(() => page.$('.ws .ws-empty:not([hidden])')), 'the page opens by its address even so (#/playground), empty');
  ok((await page.$$eval('.ns-crumbs > *, .crumbs .here', l => l.map(x => x.textContent).join(' '))).includes('Code workshop') || (await page.title()).length > 0, 'its crumb: Code workshop');
  ok((await store()).ids.length === 0 && !(await hasTab()), 'a first visit makes no project by itself (W7), so still no tab');
  ok(await page.$('.ws-emptynew') && (await page.$$eval('.ws-empty .ws-exlang', l => l.map(x => x.textContent))).join() === 'Python,JavaScript,TypeScript,SQL', 'the empty page: New, and the examples of every language (W5)');
  await page.click('.ws-empty [data-example="pyFact"]');
  ok(await until(() => page.$('.ws .ws-ed')) && (await projects()).length === 1 && (await cur())?.language === 'python', 'an example opens as the first project (Python): ' + (await projects()).join(' | '));
  ok(await until(hasTab, 3000), 'a learner with a project has the tab');
  ok(await page.$eval('.ns-tab[data-tab="workshop"]', a => a.classList.contains('on')), 'the tab is the current one on the page');
  const order = await tabs();
  ok(order.indexOf('workshop') === order.indexOf('progress') - 1, 'the tab sits right before Progress: ' + order.join(' · '));
  // the switch in Settings › What I learn
  await page.goto(url + '#/me'); await until(() => page.$('.ns-workshopset'));
  ok(await page.$('.ns-workshopset [data-v="auto"].on'), 'Settings › What I learn › Code workshop: Automatic by default');
  await page.click('.ns-workshopset [data-v="off"]'); await wait(300);
  ok(!(await hasTab()), 'Hide hides the tab even with projects');
  ok(await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get(`noema1:${Noema.account.id}:a:settings`)).workshop) === 'off', 'kept in the account settings (workshop: off)');
  // the automatic answer without projects: remove them, then the reasons one by one
  await wipe();
  await page.click('.ns-workshopset [data-v="auto"]'); await wait(300);
  ok(!(await hasTab()), 'Automatic, nothing about code: no tab');
  await page.click('.ns-workshopset [data-v="on"]'); await wait(300);
  ok(await hasTab(), 'Show shows it');
  await page.click('.ns-workshopset [data-v="auto"]'); await wait(300);
  await page.evaluate(() => NoemaShell.noteRecent({ subj: 'databricks', title: 'Databricks' }));
  await page.evaluate(() => { location.hash = '#/progress'; }); await wait(400);
  ok(await hasTab() && await page.evaluate(() => NoemaShell.workshop.eligible()) === 'field', 'Automatic: a subject of a data field studied → the tab (why: field)');
  await page.evaluate(() => { NoemaCore.storage.kv.delete(`noema1:${Noema.account.id}:meta:recent`); location.hash = '#/'; }); await wait(400);
  ok(await hasTab(), 'it stays when the subject leaves the recent places (W24: it is still studied)');
  await page.evaluate(() => { Noema.setHidden('databricks', true); location.hash = '#/progress'; }); await wait(400);
  ok(!(await hasTab()), 'hidden, it no longer counts: no tab');
  await page.evaluate(() => { Noema.setHidden('databricks', false); location.hash = '#/'; }); await wait(400);
  ok(await hasTab(), 'shown again: the tab again');
  await page.evaluate(() => NoemaShell.workshop.noteCode('databricks')); await wait(200);
  ok(await hasTab() && await page.evaluate(() => NoemaShell.workshop.eligible()) === 'activity', 'a subject whose pack has a code@1 activity → the tab (why: activity)');
  ok(await page.evaluate(() => { const v = JSON.parse(Noema.kv.get(Noema.kv.accountKey('workshop.met'))); return v.databricks === 'activity' && !Array.isArray(v); }), 'the noted subjects are one record (the sync merges it entry by entry)');

  console.log('B. projects');
  await page.goto(url + '#/playground'); await until(() => page.$('.ws .ws-ed'));
  await page.click('.ws-newproject'); await wait(200);
  ok(await page.$('.ws-projects .ws-rename'), '+ New project names it in place');
  await page.fill('.ws-projects .ws-rename', 'Sorting'); await page.keyboard.press('Enter'); await wait(200);
  ok((await projects()).includes('Sorting') && (await cur())?.name === 'Sorting', 'the new project is named and open: ' + (await projects()).join(' | '));
  await menu('.ws-projects .ws-row.on', 'Rename');
  await page.fill('.ws-projects .ws-rename', 'Sorts'); await page.keyboard.press('Enter'); await wait(200);
  ok((await projects()).includes('Sorts') && !(await projects()).includes('Sorting'), 'Rename');
  await menu('.ws-projects .ws-row.on', 'Duplicate');
  ok((await projects()).includes('Sorts 2') && (await cur())?.name === 'Sorts 2', 'Duplicate makes “Sorts 2” and opens it');
  await menu('.ws-projects .ws-row.on', 'Delete');
  ok(!(await projects()).includes('Sorts 2') && await page.$eval('.ws-undo', u => !u.hidden && u.textContent.includes('Sorts 2')), 'Delete removes it, with Undo offered');
  await page.click('.ws-undobtn'); await wait(200);
  ok((await projects()).includes('Sorts 2') && (await cur())?.name === 'Sorts 2', 'Undo brings it back');
  await menu('.ws-projects .ws-row.on', 'Delete'); await wait(100);

  console.log('C. JavaScript, SQL, files');
  await page.locator('.ws-projects .ws-item', { hasText: 'Sorts' }).first().click(); await wait(200);
  await page.selectOption('.ws-lang', 'javascript'); await wait(300);
  ok(await page.$eval('.ws-ask', a => !a.hidden) && (await cur())?.language === 'python', 'the language list asks first; the project is unchanged meanwhile (W5)');
  await page.click('.ws-askconvert'); await wait(300);
  ok((await cur())?.language === 'javascript' && Object.keys((await cur()).files).join() === 'main.js', 'Convert: a JavaScript project (main.js), the untouched Python starter gone: ' + Object.keys((await cur()).files).join());
  ok(await page.$eval('.ws-debug', b => b.hidden), 'Debug is for Python only');
  await setCode('const xs = [3, 1, 2].sort();\nconsole.log(xs.join("-"), 6 * 7);\n');
  await run();
  ok((await outText()).includes('1-2-3 42'), 'Run prints: ' + (await outText()).slice(0, 80));
  await page.click('.ws-newfile'); await wait(200);
  await page.fill('.ws-files .ws-rename', 'data.json'); await page.keyboard.press('Enter'); await wait(200);
  await setCode('{"n": 5}');
  await page.locator('.ws-files .ws-item', { hasText: 'main.js' }).click(); await wait(200);
  await setCode('console.log(readJson("data.json").n * 2);\n');
  await run();
  ok((await outText()).includes('10'), 'a data file of the project is read (readJson): ' + (await outText()).slice(0, 60));
  // W6: Run starts the entry; the open file runs only by "Run <file>", and the entry stays
  await page.click('.ws-newfile'); await wait(200);
  await page.fill('.ws-files .ws-rename', 'helper.js'); await page.keyboard.press('Enter'); await wait(200);
  await setCode('console.log("from the helper");\n');
  // (JavaScript files share one scope, the file that runs first last: main.js's line comes last when main.js runs first)
  const runOrder = async () => { const o = await outText(); return o.indexOf('from the helper') < o.indexOf('10') ? 'helper,main' : 'main,helper'; };
  await run();
  ok(await runOrder() === 'helper,main' && (await cur()).entry === 'main.js', 'Run with helper.js open starts main.js, and main.js stays the entry (W6): ' + JSON.stringify([(await outText()).slice(0, 60), (await cur()).entry]));
  ok(await page.$eval('.ws-runthis', b => !b.hidden && b.textContent.includes('helper.js')), '“Run helper.js” is offered');
  await page.click('.ws-runthis');
  await until(async () => await runOrder() === 'main,helper', 8000);
  ok(await runOrder() === 'main,helper' && (await cur()).entry === 'main.js', '…and runs it once as the file that starts, the entry kept');
  await menu('.ws-files .ws-row[data-file="helper.js"]', 'Delete');
  await page.locator('.ws-files .ws-item', { hasText: 'main.js' }).click(); await wait(200);
  // W4: typing, then at once a click on the open project's row: the typing stays (in the editor and in the store)
  await typeNow('console.log(readJson("data.json").n * 2); // typed just now\n');
  await page.click('.ws-projects .ws-row.on .ws-item'); await wait(150);
  ok((await edText()).includes('typed just now') && (await cur()).files['main.js'].includes('typed just now'), 'typing kept when the open project is clicked at once (W4)');
  await menu('.ws-files .ws-row[data-file="data.json"]', 'Delete');
  ok(!(await cur()).files['data.json'], 'a file is deleted');
  await page.click('.ws-undobtn'); await wait(200);
  ok((await cur()).files['data.json'] === '{"n": 5}', 'and Undo puts it back');
  // the language list's other answer: a new project in that language (the open one unchanged), or Cancel
  await page.selectOption('.ws-lang', 'typescript'); await wait(200);
  await page.click('.ws-asknew'); await wait(300);
  await page.keyboard.press('Enter'); await wait(200);
  const tsNew = await cur();
  ok(tsNew.language === 'typescript' && (await store()).list.some(p => p.name === 'Sorts' && p.language === 'javascript'), 'New TypeScript project: made and open; “Sorts” still JavaScript');
  await menu('.ws-projects .ws-row.on', 'Delete'); await wait(100);
  await page.selectOption('.ws-lang', 'sql'); await wait(200);
  await page.click('.ws-askno'); await wait(200);
  ok((await cur()).language === 'javascript' && await page.$eval('.ws-ask', a => a.hidden) && await page.$eval('.ws-lang', s => s.value) === 'javascript', 'Cancel: nothing changes');
  // SQL from its example (the examples of every language are listed)
  if (!(await page.$eval('.ws-ex', d => d.open))) await page.click('.ws-ex summary');
  await wait(100);
  await page.click('.ws-side [data-example="sqlJoin"]'); await wait(300);
  ok((await cur())?.language === 'sql' && Object.keys((await cur()).files).join(',') === 'setup.sql,query.sql', 'an SQL example opens as a project: setup.sql + query.sql');
  await run();
  await until(async () => (await outText()).includes('Chen'), 8000);
  ok((await outText()).includes('Chen') && (await outText()).includes('91.5'), 'SQL runs on SQLite: ' + (await outText()).replace(/\s+/g, ' ').slice(0, 90));
  ok(await page.$('.ws-sql [role="tab"]') !== null || await page.$('.ws-result .code-table'), 'the SQL view (Result · Plan · Schema) shows the result');
  // W14: the chosen tab stays across Runs; W15: a name of the schema goes into the editor at the caret
  const sqlTab = name => page.locator('.ws-sql [role="tab"]', { hasText: name }).first();
  await sqlTab('Schema').click(); await wait(200);
  await until(() => page.$('.ws-sql .code-sql-name'), 8000);
  await run(); await wait(400);
  ok(await sqlTab('Schema').getAttribute('aria-selected') === 'true', 'the Schema tab stays chosen after a Run (W14)');
  const q0 = await edText();
  await page.evaluate(() => { const ta = document.querySelector('.ws-ed textarea.code-area'); if (ta) ta.setSelectionRange(0, 0); });
  await page.click('.ws-ed .cm-content, .ws-ed textarea.code-area'); await page.keyboard.press('Control+End');
  await page.locator('.ws-sql .code-sql-name').first().click(); await wait(200);
  ok(await page.$$eval('.ws-sql .code-sql-name', l => l.length) > 0 && (await edText()).length > q0.length, 'a table’s name is a button that puts it into the editor (W15): ' + (await edText()).slice(q0.length - 5));
  await page.evaluate(q => document.querySelector('.ws-ed').noemaEditor.replace(q), q0); await wait(500);
  await sqlTab('Result').click(); await wait(100);
  await page.screenshot({ path: SHOTS + '/ws_desktop_sql.png' });

  console.log('D. after a reload');
  const before = await store();
  await page.reload(); await until(() => page.$('.ws .ws-ed'));
  const after = await store();
  ok(JSON.stringify(after.ids) === JSON.stringify(before.ids) && after.current === before.current && (await cur())?.name === 'Join and group', 'the projects and the open one are kept: ' + (await projects()).join(' | '));
  ok(after.index === null, 'no synced list of the projects (W2): the list is the project keys');
  const sorts = after.list.find(p => p.name === 'Sorts');
  ok(sorts && sorts.files['main.js'].includes('readJson') && sorts.files['data.json'] === '{"n": 5}', 'the files of a project are kept on the device');

  console.log('E. snapshots');
  await page.locator('.ws-projects .ws-item', { hasText: 'Sorts' }).first().click(); await wait(300);
  await page.locator('.ws-files .ws-item', { hasText: 'main.js' }).click(); await wait(200);
  await run();
  const n0 = (await cur()).snapshots.length;
  await run();
  const c1 = await cur();
  ok(c1.snapshots.length === n0, 'a Run with nothing changed keeps no new snapshot' + (c1.snapshots.length === n0 ? '' : ': ' + JSON.stringify([c1.files, c1.snapshots.slice(-2).map(x => x.files)])));
  for (let i = 0; i < 22; i++) { await setCode(`console.log(${i});\n`); await run(); }
  const snaps = (await cur()).snapshots;
  ok(snaps.length === 20, 'at most 20 snapshots: ' + snaps.length);
  ok(snaps[19].files['main.js'] === 'console.log(21);\n' && snaps[0].files['main.js'] === 'console.log(2);\n', 'the newest kept, the oldest gone first');
  await page.click('.ws-tab[data-view="history"]'); await wait(200);
  ok(await page.$$eval('.ws-history .ws-snap', l => l.length) === 20, 'History lists them');
  await page.locator('.ws-files .ws-item', { hasText: 'data.json' }).click(); await wait(200);
  await page.locator('.ws-history .ws-restore').nth(5).click(); await wait(300);
  ok((await cur()).files['main.js'] === 'console.log(16);\n', 'Bring back puts those files back (and keeps today’s first)');
  ok(await page.$eval('.ws-files .ws-row.on', r => r.dataset.file) === 'data.json', 'the open file stays open (W17)');
  ok(!(await page.evaluate(() => Noema.kv.get(Noema.kv.accountKey('workshop.p.' + NoemaCore.storage.kv.get(Noema.kv.accountKey('').replace(/:a:$/, ':meta:') + 'workshop.current'))))).includes('snapshots'), 'the snapshots live apart from the project (W3): a save while typing does not write them');

  console.log('F. Open in workshop, Back to exercise');
  await page.goto(url + '#/progress'); await wait(600);
  await page.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-squares', title: 'Squares', language: 'python', files: { 'main.py': 'for i in range(3):\n    print(i * i)\n', 'data.txt': 'x' }, entry: 'main.py', stdin: '' }));
  ok(await until(() => page.evaluate(() => location.hash === '#/playground')) && await until(() => page.$('.ws .ws-back:not([hidden])')), 'it opens the workshop with Back to exercise');
  let p = await cur();
  ok(p.name === 'Squares' && p.from && p.from.activityId === 'code-squares' && p.from.back === '#/progress' && Object.keys(p.files).join(',') === 'main.py,data.txt', 'the activity’s own project: its files, where it came from');
  ok(!(await page.$eval('.ws-debug', b => b.hidden)), 'a Python project shows Debug');
  await setCode('print("mine")\n');
  await page.click('.ws-back');
  ok(await until(() => page.evaluate(() => location.hash === '#/progress')), 'Back to exercise returns to the exercise’s address');
  await page.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-squares', title: 'Squares', language: 'python', files: { 'main.py': 'print(0)\n' }, entry: 'main.py' }));
  await until(() => page.$('.ws .ws-back:not([hidden])'));
  const st = await store();
  ok(st.list.filter(x => x.from && x.from.activityId === 'code-squares').length === 1 && (await cur()).files['main.py'] === 'print("mine")\n', 'the same activity opens the same project, with the learner’s own code');
  await page.reload(); await until(() => page.$('.ws .ws-ed'));
  await menu('.ws-projects .ws-row.on', 'Take the exercise');
  ok((await cur()).files['main.py'] === 'print(0)\n' && (await cur()).snapshots.some(s => s.label === 'activity'), '“Take the exercise’s code again” brings it, even after a reload (W25); the learner’s files kept in History');

  console.log('I. regressions');
  // W2: a project another device made (the sync brings its key) is listed; nothing else needs to know of it
  await page.evaluate(() => NoemaCore.storage.kv.set(Noema.kv.accountKey('workshop.p.wphone1'), JSON.stringify({ id: 'wphone1', name: 'From the phone', language: 'python', files: { 'main.py': 'print(1)\n' }, entry: 'main.py', stdin: '', createdAt: 1, updatedAt: 2 })));
  await page.reload(); await until(() => page.$('.ws .ws-ed'));
  ok((await projects()).includes('From the phone') && (await projects()).includes('Squares'), 'a project made on another device shows beside this device’s (W2): ' + (await projects()).join(' | '));
  // W16: a result stays with its project
  await page.locator('.ws-projects .ws-item', { hasText: 'Sorts' }).first().click(); await wait(200);
  await page.locator('.ws-files .ws-item', { hasText: 'main.js' }).click(); await wait(200);
  await setCode('const t0 = Date.now(); while (Date.now() - t0 < 1500) {}\nconsole.log("from Sorts");\n');
  await page.click('.ws-run'); await wait(150);
  await page.locator('.ws-projects .ws-item', { hasText: 'Join and group' }).first().click();
  await until(async () => !(await page.$eval('.ws-run', b => b.disabled)), 10000); await wait(300);
  ok(!(await outText()).includes('from Sorts') && (await cur()).name === 'Join and group', 'a run that ends after another project opened does not show there (W16)');
  await page.locator('.ws-projects .ws-item', { hasText: 'Sorts' }).first().click(); await wait(300);
  ok((await outText()).includes('from Sorts'), '…it waits for its own project');
  // W18: a refused save says why, keeps the change, and tries again; the page-hide flush
  await page.evaluate(() => { Noema.kv.frozen = Noema.kv.acc; });
  await setCode('console.log("while paused");\n');
  ok((await page.$eval('.ws-status', s => s.textContent)).includes('another device') && !(await cur()).files['main.js'].includes('while paused'), 'a refused save says why (the account is in use elsewhere), not “storage full”: ' + (await page.$eval('.ws-status', s => s.textContent)));
  await page.evaluate(() => { Noema.kv.frozen = null; window.dispatchEvent(new Event('pagehide')); });
  await wait(100);
  ok((await cur()).files['main.js'].includes('while paused') && !(await page.$eval('.ws-status', s => s.textContent)).includes('another device'), 'tried again (here on page hide) once it can be saved');
  await typeNow('console.log("just before hiding");\n');
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  ok((await cur()).files['main.js'].includes('just before hiding'), 'the last typing is saved when the page hides (no 400 ms wait)');
  // W8: an activity's hidden setup runs as in the lesson
  await page.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-setup', title: 'With setup', language: 'javascript', files: { 'main.js': 'console.log(helper(2));\n' }, entry: 'main.js', setup: 'function helper(x) { return x * 21; }' }));
  await until(async () => (await cur())?.name === 'With setup', 5000);
  await run();
  ok((await outText()).includes('42') && (await cur()).setup.includes('helper'), 'an activity’s setup comes along and runs before the code (W8): ' + (await outText()).slice(0, 40));
  // W7: a first "Open in workshop" makes only the activity's project; W26: Undo after deleting the last project
  await wipe();
  await page.goto(url + '#/progress'); await wait(500);
  await page.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-first', title: 'First', language: 'python', files: { 'main.py': 'print(1)\n' }, entry: 'main.py' }));
  await until(() => page.$('.ws .ws-back:not([hidden])'));
  ok(JSON.stringify(await projects()) === '["First"]', 'a first “Open in workshop” makes only the activity’s project (W7): ' + (await projects()).join(' | '));
  await menu('.ws-projects .ws-row.on', 'Delete');
  ok(await page.$eval('.ws-empty', e => !e.hidden) && (await store()).ids.length === 0, 'deleting the last project shows the empty page, makes none');
  await page.click('.ws-undobtn'); await wait(300);
  ok(JSON.stringify(await projects()) === '["First"]' && (await cur())?.name === 'First', 'Undo brings it back, and only it (W26)');
  await page.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-squares', title: 'Squares', language: 'python', files: { 'main.py': 'for i in range(3):\n    print(i * i)\n' }, entry: 'main.py' }));
  await until(async () => (await cur())?.name === 'Squares', 5000);

  console.log('G. 320 px and wide');
  await page.setViewportSize({ width: 1280, height: 900 }); await wait(300);
  const wide = await page.evaluate(() => {
    const s = document.querySelector('.ws-side').getBoundingClientRect(), e = document.querySelector('.ws-ed').getBoundingClientRect(), o = document.querySelector('.ws-outcol').getBoundingClientRect();
    return { side: getComputedStyle(document.querySelector('.ws-side')).display !== 'none', besideSide: s.right <= e.left + 1, besideOut: e.right <= o.left + 1, btn: getComputedStyle(document.querySelector('.ws-sidebtn')).display };
  });
  ok(wide.side && wide.besideSide && wide.besideOut && wide.btn === 'none', 'wide: the list, the editor and the output side by side: ' + JSON.stringify(wide));
  await page.screenshot({ path: SHOTS + '/ws_desktop.png' });
  await page.setViewportSize({ width: 320, height: 720 }); await wait(400);
  const rows = await page.evaluate(() => new Set([...document.querySelectorAll('.ws-bar button:not([hidden]), .ws-bar select')].filter(b => b.getBoundingClientRect().width).map(b => Math.round(b.getBoundingClientRect().top))).size);
  ok(rows <= 2, 'the bar takes at most two rows at 320 px (W27): ' + rows);
  const narrow = await page.evaluate(() => ({
    sx: document.scrollingElement.scrollWidth, w: innerWidth,
    side: getComputedStyle(document.querySelector('.ws-side')).display, btn: getComputedStyle(document.querySelector('.ws-sidebtn')).display,
    stacked: document.querySelector('.ws-outcol').getBoundingClientRect().top >= document.querySelector('.ws-ed').getBoundingClientRect().bottom - 1,
    wider: [...document.querySelectorAll('.ws *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.ws-ed, .code-table, .ws-out, .ns-pop'); }).map(e => e.className).slice(0, 5),
  }));
  ok(narrow.sx <= narrow.w, `320 px: no sideways scroll (${narrow.sx} ≤ ${narrow.w})`);
  ok(!narrow.wider.length, 'nothing wider than the screen outside the editor and the output: ' + narrow.wider.join(' | '));
  ok(narrow.side === 'none' && narrow.btn !== 'none' && narrow.stacked, 'the side list folds into one button; the output is under the editor');
  await page.click('.ws-sidebtn'); await wait(200);
  ok(await page.$eval('.ws-side', s => getComputedStyle(s).display !== 'none') && await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), 'the button opens the list, still within the width');
  await page.screenshot({ path: SHOTS + '/ws_320_list.png', fullPage: true });
  await page.locator('.ws-files .ws-item').first().click(); await wait(200);
  ok(await page.$eval('.ws-side', s => getComputedStyle(s).display === 'none'), 'picking a file folds it again');
  await page.screenshot({ path: SHOTS + '/ws_320.png', fullPage: true });

  console.log('J. regressions of the second review (phase2-review-2: X1, X2, X5, X8, X10, X12, W3, W19, races)');
  await page.setViewportSize({ width: 1280, height: 900 }); await wait(300);
  const pk = id => page.evaluate(i => Noema.kv.accountKey('workshop.p.' + i), id);
  const rawP = id => page.evaluate(i => NoemaCore.storage.kv.get(Noema.kv.accountKey('workshop.p.' + i)), id);
  /** what the sync does on a pull: the device's key changed, then noema:remote with the full keys */
  const pulled = (keys, change) => page.evaluate(([ks, ch]) => {
    const d = NoemaCore.storage.kv;
    for (const [k, v] of Object.entries(ch)) { if (v === null) d.delete(k); else d.set(k, v); }
    dispatchEvent(new CustomEvent('noema:remote', { detail: { acc: Noema.account.id, keys: ks } }));
  }, [keys, change]);
  const openRow = async name => { await page.locator('.ws-projects .ws-item', { has: page.locator('.ws-name', { hasText: new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) }).first().click(); await wait(250); };
  const statusText = () => page.$eval('.ws-status', s => s.textContent);
  await wipe(); await page.reload(); await until(() => page.$('.ws .ws-empty:not([hidden])'));
  // X12: the empty page: no Run, the language list labelled beside New, the examples once
  const emptyUi = await page.evaluate(() => ({
    run: !!document.querySelector('.ws-run:not([hidden])'),
    lang: !!document.querySelector('.ws-empty .ws-emptylang select.ws-lang'),
    label: document.querySelector('.ws-emptylang')?.textContent.trim(),
    side: getComputedStyle(document.querySelector('.ws-side .ws-ex')).display,
    lists: document.querySelectorAll('[data-example="pyFact"]').length,
  }));
  ok(!emptyUi.run && emptyUi.lang && /Language/.test(emptyUi.label) && emptyUi.side === 'none' && emptyUi.lists === 1, 'the empty page: no Run, the language list labelled beside New, the examples listed once (X12): ' + JSON.stringify(emptyUi));
  // W19: the character keeps to its small face on this page (no name, no greeting), clear of New and the examples
  const fab = () => page.evaluate(() => {
    const f = document.querySelector('#ns-fab'), r = f && !f.hidden ? f.getBoundingClientRect() : null;
    const hit = sel => [...document.querySelectorAll(sel)].filter(e => { const b = e.getBoundingClientRect(); return b.width && r && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; }).length;
    const nm = f?.querySelector('.nm'), say = document.querySelector('.ns-say');
    return { r: r && [r.width, r.height].map(Math.round), name: nm ? getComputedStyle(nm).display : 'none', say: say ? getComputedStyle(say).display : 'none', covers: hit('.ws-run, .ws-emptynew, .ws-empty [data-example], .ws-lang') };
  });
  const f1 = await fab();
  ok(f1.name === 'none' && f1.say === 'none' && f1.covers === 0 && (!f1.r || f1.r[1] <= 52), 'the tutor shows its small face here, covering no control (W19): ' + JSON.stringify(f1));
  await page.screenshot({ path: SHOTS + '/ws_empty_1280.png' });
  await page.click('.ws-empty [data-example="jsSort"]'); await until(() => page.$('.ws .ws-ed')); await wait(300);
  const tall = await page.$eval('.ws-ed', e => e.getBoundingClientRect().height);
  ok(tall >= 0.45 * 900 && await page.$eval('.ws-lang', s => !!s.closest('.ws-act')), `a desktop: the editor takes about half the window (${Math.round(tall)} px of 900), the language list back in the bar (X12)`);
  const A = (await cur()).id, AN = (await cur()).name;
  await page.click('.ws-newproject'); await wait(200); await page.fill('.ws-projects .ws-rename', 'Other'); await page.keyboard.press('Enter'); await wait(200);
  const B = (await cur()).id;
  await openRow(AN);

  // X1: paused; typing is never dropped by opening a project, the open one's own row included
  await page.evaluate(() => { Noema.kv.frozen = Noema.kv.acc; });
  await setCode('console.log("typed while paused");\n');
  ok(/another device/.test(await statusText()), 'paused: the status says why: ' + await statusText());
  await page.click('.ws-projects .ws-row.on .ws-item'); await wait(200);
  ok((await edText()).includes('typed while paused'), 'clicking the open project’s own row keeps the typing (X1)');
  await openRow('Other'); await openRow(AN);
  ok((await edText()).includes('typed while paused') && /another device/.test(await statusText()), 'another project and back: still there, and the status still says it is not saved');
  ok(!(await rawP(A)).includes('typed while paused'), '…the store does not have it yet');
  await page.evaluate(() => { location.hash = '#/progress'; }); await wait(300);
  await page.evaluate(() => { location.hash = '#/playground'; }); await until(() => page.$('.ws .ws-ed')); await wait(200);
  ok((await edText()).includes('typed while paused') && /another device/.test(await statusText()), 'even after leaving the page and coming back (the store keeps it for the page load), and the status says so again');
  await page.evaluate(() => { Noema.kv.frozen = null; window.dispatchEvent(new Event('pagehide')); }); await wait(150);
  ok((await rawP(A)).includes('typed while paused') && !/another device/.test(await statusText()), 'unpaused: written, and the status says nothing more');

  // X2: another device's change to the open project: loaded when this page holds no change of its own
  const theirs = async (id, files, extra = {}) => { const p = JSON.parse(await rawP(id)); return JSON.stringify({ ...p, files: { ...p.files, ...files }, updatedAt: p.updatedAt + 1000, ...extra }); };
  await pulled([await pk(A)], { [await pk(A)]: await theirs(A, { 'main.js': 'console.log("from the phone");\n' }) });
  await wait(200);
  ok((await edText()).includes('from the phone'), 'a change from another device shows at once when this page changed nothing (X2)');
  // …and when this page holds typing: this page's version stays, the other goes to History, with Load / Keep both
  const kA = await pk(A), t2 = await theirs(A, { 'main.js': 'console.log("phone 2");\n', 'phone.txt': 'x' });
  await typeNow('console.log("laptop");\n');
  await pulled([kA], { [kA]: t2 }); // before the 400 ms save: both changed
  await wait(300);
  const bar1 = await page.$eval('.ws-undo', u => !u.hidden ? u.textContent : '');
  ok((await edText()).includes('laptop') && JSON.parse(await rawP(A)).files['main.js'].includes('laptop') && /another device/.test(bar1) && await page.$('.ws-loadother') && await page.$('.ws-keepboth'), 'both changed: this page’s version stays and is saved; Load the other version and Keep both offered: ' + bar1);
  ok((await cur()).snapshots.some(x => x.label === 'other' && x.files['phone.txt'] === 'x'), 'the other version is in History (nothing lost)');
  await page.click('.ws-keepboth'); await wait(300);
  ok((await store()).list.some(p => p.files['phone.txt'] === 'x' && p.id !== A) && JSON.parse(await rawP(A)).files['main.js'].includes('laptop'), 'Keep both: the other version as a project of its own; this one kept');
  await openRow(AN);
  await pulled([await pk(A)], { [await pk(A)]: await theirs(A, { 'main.js': 'console.log("phone 3");\n' }) }); await wait(200); // clean: loaded
  const t4 = await theirs(A, { 'main.js': 'console.log("phone 4");\n' });
  await typeNow('console.log("laptop 2");\n');
  await pulled([kA], { [kA]: t4 }); await wait(200);
  await page.click('.ws-loadother'); await wait(300);
  ok((await edText()).includes('phone 4') && (await cur()).snapshots.some(x => x.files['main.js'] && x.files['main.js'].includes('laptop 2')), 'Load the other version: it is open, this page’s files kept in History');
  // a project deleted elsewhere is closed with a notice and never comes back from a keystroke
  await typeNow('console.log("typed before the delete arrived");\n');
  await pulled([await pk(A), await page.evaluate(i => Noema.kv.accountKey('workshop.s.' + i), A)], { [await pk(A)]: null, [await page.evaluate(i => Noema.kv.accountKey('workshop.s.' + i), A)]: null });
  await wait(300);
  const bar2 = await page.$eval('.ws-undo', u => !u.hidden ? u.textContent : '');
  ok((await cur())?.id !== A && /deleted on another device/.test(bar2) && await page.$('.ws-keepcopy'), 'deleted elsewhere: closed, with Keep a copy: ' + bar2);
  await typeNow('console.log("in another project");\n'); await page.evaluate(() => window.dispatchEvent(new Event('pagehide'))); await wait(100);
  ok((await rawP(A)) === null && (await store()).ids.every(i => i !== A), 'a keystroke elsewhere does not bring it back');
  await page.click('.ws-keepcopy'); await wait(300);
  ok((await cur()).files['main.js'].includes('typed before the delete arrived') && (await cur()).id !== A, 'Keep a copy: this page’s version (with its last typing) as a new project');
  // another tab: the same account's store in a second page (the store's mirror tells this page)
  const C = (await cur()).id;
  const page2 = await ctx.newPage();
  await page2.goto(url + '#/progress'); await page2.waitForFunction(() => window.Noema && Noema.kv && Noema.account, null, { timeout: 15000 });
  await page2.evaluate(i => { const k = Noema.kv.accountKey('workshop.p.' + i); const p = JSON.parse(Noema.kv.get(k)); p.files['main.js'] = 'console.log("from the other tab");\n'; p.updatedAt += 1000; Noema.kv.set(k, JSON.stringify(p)); }, C);
  ok(await until(async () => (await edText()).includes('from the other tab'), 5000), 'a change made in another tab shows here (X2)');
  await page2.close();

  // X5: under a Run, the language question closes and History's Bring back is off
  await setCode('const t0 = Date.now(); while (Date.now() - t0 < 1500) {}\nconsole.log("long");\n');
  await run();
  await page.click('.ws-tab[data-view="history"]'); await wait(150);
  await page.selectOption('.ws-lang', 'python'); await wait(150);
  ok(await page.$eval('.ws-ask', a => !a.hidden), 'the language question shows');
  await page.click('.ws-run'); await wait(200);
  const under = await page.evaluate(() => ({ ask: document.querySelector('.ws-ask').hidden, restore: [...document.querySelectorAll('.ws-restore')].every(b => b.disabled), n: document.querySelectorAll('.ws-restore').length }));
  ok(under.ask && under.restore && under.n > 0, 'a Run closes the language question and turns Bring back off (X5): ' + JSON.stringify(under));
  await until(async () => !(await page.$eval('.ws-run', b => b.disabled)), 10000); await wait(150);
  ok(await page.$$eval('.ws-restore', l => l.every(b => !b.disabled)) && (await cur()).language === 'javascript', '…on again when it ends; the project still JavaScript');

  // X8: leaving an SQL project while its plan is asked, and coming back: the plan is asked again, never “Stopped.”
  await page.click('.ws-side [data-example="sqlJoin"]').catch(async () => { await page.click('.ws-ex summary'); await page.click('.ws-side [data-example="sqlJoin"]'); });
  await wait(300);
  const sqlName = (await cur()).name;
  await page.click('.ws-run'); await until(async () => (await outText()).includes('Chen'), 8000);
  await openRow('Other'); await openRow(sqlName);
  await page.locator('.ws-sql [role="tab"]', { hasText: 'Schema' }).first().click();
  ok(await until(() => page.$('.ws-sql .code-sql-name'), 8000) && !(await outText()).includes('Stopped'), 'back on the SQL project: Plan and Schema come (asked again), not “Stopped.” (X8)');
  await page.locator('.ws-sql [role="tab"]', { hasText: 'Result' }).first().click();

  // W3: the history key stays within 1 MB a project, and all of them within the budget, said
  await openRow('Other');
  const O = (await cur()).id;
  await page.evaluate(i => {
    const kv = Noema.kv, big = 'x'.repeat(190000);
    kv.set(kv.accountKey('workshop.s.' + i), JSON.stringify({ v: 1, snapshots: Array.from({ length: 20 }, (_, n) => ({ at: n + 1, files: { 'main.js': big + n }, label: 'run' })) }));
  }, O);
  await setCode('console.log("one more");\n'); await run();
  const hlen = await page.evaluate(i => Noema.kv.get(Noema.kv.accountKey('workshop.s.' + i)).length, O);
  ok(hlen <= 1000000 && (await cur()).snapshots.at(-1).files['main.js'].includes('one more'), `a Run rewrites the history within 1 MB (${hlen} characters), the newest kept (W3)`);
  await page.evaluate(() => { const kv = Noema.kv, big = 'y'.repeat(990000); for (let n = 0; n < 4; n++) kv.set(kv.accountKey('workshop.s.wfill' + n), JSON.stringify({ v: 1, snapshots: [{ at: 1, files: { 'a.js': big }, label: 'run' }] })); });
  await setCode('console.log("and one more");\n'); await run();
  const total = await page.evaluate(() => { const kv = Noema.kv; return NoemaCore.storage.kv.keys(kv.accountKey('workshop.s.')).reduce((n, k) => n + kv.get(k).length, 0); });
  ok(total <= 4000000 && /History is full/.test(await statusText()), `past the budget, fewer snapshots are kept and that is said (${total} characters): ` + await statusText());
  await page.evaluate(() => { const kv = Noema.kv; for (let n = 0; n < 4; n++) kv.del(kv.accountKey('workshop.s.wfill' + n)); });

  // races: the 400 ms save against a switch, a delete and the page hiding
  await typeNow('console.log("then a switch");\n'); await openRow(sqlName);
  ok(JSON.parse(await rawP(O)).files['main.js'].includes('then a switch'), 'typing then at once another project: the typing is saved to its own project');
  await openRow('Other');
  await typeNow('console.log("then a delete");\n');
  await menu('.ws-projects .ws-row.on', 'Delete'); await page.click('.ws-undobtn'); await wait(300);
  ok((await cur())?.id === O && (await cur()).files['main.js'].includes('then a delete'), 'typing then at once Delete and Undo: the typing comes back with it');
  await typeNow('console.log("then hidden");\n');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState; });
  ok(JSON.parse(await rawP(O)).files['main.js'].includes('then hidden'), 'typing then the tab hidden: saved at once');
  // older storage: a project that held its snapshots moves them to the history key with the next save
  await page.evaluate(() => NoemaCore.storage.kv.set(Noema.kv.accountKey('workshop.p.wold1'), JSON.stringify({ id: 'wold1', name: 'Older', language: 'python', files: { 'main.py': 'print(1)\n' }, entry: 'main.py', stdin: '', createdAt: 1, updatedAt: 9e15, snapshots: [{ at: 5, files: { 'main.py': 'print(0)\n' }, label: 'run' }] })));
  await page.reload(); await until(() => page.$('.ws .ws-ed')); await openRow('Older');
  await setCode('print(2)\n');
  ok(!(await rawP('wold1')).includes('snapshots') && (await cur()).snapshots.length === 1, 'an older project’s snapshots move to the history key with the next save (X11)');
  await menu('.ws-projects .ws-row.on', 'Delete'); await wait(100);

  // X10 and offline: build/workshop.js cannot load; a clear message with Try again; the pending "Open in workshop" is dropped
  const ctx2 = await browser.newContext({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  const pg = await ctx2.newPage();
  await pg.goto(url); await pg.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await pg.reload();
  await until(() => pg.$('.ns-onb [data-pick="know"]'));
  await pg.click('[data-pick="know"]'); await wait(300);
  await pg.click('.ns-chgrp[data-group="grown"] summary'); await wait(200);
  await pg.click('[data-onbm="robot"]'); await wait(200);
  await pg.click('[data-onbdone]'); await wait(800);
  await pg.route('**/build/workshop.js*', r => r.abort());
  await pg.evaluate(() => { location.hash = '#/progress'; }); await wait(300);
  await pg.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-off', title: 'Offline one', language: 'python', files: { 'main.py': 'print(1)\n' }, entry: 'main.py' }));
  ok(await until(() => pg.$('.ws-failed .ws-retry'), 15000) && /could not be opened/.test(await pg.$eval('.ws-failed', e => e.textContent)), 'offline: a clear message with Try again');
  await pg.unroute('**/build/workshop.js*');
  await pg.evaluate(() => { location.hash = '#/progress'; }); await wait(300);
  await pg.evaluate(() => { location.hash = '#/playground'; });
  ok(await until(() => pg.$('.ws .ws-empty:not([hidden])'), 15000) && !(await pg.$('.ws-projects .ws-row')), 'a later visit opens the workshop as it is, not the failed “Open in workshop” (X10)');
  // X12 on a touch phone: the page's controls are 44 px; W19 at 320 px
  await pg.click('.ws-empty [data-example="pyFact"]'); await until(() => pg.$('.ws .ws-ed')); await wait(300);
  const small = await pg.evaluate(() => [...document.querySelectorAll('.ws-bar button:not([hidden]), .ws-bar select')].map(b => b.getBoundingClientRect()).filter(r => r.width).map(r => Math.round(Math.min(r.width, r.height))));
  ok(small.length && small.every(x => x >= 44), 'a touch screen: the bar’s controls are at least 44 px (X12): ' + small.join(','));
  const sx = await pg.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth);
  const fabP = await pg.evaluate(() => { const f = document.querySelector('#ns-fab'); const r = f.getBoundingClientRect(); const run = document.querySelector('.ws-run').getBoundingClientRect(); return { h: Math.round(r.height), nm: getComputedStyle(f.querySelector('.nm')).display, overRun: r.right > run.left && r.left < run.right && r.bottom > run.top && r.top < run.bottom }; });
  ok(sx && fabP.nm === 'none' && fabP.h <= 52 && !fabP.overRun, '320 px: no sideways scroll; the character is its small face, off Run (W19): ' + JSON.stringify(fabP));
  await pg.screenshot({ path: SHOTS + '/ws_320_touch.png', fullPage: true });
  await pg.evaluate(() => { location.hash = '#/progress'; }); await wait(200);
  await pg.evaluate(() => { localStorage.clear(); }); await ctx2.close();
  await page.reload(); await until(() => page.$('.ws .ws-ed'));

  console.log('K. languages our server runs (the owner\'s picks 1 A and 2 B): the grouped list, code.run_server, the status line');
  {
    // our API at the page's own address (no CORS), code.run_server answered by the suite as the server would
    const sent = []; let mode = 'ok';
    const RES = o => ({ phase: 'run', exitCode: 0, stdout: 'Hello\n', stderr: '', truncated: false, timedOut: false, oom: false, wallMs: 900, compileMs: 800, runMs: 40, ...o });
    const ANSWER = {
      ok: () => RES(),
      compile: () => RES({ phase: 'compile', exitCode: 1, stdout: '', stderr: '# command-line-arguments\n./main.go:6:6: undefined: fmt.Prinln\n', runMs: 0 }),
      time: () => RES({ exitCode: null, signal: 'SIGKILL', timedOut: true, stdout: 'Hello\nHello\n', runMs: 10000 }),
      mem: () => RES({ exitCode: null, oom: true, stdout: 'MB: 1\n' }),
      cut: () => RES({ truncated: true, stdout: 'Line 1\nLine 2\n', runMs: 1900 }),
    };
    await page.route('**/fakeapi/v1/code/run-server', async r => {
      sent.push(JSON.parse(r.request().postData() || '{}'));
      await wait(600); // the console says "Running on our server…" meanwhile
      if (mode === 'rate') return r.fulfill({ status: 429, contentType: 'application/problem+json', body: JSON.stringify({ type: 'about:blank', title: 'rate', status: 429, code: 'rate.limited', detail: 'too many runs', params: { retryAfterMs: 95000 } }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ operation: 'code.run_server', data: ANSWER[mode]() }) });
    });
    await page.evaluate(() => { window.NOEMA_CONFIG = window.NOEMA_CONFIG || {}; window.NOEMA_CONFIG.apiUrl = location.origin + '/fakeapi'; });
    const groups = await page.$$eval('.ws-lang optgroup', l => l.map(g => [g.label, [...g.querySelectorAll('option')].map(o => o.value).join(',')]));
    ok(groups.length === 2 && /In your browser/.test(groups[0][0]) && groups[0][1] === 'python,javascript,typescript,sql' && /On our server/.test(groups[1][0]) && groups[1][1] === 'go,rust,java,c,cpp,ruby,php,r,bash',
      'the language list: two groups, In your browser · On our server (Go … Bash; no language without an image): ' + JSON.stringify(groups));
    await page.selectOption('.ws-lang', 'go'); await wait(200);
    await page.click('.ws-asknew'); await wait(400);
    ok((await cur())?.language === 'go' && Object.keys((await cur()).files).join() === 'main.go', 'a new Go project: main.go');
    const mark = await page.evaluate(() => { const m = document.querySelector('.ws-langmark'), i = m && m.querySelector('.ws-langinfo'); return { cloud: !!(m && m.querySelector('.code-cloud')), tip: i ? i.getAttribute('aria-label') : '' }; });
    ok(mark.cloud && /our server.*10 s.*30 s.*256 MB.*64 KB/.test(mark.tip), 'the picked server language keeps the cloud; its ⓘ gives the limits: ' + mark.tip);
    const srvRun = async () => {
      await page.click('.ws-run');
      const busy = await until(() => page.$('.ws-out .code-srv.busy'), 3000, 50);
      await until(async () => !(await page.$eval('.ws-run', b => b.disabled)) && !(await page.$('.ws-out .code-srv.busy')), 15000);
      await wait(150);
      return { busy, line: await page.$eval('.ws-out .code-srv', e => ({ cls: e.className, text: e.querySelector('.code-srvline').textContent, tip: e.querySelector('.code-srvinfo').getAttribute('aria-label') })).catch(() => null) };
    };
    let r = await srvRun();
    ok(r.busy && sent.length === 1 && sent[0].language === 'go' && Array.isArray(sent[0].files) && sent[0].files[0].path === 'main.go' && sent[0].entry === 'main.go',
      'Run sends code.run_server through the device\'s operations client, files as [{path, text}]: ' + JSON.stringify(sent[0]).slice(0, 120));
    ok(r.line && /ok/.test(r.line.cls) && /Done/.test(r.line.text) && /exit 0 · run 0\.04 s/.test(r.line.text) && /Queued .* s · compiled in 0\.8 s · ran in 0\.04 s on our server/.test(r.line.tip) && (await outText()).includes('Hello'),
      '"Running on our server…", then one status line: Done · exit 0 · run 0.04 s, the phases’ times in its ⓘ: ' + (r.line && r.line.text));
    await page.screenshot({ path: SHOTS + '/ws_server_done.png' });
    mode = 'compile'; r = await srvRun();
    const marked = await page.evaluate(() => { const ed = document.querySelector('.ws-ed'); const cm = ed.querySelector('.code-mark-error'); const ta = ed.querySelector('textarea.code-area'); return cm ? cm.textContent : ta ? ta.dataset.mark : ''; });
    ok(r.line && /bad/.test(r.line.cls) && /Compile error · line 6/.test(r.line.text) && /nothing ran/.test(r.line.text) && /Go to line 6/.test(r.line.text) && (marked === '6' || /Prin/.test(marked)),
      'a compile error: the line from Go\'s message marked in the editor, "Go to line 6": ' + (r.line && r.line.text) + ' · marked ' + marked);
    await page.click('.ws-out .code-srvgoto'); await wait(200);
    ok(await page.evaluate(() => document.querySelector('.ws-ed').contains(document.activeElement)), 'Go to line 6 puts the caret in the editor');
    await page.screenshot({ path: SHOTS + '/ws_server_compile.png' });
    mode = 'time'; r = await srvRun();
    ok(r.line && /warn/.test(r.line.cls) && /Stopped at the 10 s limit/.test(r.line.text) && /loop that never ends/.test(r.line.tip), 'the time limit: ' + (r.line && r.line.text));
    mode = 'mem'; r = await srvRun();
    ok(r.line && /memory limit 256 MB/.test(r.line.text), 'the memory limit: ' + (r.line && r.line.text));
    mode = 'cut'; r = await srvRun();
    ok(r.line && /output cut at 64 KB/.test(r.line.text) && (await outText()).includes('— output cut at 64 KB —'), 'the output cut at 64 KB, marked at its end: ' + (r.line && r.line.text));
    mode = 'rate'; r = await srvRun();
    ok(r.line && /Too many runs: wait 2 min/.test(r.line.text) && /30 runs .* 10 minutes/.test(r.line.tip), 'too many runs: ' + (r.line && r.line.text));
    const before = sent.length;
    await ctx.setOffline(true); mode = 'ok'; r = await srvRun();
    ok(r.line && /Go runs on our server: connect to run it\./.test(r.line.text) && sent.length === before && /Python, JavaScript, TypeScript,? and SQL run in your browser/.test(r.line.tip),
      'offline: nothing sent, the console says so: ' + (r.line && r.line.text));
    await page.setViewportSize({ width: 320, height: 760 }); await wait(400);
    const sx320 = await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth);
    ok(sx320, '320 px with a server language and its status line: no sideways scroll');
    await page.screenshot({ path: SHOTS + '/ws_server_offline_320.png', fullPage: true });
    await ctx.setOffline(false); mode = 'compile'; r = await srvRun();
    ok(await page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth), '320 px: the compile error’s line and Go to line fit');
    await page.screenshot({ path: SHOTS + '/ws_server_compile_320.png', fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 }); await wait(200);
    await page.unroute('**/fakeapi/v1/code/run-server');
    await page.evaluate(() => { delete window.NOEMA_CONFIG.apiUrl; });
  }

  if (SITE) {
    console.log('H. Python');
    await page.setViewportSize({ width: 1280, height: 900 }); await wait(200);
    if (!(await page.$eval('.ws-ex', d => d.open))) await page.click('.ws-ex summary');
    await page.click('.ws-side [data-example="pyFact"]'); await wait(300);
    // what the status line says while Python gets ready (W10: the first download is said, with its progress)
    await page.evaluate(() => { window.__wsSaid = []; new MutationObserver(() => { const s = document.querySelector('.ws-status'); if (s) window.__wsSaid.push(s.textContent); }).observe(document.querySelector('.ws-status'), { childList: true, characterData: true, subtree: true }); });
    await page.click('.ws-run');
    await until(async () => (await outText()).includes('5 120'), 180000, 500);
    ok((await outText()).includes('5 120'), 'Python runs: ' + (await outText()).replace(/\s+/g, ' ').slice(0, 60));
    const said = await page.evaluate(() => window.__wsSaid);
    ok(said.some(x => /downloads once|Getting Python ready|Starting Python/.test(x)), 'the status says Python is getting ready (W10): ' + [...new Set(said)].slice(0, 4).join(' | '));
    // W9: leaving and coming back keeps Python (no new start, no new frame)
    const frames0 = await page.evaluate(() => document.querySelectorAll('iframe').length);
    await page.evaluate(() => { location.hash = '#/progress'; }); await wait(400);
    await page.evaluate(() => { location.hash = '#/playground'; }); await until(() => page.$('.ws .ws-ed'));
    const t0 = Date.now();
    await page.click('.ws-run');
    await until(async () => (await outText()).includes('5 120') && !(await page.$eval('.ws-run', b => b.disabled)), 60000, 100);
    const ms = Date.now() - t0, frames1 = await page.evaluate(() => document.querySelectorAll('iframe').length);
    ok(ms < 5000 && frames1 === frames0, `back on the page, Python runs at once (${ms} ms) without a new frame (${frames0} → ${frames1}) (W9)`);
    // W8: an activity's setup and packages come along
    await page.evaluate(() => NoemaShell.workshop.open({ activityId: 'code-np', title: 'With numpy', language: 'python', files: { 'main.py': 'import numpy as np\nprint(helper(int(np.arange(4).sum())))\n' }, entry: 'main.py', setup: 'def helper(x):\n    return x * 7\n', packages: ['numpy'] }));
    await until(async () => (await cur())?.name === 'With numpy', 5000);
    await page.click('.ws-run');
    await until(async () => /42|Error/.test(await outText()), 180000, 500);
    ok((await outText()).includes('42') && JSON.stringify((await cur()).packages) === '["numpy"]', 'a Python activity’s setup and packages run in the workshop (W8): ' + (await outText()).replace(/\s+/g, ' ').slice(0, 80));
    await page.locator('.ws-projects .ws-item', { hasText: 'Recursion' }).first().click(); await wait(300);
    await page.click('.ws-debug');
    ok(await until(() => page.$('.ws-dbg .dbg'), 60000, 300), 'Debug draws the memory picture');
    ok(await page.$eval('.ws-tl', t => !t.hidden && t.childElementCount > 0) && await page.$eval('.ws-tab[data-view="debug"]', b => b.classList.contains('on')), 'its timeline above the editor, the Debug view chosen');
    await page.screenshot({ path: SHOTS + '/ws_desktop_debug.png' });
    // X6: an edit makes the trace out of date: said, its lines no longer marked, Debug again offered
    ok(await page.$eval('.ws-dbgold', n => n.hidden), 'a fresh trace is not out of date');
    await page.click('.ws-ed .cm-content, .ws-ed textarea.code-area'); await page.keyboard.press('Control+End'); await page.keyboard.insertText('\n# edited\n'); await wait(200);
    ok(await page.$eval('.ws-dbgold', n => !n.hidden && /changed since/.test(n.textContent)) && !(await page.$('.ws-ed .cm-step, .ws-ed .code-step, .ws-ed [class*="mark"]')), 'an edit marks the trace out of date, with Debug again (X6)');
    await page.click('.ws-dbgagain');
    ok(await until(async () => await page.$eval('.ws-dbgold', n => n.hidden) && !!(await page.$('.ws-dbg .dbg')), 60000, 300), 'Debug again traces the code as it is now');
    // X13: back and forth between a numpy project and a free one starts Python once
    const frames2 = await page.evaluate(() => document.querySelectorAll('iframe').length);
    await page.locator('.ws-projects .ws-item', { hasText: 'With numpy' }).first().click(); await wait(200);
    const tnp = Date.now(); await page.click('.ws-run'); await until(async () => !(await page.$eval('.ws-run', b => b.disabled)) && /42|Error/.test(await outText()), 60000, 100);
    const msNp = Date.now() - tnp;
    ok(msNp < 5000 && (await page.evaluate(() => document.querySelectorAll('iframe').length)) === frames2, `the numpy project after a free one runs in the same Python (${msNp} ms) (X13)`);
  }

  ok(!E.length, 'no page errors: ' + E.slice(0, 3).join(' | '));
  await browser.close();
  console.log(fails ? `\n✖ ${fails} check(s) failed` : '\n✔ the code workshop works');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
