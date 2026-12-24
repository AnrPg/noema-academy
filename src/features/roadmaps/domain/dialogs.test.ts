/* The rules of the Roadmap dialogs (dialogs.ts): a new Roadmap's checks and options, the planning's stages, subjects on
   steps, page ranges, an imported map's files, the small picture, a step's sources and the settings. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addFileTarget,
  addNewFiles,
  applySettings,
  assignmentsOf,
  attachable,
  attachWarning,
  bestStepFor,
  blankOptions,
  budgetOf,
  buildStages,
  buildStatus,
  checkNewRoadmap,
  defaultLanguage,
  defaultProvider,
  fileTabs,
  filesOfStep,
  formatPageRange,
  hiddenPath,
  keyMissing,
  likeness,
  miniEdge,
  miniLayout,
  packSources,
  parsePageRange,
  pct,
  placeOf,
  planNowPatch,
  relPath,
  rematch,
  replanCounts,
  replanHow,
  roadmapsWithSteps,
  searchSubjects,
  stepsSharingFile,
  suggestAttachments,
  titleWords,
  type FileAssignment,
  type NewRoadmapDraft,
} from './dialogs.ts';
import type { Roadmap, Step } from './model.ts';

const node = (c: Roadmap, id: string): Step => {
  const n = c.nodes[id];
  if (!n) throw new Error('no step ' + id);
  return n;
};

const map = (): Roadmap => ({
  id: 'r1',
  title: 'Physics',
  provider: 'auto',
  stage: 'done',
  status: 'ready',
  nodes: {
    kin: { id: 'kin', title: 'Kinematics', summary: 'motion in one dimension', role: 'foundation' },
    en: {
      id: 'en',
      title: 'Energy and work',
      role: 'intro',
      chapters: [{ ref: 'c1', title: 'Work' }],
      pack: { id: 'p1', status: 'ready' },
    },
    app: { id: 'app', title: 'Rockets', role: 'application', pack: { id: 'p2', status: 'app', auto: true } },
  },
  edges: [
    { from: 'kin', to: 'en' },
    { from: 'en', to: 'app' },
  ],
});

test('a new Roadmap: its language, its AI, its checks and its blank options', () => {
  assert.equal(defaultLanguage('el-GR', { en: 'English', el: 'Greek' }), 'el');
  assert.equal(defaultLanguage('xx', { en: 'English' }), 'en');
  assert.equal(defaultLanguage(undefined, { en: 'English' }), 'en');
  assert.equal(defaultProvider('gemini', { cloud: true, anyKey: false }), 'gemini');
  assert.equal(defaultProvider('nonsense', { cloud: true, anyKey: true }), 'claudeapp');
  assert.equal(defaultProvider(undefined, { cloud: false, anyKey: false }), 'claudeapp');
  assert.equal(defaultProvider(undefined, { cloud: false, anyKey: true }), 'auto');
  assert.equal(budgetOf(''), 8);
  assert.equal(budgetOf('0'), 8);
  assert.equal(budgetOf(-3), 1);
  assert.equal(budgetOf('12'), 12);
  const d: NewRoadmapDraft = {
    goal: ' x ',
    language: 'en',
    learner: '',
    depth: 'deep',
    apps: '5-8',
    scope: '',
    constraints: '',
    provider: 'claude',
    prefetch: '3',
    budget: '',
  };
  assert.equal(
    checkNewRoadmap(d, () => true),
    'needGoal',
  );
  assert.equal(
    checkNewRoadmap({ ...d, goal: 'Quantum' }, () => false),
    'needKey',
  );
  assert.equal(
    checkNewRoadmap({ ...d, goal: 'Quantum', provider: 'claudeapp' }, () => false),
    null,
  );
  assert.equal(
    keyMissing('claudeapp', () => false),
    false,
    'the Claude app needs no key',
  );
  assert.equal(
    keyMissing('gemini', p => p === 'gemini'),
    false,
  );
  assert.equal(
    keyMissing('claude', p => p === 'gemini'),
    true,
  );
  assert.deepEqual(blankOptions({ ...d, goal: 'Quantum' }), {
    goal: 'Quantum',
    language: 'en',
    learner: '',
    depth: 'deep',
    apps: [5, 8],
    scope: '',
    constraints: '',
    provider: 'claude',
    prefetch: 3,
    nodeBudget: 8,
  });
});

test('the planning: its stages, its status, plan now', () => {
  assert.deepEqual(
    buildStages({ stage: 'audit', status: 'building' }, true).map(s => s.state + s.mark),
    ['done✅ ', 'now⏳ ', '◻️ ', '◻️ '],
  );
  assert.deepEqual(
    buildStages({ stage: 'plan', status: 'waiting' }, false).map(s => s.key + ':' + s.mark),
    ['dag:✅ ', 'audit:✅ ', 'expand:✅ ', 'plan:💬 '],
  );
  assert.deepEqual(
    buildStages({ stage: 'done', imported: true }, false).map(s => s.key + s.state),
    ['importdone', 'plandone'],
  );
  assert.equal(buildStatus({ status: 'failed' }, false), 'failed');
  assert.equal(buildStatus({ status: 'failed' }, true), 'working');
  assert.equal(buildStatus({ status: 'building' }, false), '');
  assert.equal(pct(0.456), '46%');
  assert.equal(pct(undefined), '0%');
  const app = { ...map(), provider: 'claudeapp', status: 'attach', attachFirst: true };
  assert.equal(planNowPatch(app), 'app');
  assert.equal(app.status, 'ready');
  assert.equal(app.attachFirst, undefined);
  const here = { ...map(), status: 'attach', attachFirst: true };
  assert.equal(planNowPatch(here), 'here');
  assert.equal(here.status, 'paused');
});

test('subjects on steps: words, likeness, the best step, suggestions, the warning', () => {
  assert.deepEqual(
    [...titleWords('Introduction to Énergie and Work')],
    ['énergie'.normalize('NFKD').replace(/[\u0300-\u036f]/g, ''), 'work'],
  );
  assert.equal(likeness('Energy and work', 'Work and energy basics'), 1);
  assert.equal(likeness('', 'x'), 0);
  const c = map();
  assert.equal(bestStepFor(c, 'Work & Energy'), 'en');
  assert.equal(bestStepFor(c, 'Cooking'), null);
  c.nodes['en'] = { ...node(c, 'en'), pack: { id: 's1', assigned: true } };
  assert.equal(bestStepFor(c, 'Work & Energy'), null, 'a step taught by another subject is never proposed');
  assert.deepEqual(
    [
      ...suggestAttachments(
        [
          { id: 'kin', text: 'Kinematics motion', value: '', disabled: false },
          { id: 'en', text: 'Energy and work', value: '', disabled: true },
          { id: 'app', text: 'Rockets', value: 'x', disabled: false },
        ],
        [
          { id: 'x', title: 'Rockets' },
          { id: 's1', title: 'Motion and kinematics' },
          { id: 's2', title: 'Energy' },
        ],
      ),
    ],
    [['kin', 's1']],
  );
  assert.deepEqual(placeOf([]), { kind: 'shelf' });
  assert.deepEqual(placeOf([{ c, nid: 'kin' }]), { kind: 'step', title: 'Kinematics' });
  assert.deepEqual(
    placeOf([
      { c, nid: 'kin' },
      { c, nid: 'en' },
    ]),
    { kind: 'steps', n: 2 },
  );
  const subs = [
    { id: 'a', title: 'Algebra', description: 'numbers' },
    { id: 'lang:el', title: 'Greek' },
    { id: 'b', title: 'Hidden', hidden: true },
    { id: 'c', title: 'Course', kind: 'language' },
  ];
  assert.deepEqual(
    attachable(subs).map(s => s.id),
    ['a'],
  );
  assert.deepEqual(
    searchSubjects(subs, 'NUMB').map(s => s.id),
    ['a'],
  );
  assert.equal(searchSubjects(subs, ' ').length, 4);
  assert.deepEqual(
    roadmapsWithSteps([map(), { ...map(), id: 'r2', stage: 'audit' }, { ...map(), id: 'r3', nodes: {} }]).map(x => x.id),
    ['r1'],
  );
  const w = map();
  assert.deepEqual(attachWarning(w, 'en'), { redesign: true, shelf: true, kids: 1, shared: false });
  assert.deepEqual(attachWarning({ ...w, shared: { role: 'owner' } }, 'kin'), { redesign: false, shelf: false, kids: 1, shared: true });
  assert.equal(attachWarning(w, 'nope'), null);
});

test('page ranges, and the steps that read the same file', () => {
  assert.deepEqual(parsePageRange('40–62'), [40, 62]);
  assert.deepEqual(parsePageRange('pp. 40 - 62'), [40, 62]);
  assert.deepEqual(parsePageRange('p. 7'), [7, 7]);
  assert.equal(parsePageRange('all'), null);
  assert.equal(parsePageRange(null), null);
  assert.equal(formatPageRange([3, 3]), '3');
  assert.equal(formatPageRange([3, 9]), '3–9');
  assert.equal(formatPageRange(null), '');
  const c = map();
  node(c, 'kin').material = { files: [{ name: 'a.pdf', fileId: 'f1' }] };
  node(c, 'en').material = { files: [{ name: 'a.pdf', fileId: 'f1' }] };
  assert.deepEqual(
    stepsSharingFile(c, 'kin', { fileId: 'f1' }).map(n => n.id),
    ['en'],
  );
  assert.deepEqual(stepsSharingFile(c, 'kin', {}), []);
});

test("an imported map's files: matches, the learner's choices, tabs, assignments", () => {
  const f1 = { name: 'a.pdf', size: 10 },
    f2 = { name: 'b.pdf', size: 20, webkitRelativePath: 'dna/b.pdf' },
    f3 = { name: 'c.pdf', size: 30 };
  const files = [f1];
  assert.deepEqual(addNewFiles(files, [f1, f2, { name: 'a.pdf', size: 10 }]), [f2]);
  assert.equal(relPath(f2), 'dna/b.pdf');
  assert.equal(relPath({ name: 'x', hint: 'h/x' }), 'h/x');
  assert.ok(hiddenPath('dna/.DS_Store') && hiddenPath('.git/x') && !hiddenPath('dna/b.pdf'));
  const A = new Map<object, FileAssignment>();
  rematch(
    A,
    [
      { file: f1, targets: [{ id: 's1', range: null, how: 'name' }], confidence: 'low', alts: ['s2'] },
      { file: f2, targets: [], confidence: 'none' },
    ],
    null,
  );
  assert.equal(A.get(f1)?.how, 'name');
  assert.ok(addFileTarget(A.get(f2), 's2'));
  assert.ok(!addFileTarget(A.get(f2), 's2'), 'a step once');
  assert.equal(A.get(f2)?.manual, true);
  assert.equal(A.get(f2)?.how, 'you');
  rematch(A, [{ file: f2, targets: [{ id: 's1', range: null }], confidence: 'high' }], id => id !== 's2');
  assert.deepEqual(A.get(f2)?.targets, [], "the learner's choice stays, without a step that is gone");
  const tabs = fileTabs([f1, f2, f3], A);
  assert.deepEqual(
    tabs.check.map(r => r.i),
    [0],
  );
  assert.deepEqual(
    tabs.unused.map(r => r.i),
    [1, 2],
  );
  assert.equal(filesOfStep(A, 's1'), 1);
  assert.deepEqual(
    assignmentsOf([f1, f2, f3], A, id => id === 's1'),
    [{ file: f1, targets: [{ id: 's1', range: null, how: 'name' }] }],
  );
});

test('the small picture of an imported map', () => {
  const L = miniLayout({ cols: [['a'], ['b', 'c']] });
  assert.equal(L.width, 2 * (158 + 30) + 8);
  assert.equal(L.height, 2 * 54 + 8);
  assert.deepEqual(L.at['a'], { x: 4, y: 4 + 27 });
  assert.deepEqual(L.at['c'], { x: 4 + 188, y: 4 + 54 });
  assert.equal(miniEdge({ x: 0, y: 0 }, { x: 200, y: 10 }), 'M158,22 C179,22 179,32 200,32');
  assert.deepEqual(miniLayout({ cols: [] }), { width: 8, height: 62, at: {} });
});

test("a step's sources: the subject's, without the step's own files", () => {
  const p = {
    sources: {
      sources: [
        { id: 's1', title: 'Book' },
        { id: 's2', title: 'Notes' },
        { id: 'own', title: 'Mine' },
      ],
      chapters: { c1: 's1' },
    },
    chapters: [
      { id: 'c1', title: 'One' },
      { id: 'c2', title: 'Two', src: 's1' },
      { id: 'c3', title: 'Three', sources: [{ id: 's2' }] },
    ],
  };
  assert.deepEqual(
    packSources(p, ['own']).map(x => [x.source.id, x.chapters]),
    [
      ['s1', ['One', 'Two']],
      ['s2', ['Three']],
    ],
  );
  assert.deepEqual(packSources(null, []), []);
});

test("a Roadmap's settings and the whole re-plan", () => {
  const c = applySettings(map(), { prefetch: 5, nodeBudget: 0, provider: 'gemini', review: true });
  assert.equal(c['prefetch'], 5);
  assert.equal(c['nodeBudget'], 8);
  assert.equal(c['autoApprove'], false);
  assert.equal(c.nodes['app']?.pack?.status, null, 'queued ahead for the Claude app → prepared here now');
  const b = applySettings({ ...map(), status: 'building' }, { prefetch: 1, nodeBudget: 3, provider: 'claudeapp', review: false });
  assert.equal(b.status, 'waiting');
  assert.equal(b['autoApprove'], true);
  assert.equal(b.nodes['app']?.pack?.status, 'app');
  assert.equal(replanHow('claudeapp', null), 'app');
  assert.equal(replanHow('auto', 'gemini'), 'gemini');
  assert.equal(replanHow('auto', 'claude'), 'claude');
  assert.equal(replanHow('auto', null), 'none');
  assert.deepEqual(replanCounts(map()), { todo: 2, fixed: 1 });
});
