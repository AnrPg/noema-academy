/* build/workshop.js on build/runtimes.js's shared modules (tools/esbuild.mjs runtimesShared, RUNTIMES_SHARED of
   src/composition/runtimes.ts, docs/adr/056-code-workshop.md), Playwright + Chromium, in the app:
     A. one editor door on the page: build/runtimes.js's door starts loading build/editor.js (held back), the workshop then opens an
        editor, and build/editor.js is still asked for once; both files carry the build's stamp (build/manifest.json runtimesStamp)
     B. a stale build/runtimes.js (another stamp: a cached older file) → build/workshop.js refuses at once with a NoemaError
        'compute.unavailable' that names the stamps, and the page says the workshop could not be opened
     C. build/workshop.js without build/runtimes.js → the same refusal, "has not run"
   Usage: node tests/workshop_shared.js [<prepared-repo-dir>] */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('-')) || path.join(__dirname, '..'));
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; return c; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 15000, step = 150) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await wait(step); } return false; };

(async () => {
  const url = await appUrl(ROOT);
  const stamp = JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'manifest.json'), 'utf8')).runtimesStamp;
  ok(/^[0-9a-f]{16}$/.test(stamp || ''), 'build/manifest.json names the stamp of the shared modules: ' + stamp);
  const browser = await chromium.launch();
  const fresh = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    return { ctx, page, errors };
  };
  const openApp = async page => {
    await page.goto(url); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await page.reload();
    // the first-time questions, as tests/workshop.js answers them
    await until(() => page.$('.ns-onb [data-pick="know"]'));
    await page.click('[data-pick="know"]'); await wait(300);
    await page.click('.ns-chgrp[data-group="grown"] summary'); await wait(200);
    await page.click('[data-onbm="robot"]'); await wait(200);
    await page.click('[data-onbdone]'); await wait(800);
  };

  console.log('A. one editor door, build/editor.js once');
  {
    const { ctx, page, errors } = await fresh();
    let editorAsked = 0;
    await ctx.route('**/build/editor.js*', async r => { editorAsked++; await wait(1500); return r.continue(); });
    await openApp(page);
    await page.evaluate(() => { location.hash = '#/playground'; });
    ok(await until(() => page.$('.ws .ws-empty:not([hidden])')), 'the workshop opens (build/runtimes.js, then build/workshop.js)');
    ok(await page.evaluate(s => window.__noemaRuntimesStamp === s, stamp), 'build/runtimes.js publishes the stamp of this build');
    const shared = await page.evaluate(() => Object.keys(window.__noemaRuntimesShared || {}));
    ok(['src/runtimes/code/editor-door.ts', 'src/runtimes/code/sqlplan.ts'].every(k => shared.includes(k)), 'build/runtimes.js shares the editor door and the SQL plan: ' + shared.join(', '));
    // build/runtimes.js's door starts loading build/editor.js (held back 1.5 s); the workshop's editor asks while it is under way
    await page.evaluate(() => { const d = (window.__noemaRuntimesShared || {})['src/runtimes/code/editor-door.ts']; window.__door = d ? d.loadEditor() : Promise.resolve(null); });
    await until(() => editorAsked > 0, 3000, 50);
    await page.click('.ws-empty [data-example="jsSort"]');
    ok(await until(() => page.$('.ws .ws-ed .cm-content'), 15000), 'the workshop editor becomes CodeMirror');
    ok(await page.evaluate(() => window.__door.then(p => !!p)), "build/runtimes.js's door has the editor piece");
    ok(editorAsked === 1, 'build/editor.js was asked for once (one editor door on the page): ' + editorAsked);
    ok(await page.evaluate(() => document.querySelectorAll('script[src*="editor.js"]').length) === 1, 'one script element of build/editor.js');
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await ctx.close();
  }

  console.log('B. a stale build/runtimes.js');
  {
    const { ctx, page, errors } = await fresh();
    await ctx.route('**/build/runtimes.js*', async r => {
      const res = await r.fetch(), body = await res.text();
      return r.fulfill({ response: res, body: body.split(JSON.stringify(stamp)).join('"0000000000000000"') });
    });
    await openApp(page);
    await page.evaluate(() => { location.hash = '#/playground'; });
    ok(await until(() => page.evaluate(() => /could not be opened/.test(document.querySelector('main, .ns-main, body').textContent))), 'the page says the code workshop could not be opened');
    ok(!(await page.$('.ws .ws-empty')), 'no workshop screen was mounted');
    const e = errors.find(m => /another build/.test(m));
    ok(e && e.includes('stamp 0000000000000000') && e.includes(stamp) && /reload the page/.test(e), 'build/workshop.js refused, naming both stamps: ' + (e || errors.join(' | ')));
    ok(await page.evaluate(() => !window.__noemaWorkshopPiece), 'no workshop piece was handed over');
    await ctx.close();
  }

  console.log('C. build/workshop.js without build/runtimes.js');
  {
    const { ctx, page, errors } = await fresh();
    const base = url.replace(/\/index\.html$/, '');
    await ctx.route('**/__workshop_shared_blank.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><title>blank</title>' }));
    await page.goto(base + '/__workshop_shared_blank.html');
    const thrown = await page.evaluate(() => new Promise(resolve => {
      window.addEventListener('error', ev => resolve({ name: ev.error && ev.error.name, code: ev.error && ev.error.code, message: ev.message }), { once: true });
      const s = document.createElement('script'); s.src = 'build/workshop.js'; s.onload = () => setTimeout(() => resolve(null), 200); document.head.append(s);
    }));
    ok(thrown && thrown.name === 'NoemaError' && thrown.code === 'compute.unavailable', 'a NoemaError compute.unavailable: ' + JSON.stringify(thrown));
    ok(thrown && /build\/workshop\.js: build\/runtimes\.js has not run/.test(thrown.message), 'it says build/runtimes.js has not run');
    ok(await page.evaluate(() => !window.__noemaWorkshopPiece), 'no workshop piece was handed over');
    ok(errors.length === 1, 'one error, from the first check (not one per shared module): ' + errors.length);
    await ctx.close();
  }

  await browser.close();
  if (fails) { console.log(`\n✖ ${fails} check(s) failed`); process.exit(1); }
  console.log('\n✔ build/workshop.js shares build/runtimes.js safely');
})().catch(e => { console.error(e); process.exit(1); });
