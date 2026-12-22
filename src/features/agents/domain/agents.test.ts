/**
 * The learning agents and their governor (plan tasks L2-AGT, L2-EVAL, LX-PED0, LX-OUT), with the gate fixtures of the plan:
 *  · a proposal out of the agent's limits (power, manifest, policy) is rejected;
 *  · observe_only records the decision and applies nothing;
 *  · an override is recorded on the decision, never rewriting it;
 *  · the 4th intervention of the day is deferred (wellbeing.intervention_budget 3);
 *  · a proposal that rests on "learning styles" is rejected;
 *  · the same events give the same decisions byte for byte;
 *  · a policy that improves the outcome but raises drop-out is not promoted.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, explain, makeRecord, withOverride, type DecisionRecord } from '../../compliance/domain/decision-record.ts';
import { contentIndexOf, type ContentIndex } from '../../study/domain/learner/index.ts';
import { DAY, Log, MIN, T0 } from '../../study/domain/learner/fixtures.test-util.ts';
import {
  ACTIONS,
  AGENTS,
  bindingOf,
  agentOutcomes,
  blueprint,
  buildBlackboard,
  compareInterventions,
  dayOf,
  effectiveOf,
  nextActivity,
  feedbackEffect,
  govern,
  measureOf,
  phaseMinutes,
  policyFor,
  promotion,
  proposalsOf,
  SELF_STUDY_POLICY,
  sessionReflection,
  why,
  type AgentSettings,
  type Blackboard,
  type Proposal,
} from './index.ts';

const tag = (m: string) => ({ misconception: m });
const content: ContentIndex = contentIndexOf([
  {
    id: 'ch1',
    sections: [{ id: 's3', blocks: [{ t: 'table', kind: 'compare' }] }],
    map: {
      concepts: [{ id: 'c-force', in: 's3' }],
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
]);

const AT = new Date(T0 + 2 * DAY).toISOString();
const DAY2 = AT.slice(0, 10);

function misconceptionLog(): Log {
  const log = new Log();
  log.answer(T0, 'q1', false, { choice: 1, conf: 'sure', ms: 9000 });
  log.answer(T0 + 2 * MIN, 'q2', false, { choice: 0, conf: 'sure', ms: 9000 });
  log.answer(T0 + DAY, 'q3', false, { choice: 1, conf: 'sure', ms: 9000 });
  return log;
}

const board = (log: Log, settings: Partial<AgentSettings> = {}, at = AT): Blackboard =>
  buildBlackboard({ account: 'me', events: log.events, at, day: at.slice(0, 10), content, settings });

const P = (agent: string, action: string, target: string, extra: Partial<Proposal> = {}): Proposal => ({
  agent,
  action,
  target,
  subject: 's1',
  score: 0.5,
  terms: { benefit: 0.5 },
  reasons: [why('test')],
  ...extra,
});

const nth = <T>(xs: readonly T[], i: number): T => {
  const x = xs[i];
  assert.ok(x !== undefined, `item ${String(i)}`);
  return x;
};

const soft = (...ids: string[]) => Object.fromEntries(ids.map(i => [i, 'soft_block' as const]));

test('agents read the blackboard and propose; nothing is decided there', () => {
  const bb = board(misconceptionLog());
  const ps = proposalsOf(bb);
  const by = (a: string, act: string) => ps.find(p => p.agent === a && p.action === act);
  assert.equal(by('diagnosis', 'remediate')?.target, 'L-force');
  assert.match(by('diagnosis', 'remediate')?.detail ?? '', /^counterexample:/);
  assert.equal(by('errors', 'hyper_correct')?.target, 'L-force');
  assert.equal(by('planner', 'plan_session')?.target, DAY2);
  for (const p of ps) {
    assert.ok(p.reasons.length > 0, `${p.agent}/${p.action} says why`);
    for (const r of p.reasons) assert.equal(r.key, 'ui.why.' + r.code);
    const m = AGENTS.find(a => a.id === p.agent);
    assert.ok(m?.actions.includes(p.action as never), `${p.agent} proposes only its own actions`);
  }
  // an agent switched off does not run
  assert.ok(!proposalsOf(board(misconceptionLog(), { rollout: { diagnosis: 'disabled' } })).some(p => p.agent === 'diagnosis'));
});

test('gate: a proposal out of limits is rejected (power, manifest, policy)', () => {
  const bb = board(new Log(), { rollout: soft('diagnosis', 'memory', 'quality') });
  const ds = govern(bb, [P('diagnosis', 'probe', 'q1'), P('diagnosis', 'recheck', 'L-x'), P('quality', 'review_item', 'q2')]);
  const status = (a: string) => ds.find(d => d.proposal.action === a)?.draft;
  assert.equal(status('probe')?.status, 'applied');
  assert.equal(status('recheck')?.status, 'rejected');
  assert.ok(status('recheck')?.checks.some(c => c.rule === 'manifest' && !c.passed));
  const capped = govern(board(new Log(), { rollout: soft('diagnosis'), maxPower: { diagnosis: 'inform' } }), [
    P('diagnosis', 'probe', 'q1'),
  ]);
  assert.equal(nth(capped, 0).draft.status, 'rejected');
  assert.deepEqual(nth(capped, 0).draft.checks.at(-1), { rule: 'power', passed: false, note: 'suggest>inform' });
  const noSpacing = { id: 'x@1', bindings: SELF_STUDY_POLICY.bindings.filter(b => b.term !== 'spacing') };
  const pol = govern(board(new Log(), { rollout: soft('memory') }), [P('memory', 'recheck', 'L-x')], undefined, { policy: noSpacing });
  assert.equal(nth(pol, 0).draft.status, 'rejected');
  assert.equal(nth(pol, 0).draft.checks.at(-1)?.rule, 'policy');
});

test('gate: observe_only records the decision and applies nothing', () => {
  const ds = govern(board(misconceptionLog()), proposalsOf(board(misconceptionLog())));
  assert.ok(ds.length > 0);
  for (const d of ds) assert.ok(d.draft.status === 'observed' || d.draft.status === 'rejected', d.draft.status);
  const remediate = ds.find(d => d.proposal.agent === 'diagnosis' && d.proposal.action === 'remediate')?.draft;
  assert.ok(remediate);
  assert.equal(remediate.rollout, 'observe_only');
  assert.deepEqual(remediate.outcome, { measure: 'misconception_gone_7d', due: '2026-12-10' });
  assert.equal(remediate.highRisk, 'Ξ5');
  assert.equal(nth(explain(makeRecord(remediate)), 0).key, 'ui.decision.headline.observed');
});

test('gate: an override is recorded on the decision', () => {
  const d = nth(govern(board(new Log(), { rollout: soft('memory') }), [P('memory', 'recheck', 'L-x')]), 0).draft;
  const r = makeRecord(d);
  const o = withOverride(r, { by: 'me', at: AT, from: 'applied', to: 'rejected', note: 'not today' });
  assert.equal(o.id, r.id);
  assert.equal(o.status, 'applied');
  assert.equal(o.overrides.length, 1);
  assert.ok(explain(o).some(l => l.key === 'ui.decision.overridden'));
});

test('gate: the 4th intervention of the day is deferred; quiet mode and quiet hours defer too', () => {
  const bb = board(new Log(), { rollout: soft('memory') });
  const ps = ['L-a', 'L-b', 'L-c', 'L-d'].map(t => P('memory', 'recheck', t));
  const ds = govern(bb, ps);
  assert.deepEqual(
    ds.map(d => d.draft.status),
    ['applied', 'applied', 'applied', 'deferred'],
  );
  assert.deepEqual(nth(ds, 3).draft.checks.at(-1), { rule: 'budget', passed: false, note: '3/3' });
  // the day so far counts: two already applied today → one more
  const records = ds.slice(0, 2).map(d => makeRecord(d.draft));
  const later = buildBlackboard({
    account: 'me',
    events: [],
    at: new Date(T0 + 2 * DAY + 10 * MIN).toISOString(),
    day: DAY2,
    settings: { rollout: soft('memory') },
  });
  assert.deepEqual(
    govern(later, ps.slice(2), dayOf(records, DAY2)).map(d => d.draft.status),
    ['applied', 'deferred'],
  );
  // too soon after the last one (3 minutes apart)
  const soon = buildBlackboard({
    account: 'me',
    events: [],
    at: new Date(T0 + 2 * DAY + MIN).toISOString(),
    day: DAY2,
    settings: { rollout: soft('memory') },
  });
  assert.equal(nth(govern(soon, ps.slice(0, 1), { applied: 1, lastAt: T0 + 2 * DAY }), 0).draft.status, 'deferred');
  // information alone is never held back
  assert.equal(nth(govern(bb, [P('memory', 'retention_overview', DAY2)], { applied: 9, lastAt: null }), 0).draft.status, 'applied');
  const quiet = govern(board(new Log(), { rollout: soft('memory'), quietMode: true }), ps.slice(0, 1));
  assert.equal(nth(quiet, 0).draft.status, 'deferred');
  assert.equal(nth(quiet, 0).draft.checks.at(-1)?.rule, 'quiet_mode');
  const night = buildBlackboard({
    account: 'me',
    events: [],
    at: AT,
    day: DAY2,
    localMinutes: 23 * 60,
    settings: { rollout: soft('memory'), quietHours: { from: '22:00', to: '07:00' } },
  });
  assert.equal(nth(govern(night, ps.slice(0, 1)), 0).draft.checks.at(-1)?.rule, 'quiet_hours');
});

test('gate: a proposal that rests on "learning styles" is rejected', () => {
  const ds = govern(board(new Log(), { rollout: soft('pedagogy') }), [
    P('pedagogy', 'change_representation', 'L-x', { claims: ['learning_style'] }),
  ]);
  assert.equal(nth(ds, 0).draft.status, 'rejected');
  assert.deepEqual(nth(ds, 0).draft.checks, [{ rule: 'myth', passed: false, note: 'learning_style' }]);
});

test('conflicts: the agent of higher priority keeps the target', () => {
  const ds = govern(board(new Log(), { rollout: soft('diagnosis', 'errors') }), [
    P('errors', 'remediate', 'L-force', { score: 0.9 }),
    P('diagnosis', 'remediate', 'L-force', { score: 0.4 }),
  ]);
  assert.equal(nth(ds, 0).proposal.agent, 'diagnosis');
  assert.equal(nth(ds, 0).draft.status, 'applied');
  assert.equal(nth(ds, 1).draft.status, 'rejected');
  assert.deepEqual(nth(ds, 1).draft.checks.at(-1), { rule: 'conflict', passed: false, note: 'diagnosis' });
});

test('conflicts: what is only observed never holds back an agent that is on', () => {
  const ds = govern(board(new Log(), { rollout: soft('errors') }), [
    P('diagnosis', 'remediate', 'L-force', { score: 0.9 }),
    P('errors', 'remediate', 'L-force', { score: 0.4 }),
  ]);
  assert.deepEqual(
    ds.map(d => [d.proposal.agent, d.draft.status]),
    [
      ['diagnosis', 'observed'],
      ['errors', 'applied'],
    ],
  );
});

test("the day's budget counts what a person applied, and a person's last word is the decision", () => {
  const bb = board(new Log(), { rollout: soft('memory') });
  const rec = makeRecord(nth(govern(bb, [P('memory', 'recheck', 'L-force')]), 0).draft);
  const observed = { ...rec, status: 'observed' as const };
  assert.equal(dayOf([observed], bb.day).applied, 0);
  const applied = withOverride(observed, { by: 'me', at: rec.at, from: 'observed', to: 'applied' });
  assert.equal(dayOf([applied], bb.day).applied, 1);
  assert.deepEqual(effectiveOf(applied).status, 'applied');
  const gone = withOverride(applied, { by: 'me', at: rec.at, from: 'recheck', to: 'none' });
  assert.deepEqual([effectiveOf(gone).status, effectiveOf(gone).action], ['rejected', null]);
  assert.equal(dayOf([gone], bb.day).applied, 0);
  // the outcomes count the person's decision, and leave out an action a person replaced
  const replaced = withOverride(rec, { by: 'me', at: rec.at, from: 'recheck', to: 'reteach' });
  const outs = agentOutcomes([applied, replaced], () => 1);
  assert.deepEqual(outs, [{ agent: 'memory', applied: { n: 1, mean: 1 }, observed: { n: 0, mean: null }, lift: null }]);
});

test('gate: the same events give the same decisions byte for byte', () => {
  const run = (): string => {
    const bb = board(misconceptionLog(), { rollout: soft('diagnosis', 'errors', 'planner') });
    return canonical(govern(bb, proposalsOf(bb)).map(d => makeRecord(d.draft)));
  };
  const a = run();
  assert.equal(a, run());
  assert.ok(a.includes('"seed"'));
});

test('pedagogy policy: every action is justified by a binding; the tutor answers add terms', () => {
  const terms = new Set(SELF_STUDY_POLICY.bindings.map(b => b.term));
  for (const a of AGENTS.flatMap(x => x.actions)) assert.ok(bindingOf(SELF_STUDY_POLICY, ACTIONS[a].term), a);
  assert.ok(terms.has('retrieval') && terms.has('spacing') && terms.has('interleaving'));
  assert.ok(terms.has('hyper_correction') && terms.has('metacognition') && terms.has('scaffolding'));
  const p = policyFor({ style: 'socratic', order: 'depth' });
  assert.ok(p.bindings.some(b => b.term === 'socratic') && p.bindings.some(b => b.term === 'depth_first'));
  assert.equal(policyFor({}), SELF_STUDY_POLICY);
});

test("session blueprint: six phases sized from 15 minutes, lanes, at most the day's probes, gates by stage", () => {
  assert.deepEqual(phaseMinutes(15), { opening: 1, warmup: 3, main: 7, diagnosis: 2, transfer: 1, closing: 1 });
  for (const m of [6, 10, 20, 30, 45, 60]) {
    const x = phaseMinutes(m);
    assert.equal(
      Object.values(x).reduce((s, v) => s + v, 0),
      m,
      String(m),
    );
    assert.ok(Object.values(x).every(v => v >= 1));
  }
  // a shorter session keeps its length
  for (const m of [1, 3, 5])
    assert.equal(
      Object.values(phaseMinutes(m)).reduce((s, v) => s + v, 0),
      m,
      String(m),
    );
  const bb = board(misconceptionLog());
  const chosen = [
    P('diagnosis', 'probe', 'q1'),
    P('diagnosis', 'probe', 'q2'),
    P('memory', 'recheck', 'L-a'),
    P('diagnosis', 'remediate', 'L-force'),
  ].map(proposal => ({ proposal }));
  const b = blueprint(bb, chosen);
  assert.equal(b.minutes, 15);
  assert.deepEqual(
    b.phases.map(p => p.phase),
    ['opening', 'warmup', 'main', 'diagnosis', 'transfer', 'closing'],
  );
  const steps = b.phases.flatMap(p => p.steps);
  assert.equal(steps.filter(s => s.kind === 'probe').length, 1);
  for (const s of steps) assert.ok(s.why && s.term, JSON.stringify(s));
  assert.ok(!steps.some(s => s.kind === 'prediction' || s.kind === 'what_do_you_keep'), 'stage 0: no prediction, no “what do you keep”');
  const b3 = blueprint(board(misconceptionLog(), { minStage: 3 }), chosen);
  const s3 = b3.phases.flatMap(p => p.steps).map(s => s.kind);
  assert.ok(s3.includes('prediction') && s3.includes('what_do_you_keep') && s3.includes('goal'));
  const probed = new Log();
  probed.answer(T0 + 2 * DAY - MIN, 'q1', true, { probe: true });
  assert.equal(
    blueprint(board(probed), chosen)
      .phases.flatMap(p => p.steps)
      .filter(s => s.kind === 'probe').length,
    0,
  );
});

test('outcomes: measures read after the decision, the shadow comparison, interventions compared', () => {
  const log = misconceptionLog();
  const bb = board(log, { rollout: soft('memory') });
  const rec = makeRecord(nth(govern(bb, [P('memory', 'recheck', 'L-force')]), 0).draft);
  assert.equal(rec.outcome?.measure, 'next_independent_ok');
  assert.equal(measureOf(rec, bb.layers, bb.hypotheses, DAY2), null, 'nothing seen yet');
  log.answer(T0 + 3 * DAY, 'q1', true, { conf: 'think' });
  const after = board(log, {}, new Date(T0 + 3 * DAY + MIN).toISOString());
  assert.equal(measureOf(rec, after.layers, after.hypotheses, after.day), 1);
  const fake = (agent: string, status: 'applied' | 'observed', v: number): [DecisionRecord, number] => [
    { ...rec, agent: { id: agent, version: '1' }, status, id: `${agent}${status}${String(v)}${String(Math.random())}` },
    v,
  ];
  const rows = [fake('memory', 'applied', 1), fake('memory', 'applied', 1), fake('memory', 'observed', 0), fake('memory', 'observed', 1)];
  const value = new Map(rows);
  const outs = agentOutcomes(
    rows.map(r => r[0]),
    r => value.get(r) ?? null,
  );
  assert.deepEqual(outs, [{ agent: 'memory', applied: { n: 2, mean: 1 }, observed: { n: 2, mean: 0.5 }, lift: 0.5 }]);
  const cmp = compareInterventions(
    rows.map(r => r[0]),
    r => value.get(r) ?? null,
  );
  assert.equal(nth(cmp, 0).n, 2);
  assert.ok((nth(cmp, 0).low ?? 1) < 1 && nth(cmp, 0).high === 1);
  const fx = feedbackEffect(nth(log.events, 0).id, after.layers);
  assert.deepEqual(Object.keys(fx), ['seen', 'used', 'next_right', 'later_right', 'no_more_help']);
});

test('gate: a policy that improves the outcome but raises drop-out is not promoted', () => {
  const old = { dropout: 0.1, frustration: 0.1, overconfidence: 0.1, overtime: 0 };
  assert.deepEqual(promotion({ lift: 0.2, n: 100, guardsOld: old, guardsNew: { ...old, dropout: 0.2 } }), {
    promote: false,
    reasons: ['guard_dropout'],
  });
  assert.equal(promotion({ lift: 0.2, n: 100, guardsOld: old, guardsNew: old }).promote, true);
  assert.deepEqual(promotion({ lift: 0.2, n: 5, guardsOld: old, guardsNew: old }).reasons, ['too_few_cases']);
  assert.deepEqual(promotion({ lift: 0.01, n: 100, guardsOld: old, guardsNew: old }).reasons, ['no_clear_gain']);
});

test('the next activity: back after 14 days a short check comes first; a finished session says so', () => {
  const log = misconceptionLog();
  const later = new Date(T0 + 20 * DAY).toISOString();
  const bb = board(log, {}, later);
  const n = nextActivity(bb, blueprint(bb, []));
  assert.equal(n.step?.kind, 'return_check');
  assert.equal(n.why, 'welcome_back');
  assert.ok((n.context.absentDays ?? 0) >= 14);
  assert.ok(n.alternatives.length >= 1 && n.alternatives.length <= 3);
  const same = board(log);
  const plain = nextActivity(same, blueprint(same, []));
  assert.notEqual(plain.step?.kind, 'return_check');
  const empty = { ...blueprint(same, []), phases: [] };
  assert.deepEqual([nextActivity(same, empty).step, nextActivity(same, empty).why], [null, 'session_done']);
});

test('the tap that rates a micro-lesson closes that lesson, not the session reflection', () => {
  const at = 0;
  assert.equal(sessionReflection({ kind: 'reflection', at, tags: ['m4_spacing', 'useful_very'] } as never), false);
  assert.equal(sessionReflection({ kind: 'reflection', at, tags: ['went_good'] } as never), true);
  assert.equal(sessionReflection({ kind: 'answer', at } as never), false);
});
