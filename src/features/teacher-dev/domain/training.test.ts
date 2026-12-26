import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClassroomScenario, DialogueScenario, PracticumScenario, Scenario, Simulation } from '../../../contracts/tdev.ts';
import { chooseScenarios, compileLibrary, scenarioOf, scenarioProblems, SCENARIO_FILE, SCENARIOS } from './scenarios.ts';
import { diagnosticProfileOf, progressOf } from './profile.ts';
import { trainingSuggestions } from './suggestions.ts';
import { mayTrain } from './access.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'library/pedagogy/1.3.0.json'), 'utf8')) as { terms: { id: string }[] };

test('the scenarios are sound: five languages, catalogue terms, libraries checked by the error-tags code', () => {
  assert.deepEqual(scenarioProblems(SCENARIO_FILE, new Set(release.terms.map(t => t.id))), []);
  assert.ok(SCENARIOS.filter(s => s.engine === 'dialogue@1').length >= 3);
  assert.ok(SCENARIOS.filter(s => s.engine === 'diagnosis@1').length >= 2);
  // phase 6 (docs/adr/098): a virtual class for class teachers, a practicum for tutors, and difficult conversations
  assert.ok(SCENARIOS.filter(s => s.engine === 'classroom@1' && s.audience === 'class').length >= 3);
  assert.ok(SCENARIOS.filter(s => s.engine === 'practicum@1' && s.audience === 'tutor').length >= 2);
  for (const [id, partner] of [
    ['upset-parent-grade', 'parent'],
    ['discouraged-learner', 'learner'],
    ['colleague-disagrees', 'colleague'],
  ] as const) {
    const s = scenarioOf(id);
    assert.equal(s?.engine, 'dialogue@1', id);
    // the conversations' screen (UI-6) lists the dialogues that say whom the conversation is with
    assert.equal(s.partner, partner, id);
  }
  assert.deepEqual(
    SCENARIOS.filter(s => s.engine === 'dialogue@1' && s.partner).map(s => s.id),
    ['upset-parent-grade', 'discouraged-learner', 'colleague-disagrees'],
  );
  // a partner on another engine, or one not in the list, is caught
  const d = SCENARIOS.find(s => s.engine === 'diagnosis@1');
  assert.ok(d);
  assert.ok(
    scenarioProblems({ ...SCENARIO_FILE, scenarios: [{ ...d, partner: 'parent' } as unknown as Scenario] }).some(x => /partner/.test(x)),
  );
});

test('a broken virtual class or practicum is caught (docs/adr/098)', () => {
  const terms = new Set(release.terms.map(t => t.id));
  const c = SCENARIOS.find((s): s is ClassroomScenario => s.engine === 'classroom@1');
  const p = SCENARIOS.find((s): s is PracticumScenario => s.engine === 'practicum@1');
  assert.ok(c && p);
  const badClass = {
    ...c,
    size: { min: 12, max: 30 },
    segments: c.segments.slice(0, 3),
    moves: c.moves.map(m => ({ ...m, terms: ['no-such-term'] })),
  };
  const out = scenarioProblems({ format: SCENARIO_FILE.format, scenarios: [badClass] }, terms);
  assert.ok(
    out.some(x => x.includes('size')) && out.some(x => x.includes('segments')) && out.some(x => x.includes('no-such-term')),
    out.join('; '),
  );
  const l0 = p.learners[0];
  assert.ok(l0);
  const badTerm = {
    ...p,
    learners: [{ ...l0, hidden: [{ kind: 'shifts' as const, chance: 50, text: { ...l0.name } }] }],
    questions: p.questions.filter(q => q.kind !== 'shifts'),
    audience: 'everyone' as unknown as 'any',
  };
  const out2 = scenarioProblems({ format: SCENARIO_FILE.format, scenarios: [badTerm] }, terms);
  for (const want of ['learners: three', 'no {weeks}', 'no question finds it', 'audience'])
    assert.ok(
      out2.some(x => x.includes(want)),
      want + ': ' + out2.join('; '),
    );
});

test('a broken scenario is caught', () => {
  const s = SCENARIOS[0];
  assert.ok(s);
  const broken = { ...s, terms: ['no-such-term'], title: { ...s.title, de: '' } };
  const p = scenarioProblems({ format: SCENARIO_FILE.format, scenarios: [broken] }, new Set(release.terms.map(t => t.id)));
  assert.ok(p.some(x => x.includes('no-such-term')));
  assert.ok(p.some(x => x.includes('no de text')));
});

