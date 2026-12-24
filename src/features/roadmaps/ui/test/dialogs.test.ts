/* The Roadmap dialogs in a DOM (happy-dom), in the light DOM of an overlay as the page's sheets and the browser suites read
   them: a new Roadmap and its planning, subjects on steps, the step editor, a step's sources, importing a map, the settings.
   In a real browser: tests/curriculum.js, curriculum_app.js, curriculum_import.js, shelf.js. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { defineUi } from '../../../../ui/index.ts';
import { defineRoadmapsUi } from '../index.ts';
import { defineRoadmapDialogs, roadmapDialogs } from '../dialogs/index.ts';
import { cleanup, fakeData, host, roadmap, services } from './fixtures.ts';
import { flush } from './query.ts';
import type { Roadmap, Step } from '../../domain/model.ts';

const node = (c: Roadmap, id: string): Step => {
  const n = c.nodes[id];
  if (!n) throw new Error('no step ' + id);
  return n;
};

defineUi();
defineRoadmapsUi();
defineRoadmapDialogs();
afterEach(cleanup);

const $ = <E extends Element = HTMLElement>(sel: string, of: new () => E = HTMLElement as unknown as new () => E): E => {
  const e = document.querySelector(sel);
  if (!(e instanceof of)) throw new Error(`no ${sel}`);
  return e;
};
const click = (sel: string): void => {
  $(sel).click();
};
function setup() {
  const d = fakeData(roadmap()),
    s = services();
  host(d, s);
  const api = roadmapDialogs(d, s.i18n);
  return { d, api };
}

test('a new Roadmap: one short card, the AI behind its chip, More options folded, the goal checked, then built and its planning shown', async () => {
  const { d, api } = setup();
  api.create('me');
  await flush();
  assert.ok($('.noema-overlay .noema-ovbox.cg-box noema-roadmap-new'));
  assert.equal(document.querySelectorAll('.cg-steps, .cg-step').length, 0, 'no numbered steps');
  for (const sel of ['textarea[name=goal]', 'select[name=language]', 'input[name=learner]']) $(sel); // throws when one is missing
  const chip = $('.cm-aichip', HTMLButtonElement);
  assert.match(chip.textContent, /Claude app ▾/);
  assert.equal(chip.getAttribute('aria-expanded'), 'false');
  assert.ok($('.cm-nr-ai').hidden, 'the AI picker is closed');
  assert.equal($('select.cm-provider', HTMLSelectElement).value, 'claudeapp');
  $('.cm-appinfo'); // throws when it is not there
  $('noema-roadmap-keys .cm-keys');
  const more = $('details.cm-nr-more', HTMLDetailsElement);
  assert.equal(more.open, false, 'More options is folded');
  for (const n of ['depth', 'apps', 'scope', 'constraints', 'prefetch', 'budget']) assert.ok(more.querySelector(`[name=${n}]`), n);
  assert.ok(more.querySelector('.cm-attachfirst') && more.querySelector('.cg-budget'));
  $('select[name=depth] option[value=deep][selected]'); // today's defaults, as the options' selected attributes
  $('select[name=prefetch] option[value="3"][selected]');
  assert.equal($('input[name=budget]', HTMLInputElement).value, '8');
  chip.click();
  await flush();
  assert.ok(!$('.cm-nr-ai').hidden && chip.getAttribute('aria-expanded') === 'true', 'the chip opens the picker');
  const sel = $('select.cm-provider', HTMLSelectElement);
  sel.value = 'gemini';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
  assert.match($('.cm-aichip').textContent, /Gemini/, 'the chip names the AI chosen');
  click('.cm-aichip');
  await flush();
  assert.ok($('.cm-nr-ai').hidden, 'the chip closes it again');
  $('textarea[name=goal]', HTMLTextAreaElement).value = 'Quantum mechanics';
  click('.cg-go');
  await flush();
  assert.match($('.cg-kstat.bad').textContent, /👆/);
  assert.ok(!$('.cm-nr-ai').hidden, 'Build without the key opens the picker where the key goes');
  sel.value = 'claudeapp';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  $('textarea[name=goal]', HTMLTextAreaElement).value = '';
  click('.cg-go');
  await flush();
  assert.match($('.cg-kstat.bad').textContent, /👆/);
  $('textarea[name=goal]', HTMLTextAreaElement).value = 'Quantum mechanics';
  click('.cm-attachfirst');
  click('.cg-go');
  await flush();
  assert.ok(!document.querySelector('noema-roadmap-new'), 'the form closed');
  assert.equal(d.dialogs.saved[0]?.attachFirst, true);
  assert.ok(d.dialogs.saved.every(c => c.provider === 'claudeapp'));
  assert.ok($('noema-roadmap-progress .cm-stages'));
  assert.ok(d.calls.includes('build new1'), 'planned here at once');
  await flush();
  assert.match($('.cg-status').textContent, /✅/);
  click('noema-roadmap-progress .row .btn.primary');
  assert.ok(d.calls.includes('openMap new1'));
});

test('a new Roadmap: the AI picker opens by itself when the AI chosen in the settings has no key here', async () => {
  const { d, api } = setup();
  d.dialogs.settings = { curProvider: 'claude', curBudget: 5 };
  api.create('me');
  await flush();
  assert.match($('.cm-aichip').textContent, /Claude API key/);
  assert.ok(!$('.cm-nr-ai').hidden, 'open: the key is missing');
  assert.equal($('input[name=budget]', HTMLInputElement).value, '5');
  cleanup();
  const s2 = setup();
  s2.d.dialogs.settings = { curProvider: 'claude' };
  s2.d.dialogs.keys.add('claude');
  s2.api.create('me');
  await flush();
  assert.ok($('.cm-nr-ai').hidden, 'closed: the key is here');
});

test('a new Roadmap: each ⓘ sits beside its label (not in it), opens and closes as a toggle, and Escape closes it first', async () => {
  const { api } = setup();
  api.create('me');
  await flush();
  const goal = $('textarea[name=goal]', HTMLTextAreaElement);
  assert.ok(goal.id);
  assert.equal(document.querySelectorAll(`[id="${goal.id}"]`).length, 1, 'its id is unique (the ⓘ has its own)');
  const label = $(`label[for="${goal.id}"]`);
  assert.equal(label.textContent.trim(), 'What do you want to master?', 'the field is named by its label text alone');
  assert.equal(label.querySelector('.cm-hint'), null);
  for (const n of ['depth', 'prefetch']) {
    const f = $(`select[name=${n}]`);
    assert.ok(f.id && !$(`label[for="${f.id}"]`).querySelector('.cm-hint'), n);
    assert.equal(document.querySelectorAll(`[id="${f.id}"]`).length, 1, n + ': a unique id');
  }
  const hint = $('.cg-field .cm-hint', HTMLButtonElement);
  const body = $(`#${hint.getAttribute('aria-controls') ?? ''}`);
  assert.equal(hint.getAttribute('aria-expanded'), 'false');
  assert.ok(body.hidden);
  hint.click();
  await flush();
  assert.equal(hint.getAttribute('aria-expanded'), 'true');
  assert.equal(body.hidden, false, 'a tap opens it');
  hint.click();
  await flush();
  assert.ok(body.hidden, 'a second tap closes it');
  hint.click();
  await flush();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await flush();
  assert.ok(body.hidden, 'Escape closes it');
  assert.ok($('noema-roadmap-new'), 'and not the dialog');
});

test('attach a subject to a step: search, pick, the warning, attach', async () => {
  const { d, api } = setup();
  d.dialogs.subjectList = [
    { id: 'phys', title: 'Demo Physics', emoji: '⚛️' },
    { id: 'lang:el', title: 'Greek' },
  ];
  let done = '';
  await api.attachDialog('me', { cid: 'r1', nid: 'b', onDone: x => (done = x.subjectId) });
  await flush();
  assert.equal(document.querySelectorAll('.cm-attachchip').length, 1, 'no language course');
  assert.ok($('.cm-attachgo', HTMLButtonElement).disabled);
  click('.cm-attachchip');
  await flush();
  assert.equal($('.cm-attachchip').getAttribute('aria-pressed'), 'true');
  assert.match($('.cm-attachwarn').textContent, /⚠️/);
  click('.cm-attachgo');
  await flush();
  assert.ok(d.calls.includes('assign b phys'));
  assert.equal(done, 'phys');
  assert.ok(!document.querySelector('noema-roadmap-attach'));
});

test('put a subject on a map: the step it most likely teaches is chosen', async () => {
  const { api } = setup();
  await api.attachDialog('me', { subject: { id: 'x', title: 'Energy and power' } });
  await flush();
  const sels = document.querySelectorAll<HTMLSelectElement>('noema-roadmap-attach select');
  assert.equal(sels.length, 2);
  assert.equal(sels[1]?.value, 'b');
  assert.ok(!$('.cm-attachgo', HTMLButtonElement).disabled);
});

test('attach many: suggest matches, then attach them', async () => {
  const { d, api } = setup();
  d.dialogs.subjectList = [{ id: 'mot', title: 'Motion basics' }];
  await api.attachMany('me', 'r1');
  await flush();
  click('noema-roadmap-attach-many .row .btn.small');
  await flush();
  assert.match($('noema-roadmap-attach-many .row .tiny').textContent, /✨/);
  assert.equal(document.querySelectorAll<HTMLSelectElement>('.cm-attachlist select')[0]?.value, 'mot');
  click('.cm-attachmanygo');
  await flush();
  assert.ok(d.calls.includes('assign a mot'));
});

test('the step editor: links, chapters, save; review sends it to be prepared', async () => {
  const { d, api } = setup();
  node(d.c, 'b').chapters = [
    { ref: 'c1', title: 'Work' },
    { ref: 'c2', title: 'Power' },
  ];
  let doneWith: unknown = 'x';
  api.editStep('me', 'r1', 'b', { onDone: id => (doneWith = id) });
  await flush();
  assert.ok($('.noema-ovbox.cm-editor'));
  assert.equal(document.querySelectorAll('.cm-linkchip').length, 1, 'a prerequisite');
  assert.equal(document.querySelectorAll('.cm-chrow').length, 2);
  document.querySelectorAll<HTMLButtonElement>('.cm-chrow .cm-chline button')[1]?.click(); // ▼ the first chapter
  await flush();
  assert.equal(document.querySelectorAll<HTMLInputElement>('.cm-chrow input')[0]?.value, 'Power');
  click('.noema-ovfoot .btn.primary');
  await flush();
  assert.ok(d.calls.some(c => c.startsWith('update b Energy')));
  assert.equal(doneWith, undefined);
  api.editStep('me', 'r1', 'b', { mode: 'review' });
  await flush();
  click('.noema-ovfoot .btn.primary');
  await flush();
  assert.ok(d.calls.includes('request b'));
});

test("a step's sources: its own files, opened in the viewer", async () => {
  const { d, api } = setup();
  node(d.c, 'b').material = { files: [{ name: 'book.pdf', range: [3, 9] }] };
  api.stepSources('me', 'r1', 'b');
  await flush();
  assert.equal(document.querySelectorAll('.cm-srcbox .cm-srcrow').length, 1);
  assert.match($('.cm-srcrow').textContent, /book\.pdf/);
  click('.cm-srcbox .cm-srchead button');
  assert.ok(!document.querySelector('.cm-srcbox'));
});

test('import a map: read, shown as a picture and a list, imported', async () => {
  const { d, api } = setup();
  d.dialogs.parsed = {
    format: 'outline',
    title: 'Bio',
    nodes: {
      x: { id: 'x', title: 'Cells', role: 'foundation' },
      y: { id: 'y', title: 'DNA', role: 'intro', chapters: [{ ref: 'c', title: 'c' }] },
    },
    edges: [{ from: 'x', to: 'y' }],
    order: ['x', 'y'],
    warnings: [],
    stats: { steps: 2, links: 1 },
  };
  api.importMap('me');
  await flush();
  const ta = $('.cm-maptext', HTMLTextAreaElement);
  ta.value = 'Bio\n- Cells\n- DNA';
  ta.dispatchEvent(new Event('input'));
  await new Promise(r => setTimeout(r, 300));
  await flush();
  assert.match($('.cm-detect').textContent, /✓/);
  assert.equal(document.querySelectorAll('.cm-mnode').length, 2);
  assert.equal($('input[name=title]', HTMLInputElement).value, 'Bio');
  click('.cg-go');
  await flush();
  assert.ok(d.calls.includes('import Bio 2'));
});

test('the settings: save, export, delete', async () => {
  const { d, api } = setup();
  let gone = false;
  api.settings('me', 'r1', { onGone: () => (gone = true) });
  await flush();
  assert.ok($('.noema-ovbox.cm-settings noema-roadmap-prepare-ahead'));
  click('.cm-savesettings');
  await flush();
  assert.ok(d.calls.includes('save r1') && d.calls.includes('paused false') && d.calls.includes('kick'));
  api.exportMap('me', 'r1');
  assert.ok(d.calls.includes('download curriculum-r1.json'));
  api.settings('me', 'r1', { onGone: () => (gone = true) });
  await flush();
  click('noema-roadmap-settings .noema-ovfoot .btn.ghost');
  await flush();
  assert.ok(d.calls.includes('remove r1') && gone);
});

test('plan now: by the Claude app the map opens; nodeInfo', () => {
  const { d, api } = setup();
  d.c.provider = 'claudeapp';
  d.c.status = 'attach';
  d.c.attachFirst = true;
  api.planNow('me', 'r1');
  assert.equal(d.c.status, 'ready');
  assert.ok(d.calls.includes('openMap r1') && d.calls.includes('push'));
  assert.equal(api.nodeInfo('me', { id: 'r1', node: 'a' })?.n.title, 'Motion');
  assert.equal(api.nodeInfo('me', { id: 'r1', node: 'zz' }), null);
});
