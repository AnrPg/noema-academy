/* Gate of the certificates and credentials screens of UI-5 (docs/adr/103, docs/adr/104, 105): a university's credentials in a
   real browser over noema-api in memory (tests/inst_harness.js; src/composition/inst-fake-university.ts and
   inst-fake-credentials.ts: the modules' outcomes with the gradebooks' evidence, "Electromagnetism essentials" held for
   review for Ana, "Linear algebra toolkit" awarded automatically to Ben, a Calculus certificate for Ana and one revoked).
     1 · at 320 and at 1280 px: the office's micro-credentials; one's definition — the form from outcomes, the badge preview
         beside, from a module (its outcomes filled in); a new one created; awarding it — automatic with review (Ana's award
         confirmed, the log), who meets it, one student's evidence; certificates — preview then issue, template and batch,
         PDF and digital together (the wallet's offer at once); the credentials issued and one revoked from its page, with a
         reason; the holder's credential (Add to wallet: the QR, the link, the code) and My learning's credentials for life;
         the public check, signed out — valid, revoked, and any credential checked by its code — each fits (nothing scrolls
         sideways) and axe finds no serious or critical violation;
     2 · the words of the screens and the public check in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_cred.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');
const { openInst, routeInst } = require('./inst_harness');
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

    // the office: micro-credentials, awarding, certificates, the issued ones
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst' });
      await g.forget(page);
      const le = 'noema-inst-cred-micros';
      ok(await g.go(page, '#/inst/cred', `${le} .cr-micro[data-micro="${demo.micro}"]`), 'the micro-credentials');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) ===
          'Graduation & credentials',
        'Organisation › Graduation & credentials holds them',
      );
      ok(/1 waiting/.test(await g.text(page, le)), 'Electromagnetism essentials: one waits for review');
      await g.fits(page, 'the micro-credentials', 'cred-micros');

      const de = 'noema-inst-cred-micro';
      await page.click(`${le} .cr-micro[data-micro="${demo.micro}"]`);
      ok(await g.seen(page, `${de} .cm-outcomes [data-outcome] input:checked`, 15000), 'its definition: form from outcomes by default');
      ok((await page.$$eval(`${de} .cm-outcomes input:checked`, l => l.length)) === 2, 'its two outcomes ticked');
      await g.fits(page, 'a definition, the form', 'cred-micro-form');
      ok(await g.view(page, de, 'badge', '.p5-badge'), 'the badge preview beside');
      ok(/Electromagnetism essentials/.test(await g.text(page, `${de} .p5-badge`)), 'the badge as the learner will see it');
      await g.fits(page, 'a definition, the badge beside', 'cred-micro-badge');
      ok(await g.view(page, de, 'source', '.cm-module'), 'from a module or Roadmap: the modules');
      await page.click(`${de} .cm-module[data-course="${uni.courses['MAT201']}"]`);
      ok(
        await g.until(page, s => /LA1/.test(document.querySelector(s)?.textContent || ''), `${de} .cm-outcomes`),
        'MAT201 chosen: its outcomes filled in to trim',
      );
      ok(await g.seen(page, `${de} #cm-roadmap`, 15000), 'the Roadmaps of the classes');
      await g.fits(page, 'a definition, from a module', 'cred-micro-source');

      // a new one, from the form
      ok(await g.go(page, '#/inst/cred/micro/new', `${de} #cm-name`), 'a new micro-credential');
      await page.click(`${de} .ia-views [data-view="form"]`);
      await page.fill(`${de} #cm-name`, 'Linear systems');
      await page.dispatchEvent(`${de} #cm-name`, 'input');
      await page.click(`${de} .cm-outcomes .p5-chk-row:has-text("LA1") input`);
      await page.click(`${de} .cm-save`);
      ok(await g.until(page, () => /#\/inst\/cred\/micro\/mc_/.test(location.hash)), 'created: its page opens');

      // awarding: automatic with review — in a university of more than one page of learners (review 2 S2-R2-07: the
      // candidates are read page after page, and Check now sweeps every page)
      const t0 = fake.now();
      await fake.store.transact(F.DEMO.owner, async tx => {
        for (let i = 0; i < 120; i++)
          await tx.tenancy.addMembership({
            tenantId: uni.tenantId,
            personId: `3f2c9e1a-0b7d-4c55-8e21-${String(700000000000 + i)}`,
            roles: ['learner'],
            status: 'active',
            createdAt: t0 + i,
            updatedAt: t0 + i,
          });
      });
      const calls = [];
      page.on('request', r => {
        const m = /\/v1\/cred\/(list-micro|award-micro)/.exec(r.url());
        if (m) calls.push(m[1] + ' ' + decodeURIComponent(r.url()) + ' ' + (r.postData() || ''));
      });
      const ae = 'noema-inst-cred-award';
      ok(await g.go(page, `#/inst/cred/micro/${demo.micro}/award`, `${ae} .cr-held [data-award]`), 'awarding: Ana waits for review');
      ok(
        calls.some(c => c.startsWith('list-micro') && /"candidates":true/.test(c) && /"after":"/.test(c)),
        'more than 100 learners: the second page of candidates is read too',
      );
      ok(await g.railIs(page, 'inst:org'), 'the rail shows Organisation on a nested page (review 1 S2-04)');
      ok((await page.$eval(`${ae} .cr-auto-switch`, b => b.getAttribute('aria-checked'))) === 'true', 'award automatically: on');
      await g.fits(page, 'awarding, automatic with review', 'cred-award-review');
      await page.click(`${ae} .cr-held .cr-confirm-one`);
      ok(await g.until(page, s => !document.querySelector(s + ' .cr-held'), ae), 'confirmed: nobody waits');
      calls.length = 0;
      await page.click(`${ae} .cr-sweep`);
      ok(
        await g.until(page, () => /Every learner checked/.test(document.body.textContent || '')),
        'Check now: every page swept, then the whole named',
      );
      const sweeps = calls.filter(c => c.startsWith('award-micro') && /"sweep"/.test(c));
      ok(sweeps.length === 2 && /"after":"/.test(sweeps[1] || ''), `the sweep followed next: ${sweeps.length} pages`);
      ok(await g.seen(page, `${ae} .cr-log li[data-state="issued"]`), 'the log: awarded');
      ok(await g.view(page, ae, 'meets', '.cr-nearly, .cr-ready, p'), 'who meets it');
      await g.fits(page, 'awarding, who meets it', 'cred-award-meets');
      ok(await g.view(page, ae, 'evidence', '.cr-evidence [data-index]'), 'one student’s evidence');
      ok(!(await page.$(`${ae} select#cr-person`)) && !!(await page.$(`${ae} input#cr-person[type="search"]`)), 'the learner found by name (review 2 S2-R2-09)');
      ok(/mean 90%/.test(await g.text(page, `${ae} .cr-evidence`)), 'the gradebook’s mean against the threshold');
      await g.fits(page, 'awarding, one student’s evidence', 'cred-award-evidence');

      // certificates
      const ce = 'noema-inst-cred-certificates';
      ok(await g.go(page, '#/inst/cred/certificates', `${ce} #cc-person`), 'certificates: preview, then issue');
      ok(!(await page.$(`${ce} select#cc-person`)), 'no list of every learner: they are found by name (review 2 S2-R2-09)');
      await page.fill(`${ce} #cc-person`, 'Ana');
      ok(
        await g.until(page, s => document.querySelectorAll(s).length === 1, `${ce} .p5-found-one`),
        'typing “Ana” finds one learner',
      );
      await page.click(`${ce} .p5-found-one[data-person="${ana}"]`);
      ok(await g.seen(page, `${ce} .p5-cert`, 15000), 'picked: her certificate’s preview');
      await page.selectOption(`${ce} #cc-for`, uni.courses['MAT101']);
      ok(
        await g.until(page, s => /Calculus/.test(document.querySelector(s)?.textContent || ''), `${ce} .p5-cert`),
        'the preview follows the course',
      );
      await g.fits(page, 'certificates, preview', 'cred-certificates-preview');
      await page.click(`${ce} .cc-issue`);
      ok(await g.seen(page, `${ce} .cc-done .p5-cred`, 15000), 'issued and signed: its card');
      ok(await g.view(page, ce, 'batch', '.cc-people [data-person]'), 'template and batch');
      await page.selectOption(`${ce} #cc-kind`, 'micro');
      ok(await g.seen(page, `${ce} .cc-add-ready`, 15000), 'a micro-credential: add everyone who meets it');
      await page.click(`${ce} .cc-add-ready`);
      ok(await g.seen(page, `${ce} .cc-batch [data-person] .ia-pill`, 15000), 'in the batch, each Ready');
      await g.fits(page, 'certificates, template and batch', 'cred-certificates-batch');
      ok(await g.view(page, ce, 'together', '.cc-give'), 'PDF and digital together');
      await page.selectOption(`${ce} #cc-kind`, 'course');
      await page.selectOption(`${ce} #cc-for`, uni.courses['PHY101']);
      await page.click(`${ce} .cc-issue-together`);
      ok(await g.seen(page, `${ce} .p5-offer .p5-qr svg`, 15000), 'issued with the wallet’s offer: its QR');
      await g.fits(page, 'certificates, PDF and digital together', 'cred-certificates-together');

      // issued, and one revoked from its page
      const ie = 'noema-inst-cred-issued';
      ok(await g.go(page, `#/inst/cred/issued?person=${ana}`, `${ie} .cr-cred[data-credential="${demo.credential}"]`), 'issued: Ana’s certificates');
      await g.fits(page, 'the credentials issued', 'cred-issued');
      await page.click(`${ie} .cr-cred[data-credential="${demo.credential}"]`);
      const re = 'noema-inst-cred-credential';
      ok(await g.seen(page, `${re} .p5-facts`, 15000), 'a credential: its facts');
      await page.click(`${re} .cr-revoke`);
      ok(await g.seen(page, `${re} .cr-revoke-form #cr-reason`), 'Revoke opens its form');
      await page.selectOption(`${re} #cr-reason`, 'replaced');
      await page.fill(`${re} #cr-note`, 'A new one issued');
      await g.fits(page, 'revoking, the form', 'cred-revoke-form');
      await page.click(`${re} .cr-revoke-go`);
      ok(await g.seen(page, `${re} .p5-verdict.p5-bad`, 15000), 'revoked: said at the top, with the reason');
      await g.fits(page, 'a credential, revoked', 'cred-credential');
      await ctx.close();
    }

    // the holder: one credential, and every one in My learning
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: ana, hash: '#/inst' });
      await g.forget(page);
      const me = 'noema-inst-cred-mine';
      // the office revoked her first Calculus certificate above: one issued since is valid
      const mine = (await fake.client(ana).credVerifyCertificate({ mine: true })).credentials.find(c => c.status === 'valid');
      ok(await g.go(page, `#/inst/grades/credentials/${mine.id}`, `${me} .p5-cred`), 'my credential, in Grades');
      await page.click(`${me} .cr-add-wallet`);
      ok(await g.seen(page, `${me} .p5-offer .p5-qr svg`, 15000), 'Add to wallet: the QR to scan');
      ok(
        /^openid-credential-offer:/.test((await page.$eval(`${me} .cr-wallet-open`, a => a.getAttribute('href'))) || ''),
        'and the link for a wallet on this phone',
      );
      ok(!!(await page.$(`${me} .cr-txcode`)), 'and the code to type');
      await g.fits(page, 'my credential, the wallet’s offer', 'cred-mine');
      ok(await g.go(page, '#/credentials', 'noema-cred-wallet .cr-wallet-list li'), 'My learning: my credentials for life');
      ok(/Demo University/.test(await g.text(page, 'noema-cred-wallet')), 'grouped by issuer');
      await g.fits(page, 'my credentials for life', 'cred-wallet');
      ok(await g.go(page, '#/progress', '.ns-cred-link'), 'Progress links to them');
      await ctx.close();
    }

    // anyone, signed out: the public check
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: null, hash: '#/' });
      await g.forget(page);
      const ke = 'noema-cred-check';
      ok(await g.go(page, `#/check/${demo.revoked}`, `${ke} .ck-verdict[data-status="revoked"]`), 'a revoked one: the answer first');
      ok(/Issued in error/.test(await g.text(page, ke)), 'when and why');
      await g.fits(page, 'the check, revoked', 'cred-check-revoked');
      const valid = (await fake.client(ana).credVerifyCertificate({ mine: true })).credentials.find(c => c.status === 'valid');
      ok(await g.go(page, `#/check/${valid.id}`, `${ke} .ck-verdict[data-status="valid"]`), 'a valid one');
      ok(/A\. P\./.test(await g.text(page, `${ke} .ck-facts`)), 'only the holder’s initials');
      await g.fits(page, 'the check, valid', 'cred-check-valid');
      ok(await g.view(page, ke, 'any', '#ck-code'), 'check any credential');
      await page.fill(`${ke} #ck-code`, demo.revoked);
      await page.fill(`${ke} #ck-name`, 'Ben Ioannou');
      await page.click(`${ke} .ck-go`);
      ok(await g.seen(page, `${ke} .ck-verdict[data-status="revoked"]`, 15000), 'by its code: revoked');
      ok(/Matches/.test(await g.text(page, `${ke} .ck-facts`)), 'the name given matches');
      await g.fits(page, 'the check, any credential', 'cred-check-any');
      await ctx.close();
    }

    // a first-time visitor who scans the QR code: a fresh browser, no account set up, no first-time questions answered —
    // the answer first, with the app's name alone above it (review 1 S2-01)
    {
      const ctx = await sized(w);
      await routeInst(ctx, { fake });
      // the app as it ships (tests/run_e2e.sh's config.js keeps the classic start and no first-time questions without it)
      await ctx.addInitScript(() => localStorage.setItem('noema-test:newUI', '1'));
      const page = await ctx.newPage();
      await page.goto(`${url}#/check/${demo.revoked}`);
      ok(await g.seen(page, 'noema-cred-check .ck-verdict[data-status="revoked"]', 30000), 'a fresh visitor: the verdict');
      await wait(1500); // the first-time questions would come by now
      const seen = await page.evaluate(() => {
        const shown = sel => [...document.querySelectorAll(sel)].some(e => e.getClientRects().length > 0);
        return {
          dialog: shown('noema-onboarding, [role="dialog"], dialog[open], noema-dialog[open]'),
          tabs: shown('.ns-tabs .ns-tab'),
          tutor: shown('#ns-fab, .ns-brand'),
          buttons: shown('#ns-find, #bellbtn, #ns-topme, .ns-railme'),
          name: shown('.ns-openname'),
        };
      });
      ok(!seen.dialog, 'no dialog over the answer');
      ok(!seen.tabs && !seen.tutor && !seen.buttons, 'no tabs, no tutor, no buttons of the app');
      ok(seen.name, 'the app’s name above it');
      await g.fits(page, 'the check, a fresh visitor', 'cred-check-fresh');
      // going into the app afterwards asks the first-time questions there
      await page.evaluate(() => {
        location.hash = '#/';
      });
      ok(await g.seen(page, 'noema-onboarding .ns-onb', 15000), 'the first-time questions wait for the app itself');
      await ctx.close();
    }

    // review 2 S2-R2-01: for life — after Ana leaves the university, her PDF still comes from My learning
    {
      // her transcript, issued before she leaves, sits beside her credentials (docs/adr/102)
      const prog = (await fake.client(ana).credCheckProgress({ tenantId: uni.tenantId })).audits[0].programmeId;
      const tr = (
        await fake.client(F.DEMO.owner).credIssueTranscript(
          { tenantId: uni.tenantId, programmeId: prog, personIds: [ana], language: 'en' },
          { idempotencyKey: 'wallet-transcript' },
        )
      ).transcripts[0];
      await fake.store.transact(F.DEMO.owner, tx => tx.tenancy.endMembership(uni.tenantId, ana, fake.now()));
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: ana, hash: '#/credentials' });
      ok(await g.go(page, '#/credentials', 'noema-cred-wallet .cr-wallet-list li .cr-mine-pdf'), 'after leaving: my credentials, each with its PDF');
      const tsel = `noema-cred-wallet .cr-wallet-list li:has([data-transcript="${tr.id}"])`;
      ok(!!(await page.$(`${tsel} .cr-mine-pdf`)) && !!(await page.$(`${tsel} .cr-share`)), 'after leaving: my transcript too, with its PDF and Share');
      const [tdl] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
        page.click(`${tsel} .cr-mine-pdf`),
      ]);
      ok(!!tdl && tdl.suggestedFilename() === `${tr.id}.pdf`, 'after leaving: the transcript’s signed PDF downloads');
      await g.fits(page, 'my credentials and transcript, after leaving', 'cred-wallet-transcript');
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
        page.click('noema-cred-wallet .cr-wallet-list li .cr-mine-pdf'),
      ]);
      ok(!!dl && /\.pdf$/.test(dl.suggestedFilename()), 'after leaving: the PDF downloads (' + (dl ? dl.suggestedFilename() : 'none') + ')');
      ok(!(await page.$('noema-cred-wallet .ia-err')), 'after leaving: no refusal');
      await ctx.close();
    }
  }

  console.log('— 2 · five languages');
  {
    g.width = 320;
    const fake = F.fakeInstitutions();
    const uni = await U.seedDemoUniversity(fake);
    const demo = await C.seedDemoCredentials(fake, uni);
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      const ctx = await sized(320);
      const page = await openInst(ctx, url, { fake, person: F.DEMO.owner, hash: '#/inst', lang });
      ok(await g.go(page, '#/inst/cred', 'noema-inst-cred-micros .cr-micro'), `${lang}: the micro-credentials`);
      await g.noKeys(page, `${lang}: the micro-credentials`);
      ok(await g.go(page, `#/inst/cred/micro/${demo.micro}`, 'noema-inst-cred-micro .cm-outcomes'), `${lang}: a definition`);
      await g.noKeys(page, `${lang}: a definition`);
      ok(await g.go(page, `#/inst/cred/micro/${demo.micro}/award`, 'noema-inst-cred-award .cr-held'), `${lang}: awarding`);
      await g.noKeys(page, `${lang}: awarding`);
      ok(
        await g.go(page, `#/inst/cred/certificates?person=${F.DEMO.learners[0]}`, 'noema-inst-cred-certificates .p5-cert'),
        `${lang}: certificates`,
      );
      await g.noKeys(page, `${lang}: certificates`);
      ok(await g.go(page, `#/inst/cred/credential/${demo.revoked}`, 'noema-inst-cred-credential .p5-facts'), `${lang}: a credential`);
      await g.noKeys(page, `${lang}: a credential`);
      ok(await g.go(page, `#/check/${demo.revoked}`, 'noema-cred-check .ck-verdict'), `${lang}: the public check`);
      await g.noKeys(page, `${lang}: the public check`);
      if (lang !== 'en') await wait(600).then(() => g.shot(page, `cred-check-${lang}`));
      await ctx.close();
    }
  }

  await browser.close();
  g.end();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
