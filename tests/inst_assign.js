/* Gate of UI-2's area "assign" (docs/adr/035–041, docs/handoff/ui2-screens.md): the screens of assignments in a real
   browser, over noema-api in memory (tests/inst_harness.js, the demo school of src/composition/inst-fake.ts).
     1 · a teacher at 320 px and at desktop width: the class's list, one assignment (rubric, late policy, groups, peer
         review), the hand-ins, grading with the rubric — nothing scrolls sideways, axe finds no serious or critical
         violation (WCAG 2.2 AA); a grade is saved;
     2 · a learner at 320 px: my assignments, the assignment page, a hand-in; another learner offline — the hand-in waits
         in the device's outbox and is sent with its key once the device is back online (counted once);
     3 · every heading, label and button of the teacher's and the learner's main screens in en, el, ru, de, fr:
         translated (no key, not the English).
   Usage: node tests/inst_assign.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look */
const path = require('path'), fs = require('fs');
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
  return page.waitForSelector(sel, { timeout: 15000 }).then(() => true, () => false);
};
const look = async (page, what, name) => {
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, name);
};

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo, DEMO } = await instFake();
  const S = demo.school.id, A = demo.assignmentId, C = demo.classId;
  const teacher = fake.client(DEMO.teacher);
  await teacher.assignSetRubric({
    tenantId: S, assignmentId: A,
    criteria: [
      { id: 'c1', title: 'Method', levels: [{ id: 'l1', label: 'Weak', points: 0 }, { id: 'l2', label: 'Strong', points: 10, description: 'Every step shown' }] },
      { id: 'c2', title: 'Result', levels: [{ id: 'l1', label: 'Wrong', points: 0 }, { id: 'l2', label: 'Right', points: 10 }] },
    ],
  });
  const browser = await chromium.launch();
  const base = `#/inst/assign/c/${C}/${A}`;

  for (const vp of [{ label: '320 px', width: 320, height: 720 }, { label: 'desktop', width: 1280, height: 900 }]) {
    console.log(`— 1 · a teacher, ${vp.label}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: DEMO.teacher, hash: '#/inst/assign' });
    ok(await page.waitForSelector('noema-inst-assign-classes a.ia-item', { timeout: 20000 }).then(() => true, () => false), 'the class’s assignments are listed');
    ok(/Fractions/.test(await page.textContent('main')), 'the demo assignment is there');
    ok(await page.$$eval('noema-inst-area nav a', as => as.some(a => a.getAttribute('href') === '#/inst/assign')), 'the nav has Assignments');
    await look(page, `the class’s list, ${vp.label}`, `assign-list-${vp.width}`);
    ok(await go(page, `#/inst/assign/new/${C}`, '#asg-new-title'), 'the form of a new assignment opens');
    await look(page, `a new assignment, ${vp.label}`, `assign-new-${vp.width}`);
    ok(await go(page, base, 'noema-inst-assign-item .ia-card'), 'one assignment opens');
    await look(page, `one assignment, ${vp.label}`, `assign-item-${vp.width}`);
    ok(await go(page, base + '/work', 'noema-inst-assign-work a.ia-item'), 'the hand-ins are listed');
    ok((await page.$$('noema-inst-assign-work .asg-submitted')).length === 2, 'two learners handed in');
    await look(page, `the hand-ins, ${vp.label}`, `assign-work-${vp.width}`);
    ok(await go(page, `${base}/work/${DEMO.learners[1]}`, 'noema-inst-assign-grade .asg-work'), 'a piece of work opens for grading');
    await look(page, `grading, ${vp.label}`, `assign-grade-${vp.width}`);
    if (vp.width === 320) {
      for (const crit of ['c1', 'c2']) await page.check(`input[name="asg-g-${crit}"] >> nth=1`);
      await page.fill('#asg-gc', 'Clear work');
      await page.click('button:has-text("Save grade")');
      ok(await page.waitForFunction(() => /20 of 20 points/.test(document.querySelector('main')?.textContent || ''), null, { timeout: 10000 }).then(() => true, () => false), 'the grade is saved and shown');
    }
    await ctx.close();
  }

  console.log('— 2 · learners, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const chloe = DEMO.learners[2];
    const page = await openInst(ctx, url, { fake, person: chloe, hash: '#/inst/assign/mine' });
    ok(await page.waitForSelector('noema-inst-assign-mine a.ia-item', { timeout: 20000 }).then(() => true, () => false), 'my assignments are listed');
    await look(page, 'my assignments, 320 px', 'assign-mine-320');
    ok(await go(page, `#/inst/assign/mine/${A}`, '#asg-text'), 'the assignment page offers the hand-in');
    await look(page, 'the assignment page, 320 px', 'assign-do-320');
    await page.fill('#asg-text', 'A half of a half is a quarter.');
    await page.click('button:has-text("Hand in")');
    ok(await page.waitForSelector('noema-inst-assign-do .asg-submitted', { timeout: 10000 }).then(() => true, () => false), 'handed in');
    await look(page, 'handed in, 320 px', 'assign-done-320');
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const dan = DEMO.learners[3];
    const page = await openInst(ctx, url, { fake, person: dan, hash: `#/inst/assign/mine/${A}` });
    ok(await page.waitForSelector('#asg-text', { timeout: 20000 }).then(() => true, () => false), 'offline learner: the page is there');
    await ctx.setOffline(true);
    await page.fill('#asg-text', 'Done on the train.');
    await page.click('button:has-text("Hand in")');
    ok(await page.waitForFunction(() => /waiting for a connection/.test(document.querySelector('main')?.textContent || ''), null, { timeout: 10000 }).then(() => true, () => false), 'offline: the hand-in waits on the device');
    ok(await page.evaluate(p => JSON.parse(localStorage.getItem('noema-inst:outbox:' + p) || '[]').length === 1, dan), 'one hand-in in the outbox');
    await look(page, 'waiting in the outbox, 320 px', 'assign-outbox-320');
    await ctx.setOffline(false);
    ok(await page.waitForSelector('noema-inst-assign-do .asg-submitted', { timeout: 15000 }).then(() => true, () => false), 'back online: sent by itself');
    const s = await fake.client(dan).assignGetSubmission({ tenantId: S, assignmentId: A });
    ok(s.status === 'submitted' && s.text === 'Done on the train.' && s.version === 1, 'the server has it once, as handed in');
    ok(await page.evaluate(p => !localStorage.getItem('noema-inst:outbox:' + p), dan), 'the outbox is empty');
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  const english = {};
  const words = async (page, sel) => page.evaluate(s => {
    const root = document.querySelector(s);
    if (!root) return [];
    const out = [];
    for (const e of root.querySelectorAll('h1, h2, label, button, legend, option, .ia-pill, .ia-muted')) {
      const t = e.textContent.replace(/\s+/g, ' ').trim();
      if (t) out.push(t);
    }
    return out;
  }, sel);
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const t = await openInst(ctx, url, { fake, person: DEMO.teacher, hash: base, lang });
    await t.waitForSelector('noema-inst-assign-item .ia-card', { timeout: 20000 }).catch(() => null);
    await wait(300);
    const item = await words(t, 'noema-inst-assign-item');
    const nav = await t.$$eval('noema-inst-area nav a', as => as.map(a => a.textContent.trim()));
    const l = await openInst(ctx, url, { fake, person: DEMO.learners[4], hash: `#/inst/assign/mine/${A}`, lang });
    await l.waitForSelector('#asg-text', { timeout: 20000 }).catch(() => null);
    await wait(300);
    const mine = await words(l, 'noema-inst-assign-do');
    // the data (titles, criteria, ids, dates) is the same in every language: only the interface's words are compared
    const data = /^(Fractions|Method|Result|Weak|Strong|Wrong|Right|My answers)$|\d/;
    const all = [...nav, ...item, ...mine].filter(w => !data.test(w));
    const keyLike = all.filter(w => /inst\.assign\./.test(w) || /^[a-z]+(\.[a-zA-Z]+)+$/.test(w));
    if (lang === 'en') english.all = new Set(all);
    const same = lang === 'en' ? [] : all.filter(w => english.all.has(w) && !/^(Online|Version|Points|Status)$/.test(w));
    ok(!keyLike.length && !same.length && all.length > 20, `${lang}: ${all.length} words of the teacher’s and the learner’s screens are translated${keyLike.length || same.length ? ' — not: ' + [...new Set([...keyLike, ...same])].join(', ') : ''}`);
    await ctx.close();
  }

  await browser.close();
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
