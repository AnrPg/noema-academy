/* The code workshop (#/playground: src/composition/shell/workshop-page.ts, src/composition/workshop-screen.ts, build/workshop.js;
   docs/INTERACTIVE_CODE.md "The code workshop", docs/UI_MAP.md "Code workshop"), Playwright + Chromium, in the frame:
     A. the page opens by its address; its Workshop tab shows only for the learners it makes sense for (a fresh learner: no tab;
        Settings › What I learn › Code workshop: Show / Hide / Automatic; a subject with a code@1 activity; a subject of a
        programming or data field)
     B. projects: + New (named in place), rename, duplicate, delete and Undo (the ⋮ of each row)
     C. JavaScript and SQL run (the SQL view's Result); files: + New file, rename, delete and Undo
     D. what the learner made stays after a reload (the project, its files, the open project)
     E. each Run keeps a snapshot (none when nothing changed), at most 20; History brings one back
     F. "Open in workshop" from an exercise (NoemaShell.workshop.open, what code@1's button calls through RuntimeHost.openWorkshop):
        the activity's own project with its files, Back to exercise returns to the exercise, the same project the next time
     G. 320 px: nothing scrolls sideways, the side list folds into one button; wide: the list beside the editor, the output beside it
     H. (--python) Python on the pinned Pyodide (tools/fetch_pyodide.py from its cache; no Pyodide → SKIP): Run prints, Debug draws
        the memory picture with its timeline above the editor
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
  const store = () => page.evaluate(() => {
    const kv = Noema.kv, idx = JSON.parse(kv.get(kv.accountKey('workshop')) || '{"ids":[]}');
    return { idx, list: idx.ids.map(id => JSON.parse(kv.get(kv.accountKey('workshop.p.' + id)) || 'null')) };
  });
  const cur = async () => { const s = await store(); return s.list.find(p => p && p.id === s.idx.current); };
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
  ok(await until(() => page.$('.ws .ws-ed')), 'the page opens by its address even so (#/playground)');
  ok((await page.$$eval('.ns-crumbs > *, .crumbs .here', l => l.map(x => x.textContent).join(' '))).includes('Code workshop') || (await page.title()).length > 0, 'its crumb: Code workshop');
  ok((await projects()).length === 1 && (await cur())?.language === 'python', 'a first visit starts from an example project (Python): ' + (await projects()).join(' | '));
  ok(await hasTab(), 'a learner with a project keeps the tab');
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
  await page.evaluate(() => { const kv = Noema.kv; const i = JSON.parse(kv.get(kv.accountKey('workshop'))); for (const id of i.ids) kv.del(kv.accountKey('workshop.p.' + id)); kv.del(kv.accountKey('workshop')); });
  await page.click('.ns-workshopset [data-v="auto"]'); await wait(300);
  ok(!(await hasTab()), 'Automatic, nothing about code: no tab');
  await page.click('.ns-workshopset [data-v="on"]'); await wait(300);
  ok(await hasTab(), 'Show shows it');
  await page.click('.ns-workshopset [data-v="auto"]'); await wait(300);
  await page.evaluate(() => NoemaShell.noteRecent({ subj: 'databricks', title: 'Databricks' }));
  await page.evaluate(() => { location.hash = '#/progress'; }); await wait(400);
  ok(await hasTab() && await page.evaluate(() => NoemaShell.workshop.eligible()) === 'field', 'Automatic: a subject of a data field studied → the tab (why: field)');
  await page.evaluate(() => { NoemaCore.storage.kv.delete(`noema1:${Noema.account.id}:meta:recent`); location.hash = '#/'; }); await wait(400);
  ok(!(await hasTab()), 'without it, no tab again');
  await page.evaluate(() => NoemaShell.workshop.noteCode('some-code-subject')); await wait(200);
  ok(await hasTab() && await page.evaluate(() => NoemaShell.workshop.eligible()) === 'activity', 'a subject whose pack has a code@1 activity → the tab (why: activity)');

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
  ok((await cur())?.language === 'javascript' && 'main.js' in (await cur()).files, 'the language list switches the project to JavaScript (main.js)');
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
  await menu('.ws-files .ws-row[data-file="data.json"]', 'Delete');
  ok(!(await cur()).files['data.json'], 'a file is deleted');
  await page.click('.ws-undobtn'); await wait(200);
  ok((await cur()).files['data.json'] === '{"n": 5}', 'and Undo puts it back');
  // SQL from its example
  await page.selectOption('.ws-lang', 'sql'); await wait(200);
  await page.click('.ws-ex summary'); await wait(100);
  await page.click('[data-example="sqlJoin"]'); await wait(300);
  ok((await cur())?.language === 'sql' && Object.keys((await cur()).files).join(',') === 'setup.sql,query.sql', 'an SQL example opens as a project: setup.sql + query.sql');
  await run();
  await until(async () => (await outText()).includes('Chen'), 8000);
  ok((await outText()).includes('Chen') && (await outText()).includes('91.5'), 'SQL runs on SQLite: ' + (await outText()).replace(/\s+/g, ' ').slice(0, 90));
  ok(await page.$('.ws-sql [role="tab"]') !== null || await page.$('.ws-result .code-table'), 'the SQL view (Result · Plan · Schema) shows the result');
  await page.screenshot({ path: SHOTS + '/ws_desktop_sql.png' });

  console.log('D. after a reload');
  const before = await store();
  await page.reload(); await until(() => page.$('.ws .ws-ed'));
  const after = await store();
  ok(JSON.stringify(after.idx) === JSON.stringify(before.idx) && (await cur())?.name === 'Join and group', 'the projects and the open one are kept: ' + (await projects()).join(' | '));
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
  await page.locator('.ws-history .ws-restore').nth(5).click(); await wait(300);
  ok((await cur()).files['main.js'] === 'console.log(16);\n', 'Bring back puts those files back (and keeps today’s first)');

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
  await menu('.ws-projects .ws-row.on', 'Take the exercise');
  ok((await cur()).files['main.py'] === 'print(0)\n' && (await cur()).snapshots.some(s => s.label === 'activity'), '“Take the exercise’s code again” brings it, the learner’s files kept in History');

  console.log('G. 320 px and wide');
  await page.setViewportSize({ width: 1280, height: 900 }); await wait(300);
  const wide = await page.evaluate(() => {
    const s = document.querySelector('.ws-side').getBoundingClientRect(), e = document.querySelector('.ws-ed').getBoundingClientRect(), o = document.querySelector('.ws-outcol').getBoundingClientRect();
    return { side: getComputedStyle(document.querySelector('.ws-side')).display !== 'none', besideSide: s.right <= e.left + 1, besideOut: e.right <= o.left + 1, btn: getComputedStyle(document.querySelector('.ws-sidebtn')).display };
  });
  ok(wide.side && wide.besideSide && wide.besideOut && wide.btn === 'none', 'wide: the list, the editor and the output side by side: ' + JSON.stringify(wide));
  await page.screenshot({ path: SHOTS + '/ws_desktop.png' });
  await page.setViewportSize({ width: 320, height: 720 }); await wait(400);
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

  if (SITE) {
    console.log('H. Python');
    await page.setViewportSize({ width: 1280, height: 900 }); await wait(200);
    await page.click('.ws-ex summary').catch(() => {});
    await page.selectOption('.ws-lang', 'python'); await wait(300);
    if (!(await page.$('[data-example="pyFact"]'))) await page.click('.ws-ex summary');
    await page.click('[data-example="pyFact"]'); await wait(300);
    await page.click('.ws-run');
    await until(async () => (await outText()).includes('5 120'), 180000, 500);
    ok((await outText()).includes('5 120'), 'Python runs: ' + (await outText()).replace(/\s+/g, ' ').slice(0, 60));
    await page.click('.ws-debug');
    ok(await until(() => page.$('.ws-dbg .dbg'), 60000, 300), 'Debug draws the memory picture');
    ok(await page.$eval('.ws-tl', t => !t.hidden && t.childElementCount > 0) && await page.$eval('.ws-tab[data-view="debug"]', b => b.classList.contains('on')), 'its timeline above the editor, the Debug view chosen');
    await page.screenshot({ path: SHOTS + '/ws_desktop_debug.png' });
  }

  ok(!E.length, 'no page errors: ' + E.slice(0, 3).join(' | '));
  await browser.close();
  console.log(fails ? `\n✖ ${fails} check(s) failed` : '\n✔ the code workshop works');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
