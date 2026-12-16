/* Tutor mode through the connector's tools (docs/TUTOR_MODE.md): the mandatory questionnaire, the profile's rules, a session
   with its concept map, THE turn check (enough hard, varied, non-recall exercises with hidden solutions), grading, spaced
   review owed and checked, the hidden solutions for grading, a retried turn, resume, and the paywall switch. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../router.ts';
import { KvStore } from '../services/kv.ts';
import { checkAnswers, checkPlan, QUESTIONS } from '../services/tutor.ts';
import { fakeRag } from '../testing/fake_rag.ts';
import { fakeSupabase } from '../testing/fake_supabase.ts';
import type { Tool, ToolContext } from '../tool.ts';
import { TOOLS } from './index.ts';

const tool = (name: string): Tool => {
  const t = TOOLS.find(x => x.definition.name === name);
  if (!t) throw new Error('no tool ' + name);
  return t;
};
function world(o: { paywall?: boolean } = {}): ToolContext {
  const { sb } = fakeSupabase('u1');
  return {
    uid: 'u1',
    user: { id: 'u1' },
    sb,
    kv: new KvStore(sb, 'u1'),
    env: {
      config: { siteUrl: 'https://noema.test', supabaseUrl: 'https://sb.test', supabaseKey: 'pk' },
      docs: { tutor: '---\nname: noema-tutor\n---\n\nSEVEN RULES BODY' },
      ...(o.paywall ? { secrets: { tutorPaywall: true } } : {}),
    },
    rag: fakeRag().store('u1'),
  } as unknown as ToolContext;
}
const call = async (ctx: ToolContext, name: string, args: Record<string, unknown>): Promise<{ text: string; error: boolean }> => {
  const r = await callTool(tool(name), args, ctx);
  return { text: r.content.map(c => (c.type === 'text' ? c.text : '')).join('\n'), error: r.isError === true };
};

const ANSWERS = {
  language: 'English',
  goal: 'b',
  level: 'basics',
  session: '45',
  method: 'Socratic — guide me with questions',
  depth: 'focused',
  path: 'depth_first',
  examples: 'recommended',
  tone: 'coach',
  exercises: '3',
  styles: ['why', 'errors'],
  feedback: 'hint_first',
  scope: 'sources_plus',
  links: 'videos',
  math: 'latex',
};
const PLAN = [
  { id: 'pressure', title: 'Pressure as force per area', needs: [] },
  { id: 'buoyancy', title: 'Buoyancy', needs: ['pressure'] },
  { id: 'floating', title: 'Why ships float', needs: ['buoyancy'] },
];
const long = (s: string, n = 30): string => `${s} ${Array.from({ length: n }, (_, i) => `word${String(i)}`).join(' ')}`;
const ex = (
  concepts: string[],
  kind: string,
  difficulty: string,
  tag: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  concepts,
  kind,
  difficulty,
  prompt: long(`A diver at depth ${tag} holds a sealed balloon; predict what happens to its volume and explain the mechanism.`),
  solution: long(`Step by step model solution for ${tag}.`),
  rubric: [`names the cause for ${tag}`, `gives the direction of change for ${tag}`],
  trap: 'thinks the balloon keeps its volume',
  ...extra,
});

test('the questionnaire: every mandatory answer, by id, letter, label or "recommended"', () => {
  const bad = checkAnswers({ language: 'English', goal: 'z' });
  assert.ok(bad.problems.some(p => p.startsWith('goal: "z" is none of')));
  assert.ok(bad.problems.some(p => p.startsWith('method: not answered')));
  assert.ok(!bad.problems.some(p => p.startsWith('interests')), 'interests is optional');
  const ok = checkAnswers(ANSWERS);
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.answers['goal'], 'understanding');
  assert.equal(ok.answers['method'], 'socratic');
  assert.equal(ok.answers['examples'], 'concrete_first');
  assert.equal(checkAnswers({ ...ANSWERS, styles: ['why'] }).problems[0], 'styles: pick at least 2 (got why)');
  assert.ok(QUESTIONS.length >= 15);
});

test('the plan: known prerequisites, no cycles, unique ids', () => {
  assert.deepEqual(checkPlan(PLAN).problems, []);
  assert.ok(
    checkPlan([
      { id: 'a', title: 'A', needs: ['b'] },
      { id: 'b', title: 'B', needs: ['a'] },
    ]).problems.some(p => p.includes('cycle')),
  );
  assert.ok(checkPlan([{ id: 'a', title: 'A', needs: ['zz'] }]).problems.some(p => p.includes('"zz" is no concept')));
  assert.ok(checkPlan([{ id: 'A b', title: 'x' }]).problems.length);
});

test('a tutor session: questionnaire → profile → plan → turns checked, graded, reviewed, resumed', async () => {
  const ctx = world();
  const start = await call(ctx, 'noema_tutor_start', { topic: 'buoyancy' });
  assert.ok(!start.error && start.text.includes('The questionnaire (mandatory)') && start.text.includes('⭐ recommended'));
  assert.ok((await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'x', plan: PLAN })).text.includes('no profile yet'));
  const part = await call(ctx, 'noema_tutor_profile', { answers: { language: 'English' } });
  assert.ok(part.error && part.text.includes('not complete') && part.text.includes('goal: not answered'));
  const prof = await call(ctx, 'noema_tutor_profile', { answers: ANSWERS });
  assert.ok(!prof.error, prof.text);
  assert.ok(
    prof.text.includes('Method — Socratic') && prof.text.includes('Tone: demanding coach') && prof.text.includes('SEVEN RULES BODY'),
  );
  assert.ok(!prof.text.includes('name: noema-tutor'), 'the front matter is stripped');
  assert.ok((await call(ctx, 'noema_tutor_start', {})).text.includes("Last time's answers"));

  const st = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'Why things float', plan: PLAN });
  assert.ok(!st.error, st.text);
  assert.ok(st.text.includes('Next concept: “Pressure as force per area”'));

  // the schema refuses a memory question or an easy exercise outright
  const enumBad = await call(ctx, 'noema_tutor_turn', {
    exercises: [{ concepts: ['pressure'], kind: 'recall', difficulty: 'easy', prompt: 'x', solution: 'y', rubric: [] }],
  });
  assert.ok(enumBad.error && enumBad.text.includes('(got "recall")') && enumBad.text.includes('(got "easy")'));
  // too few, recall in disguise, short, no solution, thin rubric → refused with every reason
  const weak = await call(ctx, 'noema_tutor_turn', {
    taught: ['pressure'],
    exercises: [
      {
        concepts: ['pressure'],
        kind: 'explain_why',
        difficulty: 'hard',
        prompt: 'Define pressure.',
        solution: 'force/area',
        rubric: ['x'],
      },
      ex(['pressure'], 'predict', 'hard', 'a'),
    ],
  });
  assert.ok(weak.error);
  for (const why of ['2 given', 'too short', 'asks to recall', 'model solution', 'at least 2 points'])
    assert.ok(weak.text.includes(why), why + '\n' + weak.text);
  const sameKind = await call(ctx, 'noema_tutor_turn', {
    taught: ['pressure'],
    exercises: [
      ex(['pressure'], 'predict', 'hard', 'a'),
      ex(['pressure'], 'predict', 'hard', 'b'),
      ex(['pressure'], 'predict', 'hard', 'c'),
    ],
  });
  assert.ok(sameKind.error && sameKind.text.includes('mix at least 2 kinds') && sameKind.text.includes('very_hard or challenge'));
  const leak = await call(ctx, 'noema_tutor_turn', {
    taught: ['pressure'],
    exercises: [
      ex(['pressure'], 'predict', 'hard', 'a', { rubric: ['predict what happens to its volume', 'other point here'] }),
      ex(['pressure'], 'error_hunt', 'very_hard', 'b'),
      ex(['pressure'], 'transfer', 'hard', 'c'),
    ],
  });
  assert.ok(leak.error && leak.text.includes('gives a rubric point away'));

  const t1Args = {
    taught: ['pressure'],
    exercises: [
      ex(['pressure'], 'predict', 'hard', 'a'),
      ex(['pressure'], 'error_hunt', 'very_hard', 'b'),
      ex(['pressure'], 'transfer', 'hard', 'c'),
    ],
  };
  const t1 = await call(ctx, 'noema_tutor_turn', t1Args);
  assert.ok(!t1.error, t1.text);
  assert.ok(t1.text.includes('Turn 1 accepted') && t1.text.includes('e1.1') && t1.text.includes('e1.3'));
  assert.ok(!t1.text.includes('Step by step model solution'), 'the solutions are not echoed in the turn');
  const again = await call(ctx, 'noema_tutor_turn', t1Args);
  assert.ok(again.text.includes('already saved'), 'a retried turn is not applied twice');

  const hidden = await call(ctx, 'noema_tutor_session', { action: 'exercises' });
  assert.ok(
    hidden.text.includes('HIDDEN') && hidden.text.includes('Step by step model solution for b') && hidden.text.includes('**Trap:**'),
  );

  // grading: wrong needs its misconception; then a review is owed and checked on the next turn
  const noMis = await call(ctx, 'noema_tutor_turn', {
    taught: ['buoyancy'],
    grades: [{ exercise: 'e1.1', verdict: 'wrong' }],
    exercises: [],
  });
  assert.ok(noMis.error && noMis.text.includes('say the misconception'));
  const t2 = await call(ctx, 'noema_tutor_turn', {
    taught: ['buoyancy'],
    grades: [
      { exercise: 'e1.1', verdict: 'wrong', misconception: 'thinks pressure does not depend on depth' },
      { exercise: 'e1.2', verdict: 'correct' },
    ],
    exercises: [
      ex(['buoyancy'], 'explain_why', 'hard', 'd'),
      ex(['buoyancy'], 'counterexample', 'challenge', 'e'),
      ex(['buoyancy'], 'design', 'hard', 'f'),
    ],
  });
  assert.ok(t2.error && t2.text.includes('none builds on an earlier concept'), t2.text);
  const t2ok = await call(ctx, 'noema_tutor_turn', {
    taught: ['buoyancy'],
    grades: [
      { exercise: 'e1.1', verdict: 'wrong', misconception: 'thinks pressure does not depend on depth' },
      { exercise: 'e1.2', verdict: 'correct' },
    ],
    exercises: [
      ex(['buoyancy'], 'explain_why', 'hard', 'd', { builds_on: ['pressure'] }),
      ex(['buoyancy'], 'counterexample', 'challenge', 'e'),
      ex(['buoyancy'], 'design', 'hard', 'f'),
    ],
  });
  assert.ok(!t2ok.error, t2ok.text);
  assert.ok(t2ok.text.includes('Stay on “Pressure') || t2ok.text.includes('Stay on “Buoyancy'), t2ok.text);
  assert.ok(t2ok.text.includes('Target these misconceptions') && t2ok.text.includes('pressure does not depend on depth'));

  // turn 3: the review of "pressure" falls due (wrong at turn 2 → due at turn 4) → owed at turn 4
  const t3 = await call(ctx, 'noema_tutor_turn', {
    taught: ['buoyancy'],
    exercises: [
      ex(['buoyancy'], 'compare', 'hard', 'g', { builds_on: ['pressure'] }),
      ex(['buoyancy'], 'estimate', 'very_hard', 'h'),
      ex(['buoyancy'], 'edge_case', 'hard', 'i'),
    ],
  });
  assert.ok(!t3.error, t3.text);
  assert.ok(t3.text.includes('Review due') && t3.text.includes('[pressure]'), t3.text);
  const t4bad = await call(ctx, 'noema_tutor_turn', {
    taught: ['floating'],
    exercises: [
      ex(['floating'], 'synthesis', 'hard', 'j', { builds_on: ['buoyancy'] }),
      ex(['floating'], 'derive', 'very_hard', 'k'),
      ex(['floating'], 'critique', 'hard', 'l'),
    ],
  });
  assert.ok(t4bad.error && t4bad.text.includes('review owed') && t4bad.text.includes('pressure'), t4bad.text);

  const res = await call(ctx, 'noema_tutor_session', { action: 'resume' });
  assert.ok(res.text.includes('turn 3') && res.text.includes('SEVEN RULES BODY') && res.text.includes('Method — Socratic'));
  assert.ok(res.text.includes('◐ pressure') || res.text.includes('○ pressure'), res.text);

  const add = await call(ctx, 'noema_tutor_session', {
    action: 'plan_add',
    plan: [{ id: 'density', title: 'Density', needs: ['pressure'], tangent: true }],
  });
  assert.ok(!add.error && add.text.includes('density — Density'));
  const end = await call(ctx, 'noema_tutor_session', { action: 'end', summary: 'pressure shaky' });
  assert.ok(!end.error);
  assert.ok((await call(ctx, 'noema_tutor_turn', t1Args)).text.includes('has ended'));
  assert.ok((await call(ctx, 'noema_tutor_session', { action: 'list' })).text.includes('ended'));
});

test('the paywall switch: open by default; with it, a free trial then the plans link', async () => {
  const ctx = world({ paywall: true });
  await call(ctx, 'noema_tutor_profile', { answers: ANSWERS });
  for (let i = 0; i < 3; i++) {
    const r = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'T' + String(i), plan: PLAN });
    assert.ok(!r.error && r.text.includes('Free trial'), r.text);
  }
  const no = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'T4', plan: PLAN });
  assert.ok(no.error && no.text.includes('/#/plans'));
  assert.ok((await call(ctx, 'noema_tutor_start', {})).text.includes('not open'));
});
