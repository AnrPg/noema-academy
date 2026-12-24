/* Gate of UI-2's admin area (docs/handoff/ui2-screens.md; ADR 049, 023, 024): its screens in a real browser over noema-api in
   memory (tests/inst_harness.js, the demo school plus a call waiting in the oversight queue).
     1 · the owner at 320 px: every admin screen opens, nothing scrolls sideways, axe finds no serious or critical violation
         (WCAG 2.2 AA); the main actions once each: settings saved, an invitation made, the audit chain checked, the waiting
         call approved;
     2 · a learner at 320 px: only "My data" of the admin area in the nav; a consent given; axe; no sideways scroll;
     3 · the same at desktop width (the owner's setup and audit);
     4 · every admin nav label and every screen's heading in en, el, ru, de, fr: translated (no key, not the English).
   Usage: node tests/inst_admin.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look */
const path = require('path'), fs = require('fs');
const { pathToFileURL } = require('url');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };

async function axe(page, what) {
  // from the top: after an action the page may be scrolled so that a nav link sits under the sticky app bar, which axe's
  // target-size reads as a covered target (the nav is long with all six areas)
  await page.evaluate(() => window.scrollTo(0, 0));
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

const SCREENS = [
  ['admin', 'noema-inst-admin-setup .ia-step'],
  ['admin/settings', 'noema-inst-admin-settings form'],
  ['admin/members', 'noema-inst-admin-members details'],
  ['admin/consent', 'noema-inst-admin-consent .ia-card form, noema-inst-admin-consent .ia-card p'],
  ['admin/data', 'noema-inst-admin-data #ar-audit_log'],
  ['admin/audit', 'noema-inst-admin-audit .ia-item'],
  ['admin/oversight', 'noema-inst-admin-oversight .ia-item'],
  ['admin/me', 'noema-inst-admin-me .ia-card'],
];

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const seed = await import(pathToFileURL(path.join(ROOT, 'src', 'composition', 'inst-admin-seed.ts')).href);
  await seed.seedAdmin(fake, demo);
  const browser = await chromium.launch();
  const owner = demo.people.owner, learner = demo.people.learners[2];

  console.log('— 1 · the owner, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/admin' });
    for (const [p, sel] of SCREENS) {
      ok(await go(page, '#/inst/' + p, sel), `#/inst/${p} opens`);
      ok(await noSideways(page), `#/inst/${p}: nothing scrolls sideways`);
      await axe(page, `#/inst/${p}, 320 px`);
      await shot(page, 'admin-' + p.replace(/\//g, '-') + '-320');
    }
    // settings saved
    await go(page, '#/inst/admin/settings', 'noema-inst-admin-settings form');
    await page.fill('#as-min', '50');
    await page.click('noema-inst-admin-settings button[type=submit]');
    await wait(800);
    ok((await fake.client(owner).orgGetSettings({ tenantId: demo.school.id })).lessonMinutes === 50, 'the settings are saved');
    // an invitation made
    await go(page, '#/inst/admin/members', 'noema-inst-admin-members form');
    // the invitation is one of the folded parts under the list (R2-S3-04): opened first
    await page.click('noema-inst-admin-members details.am-part:has(#am-role) > summary');
    await page.click('noema-inst-admin-members form:has(#am-role) button[type=submit]');
    ok(await page.waitForSelector('noema-inst-admin-members [aria-live] .ia-item code', { timeout: 10000 }).then(() => true, () => false), 'an invitation is made and its code shown');
    ok(await noSideways(page), 'the invitation’s link wraps (no sideways scroll)');
    // the audit chain checked
    await go(page, '#/inst/admin/audit', 'noema-inst-admin-audit .ia-item');
    await page.click('noema-inst-admin-audit .ia-head button');
    ok(await page.waitForSelector('noema-inst-admin-audit p.ia-done', { timeout: 10000 }).then(() => true, () => false), 'the audit chain is intact');
    // the waiting call approved
    await go(page, '#/inst/admin/oversight', 'noema-inst-admin-oversight .ia-item');
    await page.click('noema-inst-admin-oversight .ia-item .ia-main');
    ok(await page.waitForSelector('noema-inst-admin-oversight .ia-empty', { timeout: 10000 }).then(() => true, () => false), 'the waiting call is approved and the queue is empty');
    await axe(page, 'the empty oversight queue');
    await ctx.close();
  }

  console.log('— 2 · a learner, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: learner, hash: '#/inst/admin/me' });
    await page.waitForSelector('noema-inst-area nav a', { timeout: 20000 }).catch(() => null);
    const hrefs = await page.$$eval('noema-inst-area nav a', as => as.map(a => a.getAttribute('href')));
    const admin = hrefs.filter(h => /#\/inst\/admin/.test(h || ''));
    ok(admin.length === 1 && /admin\/me$/.test(admin[0]), `the learner sees only “My data” of the admin area (${admin.join(', ')})`);
    ok(await page.waitForSelector('noema-inst-admin-me .ia-item .ia-actions button', { timeout: 20000 }).then(() => true, () => false), 'their consents are listed');
    await page.click('noema-inst-admin-me .ia-item .ia-actions button');
    ok(await page.waitForSelector('noema-inst-admin-me [data-consent="given"]', { timeout: 10000 }).then(() => true, () => false), 'a consent is given');
    ok(await noSideways(page), 'nothing scrolls sideways');
    await axe(page, 'my data, 320 px');
    ok(!(await go(page, '#/inst/admin/settings', 'noema-inst-admin-settings form')), 'the settings are not the learner’s');
    await ctx.close();
  }

  console.log('— 3 · desktop');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/admin' });
    for (const [p, sel] of [SCREENS[0], SCREENS[3], SCREENS[5]]) {
      ok(await go(page, '#/inst/' + p, sel), `#/inst/${p} opens`);
      await axe(page, `#/inst/${p}, desktop`);
    }
    await ctx.close();
  }

  console.log('— 4 · five languages');
  const english = {};
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/admin', lang });
    await page.waitForSelector('noema-inst-area nav a', { timeout: 20000 }).catch(() => null);
    // the area's screens: the second row of the nav (the first holds one entry per area: phase-2 review S3-03)
    const nav = await page.$$eval('noema-inst-area nav.ia-sub a', as => as.filter(a => /#\/inst\/admin/.test(a.getAttribute('href') || '')).map(a => a.textContent.trim()));
    const heads = [];
    for (const [p, sel] of SCREENS) {
      await go(page, '#/inst/' + p, sel);
      heads.push(await page.$eval('main .ia-admin h1', h => h.textContent.trim()).catch(() => ''));
      const labels = await page.$$eval('main .ia-admin label, main .ia-admin h2, main .ia-admin button span', ls => ls.map(l => l.textContent.trim()).filter(Boolean));
      const keyLike = labels.filter(w => /^inst\./.test(w));
      if (keyLike.length) ok(false, `${lang} #/inst/${p}: keys shown — ${keyLike.join(', ')}`);
    }
    const all = [...nav, ...heads];
    const keyLike = all.filter(w => !w || /^inst\./.test(w));
    if (lang === 'en') english.all = all;
    const same = lang === 'en' ? [] : all.filter((w, i) => w === english.all[i]);
    ok(!keyLike.length && !same.length && nav.length === 8, `${lang}: the admin nav and headings are translated (${all.join(' · ')})${keyLike.length || same.length ? ' — not: ' + [...keyLike, ...same].join(', ') : ''}`);
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
