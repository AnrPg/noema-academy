/* The visual blind solve's picture (Q5d, skill/noema-pack-builder/scripts/visual_render.js): the real amino-acid case
   (tests/fixtures/visual_q5d) — the exercise as the learner sees it, its masks numbered, the label chips, and nothing of the
   key (no cue, no region beyond the masks). Usage: node tests/visual_render.js */
'use strict';
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let fails = 0;
const ok = (c, m) => {
  console.log((c ? '  ✅ ' : '  ❌ ') + m);
  if (!c) fails++;
};
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'q5d-'));
const log = execFileSync('node', [path.join(ROOT, 'skill/noema-pack-builder/scripts/visual_render.js'), path.join(ROOT, 'tests/fixtures/visual_q5d'), out], { encoding: 'utf8' });
const index = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
ok(index.length === 2 && /2 picture exercise\(s\) rendered/.test(log), 'both picture exercises of the chapter rendered');
for (const r of index) ok(fs.statSync(path.join(out, r.png)).size > 5000, `${r.id}: a picture to solve from (${r.png})`);
const bad = index.find(r => r.id === 'ch01-e040'),
  good = index.find(r => r.id === 'ch01-e041');
ok(JSON.stringify(bad.slots) === JSON.stringify({ 1: 'arom', 2: 'sulf', 3: 'acid', 4: 'basic' }), 'the grid: the four covered boxes numbered in the order of the targets');
ok(JSON.stringify(good.slots) === JSON.stringify({ 1: 'm-acid', 2: 'm-basic', 3: 'm-sulf', 4: 'm-arom' }), 'the members: the four places to fill numbered in the order of the targets, the titles stay');
ok(!/cue|see|layout/i.test(JSON.stringify(index)), 'nothing of the key or the cues in what the solver reads');
// the learner's widget, exactly: an img_select with mask false and its own options per place, an img_reveal with a grid
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'q5d-fx-'));
fs.cpSync(path.join(ROOT, 'tests/fixtures/visual_q5d'), fx, { recursive: true });
const chf = path.join(fx, 'chapters/ch01.json'),
  ch = JSON.parse(fs.readFileSync(chf, 'utf8'));
ch.exercises.push(
  { id: 'ch01-e042', type: 'img_select', section: 'ch01-s01', media: 'aa-members', q: 'Pick the member of each category.', targets: ['m-basic', 'm-acid'], mask: false },
  { id: 'ch01-e043', type: 'img_reveal', section: 'ch01-s01', media: 'aa-grid', q: 'What does the chart sort?', grid: [3, 2], start: ['t0'], options: ['Amino acids', 'Nucleotides'], answer: 0 },
);
const mem = JSON.parse(fs.readFileSync(path.join(fx, 'media/media.json'), 'utf8'));
mem.items.find(it => it.id === 'aa-members').regions.find(r => r.id === 'm-basic').options = ['Lys', 'Asp', 'Ser'];
fs.writeFileSync(path.join(fx, 'media/media.json'), JSON.stringify(mem));
fs.writeFileSync(chf, JSON.stringify(ch));
const out2 = fs.mkdtempSync(path.join(os.tmpdir(), 'q5d-'));
execFileSync('node', [path.join(ROOT, 'skill/noema-pack-builder/scripts/visual_render.js'), fx, out2], { encoding: 'utf8' });
const idx2 = JSON.parse(fs.readFileSync(path.join(out2, 'index.json'), 'utf8'));
const sel = idx2.find(r => r.id === 'ch01-e042'),
  rev = idx2.find(r => r.id === 'ch01-e043');
ok(JSON.stringify(sel.slots) === JSON.stringify({ 1: 'm-basic', 2: 'm-acid' }) && sel.masked === 0, 'mask false: no mask, yet every place to fill is numbered, in the order of the targets');
ok(rev.masked === 5 && JSON.stringify(rev.slots) === '{}', 'img_reveal with a grid: the 3 × 2 tiles of the widget, all covered but the start tile');
fs.rmSync(fx, { recursive: true, force: true });
fs.rmSync(out2, { recursive: true, force: true });
fs.rmSync(out, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'visual_render: all passed');
process.exit(fails ? 1 : 0);