test('a criterion that no beat tells apart is caught (review S2-16)', () => {
  const s = SCENARIOS.find((x): x is DialogueScenario => x.engine === 'dialogue@1');
  assert.ok(s);
  const flat = { ...s, criteria: [...s.criteria, { id: 'flat', label: s.criteria[0]?.label ?? s.title }] };
  const p = scenarioProblems({ format: SCENARIO_FILE.format, scenarios: [flat] }, new Set(release.terms.map(t => t.id)));
  assert.ok(
    p.some(x => x.includes('criteria.flat: no beat tells its moves apart')),
    p.join('; '),
  );
});

test('the library compiles to what each misconception predicts (from the tagged options)', () => {
  const d = scenarioOf('decimals-larger');
  assert.ok(d && d.engine === 'diagnosis@1');
  const lib = compileLibrary(d);
  const ll = lib.misconceptions.find(m => m.id === 'longer-is-larger');
  assert.ok(ll);
  assert.equal(ll.predicts['d1'], 0, '0.25 > 0.3 for longer-is-larger');
  assert.equal(ll.predicts['d2'], undefined, 'and right on 0.4 vs 0.45');
  assert.deepEqual(ll.failures, ['proactive_interference']);
});

test('a rehearsal chooses the short scenarios sharing most terms; without any, one of each short kind', () => {
  assert.equal(chooseScenarios(['predict-observe-explain', 'cognitive-conflict'])[0], 'heavy-falls-faster');
  const none = chooseScenarios([]);
  assert.deepEqual(
    none.map(id => scenarioOf(id)?.engine),
    ['dialogue@1', 'diagnosis@1'],
  );
  // a virtual class's lesson and a practicum are played on their own, never chosen for a rehearsal (docs/adr/098)
  assert.ok(
    chooseScenarios(['spacing-effect', 'differentiated-instruction', 'group-work']).every(id =>
      ['dialogue@1', 'diagnosis@1'].includes(scenarioOf(id)?.engine ?? ''),
    ),
  );
});

const run = (id: string, scenarioId: string, total: number | null, at: number, criteria: Record<string, number> = {}): Simulation => ({
  id,
  tenantId: 'tn_x00001',
  personId: 't',
  rehearsalId: null,
  scenarioId,
  scenarioVersion: '1.0.0',
  engine: scenarioOf(scenarioId)?.engine ?? 'dialogue@1',
  seed: at,
  actions: [],
  status: total === null ? 'running' : 'completed',
  result: total === null ? null : { criteria, total },
  startedAt: at,
  updatedAt: at,
  completedAt: total === null ? null : at,
  revision: 1,
});

test('progress and the diagnostic profile come from the teacher’s own runs', () => {
  const sims = [
    run('sim_a00001', 'wait-time', 6000, 1),
    run('sim_a00002', 'wait-time', 9000, 2),
    run('sim_a00003', 'decimals-larger', 5000, 3, { accuracy: 10_000, probing: 5000, reconstruction: 2500, assessment: 2500 }),
    run('sim_a00004', 'fractions-compare-add', null, 4),
  ];
  const p = progressOf(sims, SCENARIOS);
  assert.equal(p.completed, 3);
  assert.equal(p.scenarios.find(s => s.scenarioId === 'wait-time')?.best, 9000);
  assert.ok(p.terms.includes('wait-time'));
  const d = diagnosticProfileOf(sims);
  assert.equal(d.diagnoses, 1);
  assert.equal(d.weakest, 'reconstruction');
  const sug = trainingSuggestions([], p, d, SCENARIOS).map(s => s.code);
  assert.deepEqual(sug, ['diagnostic_probing', 'diagnostic_reconstruction', 'diagnostic_assessment']);
});

