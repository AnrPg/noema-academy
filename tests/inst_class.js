/* Gate of the class area of UI-2 (docs/adr/018, 047, 054; docs/handoff/ui2-screens.md): its screens in a real browser over
   noema-api in memory (tests/inst_harness.js), on the class demo (src/composition/inst-class-seed.ts).
     1 · a teacher at 320 px: my classes, a new class, the class page (tabs; the ⋮ menu; the writing box unfolded and a
         post; the Material tab), invitations (one ready at once, another made by Change), the class picture (one table of
         exercises, a card per row on a phone; a lesson planned for the group to teach again) — each fits (nothing scrolls
         sideways) and axe finds no serious or critical violation (WCAG 2.2 AA);
     2 · learners at 320 px: the class page without the teacher's parts, joining a class with a code, what I share (a card
         per class with a switch) and a share agreement read and accepted, then stopped by the card's switch — the same
         checks;
     3 · the words of the class page, the picture and a share agreement in en, el, ru, de, fr: no key, nothing left in
         English.
   Usage: node tests/inst_class.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look */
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
  await wait(1200);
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
// phase-4 review S3-10: the page and every control of the screen fit, and the open section is lit (tests/inst_harness.js fits)
const noSideways = page => require('./inst_harness').fits(page);
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await require('./inst_harness').shot(page, path.join(SHOTS, name + '.png'));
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
  const P = demo.people,
    C = demo.classId;
  const browser = await chromium.launch();
  const narrow = () => browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });

  console.log('— 1 · a teacher, 320 px');
  {
    const ctx = await narrow();
    const page = await openInst(ctx, url, { fake, person: P.teacher, hash: '#/inst' });
    await check(page, '#/inst/class', 'noema-inst-class-list .ia-list', 'my classes');
    // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
    {
      const kb = await require('./inst_harness').keyboardHere(page);
      ok(!kb.length, 'my classes: by keyboard, Tab, Enter, Escape' + (kb.length ? ' — ' + kb.join('; ') : ''));
    }
    ok(/Maths B/.test(await text(page)), 'Maths B is listed');
    await check(page, '#/inst/class/new', 'noema-inst-class-new form', 'a new class');
    await page.fill('noema-inst-class-new input[name="title"]', 'Chemistry');
    await page.click('noema-inst-class-new button[type="submit"]');
    ok(
      (await page.waitForSelector('noema-inst-class-space h1', { timeout: 15000 }).then(
        e => e.textContent(),
        () => '',
      )) === 'Chemistry',
      'the new class opens',
    );
    await check(page, `#/inst/class/${C}`, 'noema-inst-class-space h1', 'the class page');
    ok(!(await page.$('noema-inst-class-space form')), 'the class page: the writing box is folded');
    await page.click('noema-inst-class-space noema-menu button[aria-haspopup="menu"]');
    ok(
      await page.waitForSelector('noema-inst-class-space noema-menu-item[href*="/invite"]', { state: 'visible', timeout: 5000 }).then(
        () => true,
        () => false,
      ),
      'the ⋮ menu holds Invite people and Class picture',
    );
    await page.keyboard.press('Escape');
    await page.click('noema-inst-class-space .ic-write');
    await page.fill('noema-inst-class-space textarea[name="body"]', 'Quiz on Friday.');
    await page.click('noema-inst-class-space #ic-stream form button[type="submit"]');
    ok(
      await page
        .waitForFunction(
          () =>
            /Quiz on Friday/.test(document.querySelector('noema-inst-class-space')?.textContent || '') &&
            !document.querySelector('noema-inst-class-space form'),
          null,
          { timeout: 15000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'a post appears in the stream and the box folds again',
    );
    await page.click('noema-inst-class-space [role="tab"]:has-text("Material")');
    ok(
      await page.waitForSelector('noema-inst-class-space #ic-material', { state: 'visible', timeout: 5000 }).then(
        () => true,
        () => false,
      ),
      'the Material tab opens',
    );
    await page.click('noema-inst-class-space #ic-material button[aria-expanded]');
    await page.waitForSelector('noema-inst-class-space #ic-material form', { timeout: 5000 });
    ok(await noSideways(page), 'the attach form fits');
    await axe(page, 'the class page with the attach form');
    await check(
      page,
      `#/inst/class/${C}/invite`,
      'noema-inst-class-invite .ic-ready [role="status"] .ic-code',
      'invitations (one ready at once)',
    );
    const code = (await page.$eval('noema-inst-class-invite .ic-ready .ic-code', e => e.textContent)).trim();
    ok(/^[A-Z0-9]{8}$/.test(code), `an invitation is ready without a press (${code})`);
    await page.click('noema-inst-class-invite .ic-ready button[aria-controls="ic-change"]');
    await page.fill('noema-inst-class-invite #ic-change input[name="uses"]', '5');
    await page.click('noema-inst-class-invite #ic-change button[type="submit"]');
    ok(
      await page
        .waitForFunction(
          c => {
            const e = document.querySelector('noema-inst-class-invite .ic-ready .ic-code');
            return !!e && e.textContent.trim() !== c;
          },
          code,
          { timeout: 15000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'Change makes another invitation',
    );
    await page.click('noema-inst-class-invite details.ic-open summary');
    ok(await noSideways(page), 'the invitation link and the open invitations fit');
    await axe(page, 'invitations with the open ones unfolded');
    await check(page, `#/inst/class/${C}/picture`, 'noema-inst-class-picture #ic-table', 'the class picture');
    const t = await text(page);
    ok(
      /5 of 6 learners share/.test(t) && /Ana Pappa/.test(t) && /option B/i.test(t),
      'the picture: who shares, who needs help (by name), the wrong option (by letter)',
    );
    ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(t), 'the picture shows no raw id (S3-30)');
    ok(
      await page.$eval('noema-inst-class-picture #ic-table thead', e => getComputedStyle(e).display === 'none'),
      'on a phone each exercise is a card (no table header)',
    );
    await page.click('noema-inst-class-picture #ic-table tbody tr:first-child button');
    await page.waitForSelector('noema-inst-class-picture .ic-plan', { timeout: 10000 });
    ok(await noSideways(page), 'the lesson form fits');
    await axe(page, 'the class picture with the lesson form');
    await page.click('noema-inst-class-picture .ic-plan button[type="submit"]');
    ok(
      await page
        .waitForFunction(() => /Again: q2/.test(document.querySelector('noema-inst-class-picture #ic-planned')?.textContent || ''), null, {
          timeout: 15000,
        })
        .then(
          () => true,
          () => false,
        ),
      'the lesson is planned',
    );
    await ctx.close();
  }

  console.log('— 2 · learners, 320 px');
  {
    const ctx = await narrow();
    const page = await openInst(ctx, url, { fake, person: P.learners[0], hash: '#/inst' });
    await check(page, `#/inst/class/${C}`, 'noema-inst-class-space h1', 'the class page of a learner');
    ok(
      !(await page.$('noema-inst-class-space form')) &&
        !(await page.$('#ic-people')) &&
        !(await page.$('noema-inst-class-space .ic-write, noema-inst-class-space noema-menu')),
      'no post, no attaching, no people, no ⋮ menu for a learner',
    );
    await check(page, `#/inst/class/join/${demo.physicsCode}`, 'noema-inst-class-join form', 'joining a class');
    await page.fill('noema-inst-class-join input[name="displayName"]', 'Ana Pappa');
    await page.click('noema-inst-class-join button[type="submit"]');
    // joined: the area says so (its status line) and opens the class (S3-01)
    ok(
      await page
        .waitForFunction(
          () =>
            /#\/inst\/class\//.test(location.hash) && !/join/.test(location.hash) && !!document.querySelector('noema-inst-class-space h1'),
          null,
          { timeout: 15000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'joined: the class opens',
    );
    ok(
      /joined/i.test(await page.$eval('noema-inst-area .ia-flash', e => e.textContent).catch(() => '')),
      'joined: said in the status line',
    );
    await axe(page, 'joined');
    await ctx.close();
  }
  {
    const ctx = await narrow();
    const fay = P.learners[5];
    const page = await openInst(ctx, url, { fake, person: fay, hash: '#/inst' });
    await check(page, '#/inst/class/sharing', 'noema-inst-class-sharing .ic-share [role="switch"][aria-checked="false"]', 'what I share');
    await page.click('noema-inst-class-sharing .ic-share [role="switch"]');
    ok(
      await page.waitForSelector('noema-inst-class-sharing .ic-confirm dl', { timeout: 5000 }).then(
        () => true,
        () => false,
      ),
      'the switch shows the terms before sharing',
    );
    ok(await noSideways(page), 'the terms fit');
    await axe(page, 'what I share with the question open');
    await page.click('noema-inst-class-sharing .ic-confirm button:has-text("Not now")');
    await check(page, `#/inst/class/sharing/${demo.contracts[fay]}`, 'noema-inst-class-contract dl', 'a share agreement before the answer');
    await page.click('noema-inst-class-contract .ic-main');
    ok(
      await page.waitForSelector('noema-inst-class-contract #ic-seen', { timeout: 15000 }).then(
        () => true,
        () => false,
      ),
      'agreed: what the class has seen is shown',
    );
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'a share agreement that shares');
    await go(page, '#/inst/class/sharing', 'noema-inst-class-sharing .ic-share [role="switch"][aria-checked="true"]');
    await page.click('noema-inst-class-sharing .ic-share [role="switch"]');
    await page.click('noema-inst-class-sharing .ic-confirm button:has-text("Stop sharing")');
    ok(
      await page
        .waitForFunction(
          () =>
            /Ended/.test(document.querySelector('noema-inst-class-sharing')?.textContent || '') &&
            !document.querySelector('noema-inst-class-sharing [role="switch"]'),
          null,
          { timeout: 15000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'the switch stops sharing after the question',
    );
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  const views = [
    { what: 'the class page', person: P.teacher, hash: `#/inst/class/${C}`, sel: 'noema-inst-class-space h1' },
    { what: 'the class picture', person: P.teacher, hash: `#/inst/class/${C}/picture`, sel: 'noema-inst-class-picture #ic-table' },
    { what: 'invitations', person: P.teacher, hash: `#/inst/class/${C}/invite`, sel: 'noema-inst-class-invite .ic-ready .ic-code' },
    { what: 'what I share', person: P.learners[2], hash: '#/inst/class/sharing', sel: 'noema-inst-class-sharing .ic-share' },
    {
      what: 'a share agreement',
      person: P.learners[1],
      hash: `#/inst/class/sharing/${demo.contracts[P.learners[1]]}`,
      sel: 'noema-inst-class-contract dl',
    },
  ];
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: P.teacher, lang });
    for (const v of views) {
      if (v.person !== P.teacher) {
        await page.evaluate(p => {
          NoemaCloud.token = () => Promise.resolve('fake:' + p);
          NoemaCloud.session = () => ({ access_token: 'fake:' + p, user: { id: p } });
        }, v.person);
        await page.evaluate(() => {
          location.hash = '#/';
        });
        await wait(300);
      }
      await go(page, v.hash, v.sel);
      const words = await page.evaluate(() => {
        const root = document.querySelector('noema-inst-area .ia-outlet');
        if (!root) return [];
        const out = [];
        for (const el of root.querySelectorAll(
          'h2, dt, thead th, button span, summary, label, noema-tip, a.ic-more, .ic-share .ia-head .ia-muted',
        )) {
          const t = (
            el.tagName === 'NOEMA-TIP'
              ? el.getAttribute('topic')
              : [...el.childNodes].find(x => x.nodeType === 3 && x.textContent.trim())?.textContent || el.textContent || ''
          ).trim();
          if (t) out.push(t);
        }
        for (const tabs of root.querySelectorAll('noema-tabs'))
          for (const t of tabs.shadowRoot?.querySelectorAll('[role="tab"] span') || [])
            if (t.textContent.trim()) out.push(t.textContent.trim().replace(/\s*\(\d+\)$/, ''));
        return out;
      });
      const keyLike = words.filter(w => /^inst\.|^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(w));
      if (lang === 'en') english[v.what] = words;
      const same =
        lang === 'en'
          ? []
          : words.filter(
              w => (english[v.what] || []).includes(w) && /[a-z]{4}/i.test(w) && !/^(Roadmap|Option|Material|Code|Filter|Details)/.test(w),
            );
      ok(
        words.length > 3 && !keyLike.length && !same.length,
        `${lang}, ${v.what}: ${words.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
      );
    }
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
