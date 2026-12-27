/* Gate of UI-2's area "assign" (docs/adr/035–041, docs/handoff/ui2-screens.md): the screens of assignments in a real
   browser, over noema-api in memory (tests/inst_harness.js, the demo school of src/composition/inst-fake.ts).
     1 · a teacher at 320 px and at desktop width: every class's assignments in one table with hand-in progress, the
         filter by class and New's choice of class, one assignment in tabs (Details, Rubric, Rules: late policy, groups,
         peer review, Hand-ins; Publish on top of a draft), the hand-ins, grading with the rubric — nothing scrolls sideways, axe finds no serious or critical
         violation (WCAG 2.2 AA); a grade is saved; publishing a draft over a homework limit warns inside the publish
         flow (Not now, Publish anyway; docs/adr/086);
     2 · a learner at 320 px: my assignments, the assignment page, a hand-in; another learner offline — the hand-in waits
         in the device's outbox and is sent with its key once the device is back online (counted once);
     3 · every heading, label and button of the teacher's and the learner's main screens in en, el, ru, de, fr:
         translated (no key, not the English).
   Usage: node tests/inst_assign.js [prepared-repo-dir]   SHOTS=<dir>: screenshots for a look */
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
const go = async (page, hash, sel) => {
  await page.evaluate(h => {
    location.hash = h;
  }, hash);
  return page.waitForSelector(sel, { timeout: 15000 }).then(
    () => true,
    () => false,
  );
};
const look = async (page, what, name) => {
  ok(await noSideways(page), `${what}: nothing scrolls sideways`);
  await axe(page, what);
  await shot(page, name);
};

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo, DEMO } = await instFake();
  const S = demo.school.id,
    A = demo.assignmentId,
    C = demo.classId;
  const teacher = fake.client(DEMO.teacher);
  await teacher.assignSetRubric({
    tenantId: S,
    assignmentId: A,
    criteria: [
      {
        id: 'c1',
        title: 'Method',
        levels: [
          { id: 'l1', label: 'Weak', points: 0 },
          { id: 'l2', label: 'Strong', points: 10, description: 'Every step shown' },
        ],
      },
      {
        id: 'c2',
        title: 'Result',
        levels: [
          { id: 'l1', label: 'Wrong', points: 0 },
          { id: 'l2', label: 'Right', points: 10 },
        ],
      },
    ],
  });
  // a second class with a draft, so the table shows every class together, the filter and New's choice of class
  const phys = await teacher.classCreateSpace({ tenantId: S, title: 'Physics A' });
  const draft = await teacher.assignCreateFromBank({
    tenantId: S,
    classId: phys.id,
    title: 'Worksheet 4',
    dueAt: new Date(fake.now() + 9 * 86400000).toISOString(),
    latePolicy: { kind: 'accept' },
    items: ['q1'],
    instructions: 'Every exercise of the sheet.',
  });
  // the homework load (S1-ASG, docs/adr/086): the class's learners in Physics too, a limit of 30 minutes a day over both
  // classes, and the draft takes 60 — publishing it warns, inside the publish flow
  const owner = fake.client(DEMO.owner);
  const inv = await teacher.enrolCreateInvitation({ tenantId: S, role: 'learner', classId: phys.id });
  for (const p of DEMO.learners) await fake.client(p).enrolAcceptInvitation({ code: inv.code });
  const root = await owner.orgCreateUnit({ tenantId: S, kind: 'school', name: 'Demo School' });
  await owner.orgCreateUnit({ tenantId: S, parentId: root.id, kind: 'class', name: 'Maths', classId: C });
  await owner.orgCreateUnit({ tenantId: S, parentId: root.id, kind: 'class', name: 'Physics A', classId: phys.id });
  await owner.assignSetLoadLimits({ tenantId: S, unitId: root.id, scope: 'school', minutesPerDay: 30 });
  await teacher.assignSetEstimate({ tenantId: S, assignmentId: draft.id, estimatedMinutes: 60, workKind: 'homework' });
  const browser = await chromium.launch();
  const base = `#/inst/assign/c/${C}/${A}`;

  for (const vp of [
    { label: '320 px', width: 320, height: 720 },
    { label: '1280 px', width: 1280, height: 900 },
  ]) {
    console.log(`— 1 · a teacher, ${vp.label}`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: SHOTS ? 2 : 1 });
    const page = await openInst(ctx, url, { fake, person: DEMO.teacher, hash: '#/inst/assign' });
    ok(
      await page.waitForSelector('noema-inst-assign-classes table.asg-t a', { timeout: 20000 }).then(
        () => true,
        () => false,
      ),
      'every class’s assignments are in one table',
    );
    const rowsAll = await page.$$eval('noema-inst-assign-classes tbody tr', trs => trs.map(t => t.textContent.replace(/\s+/g, ' ')));
    ok(
      rowsAll.length === 2 &&
        rowsAll.some(r => /Fractions/.test(r) && /Maths B/.test(r)) &&
        rowsAll.some(r => /Worksheet 4/.test(r) && /Physics A/.test(r)),
      'all classes together, each assignment with its class',
    );
    ok(
      rowsAll.some(r => /Fractions/.test(r) && /2 \/ 6/.test(r)) && rowsAll.some(r => /Worksheet 4/.test(r) && /—/.test(r)),
      'hand-in progress: 2 / 6 for the published one, a dash for the draft',
    );
    ok((await page.$$('noema-inst-assign-classes .asg-meter i')).length === 1, 'a progress bar for the published assignment');
    ok(
      await page.$$eval('.ns-tabs .ns-tab', ts => ts.some(t => t.getAttribute('data-href') === '#/inst/assign')),
      'the space has its Work section (docs/adr/073)',
    );
    await look(page, `every class’s assignments, ${vp.label}`, `assign-list-${vp.width}`);
    // phase-4 review S3-10: a keyboard path in the area (Tab reaches the screen; Enter opens its ⋮ or tip; Escape gives the focus back)
    {
      const kb = await require('./inst_harness').keyboardHere(page);
      ok(!kb.length, 'every class’s assignments: by keyboard, Tab, Enter, Escape' + (kb.length ? ' — ' + kb.join('; ') : ''));
    }
    await page.click('noema-inst-assign-classes .asg-menu summary');
    ok(
      await page.$$eval(
        'noema-inst-assign-classes .asg-pop a',
        as => as.length === 2 && as.every(a => /#\/inst\/assign\/new\//.test(a.getAttribute('href'))),
      ),
      'New with all classes asks which class',
    );
    await look(page, `New asks which class, ${vp.label}`, `assign-list-new-${vp.width}`);
    await page.click('noema-inst-assign-classes .asg-menu summary');
    await page.selectOption('noema-inst-assign-classes select.asg-filter', phys.id);
    ok(
      await page
        .waitForFunction(
          () => {
            const r = document.querySelectorAll('noema-inst-assign-classes tbody tr');
            return r.length === 1 && /Worksheet 4/.test(r[0].textContent);
          },
          null,
          { timeout: 10000 },
        )
        .then(
          () => true,
          () => false,
        ),
      'the filter shows one class',
    );
    ok(
      await page
        .$eval('noema-inst-assign-classes a.asg-main', (a, id) => a.getAttribute('href').endsWith('/new/' + id), phys.id)
        .catch(() => false),
      'New goes straight to the class filtered',
    );
    await look(page, `one class’s assignments, ${vp.label}`, `assign-list-class-${vp.width}`);
    ok(await go(page, `#/inst/assign/new/${C}`, '#asg-new-title'), 'the form of a new assignment opens');
    await look(page, `a new assignment, ${vp.label}`, `assign-new-${vp.width}`);
    ok(await go(page, base, 'noema-inst-assign-item .ia-card'), 'one assignment opens');
    const tabsOf = () =>
      page.$$eval('noema-inst-assign-item noema-tabs', ts =>
        [...(ts[0]?.shadowRoot?.querySelectorAll('[role=tab]') || [])].map(b => b.textContent.trim()),
      );
    ok((await tabsOf()).join('|') === 'Details|Rubric|Rules|Hand-ins', 'the tabs: Details, Rubric, Rules, Hand-ins');
    await look(page, `one assignment · details, ${vp.label}`, `assign-item-${vp.width}`);
    const tab = async name => {
      await page.locator('noema-inst-assign-item noema-tabs').getByRole('tab', { name }).click();
      await wait(200);
    };
    await tab('Rubric');
    ok(
      /Method/.test(await page.$eval('noema-inst-assign-item [slot=rubric]', e => (e.assignedSlot ? e.textContent : ''))),
      'the Rubric tab shows the rubric',
    );
    await look(page, `one assignment · rubric, ${vp.label}`, `assign-item-rubric-${vp.width}`);
    await tab('Rules');
    ok(
      (await page.isVisible('#asg-late')) && (await page.isVisible('#asg-size')) && (await page.isVisible('#asg-per')),
      'the Rules tab: late work, groups, peer review',
    );
    await look(page, `one assignment · rules, ${vp.label}`, `assign-item-rules-${vp.width}`);
    await tab('Hand-ins');
    ok(/2 of 6 handed in/.test(await page.textContent('noema-inst-assign-item [slot=work]')), 'the Hand-ins tab counts the hand-ins');
    ok(await page.isVisible(`noema-inst-assign-item a[href="${base}/work"]`), 'the Hand-ins tab opens the list');
    await look(page, `one assignment · hand-ins, ${vp.label}`, `assign-item-work-${vp.width}`);
    // a draft: Publish on top, hand-ins later, peer review once published
    ok(await go(page, `#/inst/assign/c/${phys.id}/${draft.id}`, 'noema-inst-assign-item .ia-card'), 'a draft opens');
    ok(await page.isVisible('noema-inst-assign-item section > .ia-head button:has-text("Publish")'), 'Publish stays on top');
    await tab('Rules');
    ok(/once it is published/.test(await page.textContent('noema-inst-assign-item [slot=rules]')), 'a draft: peer review once published');
    await tab('Hand-ins');
    ok(/after publishing/.test(await page.textContent('noema-inst-assign-item [slot=work]')), 'a draft: hand-ins open after publishing');
    await look(page, `a draft, ${vp.label}`, `assign-draft-${vp.width}`);
    // Publish: over the limit, a warning inside the publish flow (the controls stay where they are)
    await page.click('noema-inst-assign-item section > .ia-head button:has-text("Publish")');
    ok(
      await page.waitForSelector('noema-inst-assign-item .asg-loadwarn', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'Publish over the limit: the load warning shows',
    );
    ok(
      /6 learners/.test(await page.textContent('noema-inst-assign-item .asg-loadwarn')) &&
        /60/.test(await page.textContent('noema-inst-assign-item .asg-loadwarn')),
      'the warning names the learners and this one’s minutes',
    );
    ok(await page.isVisible('noema-inst-assign-item section > .ia-head button:has-text("Publish")'), 'the warning: Publish stays on top');
    await look(page, `the load warning, ${vp.label}`, `assign-loadwarn-${vp.width}`);
    if (vp.width === 320) {
      await page.click('noema-inst-assign-item .asg-loadwarn button:has-text("Not now")');
      ok(
        await page
          .waitForFunction(() => !document.querySelector('noema-inst-assign-item .asg-loadwarn'), null, { timeout: 10000 })
          .then(
            () => true,
            () => false,
          ),
        'Not now: the warning closes, the draft stays a draft',
      );
    }
    if (vp.width === 1280) {
      await page.click('noema-inst-assign-item .asg-loadwarn button:has-text("Publish anyway")');
      ok(
        await page
          .waitForFunction(
            () =>
              !document.querySelector('noema-inst-assign-item section > .ia-head button') &&
              /Open/.test(document.querySelector('noema-inst-assign-item section > .ia-head')?.textContent || ''),
            null,
            { timeout: 10000 },
          )
          .then(
            () => true,
            () => false,
          ),
        'published from the top: the draft is open',
      );
    }
    ok(await go(page, base + '/work', 'noema-inst-assign-work a.ia-item'), 'the hand-ins are listed');
    ok((await page.$$('noema-inst-assign-work .asg-submitted')).length === 2, 'two learners handed in');
    await look(page, `the hand-ins, ${vp.label}`, `assign-work-${vp.width}`);
    ok(await go(page, `${base}/work/${DEMO.learners[1]}`, 'noema-inst-assign-grade .asg-work'), 'a piece of work opens for grading');
    await look(page, `grading, ${vp.label}`, `assign-grade-${vp.width}`);
    if (vp.width === 320) {
      for (const crit of ['c1', 'c2']) await page.check(`input[name="asg-g-${crit}"] >> nth=1`);
      await page.fill('#asg-gc', 'Clear work');
      await page.click('button:has-text("Save grade")');
      ok(
        await page
          .waitForFunction(() => /20 of 20 points/.test(document.querySelector('main')?.textContent || ''), null, { timeout: 10000 })
          .then(
            () => true,
            () => false,
          ),
        'the grade is saved and shown',
      );
    }
    await ctx.close();
  }

  console.log('— 2 · learners, 320 px');
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const chloe = DEMO.learners[2];
    const page = await openInst(ctx, url, { fake, person: chloe, hash: '#/inst/assign/mine' });
    ok(
      await page.waitForSelector('noema-inst-assign-mine a.ia-item', { timeout: 20000 }).then(
        () => true,
        () => false,
      ),
      'my assignments are listed',
    );
    await look(page, 'my assignments, 320 px', 'assign-mine-320');
    ok(await go(page, `#/inst/assign/mine/${A}`, '#asg-text'), 'the assignment page offers the hand-in');
    await look(page, 'the assignment page, 320 px', 'assign-do-320');
    await page.fill('#asg-text', 'A half of a half is a quarter.');
    await page.click('button:has-text("Hand in")');
    ok(
      await page.waitForSelector('noema-inst-assign-do .asg-submitted', { timeout: 10000 }).then(
        () => true,
        () => false,
      ),
      'handed in',
    );
    await look(page, 'handed in, 320 px', 'assign-done-320');
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 720 }, deviceScaleFactor: 1 });
    const dan = DEMO.learners[3];
    const page = await openInst(ctx, url, { fake, person: dan, hash: `#/inst/assign/mine/${A}` });
    ok(
      await page.waitForSelector('#asg-text', { timeout: 20000 }).then(
        () => true,
        () => false,
      ),
      'offline learner: the page is there',
    );
    await ctx.setOffline(true);
    await page.fill('#asg-text', 'Done on the train.');
    await page.click('button:has-text("Hand in")');
    ok(
      await page
        .waitForFunction(() => /waiting for a connection/.test(document.querySelector('main')?.textContent || ''), null, { timeout: 10000 })
        .then(
          () => true,
          () => false,
        ),
      'offline: the hand-in waits on the device',
    );
    ok(
      await page.evaluate(p => JSON.parse(localStorage.getItem('noema-inst:outbox:' + p) || '[]').length === 1, dan),
      'one hand-in in the outbox',
    );
    await look(page, 'waiting in the outbox, 320 px', 'assign-outbox-320');
    await ctx.setOffline(false);
    ok(
      await page.waitForSelector('noema-inst-assign-do .asg-submitted', { timeout: 15000 }).then(
        () => true,
        () => false,
      ),
      'back online: sent by itself',
    );
    const s = await fake.client(dan).assignGetSubmission({ tenantId: S, assignmentId: A });
    ok(s.status === 'submitted' && s.text === 'Done on the train.' && s.version === 1, 'the server has it once, as handed in');
    ok(await page.evaluate(p => !localStorage.getItem('noema-inst:outbox:' + p), dan), 'the outbox is empty');
    await ctx.close();
  }

  console.log('— 3 · the words in five languages');
  const english = {};
  const words = async (page, sel) =>
    page.evaluate(s => {
      const root = document.querySelector(s);
      if (!root) return [];
      const out = [];
      for (const e of root.querySelectorAll('h1, h2, label, button, legend, option, .ia-pill, .ia-muted')) {
        const t = e.textContent.replace(/\s+/g, ' ').trim();
        if (t) out.push(t);
      }
      return out;
    }, sel);
  // the app waits 4 s for a language's catalog, then draws in English and redraws once the catalog is in (src/composition/
  // ui-root.ts): on a slow runner the words are read only once the screen's button says something other than English
  // (CI, run 52030437272: the learner's page of el was read in English while its catalog was still on its way)
  const inLang = async (page, sel, lang) => {
    if (lang !== 'en')
      await page
        .waitForFunction(
          ([s, en]) => {
            const bs = [...(document.querySelector(s)?.querySelectorAll('button, h1') ?? [])]
              .map(b => b.textContent.replace(/\s+/g, ' ').trim())
              .filter(Boolean);
            return bs.length && bs.every(b => !en.includes(b) || /^(Online|Version|Points|Status)$/.test(b) || /\d/.test(b));
          },
          [sel, [...(english.all ?? [])]],
          { timeout: 20000 },
        )
        .catch(() => null);
    await wait(300);
  };
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const t = await openInst(ctx, url, { fake, person: DEMO.teacher, hash: base, lang });
    await t.waitForSelector('noema-inst-assign-item .ia-card', { timeout: 20000 }).catch(() => null);
    await inLang(t, 'noema-inst-assign-item', lang);
    const item = await words(t, 'noema-inst-assign-item');
    const nav = await t.$$eval('noema-inst-area nav a', as => as.map(a => a.textContent.trim()));
    // the teacher's page closes first: two pages of one context share the device's storage (each boot clears it)
    await t.close();
    const l = await openInst(ctx, url, { fake, person: DEMO.learners[4], hash: `#/inst/assign/mine/${A}`, lang });
    await l.waitForSelector('#asg-text', { timeout: 20000 }).catch(() => null);
    await inLang(l, 'noema-inst-assign-do', lang);
    const mine = await words(l, 'noema-inst-assign-do');
    // the data (titles, criteria, ids, dates) is the same in every language: only the interface's words are compared
    const data = /^(Fractions|Method|Result|Weak|Strong|Wrong|Right|My answers)$|\d/;
    const all = [...nav, ...item, ...mine].filter(w => !data.test(w));
    const keyLike = all.filter(w => /inst\.assign\./.test(w) || /^[a-z]+(\.[a-zA-Z]+)+$/.test(w));
    if (lang === 'en') english.all = new Set(all);
    const same = lang === 'en' ? [] : all.filter(w => english.all.has(w) && !/^(Online|Version|Points|Status)$/.test(w));
    ok(
      !keyLike.length && !same.length && all.length > 20,
      `${lang}: ${all.length} words of the teacher’s and the learner’s screens are translated${keyLike.length || same.length ? ' — not: ' + [...new Set([...keyLike, ...same])].join(', ') : ''}`,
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
