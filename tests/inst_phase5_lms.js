/* Gate of the LMS screens of UI-5 (docs/adr/103, docs/adr/092): the learning platforms in a real browser over noema-api in
   memory (tests/inst_harness.js) with a fake platform behind it (src/composition/inst-fake-lms.ts: Moodle linked to the
   demo school's class, its course's members, a line item with grades sent, waiting and refused, two launches waiting).
     1 · at 320 and at 1280 px: the platforms (a card each, its four services, amber or red where something needs a look);
         connecting one in Moodle's own words (any step at any time, the usual addresses filled, what is missing named,
         saved); changing it (opens at "Paste back" with its values); a class's list (compare then Apply, automatic with
         its log, people with their source); the gradebook's marks with Send again; #/lti taking the handed-over session
         out of the address, then the learner's welcome the first time; a teacher's pick with its preview, Add sending the
         signed answer to the platform's form — each fits (nothing scrolls sideways) and axe finds no serious or critical
         violation (WCAG 2.2 AA);
     2 · the words of the platforms page, the steps, the class list and the pick in en, el, ru, de, fr: no key shown.
   Usage: node tests/inst_phase5_lms.js [prepared-repo-dir]   SHOTS=<dir>: screenshots at 320 and 1280 px (scale 2) */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0,
  n = 0;
const ok = (c, m) => {
  n++;
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};

async function axe(page, what) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await wait(600);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad)
    console.log(
      `     ${v.id} (${v.impact}): ${v.nodes
        .slice(0, 3)
        .map(x => x.target.join(' '))
        .join(' | ')} — ${v.help}`,
    );
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page =>
  page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > w + 1) return false;
    return [
      ...document.querySelectorAll(
        'noema-inst-area .ia-outlet select, noema-inst-area .ia-outlet input, noema-inst-area .ia-outlet button, noema-inst-area .ia-outlet code',
      ),
    ].every(e => e.getBoundingClientRect().right <= w + 1);
  });
