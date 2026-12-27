/* Gate of UI-2's admin area (docs/handoff/ui2-screens.md; ADR 049, 023, 024): its screens in a real browser over noema-api in
   memory (tests/inst_harness.js, the demo school plus a call waiting in the oversight queue).
     1 · the owner at 320 px: every admin screen opens, nothing scrolls sideways, axe finds no serious or critical violation
         (WCAG 2.2 AA); the main actions once each: settings saved, an invitation made, the audit chain checked, the waiting
         call approved;
     2 · a learner at 320 px: only "My data" of the admin area in the nav; a consent given; axe; no sideways scroll;
     3 · the same at desktop width (every admin screen);
     the owner's chosen designs (phase 2 screens, B): settings as read-only rows with one row's Edit, consent as two tabs
     with a learner table (a card per learner at 320 px) and a learner's consents opened from it, retention as one table
     with one Save and the erasure folded with a typed word, the audit log by day with outcome chips and the check as a
     pill, oversight as review cards;
     4 · every admin nav label and every screen's heading in en, el, ru, de, fr: translated (no key, not the English).
   Usage: node tests/inst_admin.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look (device scale 2) */
const path = require('path'),
  fs = require('fs');
const { pathToFileURL } = require('url');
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
  // from the top: after an action the page may be scrolled so that a nav link sits under the sticky app bar, which axe's
  // target-size reads as a covered target (the nav is long with all six areas)
  await page.evaluate(() => window.scrollTo(0, 0));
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
const DSF = SHOTS ? 2 : 1;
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

