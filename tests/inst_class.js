/* Gate of the class area of UI-2 (docs/adr/018, 047, 054; docs/handoff/ui2-screens.md): its screens in a real browser over
   noema-api in memory (tests/inst_harness.js), on the class demo (src/composition/inst-class-seed.ts).
     1 · a teacher at 320 px: my classes, a new class, the class page (a post), invitations (one made), the class picture
         (a lesson planned for the group to teach again) — each fits (nothing scrolls sideways) and axe finds no serious
         or critical violation (WCAG 2.2 AA);
     2 · learners at 320 px: the class page without the teacher's parts, joining a class with a code, what I share and a
         share agreement read and accepted — the same checks;
     3 · the words of the class page, the picture and a share agreement in en, el, ru, de, fr: no key, nothing left in
         English.
   Usage: node tests/inst_class.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look */
const path = require('path'), fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SRC = path.resolve(__dirname, '..', 'src');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };

async function axe(page, what) {
  await wait(1200);
  const res = await new AxeBuilder({ page }).include('main').withTags(TAGS).analyze();
  const bad = res.violations.filter(v => ['serious', 'critical'].includes(v.impact || ''));
  for (const v of bad) console.log(`     ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(x => x.target.join(' ')).join(' | ')} — ${v.help}`);
  ok(!bad.length, `${what}: axe finds no serious or critical violation`);
}
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); } };
const go = async (page, hash, sel) => {
  await page.evaluate(h => { location.hash = h; }, hash);
  return page.waitForSelector(sel, { timeout: 20000 }).then(() => true, () => false);
};
/** a screen opened, fits at this width and passes axe */
async function check(page, hash, sel, what) {
  ok(await go(page, hash, sel), `${what}: drawn`);
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, what.replace(/[^a-z0-9]+/gi, '-'));
}
const text = (page, sel = 'main') => page.$eval(sel, e => e.textContent.replace(/\s+/g, ' '));

