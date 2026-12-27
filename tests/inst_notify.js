/* Gate of UI-2's notify area (docs/adr/033, 034, 054): the person's notifications, their settings and the tenant's
   webhooks, in a real browser over noema-api in memory (tests/inst_harness.js: the demo school).
     1 · a teacher at 320 px: the nav's unread badge, the inbox (mark one read, the badge follows), the settings (save),
         no webhooks entry; nothing scrolls sideways; axe finds no serious or critical violation (WCAG 2.2 AA);
     2 · the owner at 320 px: webhooks — the form, a new one with its secret shown once, stop it; sideways and axe again;
     3 · a learner: the inbox and the settings open, no webhooks (the address says it is not for them);
     4 · the screens' words in en, el, ru, de, fr: translated (no key, not the English).
   Usage: node tests/inst_notify.js [prepared-repo-dir]   SHOTS=<dir>: screenshots */
const path = require('path'),
  fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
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
const go = (page, hash) =>
  page.evaluate(h => {
    location.hash = h;
  }, hash);
// the unread count is on the Messages tab of the frame (a space's section, docs/adr/073)
const BADGE = '.ns-tab[data-tab="inst:messages"] .ns-tabbadge';
const badge = page => page.evaluate(s => document.querySelector(s)?.textContent?.trim() ?? '', BADGE);

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const browser = await chromium.launch();
  const vp = { width: 320, height: 720 };

  console.log('— 1 · a teacher, 320 px');
  {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.teacher, hash: '#/inst/notify' });
    await page.waitForSelector('noema-inst-notify-inbox .nt-item', { timeout: 20000 }).catch(() => null);
    const items = await page.$$('noema-inst-notify-inbox .nt-item');
    ok(items.length === 6, `the inbox lists the six joins (${items.length})`);
    const b0 = await page
      .waitForFunction(s => document.querySelector(s), BADGE, { timeout: 10000 })
      .then(
        () => badge(page),
        () => '',
      );
    ok(b0 === '6', `the Messages tab shows 6 unread (${b0})`);
    if (b0 !== '6')
      // what the frame drew instead (CI-only failure on PR #282): its tabs and the spaces kept for it
      console.log(
        '     ' +
          (await page.evaluate(() =>
            JSON.stringify({
              tabs: [...document.querySelectorAll('.ns-tab')].map(t => t.getAttribute('data-tab') + ':' + t.textContent.trim()),
              hash: location.hash,
              kept: Object.keys(localStorage)
                .filter(k => k.startsWith('noema-inst:'))
                .map(k => k + '=' + localStorage.getItem(k).slice(0, 600)),
            }),
          )),
      );
    ok(!(await page.$('noema-inst-area nav a[data-screen="notify.hooks"]')), 'no webhooks entry for a teacher');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'the inbox, 320 px');
    // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
    {
      const kb = await require('./inst_harness').keyboardHere(page);
      ok(!kb.length, 'the inbox: by keyboard, Tab, Enter, Escape' + (kb.length ? ' — ' + kb.join('; ') : ''));
    }
    await shot(page, 'notify-inbox-320');
    await page.click('noema-inst-notify-inbox .nt-read');
    const b1 = await page
      .waitForFunction(s => document.querySelector(s)?.textContent?.trim() === '5', BADGE, { timeout: 10000 })
      .then(
        () => true,
        () => false,
      );
    ok(b1, 'marking one read: the badge says 5');
    // the owner's choice B: grouped by day, compact; the delivery in an ⓘ; Mark all read, Unread only and Settings under the ⋮
    const days = await page.$$eval('noema-inst-notify-inbox .nt-day .nt-dayname', hs => hs.map(h => h.textContent.trim()));
    ok(days.length >= 1 && days.every(Boolean), `the notifications are grouped by day (${days.join(', ')})`);
    const tip = await page.$('noema-inst-notify-inbox .nt-item .ia-tip');
    if (tip) {
      await tip.click();
      const shown = await page.evaluate(() => {
        const b = document.querySelector('noema-inst-notify-inbox .nt-item .ia-tip');
        return b?.getAttribute('aria-expanded') === 'true' && !b.nextElementSibling?.hidden && !!b.nextElementSibling?.textContent.trim();
      });
      ok(shown, 'the ⓘ shows what became of the e-mail or push');
    }
    await page.click('noema-inst-notify-inbox .ia-menu-w > button');
    const menu = await page.$$eval('noema-inst-notify-inbox .ia-menu-list:not([hidden]) li', ls => ls.map(l => l.textContent.trim()));
    ok(menu.length === 3, `the ⋮ holds three actions (${menu.join(', ')})`);
    ok(await noSideways(page), 'nothing scrolls sideways with the ⋮ open');
    await page.keyboard.press('Escape');
    ok(
      await page.evaluate(
        () =>
          document.activeElement?.matches('noema-inst-notify-inbox .ia-menu-w > button') &&
          !!document.querySelector('noema-inst-notify-inbox .ia-menu-list[hidden]'),
      ),
      'Escape closes the ⋮ and gives the focus back',
    );
    await page.click('noema-inst-notify-inbox .ia-menu-w > button');
    await page.click('noema-inst-notify-inbox .nt-all');
    const none = await page
      .waitForFunction(() => !document.querySelector('noema-inst-notify-inbox .nt-unread'), null, { timeout: 10000 })
      .then(
        () => true,
        () => false,
      );
    ok(none, 'Mark all read from the ⋮: nothing is unread');
    await go(page, '#/inst/notify/settings');
    await page.waitForSelector('noema-inst-notify-settings .nt-kinds input', { timeout: 20000 }).catch(() => null);
    await page.waitForSelector('noema-inst-notify-settings .nt-push-state', { timeout: 10000 }).catch(() => null);
    ok(await noSideways(page), 'the settings: nothing scrolls sideways');
    await axe(page, 'the settings, 320 px');
    await shot(page, 'notify-settings-320');
    await page.check('noema-inst-notify-settings .nt-quiet');
    await page.click('noema-inst-notify-settings .nt-save');
    const saved = await (async () => {
      for (let i = 0; i < 50; i++) {
        const p = await fake.client(demo.people.teacher).commGetPreferences({});
        if (p.quiet) return true;
        await wait(100);
      }
      return false;
    })();
    ok(saved, 'quiet hours are saved on the server');
    await ctx.close();
  }

  console.log('— 2 · the owner, webhooks, 320 px');
  {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await openInst(ctx, url, { fake, person: demo.people.owner, hash: '#/inst/notify/hooks' });
    ok(
      // on a phone a grouped section lists its pages in one picker (phase-4 review round 2 S3-R2-11)
      !!(await page
        .waitForSelector('noema-inst-area nav a[data-screen="notify.hooks"], noema-inst-area #ia-subpick:has(option[value="notify.hooks"])', {
          timeout: 20000,
        })
        .catch(() => null)),
      'the owner sees the webhooks entry',
    );
    await page.waitForSelector('noema-inst-notify-hooks .nt-add', { timeout: 20000 }).catch(() => null);
    await page.click('noema-inst-notify-hooks .nt-add');
    await page.fill('noema-inst-notify-hooks .nt-url', 'https://sis.example.org/noema');
    await page.fill('noema-inst-notify-hooks .nt-filter-events', 'Enrolment');
    await page.click('noema-inst-notify-hooks .nt-pick-shown');
    ok(await noSideways(page), 'the form: nothing scrolls sideways');
    await axe(page, 'the webhook form, 320 px');
    await shot(page, 'notify-hooks-form-320');
    await page.click('noema-inst-notify-hooks .nt-create');
    const secret = await page.waitForSelector('noema-inst-notify-hooks .nt-secret', { timeout: 10000 }).then(
      e => e.textContent(),
      () => '',
    );
    ok(/^whsec_/.test(secret || ''), 'the secret is shown once');
    await page.waitForSelector('noema-inst-notify-hooks .nt-hook', { timeout: 10000 }).catch(() => null);
    ok(await noSideways(page), 'the list: nothing scrolls sideways');
    await axe(page, 'the webhooks with a secret, 320 px');
    await shot(page, 'notify-hooks-320');
    await page.click('noema-inst-notify-hooks .nt-secret-done');
    await page.click('noema-inst-notify-hooks .nt-stop');
    await page.click('noema-inst-notify-hooks .nt-yes');
    const stopped = await page
      .waitForFunction(() => !document.querySelector('noema-inst-notify-hooks .nt-stop'), null, { timeout: 10000 })
      .then(
        () => true,
        () => false,
      );
    ok(stopped, 'stopping it leaves no action on it');
    await ctx.close();
  }

  console.log('— 3 · a learner');
  {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.learners[0], hash: '#/inst/notify' });
    ok(
      !!(await page.waitForSelector('noema-inst-notify-inbox .nt-item', { timeout: 20000 }).catch(() => null)),
      'the learner’s inbox shows the new assignment',
    );
    ok(!(await page.$('noema-inst-area nav a[data-screen="notify.hooks"]')), 'no webhooks entry');
    await go(page, '#/inst/notify/hooks');
    ok(
      !!(await page.waitForSelector('noema-inst-area .ia-empty', { timeout: 10000 }).catch(() => null)) &&
        !(await page.$('noema-inst-notify-hooks')),
      'the webhooks address is not for a learner',
    );
    await ctx.close();
  }

  console.log('— 4 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: demo.people.owner, hash: '#/inst/notify/settings', lang });
    await page.waitForSelector('noema-inst-notify-settings .nt-kinds li', { timeout: 20000 }).catch(() => null);
    await page.waitForSelector('noema-inst-notify-settings .nt-push-state', { timeout: 10000 }).catch(() => null);
    const settings = await page.evaluate(() =>
      [
        document.querySelector('noema-inst-notify-settings h1')?.textContent?.trim() ?? '',
        ...[...document.querySelectorAll('noema-inst-notify-settings .nt-kinds li > span:first-child')].map(e => e.textContent.trim()),
        ...[
          ...document.querySelectorAll(
            'noema-inst-notify-settings label span, noema-inst-notify-settings h2, noema-inst-notify-settings button span, noema-inst-notify-settings .nt-push-state',
          ),
        ].map(e => e.textContent.trim()),
        ...[...document.querySelectorAll('noema-inst-area nav a[data-screen^="notify."]')].map(a => a.textContent.trim()),
      ].filter(Boolean),
    );
    await go(page, '#/inst/notify/hooks');
    await page.waitForSelector('noema-inst-notify-hooks .nt-add', { timeout: 20000 }).catch(() => null);
    await page.click('noema-inst-notify-hooks .nt-add').catch(() => null);
    const hooks = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'noema-inst-notify-hooks h1, noema-inst-notify-hooks h2, noema-inst-notify-hooks label > span, noema-inst-notify-hooks button span, noema-inst-notify-hooks legend b',
        ),
      ]
        .map(e => e.textContent.trim())
        .filter(Boolean),
    );
    const all = [...settings, ...hooks];
    const keyLike = all.filter(w => /^inst\./.test(w) || /^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(w));
    // words that are the same in a language (Push, Webhooks, E-mail, HTTP; fr «Notifications», «Messages») are allowed; the
    // rest must differ from English
    const SAME = new Set(['Push', 'Webhooks', 'E-mail', 'E-Mail', 'Email', 'Notifications', 'Messages', 'Clear', 'Stop', 'Copy']);
    if (lang === 'en') english = all;
    const same = lang === 'en' ? [] : all.filter((w, i) => english && w === english[i] && !SAME.has(w));
    ok(
      !keyLike.length && !same.length && all.length > 20,
      `${lang}: ${all.length} labels translated${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
    );
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
