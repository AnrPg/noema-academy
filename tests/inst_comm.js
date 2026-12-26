/* Gate of phase 4's areas "comm" and "load" (docs/adr/082, 086, 088; the owner's choices in CHOICES.md "Communication" and
   "Homework load"), in a real browser over noema-api in memory (tests/inst_harness.js: the demo school, with a year group,
   load limits, an estimate, announcements, conversations, office hours, a profile and an oral check seeded here).
     1 · staff: every screen and every view it can toggle renders on a phone (390 px and 320 px) and a computer (1280 px);
         nothing scrolls sideways at 320 px; axe finds no serious or critical violation (WCAG 2.2 AA); the main actions —
         send and schedule an announcement, cancel one, start a conversation and answer, publish office hours, a part's
         switch and the page's link on the profile, schedule and record an oral check, ask for one from a writing
         history — work against the server;
     2 · a learner (the school space): announcements, conversations, booking and cancelling a slot in the week grid,
         their own load; a guardian (Family): announcements, conversations, booking for their child;
     3 · the public profile's link opens its public parts.
   Usage: node tests/inst_comm.js [prepared-repo-dir]   SHOTS=<dir>: phone and computer screenshots of each screen */
const path = require('path'), fs = require('fs');
const { chromium } = require(process.env.PW || 'playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { appUrl } = require('./serve');
const { instFake, openInst, wait } = require('./inst_harness');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SHOTS = process.env.SHOTS || '';
let fails = 0, n = 0;
let link = '';
const ok = (c, m) => { n++; console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const DAY = 86400000;

async function axe(page, what) {
  await wait(600);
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
const until = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);
const text = (page, sel) => page.evaluate(s => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ') ?? '', sel);
const poll = async f => { for (let i = 0; i < 50; i++) { if (await f().catch(() => false)) return true; await wait(100); } return false; };

/** a screen at 390, 320 (sideways, axe) and 1280 px; screenshots of the default view at 390 and 1280 */
async function look(page, hash, sel, what, name, { shots = true } = {}) {
  for (const w of [390, 320, 1280]) {
    await page.setViewportSize({ width: w, height: w === 1280 ? 800 : 844 });
    const shown = await go(page, hash, sel);
    ok(shown, `${what}: renders at ${w} px`);
    if (w === 320) {
      ok(await noSideways(page), `${what}: nothing scrolls sideways at 320 px`);
      await axe(page, `${what}, 320 px`);
    }
    if (shots && w !== 320) { await wait(300); await shot(page, `${name}-${w === 390 ? 'phone' : 'computer'}`); }
  }
  await page.setViewportSize({ width: 390, height: 844 });
}

(async () => {
  const url = await appUrl(ROOT);
  const { fake, demo, DEMO } = await instFake();
  const S = demo.school.id, C = demo.classId, A = demo.assignmentId;
  const owner = fake.client(DEMO.owner), teacher = fake.client(DEMO.teacher), guardian = fake.client(DEMO.guardian);
  const L0 = DEMO.learners[0];
  // a year group over the class, with a limit of 30 minutes a day; the demo assignment takes 40 (over it)
  const root = await owner.orgCreateUnit({ tenantId: S, kind: 'school', name: 'Demo School' });
  const year = await owner.orgCreateUnit({ tenantId: S, parentId: root.id, kind: 'section', name: 'Year 10' });
  await owner.orgCreateUnit({ tenantId: S, parentId: year.id, kind: 'class', name: 'Maths B', classId: C });
  await owner.assignSetLoadLimits({ tenantId: S, unitId: year.id, scope: 'school', minutesPerDay: 30 });
  await teacher.assignSetEstimate({ tenantId: S, assignmentId: A, estimatedMinutes: 40, workKind: 'homework' });
  // announcements: one sent, one scheduled
  await teacher.commAnnounce({ tenantId: S, scope: 'class', classId: C, audience: ['learners', 'guardians'], title: 'Bring calculators', body: 'On Monday, please.' });
  await teacher.commScheduleAnnouncement({ tenantId: S, scope: 'class', classId: C, audience: ['guardians'], title: 'Parents’ evening', body: 'Thursday at 18:00.', sendAt: new Date(fake.now() + 3 * DAY).toISOString() });
  // conversations: the teacher with the first learner (whose guardian reads along), the guardian with the teacher
  await teacher.commSendMessage({ tenantId: S, to: L0, body: 'Remember the graph.' });
  await guardian.commSendMessage({ tenantId: S, to: DEMO.teacher, body: 'Could we talk on Thursday?' });
  // office hours on Thursdays, 14:00–15:00 by video
  await teacher.commPublishOfficeHours({ tenantId: S, timeZone: 'Europe/Athens', windows: [{ day: 4, start: '14:00', end: '15:00', slotMinutes: 15, capacity: 1, place: { kind: 'video', url: 'https://meet.example.org/nikos' } }], noticeHours: 0 });
  // an oral check on the first learner's hand-in
  const subs = await teacher.assignListSubmissions({ tenantId: S, assignmentId: A });
  const sub0 = subs.submissions.find(s => s.learnerId === L0).submissionId;
  const sub1 = subs.submissions.find(s => s.learnerId === DEMO.learners[1]).submissionId;
  await teacher.assignRequestOralCheck({ tenantId: S, submissionId: sub0, reason: 'Much beyond the drafts; ask how the graph was made.' });

  const browser = await chromium.launch();
  const dir = SHOTS || '';

  console.log('— 1 · staff');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.clock.setFixedTime(new Date(fake.now())); // the device’s today is the fake server’s
    const page = await openInst(ctx, url, { fake, person: DEMO.teacher, hash: '#/inst/comm/announce' });
    // announcements: A (default), B, C
    await look(page, '#/inst/comm/announce', 'noema-inst-comm-announce .cm-ann-form', 'announcements · A write', 'comm-announce');
    ok((await page.$$('noema-inst-comm-announce .cm-ann')).length === 2, 'the sent and the scheduled one are listed below the form');
    await page.fill('#cm-ann-title', 'Lab safety day');
    await page.fill('#cm-ann-body', 'Friday, in the lab.');
    await page.click('noema-inst-comm-announce .cm-send');
    ok(await until(page, () => document.querySelectorAll('noema-inst-comm-announce .cm-ann').length === 3), 'Send: the announcement goes out and is listed');
    await page.selectOption('#cm-ann-when', 'later');
    await page.fill('#cm-ann-title', 'Museum visit');
    await page.fill('#cm-ann-body', 'Sign the form.');
    await page.fill('#cm-ann-at', '2027-02-10T08:00');
    await page.click('noema-inst-comm-announce .cm-send');
    ok(await until(page, () => document.querySelectorAll('noema-inst-comm-announce .cm-ann[data-status="scheduled"]').length === 2), 'Schedule: it waits as scheduled');
    await look(page, '#/inst/comm/announce?view=b', 'noema-inst-comm-announce .cm-filter', 'announcements · B list', 'comm-announce-b', { shots: false });
    await page.click('noema-inst-comm-announce .cm-filter >> nth=2');
    ok(await until(page, () => [...document.querySelectorAll('noema-inst-comm-announce .cm-ann')].every(e => e.dataset.status === 'scheduled')), 'B: the filter keeps the scheduled ones');
    await page.click('noema-inst-comm-announce .cm-new');
    ok(await page.isVisible('#cm-ann-title'), 'B: New unfolds the form');
    await look(page, '#/inst/comm/announce?view=c', 'noema-inst-comm-announce article.cm-ann', 'announcements · C feed', 'comm-announce-c', { shots: false });
    ok(/Reached \d+ (person|people)/.test(await text(page, 'noema-inst-comm-announce')), 'C: each sent one says how many it reached');
    await page.click('noema-inst-comm-announce article.cm-ann[data-status="scheduled"] .ia-menu-w > button');
    await page.click('noema-inst-comm-announce article.cm-ann[data-status="scheduled"] .cm-cancel');
    ok(await poll(async () => (await teacher.commListAnnouncements({ tenantId: S, managed: true })).announcements.some(a => a.status === 'cancelled')), 'C: ⋮ › Cancel cancels a scheduled one');

    // conversations: A, B, one conversation, a new one
    await look(page, '#/inst/comm/messages', 'noema-inst-comm-messages .cm-conv', 'conversations · A', 'comm-messages');
    await look(page, '#/inst/comm/messages?view=b', 'noema-inst-comm-messages .cm-group', 'conversations · B by people', 'comm-messages-b', { shots: false });
    ok((await page.$$('noema-inst-comm-messages .cm-group')).length === 2, 'B: learners and guardians apart');
    await go(page, '#/inst/comm/messages', 'noema-inst-comm-messages .cm-conv');
    const convHref = await page.$eval('noema-inst-comm-messages .cm-conv', a => a.getAttribute('href'));
    await look(page, convHref, 'noema-inst-comm-conversation .cm-rule', 'a conversation with the rule on top', 'comm-conversation');
    ok(/Maria Pappa can also read this conversation/.test(await text(page, 'noema-inst-comm-conversation .cm-rule')) || /guardian/i.test(await text(page, 'noema-inst-comm-conversation .cm-rule')), 'the rule on top says the guardian reads along');
    await page.fill('#cm-msg', 'See you on Monday.');
    await page.click('noema-inst-comm-conversation .cm-send');
    ok(await until(page, () => /See you on Monday/.test(document.querySelector('noema-inst-comm-conversation .cm-bubbles')?.textContent || '')), 'an answer is sent and shown');
    await go(page, '#/inst/comm/messages', 'noema-inst-comm-messages .cm-new');
    await page.click('noema-inst-comm-messages .cm-new');
    await page.waitForSelector('#cm-to', { timeout: 10000 }).catch(() => null);
    await page.selectOption('#cm-to', DEMO.learners[2]);
    ok(await page.waitForSelector('noema-inst-comm-messages .cm-new-msg .cm-rule', { timeout: 10000 }).then(() => true, () => false), 'New message: the rule shows before the first message');
    ok(await noSideways(page), 'New message: nothing scrolls sideways');
    await axe(page, 'a new message with its rule');
    await page.fill('#cm-first', 'Hello Chloe.');
    await page.click('noema-inst-comm-messages .cm-new-msg .cm-send');
    ok(await page.waitForSelector('noema-inst-comm-conversation .cm-bubbles', { timeout: 10000 }).then(() => true, () => false), 'the first message starts the conversation and opens it');

    // office hours: the week grid, the editor, publish
    await look(page, '#/inst/comm/office', 'noema-inst-comm-office .cm-week', 'office hours · my week grid', 'comm-office');
    await page.click('noema-inst-comm-office .cm-next');
    await page.click('noema-inst-comm-office .cm-edit-hours');
    await page.waitForSelector('noema-inst-comm-office .cm-window', { timeout: 10000 });
    await page.click('noema-inst-comm-office .cm-add');
    await page.fill('#cm-w1-url', 'https://meet.example.org/nikos2');
    ok(await noSideways(page), 'the editor: nothing scrolls sideways');
    await axe(page, 'the office hours editor');
    await shot(page, 'comm-office-editor-phone');
    await page.click('noema-inst-comm-office .cm-publish');
    ok(await poll(async () => (await teacher.commGetOfficeHours({ tenantId: S })).windows.length === 2), 'Publish: the new window is on the server');

    // public profile: A, B, a switch per part, share by link
    await look(page, '#/inst/comm/profile', 'noema-inst-comm-profile .cm-part', 'public profile · A preview', 'comm-profile');
    await page.click('noema-inst-comm-profile .cm-part[data-part="officeHours"] .cm-part-sw');
    ok(await poll(async () => (await teacher.tutorGetPublicProfile({ tenantId: S, personId: DEMO.teacher })).own?.levels.officeHours === 'families'), 'a part’s switch shows it to families');
    await page.click('noema-inst-comm-profile .cm-share');
    ok(await until(page, () => !!document.querySelector('noema-inst-comm-profile .cm-link')), 'Share by link: the link is shown');
    link = await page.$eval('noema-inst-comm-profile a.cm-link', a => a.getAttribute('href'));
    await look(page, '#/inst/comm/profile?view=b', 'noema-inst-comm-profile .cm-profile-form', 'public profile · B form', 'comm-profile-b', { shots: false });
    await page.fill('#cm-p-subjects', 'Mathematics, Physics');
    await page.fill('#cm-p-bio', 'I teach through experiments.');
    await page.click('noema-inst-comm-profile .cm-save');
    const saved = await page.waitForSelector('noema-inst-comm-profile article.cm-profile', { timeout: 10000 }).then(() => true, () => false);
    ok(saved, 'B: saved, then the preview');
    if (!saved) console.log('     ' + (await text(page, 'noema-inst-comm-profile')).slice(0, 600));
    ok(await noSideways(page), 'B preview: nothing scrolls sideways');
    await axe(page, 'the profile’s preview');

    // homework load: B week, C meters, the heat map, oral checks C and B, a writing history
    await look(page, '#/inst/load', 'noema-inst-load-week .ld-grid', 'homework load · B week', 'load-week');
    ok(/over/i.test(await text(page, 'noema-inst-load-week .ld-grid')), 'B: the day over the limit is marked');
    await look(page, '#/inst/load?view=c', 'noema-inst-load-week .ld-meters', 'homework load · C meters', 'load-week-c', { shots: false });
    await page.selectOption('#ld-learner', L0);
    ok(await until(page, () => !!document.querySelector('noema-inst-load-week .ld-over')), 'C: one learner’s day over the limit');
    ok(await go(page, '#/inst/load/units', 'noema-inst-load-units .ld-forbidden'), 'the heat map: a teacher who oversees no unit is told so');
    await look(page, '#/inst/load/oral', 'noema-inst-load-oral .ld-check', 'oral checks · C cards', 'load-oral');
    await page.fill('[id^="ld-place-"]', 'Room 12');
    await page.click('noema-inst-load-oral .ld-schedule');
    ok(await until(page, () => !!document.querySelector('noema-inst-load-oral .ld-check[data-state="scheduled"]')), 'C: the talk is scheduled');
    ok(await page.isVisible('noema-inst-load-oral .ld-later'), 'C: before the talk, the notes wait for it');
    // the talk takes place: a day later
    fake.setNow(fake.now() + 2 * DAY);
    await ctx.clock.setFixedTime(new Date(fake.now()));
    await go(page, '#/inst/load', 'noema-inst-load-week');
    await go(page, '#/inst/load/oral', '[id^="ld-notes-"]');
    await page.fill('[id^="ld-notes-"]', 'Explained the graph and the error bars well.');
    await page.check('input[value="explained"]');
    await page.fill('[id^="ld-why-"]', 'Knew the work in depth.');
    await page.click('noema-inst-load-oral .ld-record');
    const recorded = await until(page, () => !!document.querySelector('noema-inst-load-oral .ld-check[data-state="done"]'));
    ok(recorded, 'C: after the talk, notes and the judgement are recorded');
    if (!recorded) console.log('     ' + (await text(page, 'noema-inst-load-oral')).slice(0, 700));
    await look(page, '#/inst/load/oral?view=b', 'noema-inst-load-oral main, noema-inst-load-oral .ia-page', 'oral checks · B open list', 'load-oral-b', { shots: false });
    await look(page, '#/inst/load/history/' + sub1, 'noema-inst-load-history .ld-history', 'a writing history', 'load-history');
    await page.click('noema-inst-load-history .ld-ask');
    await page.fill('#ld-reason', 'Ask how the second answer was found.');
    await page.click('noema-inst-load-history .ld-send');
    ok(await page.waitForSelector('noema-inst-load-oral', { timeout: 10000 }).then(() => true, () => false), 'Ask: the check is flagged and the list opens');
    ok(await poll(async () => (await teacher.assignListOralChecks({ tenantId: S })).oralChecks.some(x => x.submissionId === sub1)), 'the new check is on the server');
    await ctx.close();
  }

  console.log('— 1b · the owner: the heat map of a year group');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.clock.setFixedTime(new Date(fake.now()));
    const page = await openInst(ctx, url, { fake, person: DEMO.owner, hash: '#/inst/load/units' });
    await look(page, '#/inst/load/units', 'noema-inst-load-units .ld-heat', 'homework load · heat map', 'load-units');
    ok((await page.$$('noema-inst-load-units .ld-heat tbody tr')).length === 1, 'the heat map: the class of the year group');
    await ctx.close();
  }

  console.log('— 2 · a learner and a guardian');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.clock.setFixedTime(new Date(fake.now())); // the device’s today is the fake server’s
    const page = await openInst(ctx, url, { fake, person: L0, hash: '#/inst/comm/announce' });
    await look(page, '#/inst/comm/announce', 'noema-inst-comm-announce article.cm-ann', 'a learner’s announcements', 'comm-announce-learner');
    ok(!(await page.$('noema-inst-comm-announce .cm-ann-form')), 'a learner reads, and writes no announcement');
    await look(page, '#/inst/comm/messages', 'noema-inst-comm-messages .cm-conv', 'a learner’s conversations', 'comm-messages-learner');
    await look(page, '#/inst/comm/office', 'noema-inst-comm-office .cm-week', 'office hours · a learner’s week grid', 'comm-office-learner');
    await page.click('noema-inst-comm-office .cm-slot.cm-open');
    await page.fill('#cm-note', 'The graph');
    await page.click('noema-inst-comm-office .cm-book');
    ok(await until(page, () => !!document.querySelector('noema-inst-comm-office .cm-slot.cm-mine')), 'a free slot is booked with a press: it shows as yours');
    await page.click('noema-inst-comm-office button.cm-slot.cm-mine');
    await page.click('noema-inst-comm-office .cm-picked .cm-cancel-b');
    ok(await until(page, () => !document.querySelector('noema-inst-comm-office .cm-slot.cm-mine')), 'pressing your booking cancels it');
    await look(page, '#/inst/load/mine', 'noema-inst-load-mine .ld-meters', 'a learner’s own load', 'load-mine');
    await look(page, '#/inst/comm/staff/' + DEMO.teacher, 'noema-inst-comm-staff .cm-profile', 'a teacher’s profile as a learner sees it', 'comm-staff', { shots: false });
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.clock.setFixedTime(new Date(fake.now())); // the device’s today is the fake server’s
    const page = await openInst(ctx, url, { fake, person: DEMO.guardian, hash: '#/inst/comm/messages' });
    await look(page, '#/inst/comm/messages', 'noema-inst-comm-messages .cm-conv', 'a guardian’s conversations', 'comm-messages-family');
    ok(/About Ana Pappa/.test(await text(page, 'noema-inst-comm-messages')), 'the guardian reads their child’s conversation with the teacher');
    await look(page, '#/inst/comm/announce', 'noema-inst-comm-announce article.cm-ann', 'a guardian’s announcements', 'comm-announce-family', { shots: false });
    await look(page, '#/inst/comm/office', 'noema-inst-comm-office .cm-week', 'office hours · Family', 'comm-office-family');
    await page.click('noema-inst-comm-office .cm-slot.cm-open');
    await page.click('noema-inst-comm-office .cm-book');
    ok(await poll(async () => (await guardian.commListBookings({ tenantId: S, from: new Date(fake.now() - DAY).toISOString(), to: new Date(fake.now() + 30 * DAY).toISOString() })).bookings.some(b => b.attendeeId === L0 && b.status === 'confirmed')), 'a guardian books for their child');
    console.log('— 3 · the profile’s link');
    await look(page, link, 'noema-inst-comm-card .cm-profile', 'the public link page', 'comm-card');
    ok(/Nikos Georgiou|Nikos/.test(await text(page, 'noema-inst-comm-card .cm-profile')), 'the link shows the public parts');
    await ctx.close();
  }

  await browser.close();
  if (dir) console.log('screenshots: ' + dir);
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