const SCREENS = [
  ['admin', 'noema-inst-admin-setup .ia-step'],
  ['admin/settings', 'noema-inst-admin-settings .as-rows li'],
  ['admin/terms', 'noema-inst-admin-terms .at-row'],
  ['admin/members', 'noema-inst-admin-members details'],
  ['admin/consent', 'noema-inst-admin-consent noema-tabs .ad-fold p'],
  ['admin/data', 'noema-inst-admin-data #ar-audit_log'],
  ['admin/audit', 'noema-inst-admin-audit .ia-item'],
  ['admin/oversight', 'noema-inst-admin-oversight .ov-card'],
  ['admin/me', 'noema-inst-admin-me .ia-card'],
  ['admin/start', 'noema-inst-admin-start #st-name'],
];

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const seed = await import(pathToFileURL(path.join(ROOT, 'src', 'composition', 'inst-admin-seed.ts')).href);
  await seed.seedAdmin(fake, demo);
  const browser = await chromium.launch();
  const owner = demo.people.owner,
    learner = demo.people.learners[2];

  console.log('— 1 · the owner, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: DSF });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/admin' });
    for (const [p, sel] of SCREENS) {
      ok(await go(page, '#/inst/' + p, sel), `#/inst/${p} opens`);
      ok(await noSideways(page), `#/inst/${p}: nothing scrolls sideways`);
      await axe(page, `#/inst/${p}, 320 px`);
      await shot(page, 'admin-' + p.replace(/\//g, '-') + '-320');
      // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
      {
        const kb = await require('./inst_harness').keyboardHere(page);
        ok(!kb.length, `#/inst/${p}: by keyboard, Tab, Enter, Escape` + (kb.length ? ' — ' + kb.join('; ') : ''));
      }
    }
    // Edit Ontology terms: every term has its ⓘ (what it is, the maths-support and the hobby example), inside the screen
    {
      await go(page, '#/inst/admin/terms', 'noema-inst-admin-terms .at-row');
      const rows = await page.$$eval('noema-inst-admin-terms .at-row', rs => rs.map(r => !!r.querySelector('.at-head noema-tip')));
      ok(rows.length === 20 && rows.every(Boolean), `every term has its ⓘ (${rows.filter(Boolean).length}/${rows.length})`);
      const tip = 'noema-inst-admin-terms .at-row:has(#at-client) noema-tip';
      await page.click(tip + ' >> button');
      await wait(300);
      const box = await page.$eval(tip, t => {
        const p = t.shadowRoot.querySelector('.panel').getBoundingClientRect();
        return { text: t.textContent.replace(/\s+/g, ' ').trim(), left: p.left, right: p.right, w: innerWidth, h: p.height };
      });
      ok(
        /books and pays/.test(box.text) && /maths support/i.test(box.text) && /hobby/.test(box.text) && /Anna herself/.test(box.text),
        'the client’s ⓘ says what it is, with both examples',
      );
      ok(box.left >= 0 && box.right <= box.w && box.h > 40, `the ⓘ stays on screen at 320 px (${Math.round(box.left)}–${Math.round(box.right)})`);
      ok(await noSideways(page), 'an open ⓘ fits at 320 px');
      await shot(page, 'terms-tip-320');
      await page.keyboard.press('Escape');
    }
    // settings: one row opened, saved alone
    await go(page, '#/inst/admin/settings', 'noema-inst-admin-settings .as-rows li');
    ok(!(await page.$('noema-inst-admin-settings .as-rows form')), 'the settings are read-only rows');
    await page.click('#as-edit-lessonMinutes');
    ok(
      await page.evaluate(() => document.activeElement && document.activeElement.id === 'as-lessonMinutes'),
      'Edit puts the focus in that setting',
    );
    await page.fill('#as-lessonMinutes', '50');
    ok(await noSideways(page), 'an open setting fits at 320 px');
    await axe(page, 'an open setting, 320 px');
    await shot(page, 'settings-edit-320');
    await page.click('noema-inst-admin-settings .as-rows button[type=submit]');
    await wait(800);
    ok((await fake.client(owner).orgGetSettings({ tenantId: demo.school.id })).lessonMinutes === 50, 'the setting is saved');
    ok(
      await page.evaluate(() => document.activeElement && document.activeElement.id === 'as-edit-lessonMinutes'),
      'after Save the focus is back on its Edit',
    );
    // consent: the learners' table, a card per learner at 320 px; a learner's consents opened from it
    await go(page, '#/inst/admin/consent', 'noema-inst-admin-consent noema-tabs');
    await page.click('noema-inst-admin-consent noema-tabs [role=tab][data-id=learners]');
    ok(
      await page.waitForSelector('noema-inst-admin-consent .ad-table tbody tr .ad-link', { state: 'visible', timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'the Learners tab shows the table',
    );
    ok(
      await page.$eval('noema-inst-admin-consent .ad-table thead', t => getComputedStyle(t).display === 'none'),
      'at 320 px each learner is a card (no table head)',
    );
    ok(await noSideways(page), 'the learners’ table fits at 320 px');
    await page.click('noema-inst-admin-consent .ad-table tbody tr .ad-link');
    ok(
      await page.waitForSelector('#ac-detail', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'a learner’s consents open below the table',
    );
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'ac-detail'), 'the focus moves to them');
    await axe(page, 'the learners’ table and a learner, 320 px');
    await shot(page, 'consent-learners-320');
    // data: the erasure folded, opened
    await go(page, '#/inst/admin/data', 'noema-inst-admin-data #ar-audit_log');
    await page.click('noema-inst-admin-data details.ia-card > summary');
    ok(await noSideways(page), 'the retention table and the erasure fit at 320 px');
    await axe(page, 'the retention table and the erasure, 320 px');
    await shot(page, 'data-erase-320');
    // an invitation made
    await go(page, '#/inst/admin/members', 'noema-inst-admin-members form');
    // the invitation is one of the folded parts under the list (R2-S3-04): opened first
    await page.click('noema-inst-admin-members details.am-part:has(#am-role) > summary');
    await page.click('noema-inst-admin-members form:has(#am-role) button[type=submit]');
    ok(
      await page.waitForSelector('noema-inst-admin-members [aria-live] .ia-item code', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'an invitation is made and its code shown',
    );
    ok(await noSideways(page), 'the invitation’s link wraps (no sideways scroll)');
    // the audit chain checked
    await go(page, '#/inst/admin/audit', 'noema-inst-admin-audit .ia-item');
    ok(await page.$('noema-inst-admin-audit h2.ad-day'), 'the audit log is grouped by day');
    await page.click('noema-inst-admin-audit .ia-head button');
    ok(
      await page.waitForSelector('noema-inst-admin-audit .ia-head .ia-pill.ia-ok', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'the audit chain is intact (a pill beside the heading)',
    );
    await page.click('noema-inst-admin-audit .ad-chips button:nth-child(2)');
    ok(
      await page.waitForSelector('noema-inst-admin-audit .ad-chips button:nth-child(2)[aria-pressed=true]', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'an outcome chip filters',
    );
    await page.click('noema-inst-admin-audit .ad-chips button:nth-child(1)');
    await page.waitForSelector('noema-inst-admin-audit .ia-item', { timeout: 10000 }).catch(() => null);
    ok(await noSideways(page), 'the audit log fits at 320 px');
    await axe(page, 'the audit log after the check, 320 px');
    await shot(page, 'audit-checked-320');
    // the waiting call approved
    await go(page, '#/inst/admin/oversight', 'noema-inst-admin-oversight .ov-card');
    await page.click('noema-inst-admin-oversight .ov-card details > summary');
    await axe(page, 'a review card opened, 320 px');
    await shot(page, 'oversight-open-320');
    await page.click('noema-inst-admin-oversight .ov-card .ia-main');
    ok(
      await page.waitForSelector('noema-inst-admin-oversight .ia-empty', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'the waiting call is approved and the queue is empty',
    );
    await axe(page, 'the empty oversight queue');
    await ctx.close();
  }

  console.log('— 2 · a learner, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: DSF });
    const page = await openInst(ctx, url, { fake, person: learner, hash: '#/inst/admin/me' });
    await page.waitForSelector('noema-inst-area nav a', { timeout: 20000 }).catch(() => null);
    const hrefs = await page.$$eval('noema-inst-area nav a', as => as.map(a => a.getAttribute('href')));
    const admin = hrefs.filter(h => /#\/inst\/admin/.test(h || ''));
    ok(admin.length === 1 && /admin\/me$/.test(admin[0]), `the learner sees only “My data” of the admin area (${admin.join(', ')})`);
    ok(
      await page.waitForSelector('noema-inst-admin-me .ia-item .ia-actions button', { timeout: 20000 }).then(
        () => true,
        () => false,
      ),
      'their consents are listed',
    );
    await page.click('noema-inst-admin-me .ia-item .ia-actions button');
    ok(
      await page.waitForSelector('noema-inst-admin-me [data-consent="given"]', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'a consent is given',
    );
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'my data, 320 px');
    ok(!(await go(page, '#/inst/admin/settings', 'noema-inst-admin-settings form')), 'the settings are not the learner’s');
    await ctx.close();
  }

  console.log('— 3 · desktop');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: DSF });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/admin' });
    // a second call waits (the first was approved in part 1)
    await seed.seedAdmin(fake, demo, 'ov_demo000002');
    for (const [p, sel] of SCREENS) {
      ok(await go(page, '#/inst/' + p, sel), `#/inst/${p} opens`);
      await axe(page, `#/inst/${p}, desktop`);
      await shot(page, 'admin-' + p.replace(/\//g, '-') + '-1280');
    }
    await go(page, '#/inst/admin/consent', 'noema-inst-admin-consent noema-tabs');
    await page.click('noema-inst-admin-consent noema-tabs [role=tab][data-id=learners]');
    await page
      .waitForSelector('noema-inst-admin-consent .ad-table tbody tr .ad-link', { state: 'visible', timeout: 10000 })
      .catch(() => null);
    ok(
      await page.$eval('noema-inst-admin-consent .ad-table thead', t => getComputedStyle(t).display !== 'none'),
      'at desktop width the learners are a table',
    );
    await axe(page, 'the learners’ table, desktop');
    await shot(page, 'consent-learners-1280');
    await ctx.close();
  }

  console.log('— 3b · a learner starts teaching (docs/adr/107)');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: DSF });
    const who = demo.people.learners[1];
    const page = await openInst(ctx, url, { fake, person: who, hash: '#/inst/admin/start' });
    ok(await go(page, '#/inst/admin/start', 'noema-inst-admin-start #st-name'), 'a learner opens “Start teaching”');
    ok(await page.$eval('#st-country', x => /^[A-Z]{2}$/.test(x.value)), 'a country is chosen already');
    ok(await noSideways(page), '“Start teaching” fits at 320 px');
    await axe(page, '“Start teaching”, 320 px');
    await shot(page, 'start-teaching-320');
    await page.fill('#st-name', 'Lessons by a learner');
    await page.click('noema-inst-admin-start button[type=submit]');
    ok(await page.waitForSelector('noema-inst-admin-setup .ia-step', { timeout: 20000 }).then(() => true, () => false), 'the setup checklist of the new practice opens');
    const mine = (await fake.client(who).iamListMyMemberships({})).memberships;
    const practice = mine.find(m => m.tenantName === 'Lessons by a learner');
    ok(!!practice && practice.tenantKind === 'tutor' && practice.roles.includes('owner'), 'they own a tutoring practice');
    ok(mine.some(m => m.tenantId === demo.school.id && m.roles.includes('learner')), 'and are still a learner in the school');
    await ctx.close();
    // a person in no institution: the empty page offers it beside the invitation code
    const ctx2 = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: DSF });
    const page2 = await openInst(ctx2, url, { fake, person: 'p_nobody_yet', hash: '#/inst' });
    ok(
      await page2.waitForSelector('noema-inst-area a[href="#/inst/admin/start"]', { timeout: 20000 }).then(() => true, () => false),
      'with no membership, the empty page links to “Start teaching”',
    );
    await axe(page2, 'the empty page, 320 px');
    await ctx2.close();
  }

  console.log('— 4 · five languages');
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: DSF });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/admin', lang });
    // the admin screens are the sub-tabs of two sections (docs/adr/073): Organisation (#/inst/admin) and Compliance
    const subs = async h => {
      await page.evaluate(x => {
        location.hash = x;
      }, h);
      await page.waitForSelector('noema-inst-area nav.ia-sub a', { timeout: 20000 }).catch(() => null);
      return page.$$eval('noema-inst-area nav.ia-sub a', as =>
        as.filter(a => /#\/inst\/admin/.test(a.getAttribute('href') || '')).map(a => a.textContent.trim()),
      );
    };
    // Organisation's sub-tabs come in groups (docs/adr/103): Setup's at #/inst/admin, People's at #/inst/admin/members
    // since phase 4 Organisation's sub-tabs come in two groups (Setup · People, spaces.ts): People's row holds the members
    // (phase-4 review S3-15: and a third, Settings, holds the settings and the webhooks)
    const nav = [
      ...(await subs('#/inst/admin')),
      ...(await subs('#/inst/admin/settings')),
      ...(await subs('#/inst/admin/members')),
      ...(await subs('#/inst/admin/consent')),
      ...(await subs('#/inst')),
    ];
    const heads = [];
    for (const [p, sel] of SCREENS) {
      await go(page, '#/inst/' + p, sel);
      heads.push(await page.$eval('main .ia-admin h1', h => h.textContent.trim()).catch(() => ''));
      const labels = await page.$$eval('main .ia-admin label, main .ia-admin h2, main .ia-admin button span', ls =>
        ls.map(l => l.textContent.trim()).filter(Boolean),
      );
      const keyLike = labels.filter(w => /^inst\./.test(w));
      if (keyLike.length) ok(false, `${lang} #/inst/${p}: keys shown — ${keyLike.join(', ')}`);
    }
    const all = [...nav, ...heads];
    const keyLike = all.filter(w => !w || /^inst\./.test(w));
    if (lang === 'en') english.all = all;
    const same = lang === 'en' ? [] : all.filter((w, i) => w === english.all[i]);
    ok(
      !keyLike.length && !same.length && nav.length === 8,
      `${lang}: the admin sub-tabs and headings are translated (${all.join(' · ')})${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`,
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