test('a scenario and a seed count once, by their first completion: replays and repeats are practice (review S2-08, S2-19)', () => {
  const crit = (a: number) => ({ accuracy: a, probing: a, reconstruction: a, assessment: a });
  const same = (id: string, total: number, at: number, seed: number, criteria: Record<string, number> = {}) => ({
    ...run(id, 'decimals-larger', total, at, criteria),
    seed,
  });
  const sims = [
    same('sim_b00001', 4000, 10, 7, crit(4000)),
    // the same seed again, after its debrief showed the hidden model: not counted
    same('sim_b00002', 10_000, 20, 7, crit(10_000)),
    same('sim_b00003', 6000, 30, 8, crit(6000)),
    // started before, completed last: `latest` and `last` are this one
    { ...same('sim_b00004', 8000, 40, 9, crit(8000)), startedAt: 5 },
  ];
  const p = progressOf(sims, SCENARIOS);
  const dec = p.scenarios.find(s => s.scenarioId === 'decimals-larger');
  assert.deepEqual([p.completed, dec?.runs, dec?.completed, dec?.best], [3, 4, 3, 8000]);
  const d = diagnosticProfileOf(sims);
  assert.equal(d.diagnoses, 3);
  assert.equal(d.criteria.find(c => c.criterion === 'accuracy')?.mean, 6000);
  assert.equal(d.criteria.find(c => c.criterion === 'accuracy')?.latest, 8000);
  assert.equal(d.last?.id, 'sim_b00004', 'last is the run latest names');
});

test('suggestions from class patterns count classes and cells, never name anyone', () => {
  const p = progressOf([], SCENARIOS);
  const d = diagnosticProfileOf([]);
  const out = trainingSuggestions(
    [
      { stuck: 3, commonWrong: 1, reteach: 1, needHelp: 2 },
      { stuck: 0, commonWrong: 0, reteach: 0, needHelp: 0 },
    ],
    p,
    d,
    SCENARIOS,
  );
  assert.deepEqual(
    out.map(s => s.code),
    ['misconceptions_in_class', 'stuck_items', 'learners_need_help', 'first_steps'],
  );
  assert.deepEqual(out[0], {
    code: 'misconceptions_in_class',
    scenarios: ['decimals-larger', 'fractions-compare-add'],
    terms: ['error-analysis', 'diagnostic-test'],
    technique: 'error-analysis',
    axis: 'learning-theory',
    classes: 1,
    cells: 1,
    evidence: 1,
    evidenceIds: [],
  });
  assert.deepEqual(Object.keys(out[2] ?? {}).sort(), [
    'axis',
    'cells',
    'classes',
    'code',
    'evidence',
    'evidenceIds',
    'scenarios',
    'technique',
    'terms',
  ]);
});

test('who trains: an active owner, admin or teacher; the switch off refuses', () => {
  const tenant = {
    id: 'tn_x00001',
    kind: 'tutor' as const,
    name: 'x',
    country: 'GR',
    status: 'active' as const,
    enabled: true,
    maxMembers: 30,
    structure: 'single' as const,
    createdBy: 'o',
    createdAt: 0,
    updatedAt: 0,
    revision: 1,
  };
  const m = (roles: ('teacher' | 'learner')[]) => ({
    tenantId: tenant.id,
    personId: 't',
    roles,
    status: 'active' as const,
    createdAt: 0,
    updatedAt: 0,
  });
  assert.equal(mayTrain('t', tenant, m(['teacher']), true, true), null);
  assert.equal(mayTrain('t', tenant, m(['learner']), true, false), 'not_allowed');
  assert.equal(mayTrain('t', tenant, m(['teacher']), false, false), 'switched_off');
  assert.equal(mayTrain('t', { ...tenant, status: 'suspended' }, m(['teacher']), true, true), 'tenant_suspended');
  assert.equal(mayTrain('t', { ...tenant, status: 'suspended' }, m(['teacher']), true, false), null);
  assert.equal(mayTrain('x', tenant, m(['teacher']), true, false), 'not_member');
});

test('“learners need help” sends the teacher to a scenario that trains scaffolding (round 2 S2-R2-05)', () => {
  const out = trainingSuggestions(
    [{ stuck: 0, commonWrong: 0, reteach: 0, needHelp: 1 }],
    progressOf([], SCENARIOS),
    diagnosticProfileOf([]),
    SCENARIOS,
  );
  const help = out.find(s => s.code === 'learners_need_help');
  assert.ok(help && help.scenarios.length > 0);
  for (const id of help.scenarios) assert.ok(SCENARIOS.find(s => s.id === id)?.terms.includes('scaffolding'), id);
  // graded help for one learner, and differentiation with support in a mixed class (docs/adr/098)
  assert.deepEqual(help.scenarios, ['graded-help', 'mixed-class-fractions']);
});