(async () => {
  const url = await appUrl(ROOT);
  const F = await import(pathToFileURL(path.join(SRC, 'composition/inst-fake.ts')).href);
  const S = await import(pathToFileURL(path.join(SRC, 'composition/inst-class-seed.ts')).href);
  const fake = F.fakeInstitutions();
  const demo = await S.seedClassDemo(fake);
  const P = demo.people, C = demo.classId;
  const browser = await chromium.launch();
  const narrow = () => browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });

  console.log('— 1 · a teacher, 320 px');
  {
    const ctx = await narrow();
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    await check(page, '#/inst/class', 'noema-inst-class-list .ia-list', 'my classes');
    ok(/Maths B/.test(await text(page)), 'Maths B is listed');
    await check(page, '#/inst/class/new', 'noema-inst-class-new form', 'a new class');
    await page.fill('noema-inst-class-new input[name="title"]', 'Chemistry');
    await page.click('noema-inst-class-new button[type="submit"]');
    ok(await page.waitForSelector('noema-inst-class-space h1', { timeout: 15000 }).then(e => e.textContent(), () => '') === 'Chemistry', 'the new class opens');
    await check(page, `#/inst/class/${C}`, 'noema-inst-class-space h1', 'the class page');
    await page.fill('noema-inst-class-space textarea[name="body"]', 'Quiz on Friday.');
    await page.click('noema-inst-class-space form button[type="submit"]');
    ok(await page.waitForFunction(() => /Quiz on Friday/.test(document.querySelector('noema-inst-class-space')?.textContent || ''), null, { timeout: 15000 }).then(() => true, () => false), 'a post appears in the stream');
    await check(page, `#/inst/class/${C}/invite`, 'noema-inst-class-invite form', 'invitations');
    await page.click('noema-inst-class-invite form button[type="submit"]');
    const code = await page.waitForSelector('noema-inst-class-invite [role="status"] .ic-code', { timeout: 15000 }).then(e => e.textContent(), () => '');
    ok(/^[A-Z0-9]{8}$/.test(code.trim()), `an invitation is made (${code.trim()})`);
    ok(await noSideways(page), 'the invitation link fits');
    await axe(page, 'invitations with one made');
    await check(page, `#/inst/class/${C}/picture`, 'noema-inst-class-picture #ic-knows', 'the class picture');
    const t = await text(page);
    ok(/5 of 6 learners share/.test(t) && /Ana Pappa/.test(t) && /option B/i.test(t), 'the picture: who shares, who needs help (by name), the wrong option (by letter)');
    ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(t), 'the picture shows no raw id (S3-30)');
    await page.click('noema-inst-class-picture section:has(#ic-again) button');
    await page.waitForSelector('noema-inst-class-picture .ic-plan', { timeout: 10000 });
    ok(await noSideways(page), 'the lesson form fits');
    await axe(page, 'the class picture with the lesson form');
    await page.click('noema-inst-class-picture .ic-plan button[type="submit"]');
    ok(await page.waitForFunction(() => /Again: q2/.test(document.querySelector('noema-inst-class-picture section:has(#ic-planned)')?.textContent || ''), null, { timeout: 15000 }).then(() => true, () => false), 'the lesson is planned');
    await ctx.close();
  }

  console.log('— 2 · learners, 320 px');
  {
    const ctx = await narrow();
    const page = await openInst(ctx, url, { fake, person: P.learners[0], hash: '#/inst' });
    await check(page, `#/inst/class/${C}`, 'noema-inst-class-space h1', 'the class page of a learner');
    ok(!(await page.$('noema-inst-class-space form')) && !(await page.$('#ic-people')), 'no post, no attaching, no people for a learner');
    await check(page, `#/inst/class/join/${demo.physicsCode}`, 'noema-inst-class-join form', 'joining a class');
    await page.fill('noema-inst-class-join input[name="displayName"]', 'Ana Pappa');
    await page.click('noema-inst-class-join button[type="submit"]');
    // joined: the area says so (its status line) and opens the class (S3-01)
    ok(await page.waitForFunction(() => /#\/inst\/class\//.test(location.hash) && !/join/.test(location.hash) && !!document.querySelector('noema-inst-class-space h1'), null, { timeout: 15000 }).then(() => true, () => false), 'joined: the class opens');
    ok(/joined/i.test(await page.$eval('noema-inst-area .ia-flash', e => e.textContent).catch(() => '')), 'joined: said in the status line');
    await axe(page, 'joined');
    await ctx.close();
  }
  {
    const ctx = await narrow();
    const fay = P.learners[5];
    const page = await openInst(ctx, url, { fake, person: fay, hash: '#/inst' });
    await check(page, '#/inst/class/sharing', 'noema-inst-class-sharing #ic-waiting', 'what I share');
    await check(page, `#/inst/class/sharing/${demo.contracts[fay]}`, 'noema-inst-class-contract dl', 'a share agreement before the answer');
    await page.click('noema-inst-class-contract .ic-main');
    ok(await page.waitForSelector('noema-inst-class-contract #ic-seen', { timeout: 15000 }).then(() => true, () => false), 'agreed: what the class has seen is shown');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'a share agreement that shares');
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  const views = [
    { what: 'the class page', person: P.teacher, hash: `#/inst/class/${C}`, sel: 'noema-inst-class-space h1' },
    { what: 'the class picture', person: P.teacher, hash: `#/inst/class/${C}/picture`, sel: 'noema-inst-class-picture #ic-knows' },
    { what: 'a share agreement', person: P.learners[1], hash: `#/inst/class/sharing/${demo.contracts[P.learners[1]]}`, sel: 'noema-inst-class-contract dl' },
  ];
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, lang });
    for (const v of views) {
      if (v.person !== P.teacher) { await page.evaluate(p => { NoemaCloud.token = () => Promise.resolve('fake:' + p); NoemaCloud.session = () => ({ access_token: 'fake:' + p, user: { id: p } }); }, v.person); await page.evaluate(() => { location.hash = '#/'; }); await wait(300); }
      await go(page, v.hash, v.sel);
      const words = await page.evaluate(() => {
        const root = document.querySelector('noema-inst-area .ia-outlet');
        if (!root) return [];
        const out = [];
        for (const el of root.querySelectorAll('h2, dt, button span, summary, label, noema-tip')) {
          const t = (el.tagName === 'NOEMA-TIP' ? el.getAttribute('topic') : el.firstChild?.textContent || el.textContent || '').trim();
          if (t) out.push(t);
        }
        return out;
      });
      const keyLike = words.filter(w => /^inst\.|^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(w));
      if (lang === 'en') english[v.what] = words;
      const same = lang === 'en' ? [] : words.filter(w => (english[v.what] || []).includes(w) && /[a-z]{4}/i.test(w) && !/^(Roadmap|Option|Material|Code)/.test(w));
      ok(words.length > 3 && !keyLike.length && !same.length, `${lang}, ${v.what}: ${words.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    }
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