let width = 320;
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${width}-${name}.png`), fullPage: true });
  }
};
const go = async (page, hash, sel) => {
  await page.evaluate(h => {
    location.hash = h;
  }, hash);
  return page.waitForSelector(sel, { timeout: 20000 }).then(
    () => true,
    () => false,
  );
};
const until = (page, f, arg) =>
  page.waitForFunction(f, arg, { timeout: 15000 }).then(
    () => true,
    () => false,
  );
const text = (page, sel = 'main') => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' '));
/** the screen fits at this width and passes axe; its picture */
async function fits(page, what, name) {
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, name);
}
const noKeys = async (page, what) => {
  const t = await text(page);
  const keys = t.match(/inst\.(lms|lti)\.[a-zA-Z.]+/g);
  ok(!keys, `${what}: no key shown${keys ? ' — ' + keys.slice(0, 3).join(', ') : ''}`);
};

(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const L = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake-lms.ts')).href);
  const browser = await chromium.launch();
  const sized = w => browser.newContext({ viewport: { width: w, height: w > 600 ? 900 : 720 }, deviceScaleFactor: SHOTS ? 2 : 1 });

  for (const w of [320, 1280]) {
    width = w;
    const fake = F.fakeInstitutions();
    const demo = await F.seedDemoSchool(fake);
    const lms = await L.seedDemoLms(fake, demo);
    const P = demo.people;
    const T = demo.school.id;
    console.log(`— 1 · ${w} px`);

    // the owner: the platforms, connecting one, changing one
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.owner, hash: '#/inst' });
      ok(await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]'), 'the platforms: a card for Moodle');
      ok((await page.$$('noema-inst-lms-home [data-platform] [data-svc]')).length === 4, 'the card has its four services');
      ok(!!(await page.$('noema-inst-lms-home [data-svc="grades"][data-level="bad"]')), 'grades back: a refused grade shows red');
      ok(/Moodle · moodle\.demo-school\.test/.test(await text(page)), 'the platform is named by its kind and host');
      ok(
        (await page.$eval('noema-inst-area #ia-subgroup', s => s.selectedOptions[0]?.textContent.trim()).catch(() => '')) === 'Setup',
        'Organisation › Setup holds it (the group chosen)',
      );
      await fits(page, 'the platforms', 'lms-home');

      ok(await go(page, '#/inst/lms/connect', 'noema-inst-lms-connect .lm-steps'), 'connect: the steps');
      await fits(page, 'connect, step 1', 'lms-connect-1');
      await page.click('noema-inst-lms-connect [data-kind="moodle"]');
      ok(
        await until(page, () => !!document.querySelector('noema-inst-lms-connect .lm-step[data-step="copy"] .lm-copy')),
        'picking Moodle opens “Copy to it”',
      );
      ok(/Site administration › Plugins/.test(await text(page)), 'where to click, in Moodle’s words');
      await fits(page, 'connect, copy to Moodle', 'lms-connect-2');
      await page.click('noema-inst-lms-connect [data-step="save"]');
      ok(
        await until(page, () => document.querySelectorAll('noema-inst-lms-connect .lm-step[data-step="save"] .lm-warn').length === 6),
        'any step at any time: “Save” at once names the six missing fields',
      );
      await page.click('noema-inst-lms-connect .lm-steps [data-step="paste"]');
      await page.waitForSelector('noema-inst-lms-connect #lm-f-issuer', { timeout: 5000 });
      ok(/Platform ID/.test(await text(page, 'noema-inst-lms-connect label[for="lm-f-issuer"]')), 'each field named as Moodle names it');
      await page.fill('noema-inst-lms-connect #lm-f-issuer', 'https://moodle.uni.test');
      await page.click('noema-inst-lms-connect button:has-text("Fill in the usual addresses")');
      ok(
        (await page.inputValue('noema-inst-lms-connect #lm-f-authTokenUrl')) === 'https://moodle.uni.test/mod/lti/token.php',
        'the usual addresses filled from the issuer',
      );
      await page.fill('noema-inst-lms-connect #lm-f-clientId', 'abc123');
      await page.fill('noema-inst-lms-connect #lm-f-deploymentIds', '7, 8');
      await fits(page, 'connect, paste back', 'lms-connect-3');
      await page.click('noema-inst-lms-connect .lm-steps [data-step="save"]');
      await page.waitForSelector('noema-inst-lms-connect .lm-save', { timeout: 5000 });
      await fits(page, 'connect, check and save', 'lms-connect-4');
      await page.click('noema-inst-lms-connect .lm-save');
      ok(
        await until(page, () => /is connected/.test(document.querySelector('noema-inst-lms-connect')?.textContent || '')),
        'saved: Moodle is connected, with what comes next',
      );
      // back to "Paste back", a field fixed: Save again, and the server keeps the change (review 1 S2-14)
      await page.click('noema-inst-lms-connect .lm-steps [data-step="paste"]');
      await page.fill('noema-inst-lms-connect #lm-f-deploymentIds', '7, 8, 9');
      await page.click('noema-inst-lms-connect .lm-steps [data-step="save"]');
      ok(await until(page, () => !!document.querySelector('noema-inst-lms-connect .lm-save')), 'a change after saving: Save again');
      await page.click('noema-inst-lms-connect .lm-save');
      ok(
        await until(page, () => /is connected/.test(document.querySelector('noema-inst-lms-connect')?.textContent || '')),
        'saved again',
      );
      const list = await fake.client(P.owner).integListLtiPlatforms({ tenantId: T });
      const made = list.platforms.find(p => p.issuer === 'https://moodle.uni.test');
      ok(!!made && made.deploymentIds.join() === '7,8,9' && made.clientId === 'abc123', 'the server keeps it, with its three deployments');
      ok(
        (await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]')) &&
          (await until(page, () => document.querySelectorAll('noema-inst-lms-home [data-platform]').length === 2)),
        'the platforms: two cards now',
      );
      ok(
        await go(page, `#/inst/lms/connect?platform=${lms.platformId}`, 'noema-inst-lms-connect #lm-f-issuer'),
        'Edit opens at “Paste back”',
      );
      ok((await page.inputValue('noema-inst-lms-connect #lm-f-issuer')) === L.DEMO_LMS.issuer, 'with the platform’s values');
      await ctx.close();
    }

    // the teacher: the class list, the gradebook's marks
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      const cl = 'noema-inst-lms-classlist';
      await page.evaluate(() => localStorage.removeItem('noema-inst:view:lms.classlist'));
      ok(await go(page, `#/inst/lms/class/${demo.classId}`, `${cl} .lm-apply`), 'the class list: compare first');
      ok(/2 join/.test(await text(page, cl)) && /1 leaves/.test(await text(page, cl)), 'two join, one leaves (gone from the course)');
      ok(/Dan Kostas/.test(await text(page, cl)), 'each by the name the teacher may see');
      await fits(page, 'the class list, compare', 'lms-classlist-compare');
      await page.click(`${cl} .lm-apply`);
      ok(await until(page, s => /Everyone matches/.test(document.querySelector(s)?.textContent || ''), cl), 'Apply: everyone matches now');
      const space = await fake.client(P.teacher).classGetSpace({ tenantId: T, classId: demo.classId });
      ok(
        space.members.some(m => m.personId === L.DEMO_LMS.joiner) && !space.members.some(m => m.personId === P.learners[3]),
        'the server: the joiner is in the class, the one who left is not',
      );
      await page.click(`${cl} [data-view="auto"]`);
      await page.waitForSelector(`${cl} #lm-auto`, { timeout: 5000 });
      const at = await page.$$eval(`${cl} .lm-log li`, l => l.map(e => Number(e.dataset.at)));
      ok(at.length === 3, 'automatic: the log of three syncs');
      ok(at.every((x, i) => i === 0 || at[i - 1] >= x), 'newest first: the sync just applied at the top (review 1 S2-09)');
      await page.click(`${cl} #lm-auto`);
      ok(
        await until(page, s => document.querySelector(s)?.checked === true, `${cl} #lm-auto`),
        'the switch: the list follows the platform',
      );
      ok(
        (await fake.client(P.teacher).integLtiClassStatus({ tenantId: T, classId: demo.classId })).rosterSync === true,
        'the server keeps it on',
      );
      await fits(page, 'the class list, automatic', 'lms-classlist-auto');
      await page.click(`${cl} [data-view="people"]`);
      ok(await until(page, s => !!document.querySelector(s), `${cl} .lm-src-both`), 'people: grouped by where they come from');
      ok(
        !!(await page.$(`${cl} .lm-src-noema`)) && !!(await page.$(`${cl} .lm-src-lms`)),
        'in Noema only, and on the platform not yet in Noema',
      );
      await fits(page, 'the class list, people', 'lms-classlist-people');
      ok(
        (await go(page, '#/inst', 'noema-inst-home')) && (await go(page, `#/inst/lms/class/${demo.classId}`, `${cl} .lm-src-both`)),
        'the view chosen is kept on this device',
      );

      ok(
        await go(page, `#/inst/grades/class/${demo.classId}`, '.lm-marks .lm-resend'),
        'the gradebook: grades back to Moodle, Send again for the refused one',
      );
      ok(
        !!(await page.$('[data-learner] [data-mark="sent"]')) &&
          !!(await page.$('[data-learner] [data-mark="failed"]')) &&
          !!(await page.$('[data-learner] [data-mark="waiting"]')),
        'marks beside the learners: sent, waiting, refused',
      );
      await fits(page, 'the gradebook with its marks', 'lms-gradebook-marks');
      await page.click('.lm-marks .lm-resend');
      ok(await until(page, () => !document.querySelector('.lm-marks .lm-resend')), 'Send again: the refused grade waits again');
      await ctx.close();
    }

    // a learner's first launch, through #/lti
    {
      const ctx = await sized(w);
      const page = await openInst(ctx, url, { fake, person: L.DEMO_LMS.newcomer, hash: '#/inst' });
      await page.evaluate(() => {
        window.NoemaCore.cloud.adoptSession = t => {
          window.__adopted = t;
          return Promise.resolve();
        };
      });
      await page.evaluate(
        ([t, l]) => {
          location.hash = `#/lti?tenant=${t}&launch=${l}&access_token=AT&refresh_token=RT-secret&expires_at=1&token_type=bearer`;
        },
        [T, lms.learnerLaunch],
      );
      ok(
        await page.waitForSelector('noema-inst-lms-launch .lm-welcome', { timeout: 20000 }).then(
          () => true,
          () => false,
        ),
        '#/lti opens the launch: a welcome, the first time',
      );
      ok((await page.evaluate(() => window.__adopted)) === 'RT-secret', 'the handed-over session is adopted');
      ok(!(await page.evaluate(() => location.href)).includes('RT-secret'), 'the tokens left the address');
      ok(/Back to the course/.test(await text(page, 'noema-inst-lms-launch')), 'Back to the course');
      await fits(page, 'the welcome', 'lms-launch-welcome');
      await page.click('noema-inst-lms-launch .lm-start');
      ok(
        await page.waitForSelector('noema-inst-class-space', { timeout: 20000 }).then(
          () => true,
          () => false,
        ),
        'Start opens the class',
      );
      await ctx.close();
    }

    // a teacher's pick of content
    {
      const ctx = await sized(w);
      let posted = '';
      await ctx.route(/deep-link-return/, async route => {
        posted = route.request().postData() || '';
        await route.fulfill({ status: 200, contentType: 'text/html', body: '<p>sent</p>' });
      });
      const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
      const lp = 'noema-inst-lms-launch';
      ok(await go(page, `#/inst/lms/launch?launch=${lms.teacherPick}`, `${lp} .lm-pick`), 'the pick: what can be added');
      ok((await page.$$(`${lp} .lm-pick`)).length === 2, 'the class and its published work');
      await page.click(`${lp} .lm-pick[data-pick="${demo.assignmentId}"]`);
      ok(await until(page, s => /Fractions/.test(document.querySelector(s)?.textContent || ''), `${lp} .lm-preview h2`), 'its preview');
      ok((await page.inputValue(`${lp} #lm-points`)) === '20', 'its points: the work’s');
      await page.click(`${lp} .lm-choose`);
      ok(/Add 1 to Moodle/.test(await text(page, `${lp} .lm-add`)), 'chosen: Add 1 to Moodle');
      await fits(page, 'the pick with its preview', 'lms-pick');
      await page.click(`${lp} .lm-add`);
      ok(await until(page, () => /sent/.test(document.body.textContent || '')), 'Add posts the answer to the platform’s form');
      ok(/^JWT=ey/.test(posted), 'with the signed answer');
      await ctx.close();
    }
  }

  console.log('— 2 · five languages');
  {
    width = 320;
    const fake = F.fakeInstitutions();
    const demo = await F.seedDemoSchool(fake);
    await L.seedDemoLms(fake, demo);
    for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
      const ctx = await sized(320);
      const page = await openInst(ctx, url, { fake, person: demo.people.owner, hash: '#/inst', lang });
      ok(await go(page, '#/inst/lms', 'noema-inst-lms-home [data-platform]'), `${lang}: the platforms`);
      await noKeys(page, `${lang}: the platforms`);
      ok(await go(page, '#/inst/lms/connect', 'noema-inst-lms-connect .lm-steps'), `${lang}: connect`);
      await page.click('noema-inst-lms-connect [data-kind="canvas"]');
      await wait(300);
      await noKeys(page, `${lang}: connect, copy`);
      await page.click('noema-inst-lms-connect .lm-steps [data-step="paste"]');
      await wait(300);
      await noKeys(page, `${lang}: connect, paste`);
      ok(await go(page, `#/inst/lms/class/${demo.classId}`, 'noema-inst-lms-classlist .ia-views'), `${lang}: the class list`);
      await wait(600);
      await noKeys(page, `${lang}: the class list`);
      if (lang !== 'en') await shot(page, `lms-classlist-${lang}`);
      await ctx.close();
    }
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
