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

test('a new Roadmap: the six parts in the overlay, the goal checked, then built and its planning shown', async () => {
  const { d, api } = setup();
  api.create('me');
  await flush();
  assert.ok($('.noema-overlay .noema-ovbox.cg-box noema-roadmap-new'));
  assert.equal(document.querySelectorAll('.cg-steps > li.cg-step').length, 6);
  assert.equal($('select.cm-provider', HTMLSelectElement).value, 'claudeapp');
  $('.cm-appinfo'); // throws when it is not there
  $('noema-roadmap-keys .cm-keys');
  click('.cg-go');
  await flush();
  assert.match($('.cg-kstat.bad').textContent, /👆/);
  $('textarea[name=goal]', HTMLTextAreaElement).value = 'Quantum mechanics';
  click('.cm-attachfirst');
  click('.cg-go');
  await flush();
  assert.ok(!document.querySelector('noema-roadmap-new'), 'the form closed');
  assert.equal(d.dialogs.saved[0]?.attachFirst, true);
  assert.ok($('noema-roadmap-progress .cm-stages'));
  assert.ok(d.calls.includes('build new1'), 'planned here at once');
  await flush();
  assert.match($('.cg-status').textContent, /✅/);
  click('noema-roadmap-progress .row .btn.primary');
  assert.ok(d.calls.includes('openMap new1'));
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
