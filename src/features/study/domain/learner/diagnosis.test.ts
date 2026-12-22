/**
 * Diagnosis, remediation, feedback, metacognition and wellbeing of the learner model (plan tasks LX-DIAG, LX-REM, LX-FB,
 * LX-META, LX-WELL), with the fixtures of the design doc D §15:
 *  · the same wrong option in 3 exercises, sure ⇒ a supported misconception, repaired by conflict, not only by review;
 *  · random errors, unsure ⇒ a gap, taught again, no contrast;
 *  · a wrong answer, fast, right again at once ⇒ a slip, nothing to teach;
 *  · two hypotheses with the same intervention ⇒ no probe;
 *  · right on new cases, wrong after 7 days ⇒ a relapse;
 *  · the missing prerequisite found through `needs`, by halving the chain;
 *  · the same events ⇒ the same hypotheses byte for byte.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR_TAXONOMY } from '../../../../contracts/errors/index.ts';
import {
  buildLayers,
  calibrationOf,
  CARD_SOURCES,
  chooseFeedback,
  cognitiveState,
  contentIndexOf,
  hypothesesOf,
  interventionOf,
  lastSession,
  metacogProfile,
  metacogTimeline,
  microLessonsFor,
  needsIndependentFollowUp,
  nextHint,
  prerequisiteSearch,
  remediationFor,
  retentionIndex,
  selectProbe,
  selfExplanationDue,
  type ContentIndex,
  type Hypothesis,
} from './index.ts';
import { DAY, Log, MIN, T0 } from './fixtures.test-util.ts';

const tag = (m: string) => ({ misconception: m });
const content: ContentIndex = contentIndexOf([
  {
    id: 'ch1',
    sections: [
      { id: 's1', blocks: [{ t: 'table', kind: 'compare' }] },
      { id: 's2', blocks: [] },
      { id: 's3', blocks: [] },
    ],
    pitfalls: [{}],
    flashcards: [{}, {}],
    map: {
      concepts: [
        { id: 'c-charge', in: 's1' },
        { id: 'c-field', in: 's2', needs: ['c-charge'] },
        { id: 'c-force', in: 's3', needs: ['c-field'] },
      ],
      points: [
        { id: 'p1', cats: ['misconception'] },
        { id: 'p2', cats: ['confusable'], with: ['p3'] },
        { id: 'p3', cats: ['confusable'], with: ['p2'] },
      ],
      learnables: [
        { id: 'L-charge', kp: ['p2'] },
        { id: 'L-field', kp: ['p3'] },
        { id: 'L-force', kp: ['p1'] },
      ],
    },
    exercises: [
      { id: 'c1', type: 'mcq', lr: 'L-charge', section: 's1', options: ['a', 'b', 'c'], answer: 0 },
      { id: 'c2', type: 'mcq', lr: 'L-charge', section: 's1', options: ['a', 'b', 'c'], answer: 1 },
      {
        id: 'f1',
        type: 'mcq',
        lr: 'L-field',
        section: 's2',
        options: ['a', 'b', 'c'],
        answer: 0,
        whyTags: [null, { failure: 'near_neighbor_swap' }, null],
      },
      { id: 'f2', type: 'mcq', lr: 'L-field', section: 's2', options: ['a', 'b', 'c'], answer: 2 },
      {
        id: 'q1',
        type: 'mcq',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c'],
        answer: 0,
        whyTags: [null, tag('heat-fluid'), { failure: 'rule_misfire' }],
      },
      {
        id: 'q2',
        type: 'mcq',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c'],
        answer: 1,
        whyTags: [tag('heat-fluid'), null, { failure: 'rule_misfire' }],
      },
      {
        id: 'q3',
        type: 'predict',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c'],
        answer: 2,
        whyTags: [{ failure: 'rule_misfire' }, tag('heat-fluid'), null],
      },
      {
        id: 'q4',
        type: 'mcq',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c', 'd'],
        answer: 0,
        whyTags: [null, tag('heat-fluid'), { failure: 'rule_misfire' }, { failure: 'negation_blindness' }],
      },
    ],
  },
]);
const hyps = (log: Log): Hypothesis[] => hypothesesOf(buildLayers(log.events, { content }), content);
const one = (hs: readonly Hypothesis[], kind: string): Hypothesis | undefined => hs.find(h => h.kind === kind);

test('content: needs through concepts and sections, neighbours through `with`, chapter material', () => {
  assert.deepEqual(content.learnables['L-force']?.needs, ['L-field']);
  assert.deepEqual(content.learnables['L-field']?.needs, ['L-charge']);
  assert.deepEqual(content.learnables['L-field'].with, ['L-charge']);
  assert.deepEqual(content.chapters?.['ch1'], { tables: ['compare'], playbooks: 0, pitfalls: 1, flashcards: 2 });
  assert.deepEqual(content.exercises['q4'], {
    lr: 'L-force',
    chapter: 'ch1',
    type: 'mcq',
    whyTags: content.exercises['q4']?.whyTags,
    options: 4,
    answers: [0],
  });
});

test('the same wrong model in 3 exercises, sure ⇒ a supported misconception, repaired by conflict', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1, conf: 'sure' });
  log.answer(T0 + DAY, 'q2', false, { choice: 0, conf: 'sure' });
  log.answer(T0 + 2 * DAY, 'q3', false, { choice: 1, conf: 'sure' });
  const hs = hyps(log);
  const m = one(hs, 'misconception');
  assert.equal(m?.target, 'heat-fluid');
  assert.equal(m.state, 'supported');
  assert.equal(m.support, 'strong');
  assert.equal(one(hs, 'gap'), undefined);
  const plan = remediationFor(m, content, { failed: new Set(['q1', 'q2', 'q3']), posterior: 0.5 });
  assert.equal(plan.card, 'counterexample');
  assert.equal(plan.technique, 'predict_observe_explain');
  assert.ok(
    plan.material.every(x => !['q1', 'q2', 'q3'].includes(x.ref)),
    'never the exercise that failed',
  );
  assert.ok(plan.material.some(x => x.kind === 'exercise' && x.ref === 'q4'));
  assert.equal(plan.llm, false);
});

test('random errors, unsure ⇒ a gap, taught again; the prerequisite is a candidate', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 2, conf: 'guess' });
  log.answer(T0 + DAY, 'q2', false, { choice: 2, conf: 'guess' });
  const hs = hyps(log);
  const g = one(hs, 'gap');
  assert.equal(g?.state, 'supported');
  assert.equal(one(hs, 'misconception'), undefined);
  assert.equal(remediationFor(g, content).technique, 'reteach');
  const p = one(hs, 'prerequisite');
  assert.equal(p?.target, 'L-field');
  assert.equal(remediationFor(p, content).card, 'detour');
});

test("the prerequisite's own wrong answers support it: the detour becomes reachable", () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 2, conf: 'guess' });
  log.answer(T0 + DAY, 'q2', false, { choice: 2, conf: 'guess' });
  assert.equal(hyps(log).find(h => h.id === 'h:s1|L-force|prerequisite|L-field')?.state, 'investigating');
  log.answer(T0 + DAY + MIN, 'f1', false, { choice: 2, conf: 'guess' });
  log.answer(T0 + DAY + 2 * MIN, 'f2', false, { choice: 0, conf: 'guess', probe: true });
  const p = hyps(log).find(h => h.id === 'h:s1|L-force|prerequisite|L-field');
  assert.equal(p?.state, 'supported');
  assert.ok(p.evidence.length > 2);
  // the detour's material never shows an exercise the learner got wrong
  const failed = new Set(['f1']);
  assert.ok(remediationFor(p, content, { failed }).material.every(m => !failed.has(m.ref)));
});

test('two failures a week apart with nothing right between them are no relapse', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1, conf: 'sure' });
  log.answer(T0 + DAY, 'q2', false, { choice: 0, conf: 'sure' });
  log.answer(T0 + 9 * DAY, 'q4', false, { choice: 1, conf: 'sure' });
  assert.equal(one(hyps(log), 'misconception')?.relapses, 0);
});

test('a fast wrong answer, right again at once ⇒ a slip: resolved, nothing to teach', () => {
  const log = new Log();
  log.answer(T0, 'c1', false, { choice: 2, ms: 1500, conf: 'sure' });
  log.answer(T0 + MIN, 'c1', true, { ms: 4000 });
  const hs = hyps(log);
  assert.equal(one(hs, 'slip')?.state, 'resolved');
  assert.notEqual(one(hs, 'gap')?.state, 'supported');
  assert.equal(chooseFeedback({ ok: false, kind: 'slip', conf: 'sure' }).withSolution, false);
});

test('probes: none when the competing hypotheses share an intervention, in an exam or without budget; else the most informative', () => {
  const h = (kind: Hypothesis['kind'], target: string, p: number): Hypothesis => ({
    id: `h:s1|L-force|${kind}|${target}`,
    subject: 's1',
    learnable: 'L-force',
    kind,
    target,
    state: 'investigating',
    support: 'weak',
    p,
    evidence: [],
    against: [],
    since: '2026-12-01',
    last: '2026-12-01',
    relapses: 0,
    disputed: false,
  });
  const o = { subject: 's1', learnable: 'L-force', used: 0, max: 1 };
  assert.equal(selectProbe([h('misconception', 'a', 0.5), h('misconception', 'b', 0.5)], content, o).reason, 'same_intervention');
  assert.equal(interventionOf(h('misconception', 'a', 0.5)), interventionOf(h('misconception', 'b', 0.5)));
  const two = [h('misconception', 'heat-fluid', 0.5), h('gap', 'L-force', 0.5)];
  assert.equal(selectProbe(two, content, { ...o, exam: true }).reason, 'exam');
  assert.equal(selectProbe(two, content, { ...o, used: 1 }).reason, 'budget');
  const p = selectProbe(two, content, { ...o, exclude: new Set(['q1']) });
  assert.equal(p.reason, 'probe');
  assert.ok(p.item && p.item !== 'q1');
  assert.equal(selectProbe(two, content, { ...o, exclude: new Set(['q1']) }).item, p.item, 'deterministic');
});

test('closure: right on new cases ⇒ rechecking, then resolved after 7 days in 2 families; wrong again later ⇒ a relapse', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1, conf: 'sure' });
  log.answer(T0 + DAY, 'q2', false, { choice: 0, conf: 'sure' });
  log.answer(T0 + 2 * DAY, 'q4', true);
  let m = one(hyps(log), 'misconception');
  assert.equal(m?.state, 'rechecking');
  assert.ok(m.recheckDue);
  log.answer(T0 + 10 * DAY, 'q3', true);
  log.answer(T0 + 11 * DAY, 'q1', true);
  m = one(hyps(log), 'misconception');
  assert.equal(m?.state, 'resolved');
  log.answer(T0 + 30 * DAY, 'q4', false, { choice: 1, conf: 'sure' });
  log.answer(T0 + 31 * DAY, 'q2', false, { choice: 0, conf: 'sure' });
  m = one(hyps(log), 'misconception');
  assert.equal(m?.relapses, 1);
  assert.equal(m.state, 'supported');
});

test('the missing prerequisite: back through `needs`, a recent success skipped, the probe halves the doubt', () => {
  const log = new Log();
  for (let d = 0; d < 3; d++) log.answer(T0 + d * DAY, 'q1', false, { choice: 2, conf: 'guess' });
  const L = buildLayers(log.events, { content });
  const s = prerequisiteSearch('s1', 'L-force', content, L.learnables, T0 + 5 * DAY);
  assert.deepEqual(s.chain, ['L-field', 'L-charge']);
  assert.equal(s.probe, 'L-field');
  assert.deepEqual(s.path, ['L-charge', 'L-field', 'L-force']);
  // L-field known recently: skipped
  for (let d = 0; d < 6; d++) log.answer(T0 + d * DAY + MIN, d % 2 ? 'f1' : 'f2', true);
  const L2 = buildLayers(log.events, { content });
  assert.deepEqual(prerequisiteSearch('s1', 'L-force', content, L2.learnables, T0 + 7 * DAY).chain, ['L-charge']);
});

test('hypotheses: the same events in any order give the same JSON; a disagreement marks one disputed', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1, conf: 'sure' });
  log.answer(T0 + DAY, 'q2', false, { choice: 0, conf: 'sure' });
  const a = JSON.stringify(hyps(log));
  const shuffled = new Log();
  (shuffled.events as unknown[]).push(...[...log.events].reverse());
  assert.equal(JSON.stringify(hypothesesOf(buildLayers(shuffled.events, { content }), content)), a);
  const id = one(hyps(log), 'misconception')?.id ?? '';
  log.add('disagreement.recorded', T0 + 2 * DAY, { about: 'hypothesis', ref: id });
  assert.equal(one(hyps(log), 'misconception')?.disputed, true);
});

test('remediation: every card of the taxonomy is made from pack material; interference gets its card and the neighbour', () => {
  for (const c of ERROR_TAXONOMY.cards) assert.ok((CARD_SOURCES[c] ?? []).length > 0, c);
  const log = new Log();
  log.answer(T0, 'f1', false, { choice: 1, conf: 'sure' });
  log.answer(T0 + DAY, 'f1', false, { choice: 1, conf: 'sure' });
  const h = one(hyps(log), 'interference');
  assert.equal(h?.target, 'L-charge');
  const plan = remediationFor(h, content, { failed: new Set(['f1']) });
  assert.equal(plan.card, 'contrastive_pair');
  assert.deepEqual(
    plan.material.map(m => m.kind),
    ['table', 'neighbour', 'neighbour'],
  );
});

test('feedback: sure and wrong ⇒ hyper-correction; the same error again ⇒ error-specific with a card; exam ⇒ after', () => {
  assert.equal(chooseFeedback({ ok: false, conf: 'sure', kind: 'misconception' }).form, 'counterexample');
  assert.equal(chooseFeedback({ ok: false, conf: 'sure' }).reveal, 3);
  assert.equal(chooseFeedback({ ok: false, conf: 'sure', hyperCorrection: false }).form, 'worked_example');
  const again = chooseFeedback({ ok: false, sameSubtypeAgain: true });
  assert.deepEqual([again.form, again.card], ['error_specific', true]);
  assert.equal(chooseFeedback({ ok: false, mode: 'exam' }).form, 'delayed');
  assert.equal(chooseFeedback({ ok: true, conf: 'sure' }).form, 'immediate');
  assert.equal(chooseFeedback({ ok: true, conf: 'guess' }).form, 'elaborated');
  assert.equal(needsIndependentFollowUp(true, 4), true);
  assert.equal(needsIndependentFollowUp(true, 3), false);
  assert.deepEqual(nextHint(0, 2000), { level: null, refused: 'think_first' });
  assert.deepEqual(nextHint(0, 9000), { level: 1 });
  assert.deepEqual(nextHint(2, 0, { mode: 'exam' }), { level: null, refused: 'exam' });
  assert.deepEqual(selfExplanationDue(true, 'guess'), { form: 'choose_reason', cause: 'D06' });
  assert.equal(selfExplanationDue(true, 'sure'), null);
});

test('calibration: Brier, ECE, bias and resolution from the confidence buttons', () => {
  const log = new Log();
  // sure and right ×4, sure and wrong ×4: over-confident, no resolution
  for (let i = 0; i < 8; i++) log.answer(T0 + i * MIN, `c${String((i % 2) + 1)}`, i % 2 === 0, { conf: 'sure' });
  const L = buildLayers(log.events, { content });
  const c = calibrationOf(L.observations, L.evidence);
  assert.equal(c.n, 8);
  assert.equal(c.brier, 0.41);
  assert.equal(c.bias, 0.4);
  assert.equal(c.ece, 0.4);
  assert.equal(c.resolution, null);
  const good = new Log();
  for (let i = 0; i < 6; i++) good.answer(T0 + i * MIN, 'c1', i < 3, { conf: i < 3 ? 'sure' : 'guess' });
  const G = buildLayers(good.events, { content });
  assert.equal(calibrationOf(G.observations, G.evidence).resolution, 1);
});

test('metacognition stages: 0, then 1 after 20 answers with confidence; the learner’s choice; the teacher’s minimum holds', () => {
  const log = new Log();
  for (let i = 0; i < 19; i++) log.answer(T0 + i * MIN, 'c1', true, { conf: 'sure' });
  let L = buildLayers(log.events, { content });
  assert.equal(metacogProfile(L.observations, L.evidence, []).stage, 0);
  log.answer(T0 + 19 * MIN, 'c1', true, { conf: 'sure' });
  L = buildLayers(log.events, { content });
  const p = metacogProfile(L.observations, L.evidence, []);
  assert.deepEqual([p.stage, p.stageFrom, p.prompts.prediction], [1, 'auto', 'off']);
  log.add('metacog.stage_set', T0 + DAY, { stage: 3 });
  L = buildLayers(log.events, { content });
  const q = metacogProfile(L.observations, L.evidence, []);
  assert.deepEqual([q.stage, q.stageFrom, q.prompts.method], [3, 'learner', 'every']);
  assert.deepEqual(
    [
      metacogProfile(L.observations, L.evidence, [], { minStage: 4 }).stage,
      metacogProfile(L.observations, L.evidence, [], { minStage: 4 }).stageFrom,
    ],
    [4, 'minimum'],
  );
  assert.ok(microLessonsFor(q, L.observations, [], []).some(s => s.lesson === 'm10_plan_a_session'));
});

test('metacognition: prediction accuracy, study methods and their outcome, the timeline by week', () => {
  const log = new Log();
  log.add('prediction.recorded', T0, { kind: 'score', value: 80 });
  log.add('study_method.chosen', T0 + 1000, { method: 'retrieval' });
  for (let i = 0; i < 4; i++) log.answer(T0 + (i + 1) * MIN, 'c1', i < 2, { conf: 'think' });
  const L = buildLayers(log.events, { content });
  const p = metacogProfile(L.observations, L.evidence, []);
  assert.equal(p.jol, 0.3);
  assert.deepEqual(p.methods, { retrieval: { sessions: 1, accuracy: 0.5 } });
  const t = metacogTimeline(L.observations, L.evidence, []);
  assert.equal(t.length, 1);
  assert.deepEqual(t[0]?.methods, ['retrieval']);
});

test('wellbeing: frustration, fatigue, boredom from behaviour only; retention index', () => {
  const log = new Log();
  for (let i = 0; i < 4; i++) log.answer(T0 + i * MIN, 'c1', false, { ms: 5000 });
  let L = buildLayers(log.events, { content });
  assert.equal(cognitiveState(lastSession(L.observations)).state, 'frustration');
  const tired = new Log();
  for (let i = 0; i < 16; i++) tired.answer(T0 + i * MIN, 'c1', i < 8 || i % 3 === 0, { ms: i < 8 ? 5000 : 9000 });
  L = buildLayers(tired.events, { content });
  assert.equal(cognitiveState(lastSession(L.observations)).state, 'fatigue');
  const bored = new Log();
  for (let i = 0; i < 4; i++) bored.answer(T0 + i * MIN, 'c1', true, { ms: 10000 });
  for (let i = 4; i < 10; i++) bored.answer(T0 + i * MIN, 'c1', true, { ms: 1500 });
  L = buildLayers(bored.events, { content });
  assert.equal(cognitiveState(lastSession(L.observations)).state, 'boredom');
  // a new session after a pause starts afresh
  bored.answer(T0 + DAY, 'c1', true, { ms: 4000 });
  L = buildLayers(bored.events, { content });
  assert.equal(cognitiveState(lastSession(L.observations)).state, 'steady');
  assert.deepEqual(retentionIndex(L.learnables), { learnt: 0, held: 0, share: null });
});
