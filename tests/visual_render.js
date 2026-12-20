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
ok(JSON.stringify(bad.slots) === JSON.stringify({ 1: 'arom', 2: 'sulf', 3: 'acid', 4: 'basic' }), 'the grid: the four covered boxes numbered in order');
ok(JSON.stringify(good.slots) === JSON.stringify({ 1: 'm-arom', 2: 'm-sulf', 3: 'm-acid', 4: 'm-basic' }), 'the members: only the four places to fill are covered, the titles stay');
ok(!/cue|see|layout/i.test(JSON.stringify(index)), 'nothing of the key or the cues in what the solver reads');
fs.rmSync(out, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'visual_render: all passed');
process.exit(fails ? 1 : 0);
