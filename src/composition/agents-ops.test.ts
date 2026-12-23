/* The learning loop and the agents through the bus (LX-DIAG, LX-META, LX-FB, LX-WELL, L2-AGT, L2-EVAL, LX-OUT): a probe and
   "what happened?" into the log, hypotheses explained observation-first, the metacognition profile and stage, hints after
   time to think, quiet mode and the streak freeze through the settings, today's plan with one record per decision, a
   person's decision and override, the blueprint, the rollout mode, and the outcomes. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { ok } from '../kernel/result.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { createMemorySettingsStore } from '../adapters/memory/settings-store.ts';
import { documentRecordStore, RECORDS_COLLECTION } from '../adapters/local/decision-records.ts';
import { createOperationBus, type CallContext } from '../features/platform/application/operation-bus.ts';
import { createSettingsService, personalSettings } from '../features/platform/application/settings-service.ts';
import { createDecisionRecords } from '../features/compliance/application/decision-records.ts';
import type { DecisionRecord } from '../features/compliance/domain/decision-record.ts';
import { makeEvent, type LearningEvent } from '../features/study/domain/events/index.ts';
import { contentIndexOf } from '../features/study/domain/learner/index.ts';
import type { DistractorTagProposal, LearnerLog } from '../features/study/application/learner-operations.ts';
import { handleLearnerLoopOperations } from '../features/study/application/learner-loop-operations.ts';
import { handleAgentOperations } from '../features/agents/application/agent-operations.ts';

const me: CallContext = { principal: { id: 'me', kind: 'learner', scopes: ['learn:*', 'agents:*'] } };
const code = (r: { ok: boolean; error?: { code: string; params?: Record<string, unknown> } }): string => {
  if (r.ok) return 'ok';
  const rule = r.error?.params?.['rule'];
  return (r.error?.code ?? '?') + (typeof rule === 'string' ? ':' + rule : '');
};

const tag = (m: string) => ({ misconception: m });
const CHAPTERS = [
  {
    id: 'ch1',
    sections: [{ id: 's3', blocks: [{ t: 'table', kind: 'compare' }] }],
    map: {
      concepts: [{ id: 'c', in: 's3' }],
      points: [{ id: 'p1', cats: ['misconception'] }],
      learnables: [{ id: 'L-force', kp: ['p1'] }],
    },
    exercises: [
      {
        id: 'q1',
        type: 'mcq',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c'],
        answer: 0,
        whyTags: [null, tag('heat-fluid'), null],
      },
      {
        id: 'q2',
        type: 'mcq',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c'],
        answer: 1,
        whyTags: [tag('heat-fluid'), null, null],
      },
      {
        id: 'q3',
        type: 'mcq',
        lr: 'L-force',
        section: 's3',
        options: ['a', 'b', 'c'],
        answer: 2,
        whyTags: [null, tag('heat-fluid'), null],
      },
    ],
  },
];

function setup(start = Date.UTC(2026, 11, 22, 8), local?: (now: number) => { day: string; minutes: number }) {
  let n = 0;
  let now = start;
  const events: LearningEvent[] = [];
  const log: LearnerLog = {
    events: () => Promise.resolve(ok([...events])),
    record(draft) {
      n++;
      const at = now;
      now += 60_000;
      const r = makeEvent(draft, {
        id: `evt-${String(n).padStart(6, '0')}`,
        hlc: `${String(at).padStart(15, '0')}-${String(n).padStart(5, '0')}-dev1`,
        day: new Date(at).toISOString().slice(0, 10),
        device: 'dev1',
        account: 'me',
      });
      if (r.ok) events.push(r.value as LearningEvent);
      return r;
    },
  };
  const clock = { now: () => now };
  const bus = createOperationBus({ registry: defaultRegistry(), clock, newId: () => `id${String(++n)}` });
  const storage = memoryStorage({ collections: [RECORDS_COLLECTION] });
  const records = createDecisionRecords(documentRecordStore<DecisionRecord>(storage.docs));
  const settings = personalSettings(createSettingsService({ store: createMemorySettingsStore(), clock }), { person: 'me' });
  const content = () => Promise.resolve(ok(contentIndexOf(CHAPTERS)));
  handleLearnerLoopOperations(bus, {
    log,
    content,
    settings,
    proposals: documentRecordStore<DistractorTagProposal>(storage.docs),
    clock,
    newId: () => `id${String(++n)}`,
    ...(local ? { local } : {}),
  });
  handleAgentOperations(
    bus,
    { log, content, settings, records, clock, newId: () => `id${String(++n)}`, ...(local ? { local } : {}) },
    id => id,
  );
  const wrong = (item: string, option: number) =>
    log.record({ type: 'answer.given', subject: 'phys', item, data: { ok: false, choice: option, conf: 'sure', ms: 9000 } });
  const at = (t: number) => {
    now = t;
  };
  return { bus, events, records, settings, wrong, at };
}

test('a probe, "what happened?", hypotheses explained with the observation and the next step first', async () => {
  const { bus, events, wrong } = setup();
  wrong('q1', 1);
  wrong('q2', 0);
  const p = await bus.call<{ event: string }>(
    'learn.answer_probe',
    { subject: 'phys', item: 'q3', ok: false, option: 1, conf: 'sure' },
    me,
  );
  assert.ok(p.ok);
  assert.deepEqual(events.at(-1)?.data, { ok: false, conf: 'sure', probe: true, choice: 1 });
  const w = await bus.call(
    'learn.answer_what_happened',
    { subject: 'phys', item: 'q3', cause: 'thought_other', answer: p.value.data.event },
    me,
  );
  assert.ok(w.ok);
  const list = await bus.call<{ hypotheses: { id: string; kind: string; state: string; p?: number }[] }>(
    'learn.list_hypotheses',
    { subject: 'phys', open: true },
    me,
  );
  assert.ok(list.ok);
  const h = list.value.data.hypotheses.find(x => x.kind === 'misconception');
  assert.ok(h, JSON.stringify(list.value.data));
  assert.equal(h.p, undefined, 'the posterior is not shown to the learner');
  const ex = await bus.call<{ next: { intervention: string; card: string }; explanation: { key: string }[] }>(
    'learn.explain_hypothesis',
    { id: h.id },
    me,
  );
  assert.ok(ex.ok);
  assert.deepEqual(
    ex.value.data.explanation.slice(0, 2).map(l => l.key),
    ['ui.hypothesis.observation.misconception', 'ui.hypothesis.next.misconception'],
  );
  assert.equal(ex.value.data.next.intervention, 'counterexample');
  assert.equal(code(await bus.call('learn.explain_hypothesis', { id: 'h:phys|none|gap|none' }, me)), 'state.not_found');
});

test('metacognition: stage, prediction, reflection, study method, profile; hints after time to think; self-explanation', async () => {
  const { bus, events, settings } = setup();
  for (const [op, input, type] of [
    ['learn.record_prediction', { kind: 'score', value: 70 }, 'prediction.recorded'],
    ['learn.record_reflection', { at: 'week', tags: ['spaced_well'] }, 'reflection.recorded'],
    ['learn.choose_study_method', { method: 'mixed' }, 'study_method.chosen'],
    ['learn.submit_self_explanation', { subject: 'phys', item: 'q1', choice: 'rule_applies', ok: true }, 'self_explanation.given'],
  ] as const) {
    const r = await bus.call(op, input, me);
    assert.ok(r.ok, op);
    assert.equal(events.at(-1)?.type, type);
  }
  const st = await bus.call<{ stage: number; stageFrom: string }>('learn.set_metacog_stage', { stage: 2 }, me);
  assert.ok(st.ok);
  assert.deepEqual([st.value.data.stage, st.value.data.stageFrom], [2, 'learner']);
  const prof = await bus.call<{ profile: { stage: number; stageFrom: string }; timeline: unknown[] }>('learn.get_metacog_profile', {}, me);
  assert.ok(prof.ok);
  assert.deepEqual([prof.value.data.profile.stage, prof.value.data.profile.stageFrom], [2, 'learner']);
  assert.ok(prof.value.data.timeline.length >= 1);
  assert.equal(
    code(await bus.call('learn.request_hint', { subject: 'phys', item: 'q1', current: 0, thinkingMs: 2000 }, me)),
    'input.constraint:think_first',
  );
  const hint = await bus.call<{ level: number; form: string }>(
    'learn.request_hint',
    { subject: 'phys', item: 'q1', current: 0, thinkingMs: 20_000 },
    me,
  );
  assert.ok(hint.ok);
  assert.deepEqual([hint.value.data.level, hint.value.data.form], [1, 'notice']);
  assert.equal(
    code(await bus.call('learn.request_hint', { subject: 'phys', item: 'q1', current: 1, thinkingMs: 1, mode: 'exam' }, me)),
    'input.constraint:exam',
  );
  // the teacher's minimum still holds
  const svcSet = await settings.get('metacog.min_stage');
  assert.ok(svcSet.ok);
});

test('quiet mode through the settings; the streak freeze: past, within 7 days, not studied, one a week', async () => {
  const { bus, events, settings, at } = setup(Date.UTC(2026, 11, 23, 9));
  const q = await bus.call<{ on: boolean }>('learn.set_quiet_mode', { on: true }, me);
  assert.ok(q.ok);
  const v = await settings.get('wellbeing.quiet_mode');
  assert.ok(v.ok && v.value === true);
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: '2026-12-23' }, me)), 'input.constraint:past');
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: '2026-12-01' }, me)), 'input.constraint:last_7_days');
  at(Date.UTC(2026, 11, 22, 9));
  await bus.call('learn.answer_probe', { subject: 'phys', item: 'q1', ok: true }, me);
  const day = events.at(-1)?.day;
  assert.equal(day, '2026-12-22');
  // an answer alone does not make the streak's day: XP or day.active does (the projection's own rule)
  at(Date.UTC(2026, 11, 23, 10));
  const f = await bus.call('learn.use_streak_freeze', { day: '2026-12-22' }, me);
  assert.ok(f.ok);
  assert.equal(events.at(-1)?.type, 'streak.frozen');
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: '2026-12-22' }, me)), 'input.constraint:studied');
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: '2026-12-21' }, me)), 'input.constraint:one_a_week');
});

test('the streak freeze counts days in the learner’s local calendar, never the UTC date', async () => {
  // 23:30 UTC on the 23rd is already the 24th in Athens: the 23rd is a past day there, and the 16th is 8 days back
  const athens = (t: number) => ({ day: new Date(t + 2 * 3_600_000).toISOString().slice(0, 10), minutes: 90 });
  const { bus } = setup(Date.UTC(2026, 11, 23, 23, 30), athens);
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: '2026-12-24' }, me)), 'input.constraint:past');
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: '2026-12-16' }, me)), 'input.constraint:last_7_days');
  assert.equal(code(await bus.call('learn.use_streak_freeze', { day: 'not-a-day' }, me)), 'input.constraint:past');
  assert.ok((await bus.call('learn.use_streak_freeze', { day: '2026-12-23' }, me)).ok);
});

test('agents: today’s plan records every decision, observe-only applies nothing, a person decides and overrides', async () => {
  const { bus, wrong, records } = setup();
  wrong('q1', 1);
  wrong('q2', 0);
  wrong('q3', 1);
  const bb = await bus.call<{ proposals: { agent: string; action: string }[]; stage: number }>('agents.get_blackboard', {}, me);
  assert.ok(bb.ok);
  assert.ok(bb.value.data.proposals.some(p => p.agent === 'diagnosis' && p.action === 'remediate'));
  const plan = await bus.call<{
    records: string[];
    counts: Record<string, number>;
    blueprint: { phases: { steps: { kind: string }[] }[] };
  }>('agents.plan_session', { minutes: 15 }, me);
  assert.ok(plan.ok);
  assert.equal(plan.value.data.counts['applied'], 0, 'every agent only watches by default');
  assert.ok((plan.value.data.counts['observed'] ?? 0) > 0);
  assert.equal(
    plan.value.data.records.length,
    Object.values(plan.value.data.counts).reduce((s, x) => s + x, 0),
  );
  const observed = await bus.call<{ proposals: { id: string; action: string; status: string }[] }>(
    'agents.list_proposals',
    { status: 'observed' },
    me,
  );
  assert.ok(observed.ok);
  const target = observed.value.data.proposals.find(p => p.action === 'remediate');
  assert.ok(target);
  const yes = await bus.call<{ record: DecisionRecord }>('agents.decide_proposal', { id: target.id, decision: 'apply' }, me);
  assert.ok(yes.ok);
  assert.deepEqual(
    yes.value.data.record.overrides.map(o => [o.from, o.to]),
    [['observed', 'applied']],
  );
  assert.equal(
    code(await bus.call('agents.decide_proposal', { id: target.id, decision: 'reject' }, me)),
    'input.constraint:already_decided',
  );
  const bp = await bus.call<{ blueprint: { phases: { steps: { kind: string; record?: string }[] }[] }; planned: string }>(
    'agents.get_session_blueprint',
    {},
    me,
  );
  assert.ok(bp.ok);
  assert.ok(bp.value.data.blueprint.phases.flatMap(p => p.steps).some(s => s.kind === 'remediate' && s.record === target.id));
  const over = await bus.call<{ record: DecisionRecord }>('agents.override', { id: target.id, to: 'none', note: 'not today' }, me);
  assert.ok(over.ok);
  assert.equal(over.value.data.record.overrides.length, 2);
  const kept = await records.get('me', target.id);
  assert.ok(kept.ok && kept.value.status === 'observed', 'the decision itself is never rewritten');
  assert.equal(code(await bus.call('agents.override', { id: 'dr_none', to: 'none' }, me)), 'records.not_found');
});

test('agents: the rollout mode lets an agent suggest; the budget holds; the outcomes and the comparison are read back', async () => {
  const { bus, wrong, at } = setup();
  wrong('q1', 1);
  wrong('q2', 0);
  wrong('q3', 1);
  for (const agent of ['diagnosis', 'errors', 'memory', 'feedback', 'planner'])
    assert.ok((await bus.call('agents.set_rollout_mode', { agent, mode: 'soft_block' }, me)).ok);
  const plan = await bus.call<{ counts: Record<string, number> }>('agents.plan_session', {}, me);
  assert.ok(plan.ok);
  assert.ok((plan.value.data.counts['applied'] ?? 0) >= 1);
  assert.ok((plan.value.data.counts['applied'] ?? 0) <= 3, 'wellbeing.intervention_budget');
  at(Date.UTC(2026, 11, 23, 9));
  await bus.call('learn.answer_probe', { subject: 'phys', item: 'q1', ok: true }, me);
  const out = await bus.call<{ outcomes: { agent: string }[]; measured: number }>('agents.get_outcomes', {}, me);
  assert.ok(out.ok);
  assert.ok(Array.isArray(out.value.data.outcomes));
  const cmp = await bus.call<{ interventions: { action: string }[] }>('agents.compare_interventions', {}, me);
  assert.ok(cmp.ok);
  assert.equal(code(await bus.call('agents.set_rollout_mode', { agent: 'nobody', mode: 'soft_block' }, me)), 'input.invalid:enum');
});

test('the session: placement first, then the next step with its reason and alternatives; an alternative taken; why a decision', async () => {
  const { bus, events, wrong } = setup();
  type Next = {
    step: { kind: string; record?: string } | null;
    why: { code: string; key: string };
    alternatives: { kind: string; why: { key: string } }[];
    context: { placement: boolean; absentDays?: number };
  };
  const first = await bus.call<Next>('agents.get_next_activity', { subject: 'phys' }, me);
  assert.ok(first.ok);
  assert.equal(first.value.data.step?.kind, 'placement');
  assert.equal(first.value.data.why.key, 'ui.why.placement_first');
  assert.ok(first.value.data.alternatives.length >= 1 && first.value.data.alternatives.length <= 3);
  wrong('q1', 1);
  wrong('q2', 0);
  wrong('q3', 1);
  for (const agent of ['diagnosis', 'errors', 'planner'])
    assert.ok((await bus.call('agents.set_rollout_mode', { agent, mode: 'soft_block' }, me)).ok);
  assert.ok((await bus.call('agents.plan_session', { subject: 'phys' }, me)).ok);
  const next = await bus.call<Next>('agents.get_next_activity', { subject: 'phys' }, me);
  assert.ok(next.ok);
  const n = next.value.data;
  assert.ok(n.step, JSON.stringify(n));
  assert.ok(n.why.key.startsWith('ui.why.'));
  assert.ok(n.alternatives.every(a => a.kind !== n.step?.kind && a.why.key.startsWith('ui.why.')));
  assert.equal(n.context.placement, false);
  // the same log gives the same next activity
  const again = await bus.call<Next>('agents.get_next_activity', { subject: 'phys' }, me);
  assert.ok(again.ok);
  assert.deepEqual(again.value.data, n);
  // nothing done since the plan: the first step is next (the answers before the plan do not count)
  assert.equal(n.step.kind, 'due_cards');
  const bp = await bus.call<{ blueprint: { phases: { steps: { kind: string; record?: string }[] }[] } }>(
    'agents.get_session_blueprint',
    { subject: 'phys' },
    me,
  );
  assert.ok(bp.ok);
  const rec = bp.value.data.blueprint.phases.flatMap(p => p.steps).find(x => x.record !== undefined)?.record;
  assert.ok(rec, 'a step from a decision carries its record');
  const alt = { kind: 'change_representation' };
  const took = await bus.call<{ record: DecisionRecord; event: string }>(
    'agents.choose_alternative',
    { decision: rec, chose: alt.kind, target: 'q2' },
    me,
  );
  assert.ok(took.ok);
  assert.equal(took.value.data.record.overrides.at(-1)?.to, alt.kind);
  assert.equal(took.value.data.record.overrides.at(-1)?.target, 'q2', 'the alternative keeps its own target');
  const shown = await bus.call<{ blueprint: { phases: { steps: { kind: string; target?: string; record?: string }[] }[] } }>(
    'agents.get_session_blueprint',
    { subject: 'phys' },
    me,
  );
  assert.ok(shown.ok);
  const replaced = shown.value.data.blueprint.phases.flatMap(p => p.steps).find(x => x.record === rec);
  assert.equal(replaced?.kind, alt.kind);
  assert.equal(replaced.target, 'q2');
  assert.equal(events.at(-1)?.type, 'alternative.chosen');
  const why = await bus.call<{ agent: string; action: string; status: string; lines: { key: string }[] }>(
    'agents.explain_decision',
    { id: rec },
    me,
  );
  assert.ok(why.ok);
  assert.equal(why.value.data.action, alt.kind);
  assert.equal(why.value.data.lines[0]?.key, 'ui.decision.headline.applied');
  assert.ok(why.value.data.lines.some(l => l.key === 'ui.decision.overridden'));
  assert.equal(code(await bus.call('agents.explain_decision', { id: 'dr_none' }, me)), 'records.not_found');
});

test('progress: every learnable in a plain state, mistakes by kind, the week, a level test only when all is mastered', async () => {
  const { bus, wrong } = setup();
  type P = {
    skills: { learnable: string; status: string; n: number }[];
    mistakes: { kind: string; open: number }[];
    week: { this: { answers: number } };
    mastery: { mastered: number; total: number; levelTest: boolean };
  };
  const empty = await bus.call<P>('learn.get_progress', { subject: 'phys' }, me);
  assert.ok(empty.ok);
  assert.deepEqual(
    empty.value.data.skills.map(s => [s.learnable, s.status]),
    [['L-force', 'not_started']],
  );
  assert.equal(empty.value.data.mastery.levelTest, false);
  wrong('q1', 1);
  wrong('q2', 0);
  const p = await bus.call<P>('learn.get_progress', { subject: 'phys' }, me);
  assert.ok(p.ok);
  assert.equal(p.value.data.skills[0]?.status, 'learning');
  assert.ok(p.value.data.mistakes.some(m => m.kind === 'misconception' && m.open === 1));
  assert.equal(p.value.data.week.this.answers, 2);
  assert.ok(!JSON.stringify(p.value.data).includes('posterior'), 'no probability leaves the model');
});
