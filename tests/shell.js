/* The new frame (src/composition/ui-root.ts and src/ui/screens/shell, docs/UI_MAP.md), Playwright + Chromium:
     A. first start: what do you learn → who comes with you (29 characters) → Today; tabs follow the choice
     B. Knowledge, the Shelf and its ⋮ menus; a subject from the Shelf: chapters as a list or as cards, Practice ▾, the subject's ⋮
     C. chapter (Theory · Practice · Traps), section (reading mode, Ask ▾), the tutor sheet
     D. a Roadmap as a page: the path upwards, the character at the next station, map ↔ list, the station panel
     E. Me: what I learn, language & appearance (game mode), the character gallery and the 5-minute preview
     F. reactions: at most one big reaction every 3 minutes, milestones always, calm/off, a strict character
     G. Greek menus: the tutor's Greek name, Roadmap = Οδικός χάρτης; wide screens: the rail
   Usage: node tests/shell.js <prepared-repo-dir> */
const { chromium } = require(process.env.PW || 'playwright');
const { appUrl } = require('./serve');   // the app over http, as the website serves it (tests/serve.js)
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const SHOTS = process.env.SHOTS || '/tmp/noema_shots'; fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✅ ' : '  ❌ ') + m); if (!c) fails++; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 15000, step = 200) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return true; } catch (e) { } await wait(step); } return false; };
function errs(page, bag) { page.on('pageerror', e => bag.push('PAGEERROR ' + e.message)); page.on('console', m => { if (m.type() === 'error' && !/net::ERR|404|Failed to load resource|Not allowed to load local resource: file:/.test(m.text())) bag.push(m.text()); }); }
const texts = (page, sel) => page.$$eval(sel, l => l.map(x => x.textContent.trim()));
// a ⋮ / ▾ menu's items: the title of each, without its icon or its explanation
const menuItems = async (page, btn) => { await page.click(btn); await wait(250); const t = await page.$$eval('.ns-pop button', l => l.map(x => (x.querySelector('.mt')?.firstChild?.textContent || x.textContent).trim())); await page.keyboard.press('Escape'); await wait(150); return t; };
const has = (list, want) => want.every(w => list.some(x => x.startsWith(w)));
/** open a ⋮ / ▾ menu and run one of its items */
const pick = async (page, btn, label) => { await page.click(btn); await page.waitForSelector('.ns-pop', { timeout: 5000 }); const b = page.locator('.ns-pop button', { hasText: label }).first();
  if (!(await b.count())) throw new Error(`no “${label}” in the menu: ` + (await texts(page, '.ns-pop button')).join(' | ')); await b.click({ timeout: 5000 }); };

