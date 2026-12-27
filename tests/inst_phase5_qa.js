/* Gate of the quality-assurance screens of UI-5 (docs/adr/103, docs/adr/106): a university's QA packs in a real browser
   over noema-api in memory (tests/inst_harness.js; src/composition/inst-fake-university.ts and inst-fake-credentials.ts:
   the BSc, its graduation rule, the year's two terms; the export job run by the fake's worker, runJobs).
     1 · at 320 and at 1280 px: the export — steps with a gap check (the choice, the gaps with their fixes, export, the
         checksum and the files), run with a preview (every figure by section), the history (made again: the same bytes;
         run with the same choice); the templates as a plugin catalogue (a tile opens its fields, then exports with it) —
         each fits (nothing scrolls sideways) and axe finds no serious or critical violation; a teacher has no such page;
     2 · the words of the screens in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_qa.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const { openInst } = require('./inst_harness');
const { gate, wait } = require('./inst_phase5_kit');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const g = gate();
const { ok } = g;

(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const U = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake-university.ts')).href);
  const C = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake-credentials.ts')).href);
  const browser = await chromium.launch();
  // nothing of the screen past the page's edge, even where the frame clips it
  const fits = g.fits;
  g.fits = async (page, what, name) => {
    const out = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      return [...document.querySelectorAll('[class*="qa-"] *')]
        .filter(e => e.getClientRects().length && !e.closest('noema-dialog') && e.getBoundingClientRect().right > w + 1)
        .slice(0, 3)
        .map(e => e.className || e.tagName);
    });
    ok(!out.length, `${what}: every part within the page${out.length ? ' — ' + out.join(', ') : ''}`);
    await fits(page, what, name);
  };
  const sized = w =>
    browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 720 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  // the worker runs the export jobs while the page waits for them
  const worker = fake => {
    let on = true;
    (async () => {
      while (on) {
        await fake.runJobs();
        await wait(200);
      }
    })();
    return () => {
      on = false;
    };
  };

  for (const w of [320, 1280]) {
    g.width = w;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    await C.seedDemoCredentials(fake, uni);
    const stop = worker(fake);
    console.log(`— 1 · ${w} px`);
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst' });
      await g.forget(page);
      const el = 'noema-inst-qa-run';
      ok(await g.go(page, '#/inst/qa', `${el} .qa-form #qa-template`), 'the export: steps with a gap check by default');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) ===
          'Quality assurance',
        'Organisation › Quality assurance holds it, a group of its own (review 2 S2-R2-14)',
      );
      ok((await page.$$eval(`${el} .qa-terms input:checked`, l => l.length)) === 1, 'the terms begun so far ticked (Autumn 2026)');
      ok((await page.$eval(`${el} [data-step="1"]`, b => b.getAttribute('aria-current'))) === 'step', 'step 1 · Choose');
      await g.fits(page, 'the export, the choice', 'qa-steps-choose');
      await page.click(`${el} .qa-check`);
      ok(await g.seen(page, `${el} .qa-gap`, 15000), 'step 2 · Check gaps: the gaps listed');
      ok(/required field/.test(await g.text(page, el)), 'the required gaps counted');
      ok(await g.seen(page, `${el} .qa-gap[data-reason="manual"]`), 'a field the institution writes');
      ok(await g.seen(page, `${el} .qa-gap .qa-fix`), 'a gap with the screen that fixes it');
      await g.fits(page, 'the export, the gap check', 'qa-steps-check');
      ok(/Export with gaps/.test(await g.text(page, `${el} .qa-export`)), 'exports anyway, said so');
      await page.click(`${el} .qa-export`);
      ok(await g.seen(page, `${el} .qa-done .qa-sum`, 20000), 'step 3 · Export: done, its checksum');
      const sum = (await g.text(page, `${el} .qa-sum`)).trim();
      ok(/^[0-9a-f]{64}$/.test(sum), 'the checksum is a SHA-256');
      ok((await page.$$eval(`${el} .qa-file`, l => l.length)) === 4, 'its four files: manifest, data, fields, gaps');
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 5000 }).catch(() => null),
        page.click(`${el} .qa-file >> nth=0 >> .qa-save`),
      ]);
      ok(dl?.suggestedFilename() === 'manifest.json', 'a file saved: manifest.json');
      await g.fits(page, 'the export, done', 'qa-steps-done');

      ok(await g.view(page, el, 'preview', '.qa-fields tr[data-status="ok"]'), 'run with a preview: every figure');
      ok(await g.seen(page, `${el} .qa-fields .qa-section`), 'by section');
      ok(await g.seen(page, `${el} .qa-history tr[data-export]`), 'the recent exports below');
      await page.click(`${el} .qa-terms input:not(:checked)`);
      await page.selectOption(`${el} #qa-template`, 'hahe-programme@1');
      ok(
        await g.until(page, s => !!document.querySelector(s), `${el} .qa-fields tr[data-key^="p3."]`),
        'another template: its figures read again',
      );
      ok(await g.seen(page, `${el} .qa-fields tr[data-status="suppressed"]`), 'a figure about too few people hidden');
      await g.fits(page, 'the export, with a preview', 'qa-preview');

      ok(await g.view(page, el, 'history', '.qa-history tr[data-export]'), 'the history');
      ok((await g.text(page, `${el} .qa-history`)).includes(sum.slice(0, 12)), 'with the checksum');
      await page.click(`${el} .qa-history tr[data-export] .qa-remake`);
      ok(await g.seen(page, `${el} .qa-same.p5-ok`, 15000), 'made again: the same bytes');
      await g.fits(page, 'the history', 'qa-history');
      await page.click(`${el} .qa-history tr[data-export] .qa-again`);
      ok(await g.seen(page, `${el} .qa-steps [data-step="1"][aria-current="step"]`), 'run with this: back to the steps');

      // the templates
      const te = 'noema-inst-qa-templates';
      ok(await g.go(page, '#/inst/qa/templates', `${te} .qa-tile`), 'the templates: a plugin catalogue');
      ok(await g.railIs(page, 'inst:org'), 'the rail shows Organisation (review 1 S2-04)');
      ok((await page.$$eval(`${te} .qa-tile`, l => l.length)) === 2, 'ESG and HAHE');
      await g.fits(page, 'the templates', 'qa-templates');
      await page.fill(`${te} #qa-find`, 'hahe');
      ok(await g.until(page, s => document.querySelectorAll(s).length === 1, `${te} .qa-tile`), 'found by name');
      await page.click(`${te} .qa-tile[data-template="hahe-programme@1"]`);
      ok(await g.seen(page, `${te} .qa-detail .qa-tfield`), 'a tile opens its fields');
      ok(/Gradebook results/.test(await g.text(page, `${te} .qa-detail`)), 'where each figure comes from');
      await g.fits(page, 'a template', 'qa-template');
      await page.click(`${te} .qa-use`);
      ok(
        await g.until(page, s => document.querySelector(s)?.value === 'hahe-programme@1', 'noema-inst-qa-run #qa-template'),
        'exports with it',
      );
      await ctx.close();
    }
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.teacher, hash: '#/inst' });
      ok(!(await g.go(page, '#/inst/qa', 'noema-inst-qa-run .qa-form')), 'a teacher: no QA export');
      await ctx.close();
    }
    stop();
  }

  console.log('— 2 · five languages');
  {
    g.width = 320;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    await C.seedDemoCredentials(fake, uni);
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      const ctx = await sized(320);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst', lang });
      ok(await g.go(page, '#/inst/qa', 'noema-inst-qa-run .qa-check'), `${lang}: the export`);
      await page.click('noema-inst-qa-run .qa-check');
      ok(await g.seen(page, 'noema-inst-qa-run .qa-gap', 15000), `${lang}: the gap check`);
      await g.noKeys(page, `${lang}: the gap check`);
      ok(await g.go(page, '#/inst/qa/templates', 'noema-inst-qa-templates .qa-tile'), `${lang}: the templates`);
      await page.click('noema-inst-qa-templates .qa-tile >> nth=0');
      ok(await g.seen(page, 'noema-inst-qa-templates .qa-tfield'), `${lang}: a template`);
      await g.noKeys(page, `${lang}: a template`);
      if (lang !== 'en') await wait(400).then(() => g.shot(page, `qa-template-${lang}`));
      await ctx.close();
    }
  }

  await browser.close();
  g.end();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
