/* Gate of the graduation and transcript screens of UI-5 (docs/adr/103, docs/adr/101, 102): a university's degree in a real
   browser over noema-api in memory (tests/inst_harness.js; src/composition/inst-fake-university.ts and
   inst-fake-credentials.ts: the BSc in Physics with its rules published for 2026 and a draft changed since, a Certificate
   in Foundations the first learner meets, her saved scenario).
     1 · at 320 and at 1280 px: the rules as nested blocks (a condition edited, saved, a version published) and as the
         table with versions (the draft compared with 2026); the office's transcripts — preview and sign (issued), the
         batch for graduates (a graduate's preview over the page); the learner's degree audit (progress per requirement,
         the map of semesters), what-if (change and compare, kept as a scenario; the saved scenarios) and her transcript
         (the document, signed) — each fits (nothing scrolls sideways) and axe finds no serious or critical violation;
     2 · the words of the rules, the transcripts, the audit and what-if in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_grad.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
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
  const sized = w =>
    browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 720 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });

  for (const w of [320, 1280]) {
    g.width = w;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    const demo = await C.seedDemoCredentials(fake, uni);
    const ana = F.DEMO.learners[0];
    console.log(`— 1 · ${w} px`);

    // the office: the rules and the transcripts
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst' });
      await g.forget(page);
      const re = 'noema-inst-grad-rules';
      ok(await g.go(page, '#/inst/grad', `${re} .gr-tree [data-node="options"]`), 'the rules: nested blocks by default');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) ===
          'Graduation & credentials',
        'Organisation › Graduation & credentials holds them',
      );
      ok(/At least 15 ECTS/.test(await g.text(page, re)), 'the draft: Options at 15 ECTS');
      await g.fits(page, 'the rules, nested blocks', 'grad-rules-blocks');
      await page.click(`${re} [data-node="options"] .gr-edit`);
      ok(await g.seen(page, `${re} .gr-editor input[type="number"]`), 'a condition opens its editor');
      await page.fill(`${re} .gr-editor input[type="number"]`, '20');
      await page.dispatchEvent(`${re} .gr-editor input[type="number"]`, 'change');
      await g.fits(page, 'a condition edited', 'grad-rules-edit');
      await page.click(`${re} .gr-done`);
      await page.click(`${re} .gr-save`);
      ok(
        await g.until(
          page,
          s =>
            /At least 20 ECTS/.test(document.querySelector(s)?.textContent || '') &&
            !document.querySelector(s + ' .gr-save:not([disabled])'),
          re,
        ),
        'saved: Options at 20 ECTS',
      );
      await page.click(`${re} .gr-publish summary`);
      await page.fill(`${re} #gr-year`, '2028');
      await page.dispatchEvent(`${re} #gr-year`, 'change');
      await page.click(`${re} .gr-publish-go`);
      ok(await g.until(page, s => !!document.querySelector(s + ' #gr-ver option[value="2"]'), re), 'published for 2028: a second version');
      ok(await g.view(page, re, 'table', '.gr-table tbody tr'), 'the table and versions');
      ok((await page.$$eval(`${re} .gr-versions > li`, l => l.length)) === 3, 'the draft and two versions on the timeline');
      await page.click(`${re} .gr-versions > li[data-version="2"] .gr-compare`);
      ok(
        await g.until(page, s => /Options/.test(document.querySelector(s)?.textContent || ''), `${re} .gr-changes`),
        '2028 compared with 2026: Options changed',
      );
      await g.fits(page, 'the rules, table and versions', 'grad-rules-table');
      await ctx.close();
    }

    // the office's registrar (staff) keeps the rules and previews transcripts too — the owner's "(staff)", built as
    // recommended while their answer is pending (docs/adr/102); the rail still shows Organisation (review 1 S2-03, S2-04)
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: U.DEMO_UNI.registrar, hash: '#/inst' });
      ok(await g.go(page, '#/inst/grad', 'noema-inst-grad-rules .gr-tree'), 'the rules, as the registrar');
      ok(await g.railIs(page, 'inst:org'), 'the rail shows Organisation');
      ok(!!(await page.$('noema-inst-area nav.ia-sub a[href="#/inst/grad/transcripts"]')), 'Transcripts among the registrar’s pages');
      ok(await g.go(page, '#/inst/grad/transcripts', 'noema-inst-grad-transcripts .p5-doc tbody tr'), 'the registrar previews a transcript');
      await ctx.close();
    }

    // a manager previews and issues the transcripts
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst' });
      await g.forget(page);
      const te = 'noema-inst-grad-transcripts';
      ok(await g.go(page, '#/inst/grad/transcripts', `${te} #gt-prog`), 'the transcripts');
      ok(await g.railIs(page, 'inst:org'), 'the rail shows Organisation on a nested page');
      await page.selectOption(`${te} #gt-prog`, demo.certProgramme);
      ok(await g.seen(page, `${te} .p5-doc tbody tr`, 15000), 'preview and sign: the transcript as it prints');
      ok(/Ana Pappa/.test(await g.text(page, `${te} .p5-doc`)), 'the ready graduate first: Ana');
      await g.fits(page, 'the transcripts, preview and sign', 'grad-transcripts-sign');
      await page.click(`${te} .gt-issue`);
      ok(await g.seen(page, `${te} .gt-issued li[data-state="valid"]`, 15000), 'issued and signed: it is listed, valid');
      // review 2 S2-R2-03 / S1-R2-06: issuing again replaces it; a valid one is revoked from its row
      ok(await g.seen(page, `${te} .gt-replaces input:checked`, 15000), 'issuing again offers “Replaces the transcript of …”, ticked');
      await page.click(`${te} .gt-issue`);
      ok(
        await g.until(
          page,
          s =>
            document.querySelectorAll(s + ' li[data-state="revoked"]').length === 1 &&
            document.querySelectorAll(s + ' li[data-state="valid"]').length === 1,
          `${te} .gt-issued`,
        ),
        'the second replaces the first: one valid, one replaced',
      );
      ok(/Replaced by the transcript of/.test(await g.text(page, `${te} .gt-issued li[data-state="revoked"]`)), 'the replaced one says by which');
      await page.click(`${te} .gt-issued li[data-state="valid"] .gt-revoke`);
      ok(await g.seen(page, `${te} .gt-revoke-form #gt-reason`), 'Revoke opens its form on the row');
      await page.selectOption(`${te} #gt-reason`, 'withdrawn');
      await page.fill(`${te} #gt-note`, 'Left the programme');
      await g.fits(page, 'a transcript, the revoke form', 'grad-transcripts-revoke');
      await page.click(`${te} .gt-revoke-go`);
      ok(
        await g.until(page, s => document.querySelectorAll(s + ' li[data-state="revoked"]').length === 2, `${te} .gt-issued`),
        'revoked: both revoked now, nothing offered as valid',
      );
      const issuedNow = (await fake.client(F.DEMO.owner).credPreviewTranscript({ tenantId: uni.tenantId, personId: ana })).issued ?? [];
      const firstTr = issuedNow.find(x => x.supersededBy);
      const secondTr = issuedNow.find(x => x.id === firstTr?.supersededBy);
      ok(
        issuedNow.length === 2 && !!secondTr && firstTr.revokeReason === 'replaced' && secondTr.revokeReason === 'withdrawn',
        'the server: the first replaced by the second, the second withdrawn',
      );
      await page.click(`${te} .gt-issue`);
      ok(
        await g.until(page, s => document.querySelectorAll(s + ' li[data-state="valid"]').length === 1, `${te} .gt-issued`),
        'issued again: a third, valid',
      );
      ok(await g.view(page, te, 'batch', '.gt-batch [data-person]'), 'the batch for graduates');
      ok((await page.$$eval(`${te} .gt-batch input[type="checkbox"]:disabled`, l => l.length)) === 3, 'three not ready, their tick off');
      await g.fits(page, 'the transcripts, batch', 'grad-transcripts-batch');
      await page.click(`${te} .gt-batch [data-person="${ana}"] .gt-open`);
      ok(await g.seen(page, 'noema-dialog[open] .p5-doc tbody tr', 15000), 'a graduate opens their preview over the page');
      // the dialog scrolls inside: bring its last button into view, as a person would, before axe measures targets
      await page.locator('noema-dialog[open] .gt-pdf').last().scrollIntoViewIfNeeded();
      await g.axe(page, 'a graduate’s preview', 'noema-dialog[open]');
      await g.shot(page, 'grad-transcripts-preview');
      await page.keyboard.press('Escape');
      await ctx.close();
    }

    // the learner: the audit, what-if, the transcript
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: ana, hash: '#/inst' });
      await g.forget(page);
      const ae = 'noema-inst-grad-audit';
      ok(await g.go(page, '#/inst/grad/audit', `${ae} .gr-reqs .p5-bar`), 'the degree audit: progress per requirement');
      ok(
        /Compulsory courses/.test(await g.text(page, ae)) && /238 ECTS left/.test(await g.text(page, ae)),
        'its requirements and the ECTS left',
      );
      await g.fits(page, 'the audit, progress', 'grad-audit-progress');
      ok(await g.view(page, ae, 'map', '.gr-map [data-semester]'), 'the map of semesters');
      ok((await page.$$eval(`${ae} .gr-map [data-state="done"]`, l => l.length)) >= 2, 'the courses passed ticked');
      await g.fits(page, 'the audit, map', 'grad-audit-map');

      const we = 'noema-inst-grad-whatif';
      ok(await g.go(page, '#/inst/grad/whatif', `${we} .gw-result`), 'what-if: now and after side by side');
      await page.click(`${we} .gw-course[data-course="PHY102"]`);
      ok(
        await g.until(page, s => /232 ECTS left/.test(document.querySelector(s)?.textContent || ''), `${we} .gw-after`),
        'with Waves and Optics planned: 232 ECTS left after',
      );
      await page.fill(`${we} #gw-name`, 'Optics next');
      await page.click(`${we} .gw-keep`);
      await g.fits(page, 'what-if, change and compare', 'grad-whatif-compare');
      ok(await g.view(page, we, 'scenarios', '.gw-card[data-scenario="Optics next"]'), 'the saved scenarios: the new one kept');
      ok(!!(await page.$(`${we} .gw-card[data-scenario="With Numerical Methods"]`)), 'and the one kept before');
      await g.fits(page, 'what-if, saved scenarios', 'grad-whatif-scenarios');

      // review 2 S2-R2-04: two programmes — the page is of one at a time, and offers only its own valid transcript
      const me = 'noema-inst-grad-transcript';
      ok(await g.go(page, '#/inst/grad/transcript', `${me} .p5-doc tbody tr`), 'my transcript: the document');
      ok(!!(await page.$(`${me} #gm-prog`)), 'two programmes: a picker');
      ok(
        !(await page.$(`${me} .gm-pdf`)) && !!(await page.$(`${me} .gm-copy`)),
        'the BSc has no transcript issued: a preview copy, never the certificate’s',
      );
      await page.selectOption(`${me} #gm-prog`, demo.certProgramme);
      ok(await g.seen(page, `${me} .gm-pdf`, 15000), 'the certificate programme: Download PDF and Share link');
      const valid = ((await fake.client(ana).credPreviewTranscript({ tenantId: uni.tenantId })).issued ?? []).find(
        x => x.programmeId === demo.certProgramme && !x.revokedAt,
      );
      ok((await page.getAttribute(`${me} .gm-signed`, 'data-transcript')) === valid?.id, 'of its valid transcript, not a revoked one');
      ok((await page.$$(`${me} .gm-revoked li`)).length === 2, 'the two revoked ones listed as no longer valid');
      await g.fits(page, 'my transcript', 'grad-transcript');
      await ctx.close();
    }

    // review 2 S2-R2-10: the check of a replaced transcript leads to the one that replaces it
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: null, hash: '#/' });
      const all = (await fake.client(ana).credPreviewTranscript({ tenantId: uni.tenantId })).issued ?? [];
      const replaced = all.find(x => x.supersededBy);
      ok(
        await g.go(page, `#/check/${replaced?.id}`, 'noema-cred-check .ck-verdict[data-status="revoked"]'),
        'a replaced transcript: revoked',
      );
      ok(/Replaced by a later transcript/.test(await g.text(page, 'noema-cred-check')), 'replaced by a later one');
      ok(
        (await page.getAttribute('noema-cred-check .ck-replaced a', 'href')) === `#/check/${replaced?.supersededBy}`,
        'a link to check the one that replaces it',
      );
      await g.fits(page, 'the check, a replaced transcript', 'grad-check-replaced');
      await ctx.close();
    }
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
      ok(await g.go(page, '#/inst/grad', 'noema-inst-grad-rules .gr-tree [data-node]'), `${lang}: the rules`);
      await g.noKeys(page, `${lang}: the rules`);
      ok(await g.go(page, '#/inst/grad/transcripts', 'noema-inst-grad-transcripts .p5-doc'), `${lang}: the transcripts`);
      await g.noKeys(page, `${lang}: the transcripts`);
      await ctx.close();
      const ctx2 = await sized(320);
      const learner = await openInst(ctx2, url, { fake, person: F.DEMO.learners[0], hash: '#/inst', lang });
      ok(await g.go(learner, '#/inst/grad/audit', 'noema-inst-grad-audit .p5-bar'), `${lang}: the audit`);
      await g.noKeys(learner, `${lang}: the audit`);
      ok(await g.go(learner, '#/inst/grad/whatif', 'noema-inst-grad-whatif .gw-result'), `${lang}: what-if`);
      await g.noKeys(learner, `${lang}: what-if`);
      if (lang !== 'en') await wait(600).then(() => g.shot(learner, `grad-whatif-${lang}`));
      await ctx2.close();
    }
  }

  await browser.close();
  g.end();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
