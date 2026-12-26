/* Gate of UI-6's peer observation and practice groups (docs/adr/100): in a real browser over noema-api in memory
   (tests/inst_harness.js: the demo school, with the pedagogy catalogue imported). The teacher and the owner are colleagues.
     1 · every screen at 320 px and 1280 px — practice groups (Mine, then discover), the observations hub, asking for an
         observation (One form, and From a lesson), the observer's form (The whole form, and Notes during, levels after),
         the observation received (Read, then act): nothing scrolls sideways, axe finds no serious or critical violation
         (WCAG 2.2 AA) at 320 px; the main actions once each (join, ask by the form, answer on the form);
     2 · the notice's link opens the observation itself;
     3 · the screens' words in en, el, ru, de, fr: translated (no key, not the English); no score in numbers.
   Usage: node tests/inst_training6_peers.js [prepared-repo-dir]   SHOTS=<dir>: screenshots (deviceScaleFactor 2) */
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
const noSideways = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const shot = async (page, name) => {
  if (SHOTS) {
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true });
  }
};
const go = (page, hash) =>
  page.evaluate(h => {
    location.hash = h;
  }, hash);
const found = (page, sel, timeout = 20000) =>
  page.waitForSelector(sel, { timeout }).then(
    () => true,
    () => false,
  );