(async () => {
  const browser = await chromium.launch();
  const url = await appUrl(ROOT);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); const E = []; errs(page, E);

  console.log('A. first start');
  await page.goto(url); await page.evaluate(() => { localStorage.clear(); localStorage.setItem('noema-test:newUI', '1'); }); await page.reload();
  ok(await until(() => page.$('.ns-onb [data-pick="know"]')), 'the first-time questions open: what do you want to learn');
  ok(await page.$$eval('.ns-onb .ns-choice', l => l.length) === 3, 'three choices: knowledge · languages · both');
  await page.click('[data-pick="know"]'); await wait(300);
  ok(await page.$$eval('.ns-pick button', l => l.length) === 29, 'who comes with you: 29 characters');
  ok(await page.$$eval('.ns-pickgroups .ns-chgrp', l => l.map(d => d.dataset.group + (d.open ? '+' : '')).join(',')) === 'animals,tales,grown', 'three folded groups: pet friends and fruits, fairy tales, serious');
  await page.click('.ns-chgrp[data-group="grown"] summary'); await wait(200);
  await page.click('[data-onbm="robot"]'); await wait(200);
  ok(await page.evaluate(() => document.documentElement.dataset.m) === 'robot', 'picking one dresses the app at once');
  await page.screenshot({ path: SHOTS + '/sh_a1_onboarding.png' });
  await page.click('[data-onbdone]'); await wait(600);
  const set0 = await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get(`noema1:${Noema.account.id}:a:settings`) || '{}'));
  ok(set0.character === 'robot' && set0.world === 'know' && set0.onboarded > 0, 'the choices are saved in the account settings: ' + JSON.stringify({ c: set0.character, w: set0.world }));
  ok(!(await page.$('.ns-onb')), 'the questions are gone; they do not come back');
  ok(JSON.stringify(await page.$$eval('.ns-tab', l => l.map(x => x.dataset.tab))) === '["today","learn","discover","vault","progress"]', 'tabs: Today · Knowledge · Discover · Vault · Progress (no Languages for “knowledge”)');
  ok(await page.$('.ns-hello') && await page.$('.ns-duo'), 'Today: hello, review and mistakes gym');
  ok(await page.$eval('#ns-fab', b => !b.hidden && b.classList.contains('full') && b.textContent.includes('Cobalt')), 'the tutor is there from the start: the whole character, with its name');
  await page.goto(url + '#/me/profile'); await until(() => page.$('.ns-accbody'), 12000);
  ok(await page.$('.ns-accbody') && !(await page.$('.ns-view .ns-panel .btn.primary')), 'Me › Profile works before any subject is opened');
  ok(await page.evaluate(() => document.documentElement.lang) === 'en', 'the page language is the menus’ language on the frame’s pages');
  await page.reload(); await wait(1200);
  await page.click('#ns-fab'); await until(() => page.$('.drawer.open'), 12000);
  ok(await page.$('.drawer.open') && await page.evaluate(() => location.hash === '#/me/profile'), 'the tutor opens from any page, even before a subject is opened');
  await page.evaluate(() => NoemaTutor.current().session.close());
  await page.goto(url); await page.reload(); await wait(1200);
  ok(!(await page.$('.ns-onb')) && await page.$('.ns-hello'), 'after a reload the app opens on Today, no picker, no questions');

  console.log('B. Knowledge, the Shelf, a subject');
  await page.click('.ns-tab[data-tab="learn"]'); await wait(500);
  ok(await page.$('noema-roadmap-library .cm-new') && await page.$('noema-roadmap-library .cm-shelflink'), 'Knowledge: Roadmaps first (+ New Roadmap), the Shelf as a quiet link');
  ok((await menuItems(page, '#ns-top .ns-menubtn')).some(t => t.includes('Import a Roadmap')), 'Knowledge ⋮: import a map, Roadmaps others share, the Shelf');
  await page.click('noema-roadmap-library .cm-shelflink'); await wait(800);
  const shelf = await texts(page, '.ns-subj b');
  ok(['Databricks', 'Demo Physics', 'Secret Notes'].every(t => shelf.some(x => x.startsWith(t))), 'the Shelf lists the subjects on no Roadmap: ' + shelf.join(' | '));
  const sm = await menuItems(page, '.ns-itemwrap:has([data-subject="demo-physics"]) .ns-menubtn'), sm2 = await menuItems(page, '.ns-itemwrap:has([data-subject="secret-notes"]) .ns-menubtn');
  ok(has(sm, ['Study', 'Put it on a Roadmap', 'Edit', 'Export the package']) && !has(sm, ['Share']), 'a library subject’s ⋮ on the Shelf: ' + sm.join(' · '));
  ok(has(sm2, ['Study', 'Put it on a Roadmap', 'Edit', 'Share', 'Export the package']), 'your own subject’s ⋮ adds Share: ' + sm2.join(' · '));
  await page.click('[data-subject="demo-physics"]');
  ok(await until(() => page.$('.subjhead')), 'a subject from the Shelf opens its page (#/subject)');
  ok(await page.evaluate(() => location.hash) === '#/subject', 'address: #/subject');
  ok((await texts(page, '.ns-crumbs > *')).join(' ').includes('Shelf'), 'crumbs: Shelf › the subject');
  ok(await page.$('.chapters .chcard') && !(await page.$('.chlist')), 'chapters as cards by default');
  ok(await page.$$eval('.subjhead', l => l.length === 1 && !l[0].querySelector('.subjemo')) && !(await page.$('.nodebanner')), 'one plain header (title, one line, one bar): no emoji tile, no second banner');
  await page.click('.chviewseg [data-v="list"]'); await wait(300);
  ok(await page.$('.chlist .chrow') && await page.evaluate(() => NoemaCore.storage.kv.get('noema-chview')) === 'list', 'the list stays as a second view, remembered');
  await page.click('.chviewseg [data-v="cards"]'); await wait(200);
  const pm = await menuItems(page, '.ns-practicebtn');
  ok(has(pm, ['Mixed practice', 'Flashcards', 'Debug drills', 'Mistakes gym', 'Lightning round', 'Ask Cobalt']), 'Practice ▾: ' + pm.join(' · '));
  const um = await menuItems(page, '#ns-top .ns-menubtn');
  ok(has(um, ['Search this subject', 'Sources', 'Focus sprint', 'Put it on a Roadmap', 'Edit', 'Export the package', 'Choose a subject', 'Reset my progress']) && !has(um, ['Share']), 'the subject’s ⋮ holds the rest (no Share for a library subject): ' + um.join(' · '));
  ok(await page.$eval('#ns-fab', b => !b.hidden && b.classList.contains('full')), 'the tutor = the character, full body on the subject page');
  await page.screenshot({ path: SHOTS + '/sh_b1_subject.png' });

  console.log('C. chapter, section, tutor');
  const ch = await page.evaluate(() => COURSE[0].id), sec = await page.evaluate(() => COURSE[0].sections[0].id);
  await page.goto(url + '#/ch/' + ch); await until(() => page.$('.chhead'));
  ok(await page.$$eval('.tabs button', l => l.length) === 3, 'a chapter: Theory · Practice · Traps');
  { const many = await page.evaluate(() => COURSE.length > 1), t = await page.$eval('.nextch', b => b.textContent).catch(() => '');
    ok(!many || (t.startsWith('Next: ') && t.includes(await page.evaluate(() => COURSE[1].title))), 'a chapter page offers the next chapter by its title: ' + t);
    if (many) { await page.click('.nextch'); await wait(400); ok(await page.evaluate(() => location.hash === '#/ch/' + COURSE[1].id), '→ opens the next chapter');
      await page.click('#ns-top .ns-back'); await wait(400); ok(await page.evaluate(c => location.hash === '#/ch/' + c, ch), '← returns to the chapter it came from (not the chapter list)'); } }
  await page.click('.tabs button:nth-child(2)'); await wait(300);
  ok(await page.$$eval('.plist .pitem', l => l.length) >= 3, 'Practice: the ways to practise the chapter, one list');
  await page.click('.tabs button:nth-child(3)'); await wait(300);
  ok(await page.evaluate(() => location.hash.endsWith('/traps')), 'Traps: its own tab');
  { const t = await page.$$eval('.callout.pitfall', l => l.map(x => ({ text: x.textContent, fix: !!x.querySelector(':scope > div > b') })));
    ok(t.length && t.every(x => !/<\/?b>/.test(x.text)) && t.some(x => x.fix), 'Traps: the fix line’s label is bold, no raw <b> tags (' + t.length + ' cards)'); }
  await page.goto(url + '#/s/' + sec); await until(() => page.$('.reader'));
  ok(await page.evaluate(() => document.body.classList.contains('ns-reading')) && await page.$eval('#ns-fab', b => !b.hidden && b.classList.contains('full')), 'reading: the tutor stays, whole, with its name');
  await page.evaluate(() => document.querySelector('.continue .btn.ghost')?.click()); await wait(300);
  { const more = await page.evaluate(() => { const { SEC } = NoemaCore.studyUi.subject(); return Object.keys(SEC).length > 1; }), t = await page.$eval('.ns-secnav .secnext', b => b.textContent).catch(() => '');
    ok(!(await page.$('.ns-askbtn')) && t.includes(more ? 'Next section' : 'Practise the chapter'), 'the section ends with one big button (“Next section”, or the chapter’s practice after the last one), no Ask button: ' + t); }
  ok(has(await menuItems(page, '#ns-top .ns-menubtn'), ['A new question']), 'section ⋮: a new question');
  await page.click('#ns-fab'); await wait(500);
  ok(await page.$('.drawer.open .avatar.face svg'), 'the tutor opens with the character’s face');
  ok((await page.$eval('.drawer .dh', d => d.textContent)).includes('Cobalt'), 'the tutor has the character’s name');
  ok((await page.$eval('.drawer .ns-modelabel', d => d.textContent)) === 'How Cobalt helps you' && (await page.$eval('.drawer .ns-modesel', d => d.textContent)).startsWith('Socratic · I ask you'), 'the tutor: “How Cobalt helps you” over one list of the modes');
  ok(await page.$$eval('.drawer button', l => l.filter(b => b.offsetParent).length) <= 6 && !(await page.$('.drawer .starters, .drawer .modechips, .drawer select')), 'the tutor is quiet: ⋮, ✕, the mode, the chip’s ✕ and send; no starters, chips or pickers');
  ok((await page.$eval('.drawer .ns-forchip', d => d.textContent)).startsWith('For: ') && (await page.$eval('.drawer .msg.ai', d => d.textContent)).startsWith('Hi '), 'a “For: …” chip and a greeting');
  await page.click('.drawer .ns-modesel'); await wait(250);
  ok(has(await page.$$eval('.drawer .ns-pop button', l => l.map(x => x.querySelector('.mt')?.firstChild?.textContent.trim())), ['Socratic', 'Explain', 'Quiz', 'Interview', 'Case simulation']), 'the modes, each with its line');
  await page.click('.drawer .ns-pop button:has-text("Explain")'); await wait(250);
  ok((await page.$eval('.drawer .ns-modesel b', d => d.textContent)) === 'Explain' && await page.evaluate(() => NoemaTutor.current().session.mode) === 'explain', 'picking a mode');
  ok(has(await menuItems(page, '.drawer .ns-menubtn'), ['Conversation history', 'New conversation', 'Conversation language']), 'the tutor’s ⋮: history, new, language (export once there is a conversation)');
  await page.evaluate(() => { NoemaTutor.current().session.mode = 'socratic'; });
  await page.evaluate(() => NoemaTutor.current().session.close());

  console.log('D. a Roadmap as a page');
  const cid = await page.evaluate(() => {
    const C = NoemaCurriculum, acc = Noema.account.id; const c = C.blank({ goal: 'Data engineering', language: 'en', provider: 'auto', prefetch: 0 });
    const mk = (id, title, role) => ({ id, title, summary: title, role, part: C.PART[role], learningGoals: ['Explain ' + id], plannedAt: '2026-01-01T00:00:00.000Z', chapters: [1, 2, 3].map(i => ({ ref: 'c' + i, title: `${title} ${i}`, goals: ['g'], coverage: ['t'] })) });
    c.nodes = { a: mk('a', 'Python basics', 'foundation'), b: mk('b', 'SQL', 'foundation'), d: mk('d', 'Spark DataFrames', 'aspect'), e: mk('e', 'Delta Lake', 'aspect'), f: mk('f', 'Pipelines', 'synthesis') };
    c.edges = [{ from: 'a', to: 'd' }, { from: 'b', to: 'd' }, { from: 'b', to: 'e' }, { from: 'd', to: 'f' }, { from: 'e', to: 'f' }];
    c.goalId = 'f'; c.paths = { minimal: [], deep: C.order(c) }; c.title = 'Data engineer'; c.status = 'ready'; C.save(acc, c); return c.id;
  });
  await page.goto(url + '#/learn'); await until(() => page.$('noema-roadmap-library .cm-card'));
  ok((await page.$eval('noema-roadmap-library .cm-card', b => b.textContent)).includes('0/5 mastered'), 'Knowledge: the Roadmap card with its progress');
  await page.click('noema-roadmap-library .cm-card'); await until(() => page.$('noema-roadmap-map .cm-node'));
  ok(await page.$('noema-roadmap-map .cm-vert') && await page.$$eval('.cm-node[data-id]', l => l.length) === 5, 'the map is a page; the path grows upwards (5 stations)');
  const ya = await page.$eval('.cm-node[data-id="a"]', b => b.getBoundingClientRect().top), yf = await page.$eval('.cm-node[data-id="f"]', b => b.getBoundingClientRect().top);
  ok(ya > yf, 'the first station is at the bottom, the goal at the top');
  ok(await page.$('.cm-node.cm-nextup .cm-hero svg'), 'the character waits at the next station');
  const mm = await menuItems(page, '#ns-top .ns-menubtn');
  ok(has(mm, ['Show as a list', 'Add a step', 'Share', 'Settings', 'Export (.json)', 'What the signs mean']), 'the map’s ⋮: ' + mm.join(' · '));
  ok(!(await page.isVisible('noema-roadmap-map .cm-legend')) && !(await page.$('noema-roadmap-map .cm-legendbtn')) && !(await page.$('noema-roadmap-map .cm-sharetool')), 'the legend and the share/settings buttons moved into ⋮');
  await page.click('.cm-vbtn[data-list="true"]'); await wait(300);
  ok(await page.$$eval('.cm-list .cm-listnode', l => l.length) === 5 && await page.evaluate(() => NoemaCore.storage.kv.get('noema-mapview')) === 'list', 'Map ↔ List (remembered)');
  await page.click('.cm-listnode[data-id="a"]'); await wait(300);
  ok(await page.$('.cm-panel.on'), 'a station opens its panel');
  ok((await page.$eval('.cm-panel.on .cm-editbtn', b => [b.textContent, b.title].join('|'))) === '✏️|Edit this step' && !(await page.$$eval('.cm-panel.on p', l => l.some(p => p.textContent.trim() === 'Python basics'))), 'the panel: no description (its contents say it), ✏️ edits the step');
  await page.screenshot({ path: SHOTS + '/sh_d1_map_list.png' });
  await page.click('.cm-vbtn[data-list="false"]'); await wait(200);
  ok(await page.evaluate(() => document.body.classList.contains('ns-mapmode')), 'the map takes the whole page');
  await page.goto(url + '#/progress'); await wait(400);
  ok(!(await page.evaluate(() => document.body.classList.contains('ns-mapmode'))), 'leaving the map gives the page back');

  console.log('E. Me');
  { const items = await menuItems(page, '#ns-topme');
    ok(JSON.stringify(items) === JSON.stringify(['Me', 'Settings', 'Help', 'My subjects', 'Switch account', 'Log out']), 'Me ▾: Me · Settings · Help · My subjects — Switch account · Log out: ' + items.join(' · '));
    await page.click('#ns-topme'); await wait(250);
    ok(await page.$$eval('.ns-pop.ns-mepop > hr', l => l.length) === 1 && await page.$eval('.ns-pop.ns-mepop', p => { const r = p.getBoundingClientRect(); return r.right <= innerWidth && r.top > 0; }), 'a line before Switch account / Log out; the menu stays on the screen');
    await page.click('#ns-topme'); await wait(200);
    ok(!(await page.$('.ns-pop')), 'tapping Me again closes it'); }
  await pick(page, '#ns-topme', 'Settings'); await wait(400);
  ok(await page.evaluate(() => location.hash) === '#/me' && (await texts(page, '.ns-view h1'))[0] === 'Settings', 'Me ▾ › Settings');
  { const l = await texts(page, '.ns-view .ns-list .ns-item b');
    ok(!l.includes('Help') && !l.includes('My subjects') && l.includes('Profile') && l.includes('Data and sync'), 'Settings: Help and My subjects have their own places now: ' + l.join(' · '));
    ok(await page.$('.ns-view .ns-fitrow .ns-logout') && (await texts(page, '.ns-view .ns-fitrow button')).join('|') === 'Switch profile|Log out', 'Log out next to Switch profile'); }
  await page.click('.ns-seg button:nth-child(3)'); await wait(300);
  ok((await page.$$eval('.ns-tab', l => l.map(x => x.dataset.tab))).includes('lang'), 'what I learn: both → the Languages tab appears');
  await page.click('.ns-seg button:nth-child(1)'); await wait(200);
  await page.goto(url + '#/me/look'); await wait(400);
  await page.click('.ns-seg [data-v="calm"]'); await wait(200);
  ok(await page.evaluate(() => NoemaThemes.game()) === 'calm', 'how much game: calm');
  await page.click('.ns-seg [data-v="playful"]'); await wait(200);
  await page.goto(url + '#/character'); await wait(500);
  ok(await page.$$eval('.ns-gcard', l => l.length) === 29 && await page.$('.ns-gcard.cur[data-char="robot"]'), 'the gallery: 29 characters, each in its own clothes; yours marked');
  { const found = await Promise.all(['berry', 'robot', 'heron', 'prism'].map(k => page.locator(`.ns-gcard[data-char="${k}"]`).count()));
    ok(found.every(n => n === 1), 'the four new ones: strawberry, robot, heron, prism'); }
  { const serious = ['litM', 'litF', 'techM', 'techF', 'physM', 'physF', 'bioM', 'bioF', 'hydra'];
    const inGrown = await page.$$eval('.ns-chgrp[data-group="grown"] .ns-gcard', l => l.map(e => e.dataset.char));
    ok(serious.every(k => inGrown.includes(k)), 'the nine serious ones of 2026-10-09 sit in the Serious group: ' + serious.filter(k => !inGrown.includes(k)).join(','));
    const art = await page.evaluate(ks => ks.map(k => [k, /<svg/.test(NoemaArt.MASCOTS[k] || ''), /var\(--deco/.test(NoemaArt.land(k)), NoemaArt.collection(k, 5, 1).split('scale(0.').length - 1]), serious);
    ok(art.every(([, f, l, n]) => f && l && n === 5), 'each has a face with its props, a landscape in its deco colours and one item per chapter: ' + JSON.stringify(art.filter(([, f, l, n]) => !(f && l && n === 5)))); }
  ok(await page.$$eval('.ns-chgrp', l => l.length === 3 && l.every(d => !d.open)), 'the gallery: three groups, folded until opened');
  await page.click('.ns-chgrp[data-group="animals"] summary'); await wait(200);
  await page.click('[data-try="owl"]'); await wait(400);
  ok(await page.$('.ns-preview') && await page.evaluate(() => document.documentElement.dataset.m) === 'owl', 'try anyone for 5 minutes: the preview bar, the app in its clothes');
  await page.click('.ns-preview .btn:not(.primary)'); await wait(300);
  ok(!(await page.$('.ns-preview')) && await page.evaluate(() => document.documentElement.dataset.m) === 'robot', 'end of the try: back to yours');
  ok(await page.$$eval('.ns-gcard [data-choose]', l => l.length) >= 28 && /as often as you like/.test(await page.locator('.ns-view').innerText()), 'the first 15 days: change as often as you like (a “Choose” on every other character)');
  // a new character sticks everywhere: an open subject's own copy of the settings never writes the old one back (save, reload),
  // and a character chosen on another device or tab dresses this page at once (2026-10-22: the strawberry kept coming back)
  { await page.evaluate(() => document.querySelector('.ns-gcard[data-char="owl"] [data-choose]').click()); await wait(400);
    const engine = await page.evaluate(() => !!NoemaCore.studyUi.subject()); await page.evaluate(() => { const { flushSave } = NoemaCore.studyUi.subject(); try { flushSave(); } catch (e) { } });
    await page.reload(); await wait(1200);
    const kept = await page.evaluate(() => ({ stored: JSON.parse(NoemaCore.storage.kv.get(`noema1:${Noema.account.id}:a:settings`)).character, html: document.documentElement.dataset.m, cur: NoemaThemes.current(), fab: document.querySelector('#ns-fab .nm').textContent }));
    ok(engine && kept.stored === 'owl' && kept.html === 'owl' && kept.cur === 'owl' && kept.fab === 'Hootie', 'a chosen character survives the open subject’s saves and a reload: ' + JSON.stringify(kept));
    await page.evaluate(() => { const k = `noema1:${Noema.account.id}:a:settings`, s = JSON.parse(NoemaCore.storage.kv.get(k)); s.character = 'robot'; Noema.kv.set(k, JSON.stringify(s)); dispatchEvent(new CustomEvent('noema:remote', { detail: { acc: Noema.account.id, keys: [k] } })); });
    await wait(500);
    const remote = await page.evaluate(() => ({ html: document.documentElement.dataset.m, fab: document.querySelector('#ns-fab .nm').textContent }));
    ok(remote.html === 'robot' && remote.fab === 'Cobalt', 'a character chosen on another device dresses this page at once: ' + JSON.stringify(remote));
    await page.goto(url + '#/character'); await wait(500); }
  // during a try every surface shows the character on trial: one way to ask, NoemaThemes.current()
  if (!(await page.$eval('.ns-chgrp[data-group="animals"]', d => d.open))) { await page.click('.ns-chgrp[data-group="animals"] summary'); await wait(200); }
  await page.click('[data-try="owl"]'); await wait(400);
  const tr = await page.evaluate(() => ({ fab: document.querySelector('#ns-fab .nm').textContent, tutor: NoemaCore.studyUi.subject()?.TUTOR.name ?? 'Hootie', ask: NoemaShell.L('askTutor'), sub: NoemaShell.L('askTutorSub') }));
  ok(tr.fab === 'Hootie' && tr.ask === 'Ask Hootie' && tr.tutor === 'Hootie' && tr.sub.startsWith('Hootie asks you'), 'during a try the tutor everywhere is the one on trial: ' + JSON.stringify(tr));
  await page.goto(url + '#/me'); await wait(400);
  ok((await page.$eval('.ns-list .ns-item', b => b.textContent)).includes('Trying Hootie'), 'Me › Character says the try');
  await page.evaluate(() => sessionStorage.setItem('noema-preview', JSON.stringify({ m: 'owl', until: Date.now() + 1500 })));
  await page.reload(); await wait(700);
  const before = await page.evaluate(() => document.documentElement.dataset.m); await wait(2300);
  ok(before === 'owl' && await page.evaluate(() => document.documentElement.dataset.m) === 'robot' && (await page.$eval('#ns-fab .nm', b => b.textContent)) === 'Cobalt', 'after a reload a try still ends on time, and everything goes back to yours: ' + before);
  await page.evaluate(() => NoemaThemes.putSettings({ characterSince: Date.now() - 20 * 864e5, characterAt: Date.now() - 864e5 }));
  await page.goto(url + '#/character'); await wait(500);
  const nx = await page.evaluate(() => (NoemaThemes.nextChangeAt() - (Date.now() - 864e5)) / 864e5);
  ok(!(await page.$('.ns-gcard [data-choose]')) && Math.round(nx) === 5, 'after the first 15 days: once every 5 days (no “Choose”; the next change 5 days after the last): ' + nx);

  console.log('F. reactions');
  const R = await page.evaluate(() => {
    const X = NoemaShell.react, out = { cool: X.COOLDOWN };
    X.state.lastBig = 0; out.first = !!X.big('correct'); out.second = X.big('correct'); out.milestone = !!X.big('chapter');
    X.end(); NoemaThemes.putSettings({ game: 'calm' }); X.state.lastBig = 0; out.calm = X.big('correct'); out.calmMilestone = !!X.big('node');
    X.end(); NoemaThemes.putSettings({ game: 'off' }); X.state.lastBig = 0; X.big('level'); out.offStill = !!document.querySelector('.ns-cele.still') && !document.querySelector('.ns-cele .stage');
    NoemaThemes.putSettings({ game: 'playful' }); X.end(); return out;
  });
  ok(R.cool === 180000 && R.first && R.second === null, 'a big reaction at most once every 3 minutes');
  ok(R.milestone, 'milestones (a chapter finished…) always play');
  ok(R.calm === null && R.calmMilestone, 'calm: only the milestones');
  ok(R.offStill, 'off: only the message, nothing moves');
  const strict = await page.evaluate(() => { Object.assign(NOEMA_CONFIG, { character: 'prism', lockCharacter: true }); NoemaThemes.apply(); const r = { m: document.documentElement.dataset.m, game: NoemaThemes.game(), locked: NoemaThemes.locked() }; NoemaShell.react.state.lastBig = 0; r.correct = NoemaShell.react.big('correct'); NoemaShell.react.big('chapter'); r.still = !!document.querySelector('.ns-cele.still'); NoemaShell.react.end(); delete NOEMA_CONFIG.lockCharacter; delete NOEMA_CONFIG.character; NoemaThemes.apply(); return r; });
  ok(strict.m === 'prism' && strict.locked && strict.game === 'calm' && strict.correct === null && strict.still, 'an organisation fixes a strict character: calm, no props, no random reactions: ' + JSON.stringify(strict));

  console.log('H. the older buttons in their new homes (docs/UI_MAP.md)');
  await page.goto(url + '#/subject'); await until(() => page.$('.subjhead'));
  await pick(page, '#ns-top .ns-menubtn', 'Search this subject'); await wait(300);
  ok(await page.$('.ns-sheet .search input'), '⋮ › Search this subject: a sheet with the search');
  await page.keyboard.press('Escape'); await wait(200);
  await pick(page, '#ns-top .ns-menubtn', 'Sources'); await wait(300);
  ok(await page.$('.srcdeck.open'), '⋮ › Sources: the sources deck');
  await page.evaluate(() => NoemaCore.studyUi.current().app.sourcesUi.toggleDeck(false)); await wait(300);
  await pick(page, '#ns-top .ns-menubtn', 'Focus sprint'); await wait(400);
  ok(/⏱️ 1[45]:\d\d/.test(await page.$eval('#ns-top .ns-focus', b => b.textContent)), '⋮ › Focus sprint: a small clock next to ⋮');
  await page.click('#ns-top .ns-focus'); await wait(200);
  ok(!(await page.$('#ns-top .ns-focus')), 'tapping the clock stops the sprint');
  const homes = {}; for (const t of ['profile', 'settings', 'subjects', 'backup', 'cloud', 'help']) { await page.evaluate(t => { const { openAccountMenu } = NoemaCore.studyUi.engine(); return openAccountMenu(t); }, t); await wait(300); homes[t] = await page.evaluate(() => location.hash); }
  ok(JSON.stringify(homes) === JSON.stringify({ profile: '#/me/profile', settings: '#/me/ai', subjects: '#/subjects', backup: '#/me/data', cloud: '#/me/data', help: '#/help' }), 'every tab of the old account menu has its page (Settings, Help, My subjects): ' + JSON.stringify(homes));
  await page.goto(url + '#/me/data'); await wait(500);
  ok(await page.evaluate(() => document.querySelectorAll('.ns-accbody details.accsec').length >= 4 && !document.querySelector('.ns-accbody details.accsec[open]')), 'Me › Data and sync: cloud, backup and restore, folded');
  await page.goto(url + '#/me/help'); await wait(400);
  ok(await page.$$eval('.ns-accbody details.accsec', d => d.length) === 9, 'Me › Help: the 9 guides');
  await page.goto(url + '#/me/ai'); await wait(400);
  ok(await page.evaluate(() => /Gemini/.test(document.querySelector('.ns-accbody').textContent) && !/Display & studying/.test(document.querySelector('.ns-accbody').textContent)), 'Me › AI: the AI sections only (appearance has its own page)');
  await page.goto(url + '#/discover'); await wait(400);
  ok(has(await texts(page, '.ns-view .ns-item b'), ['What others share', 'Roadmaps others share', 'New Roadmap', 'Create a subject with Claude', 'Import a file', 'Import a Roadmap', 'Your Claude app', 'Claude API key']), 'Discover: everything that adds something new');
  await page.goto(url + '#/'); await wait(500);
  ok(has(await menuItems(page, '#ns-top .ns-menubtn'), ['Choose a subject', 'New Roadmap', 'Focus sprint', 'Switch profile']), 'Today ⋮: choose a subject, a new Roadmap, focus sprint, switch profile');
  await page.click('#bellbtn'); await wait(300);
  ok(await page.$('.ns-sheet') && /cloud account/i.test(await page.$eval('.ns-sheet', s => s.textContent)), '🔔: a sheet (shares need a cloud account)');
  await page.keyboard.press('Escape'); await wait(200);
  await page.goto(url + '#/ch/' + ch + '/practice'); await until(() => page.$('.plist'));
  await page.click('.pitem:has-text("Choose what to practise")'); await wait(300);
  ok(await page.evaluate(() => location.hash.endsWith('/filters')) && await page.$('.subback') && /Start round/.test(await page.locator('main').innerText()), 'Practice › Choose what to practise: the old filters, with a way back');
  // the languages branch can live inside the frame (docs/NEW_FRAME_AND_LANGUAGES.md)
  const lw = await page.evaluate(async () => {
    NoemaThemes.putSettings({ world: 'both' });
    NoemaShell.registerWorld('lang', { page(v, { h }) { v.append(h('p', { class: 'fakecourses' }, 'Arabic · Greek')); }, route(parts, { page, h }) { page({ crumbs: [['Languages', '#/lang'], ['Course ' + parts[0]]] }, h('p', { class: 'fakecourse' }, 'inside ' + parts.join('/'))); }, today(box, { h }) { box.append(h('p', { class: 'faketoday' }, 'continue Arabic')); } });
    location.hash = '#/lang'; await new Promise(r => setTimeout(r, 300)); const list = !!document.querySelector('.fakecourses') && document.querySelector('.ns-tab[data-tab="lang"]')?.classList.contains('on');
    location.hash = '#/lang/ar/lesson/3'; await new Promise(r => setTimeout(r, 300)); const inside = document.querySelector('.fakecourse')?.textContent === 'inside ar/lesson/3' && !!document.querySelector('#ns-top .ns-back.on') && document.querySelector('.ns-crumbs').textContent.includes('Course ar');
    location.hash = '#/'; await new Promise(r => setTimeout(r, 500)); const today = !!document.querySelector('.faketoday');
    NoemaThemes.putSettings({ world: 'know' }); return { list, inside, today };
  });
  ok(lw.list && lw.inside && lw.today, 'a registered language world: its list on the Languages tab, a course inside the frame (#/lang/<course>/…), its card on Today: ' + JSON.stringify(lw));

  console.log('I. Me › Conversations, a locked step, Ask on every exercise');
  await page.goto(url + '#/subject'); await until(() => page.$('.subjhead'));
  await page.evaluate(async () => { const { SUBJ } = NoemaCore.studyUi.subject(); const t = new Date().toISOString(); await Noema.convos.put(Noema.account.id, Noema.convos.normalize({ kind: 'tutor', mode: 'socratic', title: 'Why is the sky blue', context: { type: 'course' },
    messages: [{ role: 'user', content: 'Why is the sky blue?', createdAt: t }, { role: 'assistant', content: '**Rayleigh** scattering.<noema-state>{}</noema-state>', createdAt: t }] }, { account: { id: Noema.account.id, kind: 'local' }, subject: { id: SUBJ.id, title: SUBJ.title } })); });
  await page.goto(url + '#/me'); await wait(400);
  await page.click('.ns-item:has-text("Conversations")'); await wait(700);
  ok(await page.evaluate(() => document.querySelector('.ns-mdwin').contains(document.activeElement)), 'focus moves into the window');
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  ok(await page.evaluate(() => document.querySelector('.ns-mdwin').contains(document.activeElement)), 'Tab stays inside the window');
  ok(await page.evaluate(() => { const cv = { title: 't', messages: [{ role: 'assistant', content: 'Hi<noema-state>{"x":1}</noema-state>', createdAt: new Date().toISOString() }] }; let md = ''; const o = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(t => md = t); return o.call(URL, b); };
    document.querySelector('.ns-mdhead .ns-emobtn').click(); URL.createObjectURL = o; return new Promise(r => setTimeout(() => r(md.length > 0 && !/noema-state/.test(md)), 300)); }), 'the exported Markdown has no hidden tutor state');
  ok(await page.$('.ns-modal.ns-mdwin .ns-cvgrp') && !(await page.$('.drawer.open')) && !(await page.$('.ns-mdwin .ns-forchip')), 'Me › Conversations: a window in the middle, grouped by Roadmap and step (no side panel, no “For:” chip)');
  ok(!/null|undefined|sh\./.test(await page.$eval('.ns-mdwin', d => d.innerText)), 'no stray “null” or missing-text keys in the window');
  await page.click('.ns-cvmain:has-text("Why is the sky blue")'); await wait(300);
  ok(await page.$('.ns-cvmsg.ai strong') && !/noema-state/.test(await page.$eval('.ns-cvmsgs', d => d.textContent)) && await page.$('.ns-mdhead .ns-emobtn[aria-label="Back to the conversations"]'), 'a conversation opens inside the window, with ↩️ back');
  await page.click('.ns-mdhead .ns-emobtn[aria-label="Back to the conversations"]'); await wait(400);
  ok(await page.$('.ns-mdwin .ns-cvrow') && await page.evaluate(() => document.querySelector('.ns-mdwin').contains(document.activeElement)), '↩️ goes back to the conversations (focus stays in the window)');
  const cvAt = await page.evaluate(async () => (await Noema.convos.list(Noema.account.id)).find(r => r.title === 'Why is the sky blue').updatedAt);
  await page.click('.ns-cvrow:has-text("Why is the sky blue") .ns-emobtn[aria-label="Rename"]'); await page.keyboard.press('Control+A'); await page.keyboard.type('Rayleigh'); await page.keyboard.press('Enter'); await wait(400);
  ok(await page.evaluate(async b => { const r = (await Noema.convos.list(Noema.account.id)).find(r => r.title === 'Rayleigh'); return !!r && r.updatedAt > b; }, cvAt), 'a renamed conversation gets a newer time, so other devices take the new name');
  await page.keyboard.press('Escape'); await wait(200);
  ok(!(await page.$('.ns-mdwin')) && await page.evaluate(() => /Conversations/.test(document.activeElement?.textContent || '')), 'Esc closes the window and gives focus back to “Conversations”');
  const lk = await page.evaluate(cid => { const { SUBJ } = NoemaCore.studyUi.subject(); const C = NoemaCurriculum, acc = Noema.account.id, c = C.get(acc, cid); c.nodes.f.pack = { id: SUBJ.id, status: 'ready', title: SUBJ.title }; C.save(acc, c); return C.statuses(acc, c).f.open; }, cid);
  await page.goto(url + '#/map/' + cid); await until(() => page.$('noema-roadmap-map .cm-node'));
  await page.click('.cm-node[data-id="f"]'); await wait(400);
  ok(lk === false && await page.$('.cm-panel.on .cm-lock') && await page.$('.cm-panel.on .cm-readtheory') && await page.$('.cm-panel.on .cm-srcbtn'), 'a locked, prepared step: “Read the theory” and 📚 its sources');
  await page.click('.cm-panel.on .cm-srcbtn'); await until(() => page.$('.cm-srcbox .cm-srcrow'), 5000);
  ok(await page.$('.cm-srcbox .cm-srcrow'), '📚 lists the sources the step is taught from');
  await page.click('.cm-srcbox .cm-srchead button'); await wait(300);
  { const t = await page.$eval('.cm-panel.on .cm-lock', d => d.innerText);
    ok(/Master these first:/.test(t) && await page.$$eval('.cm-panel.on .cm-prereqs li', l => l.length) >= 1 && !/https?:|#\/|,\s*$/.test(t), 'a locked step lists the steps it needs by title, each with where it stands (no addresses): ' + t.replace(/\n/g, ' | ')); }
  await page.click('.cm-panel.on .cm-readtheory'); await until(() => page.$('.subjhead'), 8000);
  ok(await page.evaluate(() => location.hash) === '#/subject' && await page.$('.lockbar'), '📖 Read the theory opens the step’s subject for reading, not Today');
  await page.click('#ns-top .ns-back'); await wait(600);
  ok(await page.evaluate(c => location.hash.startsWith('#/map/' + c), cid), '← from the subject goes back to the Roadmap it came from: ' + await page.evaluate(() => location.hash));
  await page.goto(url + '#/subject'); await until(() => page.$('.subjhead'));
  ok(await page.$('.lockbar'), 'the subject of a locked step opens for reading, with a quiet note');
  await page.goto(url + '#/cards'); await wait(500);
  ok(await page.$('.locknote') && !(await page.$('.flash')), 'its flashcards and exercises wait until the step opens');
  await page.evaluate(cid => { const C = NoemaCurriculum, acc = Noema.account.id, c = C.get(acc, cid); delete c.nodes.f.pack; C.save(acc, c); }, cid);
  await page.goto(url + '#/subject'); await wait(300); await page.goto(url + '#/cards'); await wait(600);
  ok(await page.$('.flash.has-ask .exask .exface svg') && !(await page.$('.lockbar')), 'a flashcard has the quiet “Ask <character>” in its corner');

  console.log('J. Me ▾: My subjects, the page others see, Help');
  await page.goto(url + '#/me/subjects'); await until(() => page.$('.ns-subjtree .ns-sgrp'), 8000);
  ok(await page.evaluate(() => location.hash) === '#/subjects', 'the old address #/me/subjects leads to My subjects');
  await page.evaluate(cid => { const { SUBJ } = NoemaCore.studyUi.subject(); const C = NoemaCurriculum, acc = Noema.account.id, c = C.get(acc, cid); c.nodes.f.pack = { id: SUBJ.id, status: 'ready', title: SUBJ.title }; C.save(acc, c); }, cid);
  await page.goto(url + '#/'); await page.goto(url + '#/subjects'); await until(() => page.$(`.ns-sgrp[data-k="c:${cid}"]`), 8000);
  { const tree = await page.$$eval('.ns-subjtree > .ns-sgrp', l => l.map(d => d.dataset.k + (d.open ? '+' : '')));
    ok(tree[0] === 'c:' + cid && tree.includes('shelf') && tree.every(k => !k.endsWith('+')), 'grouped by Roadmap (then the Shelf), every group folded: ' + tree.join(',')); }
  await page.click(`.ns-sgrp[data-k="c:${cid}"] > summary`); await page.click(`.ns-sgrp[data-k="c:${cid}/f"] > summary`); await wait(250);
  { const chs = await page.$$eval(`.ns-sgrp[data-k="c:${cid}/f"] .ns-sch`, l => l.length), inner = await page.$$eval(`.ns-sgrp[data-k="c:${cid}"] .ns-sgrp`, l => l.length);
    ok(inner >= 1 && chs > 0, 'Roadmap › station › the chapters of its subject: ' + inner + ' station(s), ' + chs + ' chapters'); }
  ok(has(await menuItems(page, `.ns-sgrp[data-k="c:${cid}/f"] .ns-menubtn`), ['Study', 'Put it on a Roadmap', 'Edit', 'Export the package', 'Hide from the subject list']), 'a subject’s ⋮: study, Roadmap, edit, export the package, hide');
  ok(!(await page.locator('.ns-view button', { hasText: 'Export “' }).count()), 'no loose “Export …” button any more');
  // the learning record and the course package (docs/INTERACTIVE_XAPI.md): the same two quiet items as in the subject's own ⋮
  ok(has(await menuItems(page, `.ns-sgrp[data-k="c:${cid}/f"] .ns-menubtn`), ['Export learning record (xAPI)', 'Course package for an LMS (cmi5)']), 'a subject’s ⋮ also exports the learning record (xAPI) and the cmi5 course package');
  { const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), pick(page, `.ns-sgrp[data-k="c:${cid}/f"] .ns-menubtn`, 'Course package for an LMS (cmi5)')]);
    const zip = require('fs').readFileSync(await dl.path());
    ok(dl.suggestedFilename() === (await page.evaluate(() => { const { SUBJ } = NoemaCore.studyUi.subject(); return SUBJ.id; })) + '.cmi5.zip' && zip.readUInt32LE(0) === 0x04034b50 && zip.includes('cmi5.xml'), `the cmi5 package is a .zip with cmi5.xml: ${dl.suggestedFilename()}`); }
  await pick(page, `.ns-sgrp[data-k="c:${cid}/f"] .ns-menubtn`, 'Hide from the subject list'); await wait(400);
  ok(await page.evaluate(() => { const { SUBJ } = NoemaCore.studyUi.subject(); return JSON.parse(NoemaCore.storage.kv.get(`noema1:${Noema.account.id}:a:settings`)).hiddenSubjects.includes(SUBJ.id); }) && await page.$(`.ns-sgrp[data-k="c:${cid}/f"][open] .ns-hid`), 'hide: marked, and the open groups stay open');
  await pick(page, `.ns-sgrp[data-k="c:${cid}/f"] .ns-menubtn`, 'Show in the subject list'); await wait(400);
  await page.setViewportSize({ width: 760, height: 844 }); await wait(300);
  // (My subjects is the Lit page noema-subjects-page since TD-13 A/B: the row is its own, the host takes no box)
  { const fr = await page.$eval('.ns-view > noema-subjects-page > .ns-fitrow', r => ({ stack: r.classList.contains('stack'), labels: [...r.children].map(b => b.textContent.trim()), tips: [...r.children].map(b => b.getAttribute('aria-description')) }));
    ok(!fr.stack && fr.labels.join('|') === 'Create with Claude|Shelf|Import' && fr.tips.every(Boolean), 'three short buttons in one row, each explained: ' + JSON.stringify(fr)); }
  await page.hover('.ns-fitrow [data-act="import"]'); await wait(250);
  ok(/\.zip/.test(await page.$eval('.ns-hovertip', t => t.textContent)) && await page.$eval('.ns-hovertip', t => { const r = t.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'hovering shows the explanation, inside the screen');
  await page.mouse.move(0, 0);
  await page.setViewportSize({ width: 300, height: 700 }); await wait(400);
  ok(await page.$eval('.ns-view > noema-subjects-page > .ns-fitrow', r => r.classList.contains('stack')), 'when they do not fit in one row: one under the other, never ragged');
  await page.setViewportSize({ width: 390, height: 844 }); await wait(200);
  await page.evaluate(() => { scrollTo(0, 0); document.getElementById('ns-top').classList.remove('hide'); }); await wait(200);
  await pick(page, '#ns-topme', 'Me'); await until(() => page.$('.ns-pfhead'), 6000);
  ok(await page.evaluate(() => location.hash) === '#/profile' && /Only you see this page/.test(await page.locator('.ns-view').innerText()) && !(await page.$('[data-act="publish"]')) && /cloud account/.test(await page.locator('.ns-view').innerText()), 'Me ▾ › Me: your page, private; a local profile is told it needs a cloud account to publish');
  ok(!(await page.$('.ns-pfpart')), 'nothing of you is shown until you switch it on');
  await page.click('[data-act="edit"]'); await until(() => page.$('.ns-pfsheet textarea'), 4000);
  await page.fill('.ns-pfsheet textarea', 'I study physics\nand Greek.');
  await page.click('.ns-pfsheet noema-switch[data-part="progress"] button'); await page.click('.ns-pfsheet noema-switch[data-part="topics"] button');
  await page.setInputFiles('.ns-pfsheet input[type="file"]', { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC', 'base64') });
  await until(() => page.$('.ns-pfsheet img.ns-avatar'), 4000);
  await page.click('.ns-pfsheet [data-act="save"]'); await wait(600);
  { const p = await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get(`noema1:${Noema.account.id}:a:mypage`)));
    ok(p.bio === 'I study physics\nand Greek.' && p.show.progress && p.show.topics && !p.show.achievements && /^data:image\/jpeg;base64,/.test(p.avatar) && !p.published, 'saved: a few words, the picture (small, JPEG), what you switched on, still private');
    ok(await page.$('.ns-pfpart[data-part="progress"]') && await page.$('.ns-pfpart[data-part="topics"]') && !(await page.$('.ns-pfpart[data-part="achievements"]')) && (await page.$eval('.ns-pfbiotext', x => x.textContent)) === 'I study physics\nand Greek.' && await page.$('.ns-pfhead img.ns-avatar'), 'the page shows the picture, the words and only the parts switched on'); }
  await page.evaluate(() => { scrollTo(0, 0); document.getElementById('ns-top').classList.remove('hide'); }); await wait(200);
  await pick(page, '#ns-topme', 'Help'); await wait(600);
  ok(await page.evaluate(() => location.hash) === '#/help' && (await texts(page, '.ns-crumbs b'))[0] === 'Help', 'Me ▾ › Help: its own page');

  console.log('G. Greek, wide screens');
  await page.evaluate(() => { NoemaThemes.putSettings({ lang: 'el' }); }); await page.goto(url + '#/learn'); await page.reload(); await wait(1500);
  ok((await texts(page, '.ns-tab .lb')).join(',') === 'Σήμερα,Γνώσεις,Ανακάλυψη,Θησαυροφυλάκιο,Πρόοδος', 'Greek tabs: ' + (await texts(page, '.ns-tab .lb')).join(','));
  ok((await texts(page, '.ns-view h1'))[0] === 'Γνώσεις' && (await page.$eval('noema-roadmap-library .cm-new', b => b.label)).includes('Οδικός χάρτης'), 'Roadmap = Οδικός χάρτης: ' + (await page.$eval('noema-roadmap-library .cm-new', b => b.label)));
  ok(await page.evaluate(() => [NoemaThemes.tutor('owl').n, NoemaThemes.tutor('candy').n, NoemaThemes.tutor('hedge').n, NoemaShell.L('askTutor')].join('|')) === 'Γλαυκούλα|Χάνσελ και Γκρέτελ|Αγκαθούλης|Ρώτα τον Κόβαλτ', 'the tutor’s Greek names, in the right form');
  await page.evaluate(() => NoemaThemes.putSettings({ lang: undefined }));
  await page.setViewportSize({ width: 1280, height: 860 }); await page.goto(url + '#/'); await page.reload(); await wait(1200);
  const rail = await page.$eval('.ns-tabs', t => { const r = t.getBoundingClientRect(); return [r.left, r.width, r.height]; });
  ok(rail[0] === 0 && rail[1] === 100 && rail[2] > 800 && await page.$eval('.ns-railme', x => getComputedStyle(x).display !== 'none') && await page.$eval('#ns-topme', x => getComputedStyle(x).display === 'none'), 'wide screens: the rail on the left, “Me” at its foot');
  await page.screenshot({ path: SHOTS + '/sh_g1_wide.png' });
  // short windows: the tabs share the height above “Me” (8 tabs: the most a learner of both worlds with buddies gets)
  await page.evaluate(() => { const t = document.querySelector('.ns-tabs'); while (t.children.length < 8) t.append(t.lastElementChild.cloneNode(true)); });
  for (const hgt of [860, 620, 480, 400]) {
    await page.setViewportSize({ width: 1280, height: hgt }); await wait(150);
    const fit = await page.evaluate(() => { const tabs = [...document.querySelectorAll('.ns-tab')], last = tabs[tabs.length - 1].querySelector('.i2').getBoundingClientRect(), me = document.querySelector('.ns-railme').getBoundingClientRect(), brand = document.querySelector('.ns-brand').getBoundingClientRect(), first = tabs[0].querySelector('.i2').getBoundingClientRect();
      return { gap: Math.round(me.top - Math.max(...tabs.map(x => x.getBoundingClientRect().bottom))), top: Math.round(first.top - brand.bottom), icons: tabs.every(x => x.querySelector('.i2').getBoundingClientRect().height > 18), lastIcon: last.bottom <= me.top }; });
    ok(fit.gap >= 0 && fit.top >= 0 && fit.icons && fit.lastIcon, `rail at ${hgt}px high: 8 tabs between the logo and “Me”, none under it ` + JSON.stringify(fit));
    await page.screenshot({ path: SHOTS + `/sh_g2_rail_${hgt}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 860 }); await page.reload(); await wait(1200);
  // Today: × on the big “continue” hides it for today; the next subject you started takes its place, or nothing
  const goTitle = () => page.$eval('.ns-go h2', x => x.textContent).catch(() => null);
  const g0 = await goTitle(), n0 = await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get(`noema1:${Noema.account.id}:meta:recent`) || '[]').length);
  ok(g0 && await page.$eval('.ns-goclose', b => b.getAttribute('aria-label') === NoemaShell.L('hideToday') && !/hideToday/.test(b.getAttribute('aria-label'))), 'Today: the continue card has a quiet × (“Hide for today”, in the menus’ language)');
  await page.click('.ns-goclose'); await wait(400);
  const g1 = await goTitle();
  ok(n0 > 1 ? g1 && g1 !== g0 : !g1, `× shows the next subject you started instead, or nothing (${g0} → ${g1})`);
  await page.reload(); await wait(1200);
  ok(await goTitle() === g1, 'it stays hidden for the rest of the day, after a reload too');
  await page.evaluate(() => NoemaCore.storage.kv.delete(`noema1:${Noema.account.id}:meta:todayHide`));
  ok(await page.evaluate(() => document.querySelector('.ns-railme .ns-mename').textContent === Noema.account.name && !!Noema.account.name), 'under the avatar: the account’s name, not “Me”');
  await page.click('.ns-railme'); await wait(250);
  ok(await page.$eval('.ns-pop.ns-mepop', p => { const r = p.getBoundingClientRect(); return r.bottom <= innerHeight && r.left >= 0 && r.top >= 0; }), 'wide screens: “Me” at the rail’s foot opens the same menu, upwards');
  if (!(await page.$('.ns-pop.ns-mepop'))) { await page.click('.ns-railme'); await wait(250); }
  await page.click('.ns-pop.ns-mepop button:last-of-type'); await until(() => page.$('.noema-accgrid'), 25000);   // Log out (whatever the menus' language)
  ok(await page.$('.noema-accgrid') && await page.evaluate(() => JSON.parse(NoemaCore.storage.kv.get('noema1:current') || '{}').loggedOut), 'Log out: the list of profiles opens, even with only one profile');

  ok(!E.length, 'no errors in the console' + (E.length ? ': ' + E.slice(0, 5).join(' | ') : ''));
  await browser.close();
  console.log(fails ? `\n❌ ${fails} failed` : '\n✅ shell: all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
