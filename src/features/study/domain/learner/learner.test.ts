/**
 * The learner model (plan tasks L1-ATT, L2-MOD, LX-EVD, LX-ERR):
 *  · evidence_conditions — H4 ⇒ supported, ⚑ ⇒ invalid and recomputed, three actions in one incident count once, boss and
 *    exam and probes, mastery only from independent evidence;
 *  · signals_replay — three synthetic learners ⇒ the same signals byte for byte, whatever order the log arrives in, and the
 *    signals their known behaviour should give;
 *  · interpretation — the tag of the option chosen, the exam trap's misconception, “what happened?”, the misconception map;
 *  · the model's layers, its snapshot and the failure trace.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildLayers,
  buildLearnerModel,
  computeSignals,
  contentIndexOf,
  evidenceOf,
  failureTrace,
  masteryOf,
  MODEL_VERSIONS,
  observe,
  snapshotIsCurrent,
  type ContentIndex,
} from './index.ts';
import { DAY, Log, MIN, persona, rng, T0 } from './fixtures.test-util.ts';

const content: ContentIndex = contentIndexOf([
  {
    id: 'ch1',
    map: {
      points: [
        { id: 'p1', cats: ['confusable'] },
        { id: 'p2', cats: ['edge'] },
      ],
      learnables: [
        { id: 'L1', kp: ['p1'] },
        { id: 'L2', kp: ['p2'] },
      ],
    },
    exercises: [
      { id: 'q1', type: 'mcq', lr: 'L1', whyTags: [null, { failure: 'near_neighbor_swap', misconception: 'm.heat-flows' }, null] },
      { id: 'q2', type: 'mcq', lr: 'L1', trap: { option: 2, misconception: 'heat is a substance', evidence: 'x' } },
      { id: 'q3', type: 'tf', lr: 'L2' },
    ],
  },
]);

test('evidence: H4 ⇒ supported; first try again ⇒ after reveal; probe, exam, boss; three actions in one incident count once', () => {
  const log = new Log();
  log.answer(T0, 'q1', true, { hints: 4 });
  log.answer(T0 + DAY, 'q1', false, { firstTry: true });
  log.answer(T0 + DAY + MIN, 'q1', true, { firstTry: false });
  log.answer(T0 + DAY + 2 * MIN, 'q1', true);
  log.answer(T0 + 2 * DAY, 'q2', true, { probe: true });
  log.answer(T0 + 3 * DAY, 'q3', true, { mode: 'exam' });
  log.answer(T0 + 4 * DAY, 'q3', true, { mode: 'boss' });
  const ev = evidenceOf(observe(log.events), content);
  assert.deepEqual(
    ev.map(e => [e.item, e.condition, e.counted, e.learnable]),
    [
      ['q1', 'supported', true, 'L1'],
      ['q1', 'independent', true, 'L1'],
      ['q1', 'after_reveal', false, 'L1'],
      ['q1', 'repeat', false, 'L1'],
      ['q2', 'diagnostic', true, 'L1'],
      ['q3', 'graded', true, 'L2'],
      ['q3', 'independent', true, 'L2'],
    ],
  );
  assert.equal(ev[0]?.w, 0, 'help never counts for mastery');
});

test('evidence: a hint.used just before an answer makes it supported; an old one does not', () => {
  const log = new Log();
  log.add('hint.used', T0, { level: 2 }, { subject: 's1', item: 'q3' });
  log.answer(T0 + MIN, 'q3', true);
  log.add('hint.used', T0 + DAY, { level: 1 }, { subject: 's1', item: 'q3' });
  log.answer(T0 + DAY + 40 * MIN, 'q3', true);
  const ev = evidenceOf(observe(log.events), content);
  assert.deepEqual(
    ev.map(e => [e.condition, e.help]),
    [
      ['supported', 2],
      ['independent', 0],
    ],
  );
});

test('evidence: an activity with hints is supported; an open attempt is no evidence', () => {
  const log = new Log();
  log.add(
    'activity.attempted',
    T0,
    { attempt: { id: 'a1', t0: T0 - 5000, t: T0, hints: 1, result: { passed: true, score: 1 } } },
    { subject: 's1', item: 'act' },
  );
  log.add('activity.attempted', T0 + DAY, { attempt: { id: 'a2', t: T0 + DAY, result: null } }, { subject: 's1', item: 'act' });
  const ev = evidenceOf(observe(log.events), content);
  assert.equal(ev.length, 1);
  assert.equal(ev[0]?.condition, 'supported');
});

test('evidence: ⚑ invalidates the exercise’s evidence and mastery is recomputed; unflagging brings it back', () => {
  const log = new Log();
  for (let d = 0; d < 6; d++) log.answer(T0 + d * DAY, 'q3', true);
  const before = masteryOf(evidenceOf(observe(log.events), content));
  assert.ok(before[0]?.labels.includes('applies'));
  log.add('exercise.flagged', T0 + 7 * DAY, { why: 'two-right' }, { subject: 's1', item: 'q3' });
  const flagged = evidenceOf(observe(log.events), content);
  assert.ok(flagged.every(e => e.condition === 'invalid' && e.invalid === 'item_defect' && e.w === 0));
  const after = masteryOf(flagged);
  assert.equal(after[0]?.n, 0);
  assert.ok(!after[0].labels.includes('applies'));
  log.add('exercise.unflagged', T0 + 8 * DAY, {}, { subject: 's1', item: 'q3' });
  assert.deepEqual(
    masteryOf(evidenceOf(observe(log.events), content)),
    before.map(s => ({ ...s })),
  );
});

test('evidence: “the app got in the way” invalidates that answer only', () => {
  const log = new Log();
  const a = log.answer(T0, 'q3', false);
  log.add('error.cause_reported', T0 + 1000, { cause: 'interface', answer: a.id }, { subject: 's1', item: 'q3' });
  log.answer(T0 + DAY, 'q3', false);
  const ev = evidenceOf(observe(log.events), content);
  assert.deepEqual(
    ev.map(e => [e.condition, e.invalid ?? null]),
    [
      ['invalid', 'interface_barrier'],
      ['independent', null],
    ],
  );
});

test('mastery: success after H4 is never mastery; independent success in 2 families on 2 days is', () => {
  const log = new Log();
  for (let d = 0; d < 4; d++) log.answer(T0 + d * DAY, 'q3', true, { hints: 4 });
  let s = masteryOf(evidenceOf(observe(log.events), content))[0];
  assert.ok(s);
  assert.deepEqual(s.labels, ['seen']);
  assert.equal(s.help.ok, 4);
  for (let d = 4; d < 12; d++) log.answer(T0 + d * DAY, 'q3', true);
  s = masteryOf(evidenceOf(observe(log.events), content))[0];
  assert.ok(s);
  assert.ok(s.labels.includes('applies') && s.labels.includes('retains'));
  assert.ok(s.posterior >= 0.85);
  const stale = masteryOf(evidenceOf(observe(log.events), content), undefined, T0 + 60 * DAY)[0];
  assert.ok(stale);
  assert.ok(stale.labels.includes('needs_check'), 'old evidence: needs a check, the label is kept');
  assert.ok(stale.labels.includes('applies'));
});

test('mastery: the teacher’s threshold (0.95) needs more evidence than the default', () => {
  const log = new Log();
  for (let d = 0; d < 6; d++) log.answer(T0 + d * DAY, 'q3', true);
  const ev = evidenceOf(observe(log.events), content);
  assert.ok(masteryOf(ev)[0]?.labels.includes('applies'));
  assert.ok(!masteryOf(ev, { threshold: 0.95, minFamilies: 2, minDays: 2, recheckDays: [1, 7, 21, 35] })[0]?.labels.includes('applies'));
});

test('signals_replay: three learners ⇒ the same signals byte for byte, in any arrival order', () => {
  for (const kind of ['steady', 'overconfident', 'tiring'] as const) {
    const events = persona(kind);
    const a = JSON.stringify(computeSignals(observe(events)));
    const shuffled = [...events];
    const r = rng(99);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j] as (typeof shuffled)[number], shuffled[i] as (typeof shuffled)[number]];
    }
    assert.equal(JSON.stringify(computeSignals(observe(shuffled))), a, kind);
    assert.equal(JSON.stringify(computeSignals(observe([...events, ...events.slice(0, 20)]))), a, `${kind}: an event twice counts once`);
  }
});

test('signals: what each learner’s known behaviour gives', () => {
  const sig = (kind: 'steady' | 'overconfident' | 'tiring') =>
    Object.fromEntries(
      computeSignals(observe(persona(kind)))
        .filter(s => s.scope === '')
        .map(s => [s.signal, s.level]),
    );
  const steady = sig('steady'),
    over = sig('overconfident'),
    tired = sig('tiring');
  assert.equal(over['error_kind'], 'high', 'confident errors');
  assert.equal(over['metacog'], 'low', 'poor calibration');
  assert.notEqual(steady['metacog'], 'low');
  assert.equal(tired['fatigue'], 'high');
  assert.notEqual(steady['fatigue'], 'high');
  const boredom = (kind: 'steady' | 'overconfident') =>
    computeSignals(observe(persona(kind))).find(x => x.signal === 'boredom' && x.scope === '')?.value ?? 0;
  assert.ok(boredom('overconfident') > boredom('steady'), 'more rushed wrong answers');
  assert.equal(steady['retention'], 'typical');
});

test('signals: switched off by setting, and a plugin detector runs beside the built-in ones', () => {
  const obs = observe(persona('steady'));
  const off = computeSignals(obs, { disabled: ['fatigue', 'boredom'] });
  assert.ok(!off.some(s => s.signal === 'fatigue' || s.signal === 'boredom'));
  const plugin = {
    id: 'x.count',
    version: 1,
    measures: 'answers',
    detect: (xs: readonly unknown[]) => ({ value: xs.length, level: 'typical' as const, n: xs.length }),
  };
  const withPlugin = computeSignals(obs, { detectors: [plugin] });
  assert.deepEqual([...new Set(withPlugin.map(s => s.signal))], ['x.count']);
});

test('interpretation: the chosen option’s tag, the exam trap’s misconception, “what happened?”, the misconception map', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1, conf: 'sure', ms: 9000 });
  log.answer(T0 + DAY, 'q1', false, { choice: 1, conf: 'think' });
  const w = log.answer(T0 + 2 * DAY, 'q2', false, { choice: 2 });
  log.add('error.cause_reported', T0 + 2 * DAY + 1000, { cause: 'confused' }, { subject: 's1', item: 'q2' });
  const L = buildLayers(log.events, { content });
  assert.deepEqual(
    L.readings.map(r => [r.item, r.candidates[0]?.subtype, r.candidates[0]?.source, r.misconception ?? null]),
    [
      ['q1', 'near_neighbor_swap', 'tag', 'm.heat-flows'],
      ['q1', 'near_neighbor_swap', 'tag', 'm.heat-flows'],
      ['q2', 'near_neighbor_swap', 'self', 'trap:q2'],
    ],
  );
  assert.equal(L.readings[2]?.reported, 'confused');
  assert.equal(L.readings[2].answer, w.id);
  assert.ok(L.readings[0]?.candidates.some(c => c.source === 'signal' && c.subtype === 'overconfidence'));
  assert.ok(
    L.readings[0]?.candidates.some(c => c.source === 'cats' && c.subtype === 'category_boundary_blur'),
    'the crosswalk of cats',
  );
  const sum = Object.values(L.readings[0]?.causes ?? {}).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 0.01, 'causes are a distribution');
  const m = buildLearnerModel(log.events, { content }).l3.misconceptions;
  assert.deepEqual(
    m.map(x => [x.misconception, x.n]),
    [
      ['m.heat-flows', 2],
      ['trap:q2', 1],
    ],
  );
  assert.deepEqual(
    L.plan.remediate.map(x => [x.learnable, x.subtype, x.card]),
    [['L1', 'near_neighbor_swap', 'contrastive_pair']],
  );
});

test('the model: the same JSON from the same events in any order; the versions say when a snapshot is stale', () => {
  const events = [...persona('steady'), ...persona('tiring', 3).map(e => ({ ...e, id: 'b' + e.id, subject: 's2' }))];
  const a = JSON.stringify(buildLearnerModel(events, { content }));
  assert.equal(JSON.stringify(buildLearnerModel([...events].reverse(), { content })), a);
  const m = JSON.parse(a) as ReturnType<typeof buildLearnerModel>;
  assert.equal(snapshotIsCurrent(m), true);
  assert.equal(snapshotIsCurrent({ versions: { ...MODEL_VERSIONS, l2: 0 } }), false);
  assert.ok(m.l1.signals.some(s => s.scope === 's2'));
});

test('the failure trace: the evidence of one exercise, the reading of each wrong answer, its learnable, its subject’s signals', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1 });
  log.answer(T0 + DAY, 'q1', true);
  const t = failureTrace(log.events, 's1', 'q1', { content });
  assert.equal(t.learnable, 'L1');
  assert.deepEqual(
    t.steps.map(s => [s.evidence.ok, s.reading?.candidates[0]?.subtype ?? null]),
    [
      [false, 'near_neighbor_swap'],
      [true, null],
    ],
  );
  assert.equal(t.state?.learnable, 'L1');
});

test('a reset leaves the earlier evidence out; an attempt v1 (no v2 fields) is read as before', () => {
  const log = new Log();
  log.answer(T0, 'q3', false);
  log.add('subject.reset', T0 + DAY, {}, { subject: 's1' });
  log.answer(T0 + 2 * DAY, 'q3', true);
  const ev = evidenceOf(observe(log.events), content);
  assert.deepEqual(
    ev.map(e => e.ok),
    [true],
  );
});

test('layers: no layer imports a higher one (L0 → L4)', () => {
  const dir = fileURLToPath(new URL('.', import.meta.url));
  for (const n of [0, 1, 2, 3, 4]) {
    for (const f of readdirSync(join(dir, `l${String(n)}`))) {
      const src = readFileSync(join(dir, `l${String(n)}`, f), 'utf8');
      for (const m of src.matchAll(/from '\.\.\/l(\d)\//g)) assert.ok(Number(m[1]) <= n, `l${String(n)}/${f} imports l${m[1] ?? ''}`);
      assert.ok(!/from '\.\.\/model\.ts'|from '\.\/model\.ts'/.test(src), `l${String(n)}/${f} imports the model`);
    }
  }
});

test('evidence: help and a revealed solution come before exam and probe (PR 141 review)', () => {
  const log = new Log();
  log.answer(T0, 'q3', true, { mode: 'exam', hints: 4 });
  log.answer(T0 + DAY, 'q3', true, { probe: true, firstTry: false });
  log.answer(T0 + 2 * DAY, 'q3', true, { mode: 'exam' });
  log.answer(T0 + 3 * DAY, 'q3', true, { probe: true });
  assert.deepEqual(
    evidenceOf(observe(log.events), content).map(e => e.condition),
    ['supported', 'after_reveal', 'graded', 'diagnostic'],
  );
});

test('observations: an activity attempt saved several times is one observation, its last version', () => {
  const log = new Log();
  const at = (t: number, passed: boolean) => ({ attempt: { id: 'a1', t0: T0, t, result: { passed, score: passed ? 1 : 0 } } });
  log.add('activity.attempted', T0 + MIN, at(T0 + MIN, false), { subject: 's1', item: 'act' });
  log.add('activity.attempted', T0 + 2 * MIN, at(T0 + 2 * MIN, true), { subject: 's1', item: 'act' });
  const obs = observe(log.events).filter(o => o.kind === 'activity');
  assert.equal(obs.length, 1);
  assert.equal(obs[0]?.ok, true);
  assert.equal(obs[0].id, log.events[1]?.id);
});

test('mastery: a learnable whose only evidence is invalid is checked again', () => {
  const log = new Log();
  log.answer(T0, 'q3', true);
  log.add('exercise.flagged', T0 + DAY, { why: 'two-right' }, { subject: 's1', item: 'q3' });
  const s = masteryOf(evidenceOf(observe(log.events), content));
  assert.deepEqual(s[0]?.labels, ['needs_check']);
});

test('interpretation: a wrong answer after the solution was shown is not read as an error', () => {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1 });
  log.answer(T0 + MIN, 'q1', false, { choice: 1, firstTry: false });
  const L = buildLayers(log.events, { content });
  assert.equal(L.readings.length, 1);
  assert.equal(L.evidence.length, 2);
});