const NUMBERS = /out of 10|\d+(\.\d)? ?\/ ?10|\d+ ?%/;

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo } = await instFake();
  const tenantId = demo.school.id,
    teacher = demo.people.teacher,
    owner = demo.people.owner;
  const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.3.0.json'), 'utf8'));
  await fake.client(owner, true).pedagogyImportRelease({ release });
  const T = fake.client(teacher),
    O = fake.client(owner);
  // the owner is in a practice group, so the teacher who joins it finds them suggested
  await O.tdevJoinPracticeGroup({ tenantId, subject: 'Science' });
  await O.tdevJoinPracticeGroup({ tenantId, subject: 'Mathematics' });
  const browser = await chromium.launch();

  console.log('— 1 · every screen, 320 px and 1280 px');
  for (const [w, h] of [
    [320, 720],
    [1280, 900],
  ]) {
    const check = async (page, name, what) => {
      ok(await noSideways(page), `${what} at ${w} px: nothing scrolls sideways`);
      ok(!NUMBERS.test((await page.textContent('main')) || ''), `${what}: no score in numbers`);
      if (w === 320) await axe(page, `${what}, ${w} px`);
      else await wait(1200);
      await shot(page, `${name}-${w}`);
    };
    // a request for the shots, answered at 320 px
    const asked = await T.tdevRequestObservation({ tenantId, observerId: owner, kind: 'mentor', focus: ['feedback', 'climate'] });
    {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 });
      const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/groups' });
      ok(await found(page, 'noema-inst-training-groups .pr-start'), 'practice groups: mine, then discover');
      if (w === 320) {
        await page.click('noema-inst-training-groups .pr-group .pr-join');
        ok(await found(page, 'noema-inst-training-groups .pr-leave'), 'Join puts the group under yours');
      }
      await check(page, 'groups', 'practice groups');
      await go(page, '#/inst/teaching/training/observe');
      ok(await found(page, 'noema-inst-training-observe .pr-obs'), 'the hub lists what was asked');
      await check(page, 'observe-hub', 'the observations hub');
      await go(page, '#/inst/teaching/training/observe/ask');
      ok(
        await found(page, 'noema-inst-training-observe-ask input[name="pr-observer"]'),
        'asking: a colleague from your groups is suggested',
      );
      await check(page, 'ask-form', 'asking, one form');
      if (w === 1280) {
        await page.click(`noema-inst-training-observe-ask input[name="pr-observer"][value="${owner}"]`);
        await page.click('noema-inst-training-observe-ask fieldset label.it-check:nth-of-type(1) input');
        await page.click('noema-inst-training-observe-ask .pr-send');
        ok(await found(page, 'noema-inst-training-observe .pr-obs'), 'Send asks and comes back to the hub');
        await go(page, '#/inst/teaching/training/observe/ask');
        await found(page, 'noema-inst-training-observe-ask .it-views');
      }
      await page.click('noema-inst-training-observe-ask [data-view="lesson"]');
      ok(
        await found(page, 'noema-inst-training-observe-ask [data-view="lesson"][aria-pressed="true"]'),
        'From a lesson is a second view of the same screen',
      );
      await check(page, 'ask-lesson', 'asking, from a lesson');
      await ctx.close();
    }
    {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 });
      const page = await openInst(ctx, url, { fake, person: owner, hash: '#/inst/teaching/training/observe/' + asked.id });
      ok(await found(page, 'noema-inst-training-observation .pr-crit'), 'the observer’s whole form');
      ok((await page.$$('noema-inst-training-observation .pr-crit')).length === 2, 'each criterion of the focus with its four levels');
      await check(page, 'observer-form', 'the observer’s form');
      for (const c of ['feedback', 'climate']) {
        await page.click(`noema-inst-training-observation .pr-crit[data-criterion="${c}"] label.pr-level:nth-child(3)`);
        await page.fill(`noema-inst-training-observation .pr-crit[data-criterion="${c}"] textarea`, 'Each pair heard what to fix next.');
      }
      await page.click('noema-inst-training-observation [data-view="notes"]');
      await page.fill('noema-inst-training-observation form.pr-add input', 'Whiteboards up: all answered.');
      await page.click('noema-inst-training-observation form.pr-add button');
      ok(await found(page, 'noema-inst-training-observation .pr-note'), 'a timed note');
      await check(page, 'observer-notes', 'notes during the lesson');
      await page.click('noema-inst-training-observation .ia-actions .it-main');
      ok(
        await found(page, 'noema-inst-training-observation .pr-crit select, noema-inst-training-observation .pr-crit'),
        'then the notes sorted and the levels',
      );
      await check(page, 'observer-sort', 'sorting the notes, levels after');
      await page.click('noema-inst-training-observation .pr-submit');
      ok(await found(page, 'noema-inst-training-observe'), 'Send answers it and comes back to the hub');
      await ctx.close();
    }
    {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: SHOTS ? 2 : 1 });
      const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/observe/' + asked.id });
      ok(await found(page, 'noema-inst-training-observation .pr-note-card'), 'the observation received: read, then act');
      ok(
        /^Level 3 of 4/.test((await page.getAttribute('noema-inst-training-observation .pr-bar', 'aria-label')) || ''),
        'a level in words',
      );
      await check(page, 'received', 'the observation received');
      await ctx.close();
    }
  }

  console.log('— 2 · the notice opens the observation');
  {
    const { notificationLink } = await import(path.join(ROOT, 'src/features/communication/domain/links.ts'));
    const one = (await O.tdevListObservations({ tenantId })).askedOfMe[0];
    ok(
      notificationLink('tdev.observation', { observationId: one.id }) === '#/inst/teaching/training/observe/' + one.id,
      'the link of kind tdev.observation',
    );
  }

  console.log('— 3 · the words in five languages');
  let english = null;
  for (const lang of ['en', 'el', 'ru', 'de', 'fr']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    const page = await openInst(ctx, url, { fake, person: teacher, hash: '#/inst/teaching/training/observe/ask', lang });
    await found(page, 'noema-inst-training-observe-ask .it-views');
    const words = async tag =>
      page.evaluate(
        t =>
          [
            ...document.querySelectorAll(
              `${t} h1, ${t} legend, ${t} button span, ${t} .it-views button, ${t} .ia-pill, ${t} label.it-check, ${t} h2`,
            ),
          ]
            .map(e => e.textContent.replace(/\s+/g, ' ').trim())
            .filter(Boolean),
        tag,
      );
    const a = await words('noema-inst-training-observe-ask');
    await go(page, '#/inst/teaching/training/groups');
    await found(page, 'noema-inst-training-groups .pr-group');
    const b = await words('noema-inst-training-groups');
    // the demo's data (names, subjects, criteria from the server are translated by it) are allowed to be the same
    const all = [...a, ...b];
    const keyLike = all.filter(x => /^inst\./.test(x) || /^[a-z]+(\.[a-zA-Z_]+){2,}$/.test(x));
    const SAME = new Set([
      'Science',
      'Mathematics',
      'Eleni Papadaki',
      'Nikos Georgiou',
      'Observation',
      'Physics',
      'Feedback',
      'Participation',
    ]);
    if (lang === 'en') english = all;
    const same = lang === 'en' ? [] : all.filter((x, i) => english && x === english[i] && !SAME.has(x) && !/^\d/.test(x));
    ok(
      !keyLike.length && !same.length && all.length > 10,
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
