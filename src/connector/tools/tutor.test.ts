/* Tutor mode through the connector's tools (docs/TUTOR_MODE.md): the mandatory questionnaire, the profile's rules, a session
   with its concept map, THE turn check (enough hard, varied, non-recall exercises with hidden solutions), grading, spaced
   review owed and checked, the hidden solutions for grading, a retried turn, resume, and the paywall switch. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../router.ts';
import { KvStore } from '../services/kv.ts';
import { applyTurn, checkAnswers, checkPlan, checkTurn, domainDiagrams, newSession, QUESTIONS, readTurn } from '../services/tutor.ts';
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
  answering: 'taps',
  math: 'latex',
};
const PLAN = [
  { id: 'pressure', title: 'Pressure as force per area', needs: [] },
  { id: 'buoyancy', title: 'Buoyancy', needs: ['pressure'] },
  { id: 'floating', title: 'Why ships float', needs: ['buoyancy'] },
];
/** The exhaustive map of the domain the first reply shows: ≥ 15 entities, the plan's ids among them, all connected. */
const E = (id: string, kind: string, label = id): Record<string, string> => ({ id, label, kind, def: `what ${label} is, in one line` });
const R = (from: string, rel: string, to: string): Record<string, string> => ({ from, rel, to, why: `${from} and ${to} are linked so` });
const ONTOLOGY = {
  root: 'fluids',
  entities: [
    E('fluids', 'domain', 'Fluid statics'),
    E('hydrostatics', 'concept', 'Hydrostatic phenomena'),
    E('physical_quantity', 'concept', 'Physical quantity'),
    E('instruments', 'concept', 'Measuring instruments'),
    E('pressure', 'concept'),
    E('buoyancy', 'concept'),
    E('floating', 'process'),
    E('force', 'quantity'),
    E('area', 'quantity'),
    E('depth', 'quantity'),
    E('fluid_density', 'property'),
    E('weight', 'quantity'),
    E('displaced_volume', 'quantity'),
    E('archimedes', 'law'),
    E('pascal', 'law'),
    E('ship', 'example'),
    E('balloon', 'example'),
    E('manometer', 'tool'),
  ],
  relations: [
    R('hydrostatics', 'part_of', 'fluids'),
    R('physical_quantity', 'part_of', 'fluids'),
    R('instruments', 'part_of', 'fluids'),
    R('pressure', 'part_of', 'hydrostatics'),
    R('buoyancy', 'part_of', 'hydrostatics'),
    R('floating', 'part_of', 'hydrostatics'),
    R('force', 'is_a', 'physical_quantity'),
    R('area', 'is_a', 'physical_quantity'),
    R('depth', 'is_a', 'physical_quantity'),
    R('fluid_density', 'is_a', 'physical_quantity'),
    R('displaced_volume', 'is_a', 'physical_quantity'),
    R('weight', 'is_a', 'force'),
    R('archimedes', 'part_of', 'buoyancy'),
    R('pascal', 'part_of', 'pressure'),
    R('ship', 'instance_of', 'floating'),
    R('balloon', 'instance_of', 'buoyancy'),
    R('manometer', 'member_of', 'instruments'),
    R('pressure', 'derived_from', 'force'),
    R('pressure', 'derived_from', 'area'),
    R('depth', 'causes', 'pressure'),
    R('fluid_density', 'influences', 'buoyancy'),
    R('weight', 'contrasts_with', 'buoyancy'),
    R('displaced_volume', 'causes', 'buoyancy'),
    R('archimedes', 'regulates', 'buoyancy'),
    R('pascal', 'regulates', 'pressure'),
    R('manometer', 'measures', 'pressure'),
    R('buoyancy', 'enables', 'floating'),
  ],
};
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
  answer_mode: 'reveal',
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
  assert.ok(
    (await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'x', plan: PLAN, ontology: ONTOLOGY })).text.includes(
      'no profile yet',
    ),
  );
  const part = await call(ctx, 'noema_tutor_profile', { answers: { language: 'English' } });
  assert.ok(part.error && part.text.includes('not complete') && part.text.includes('goal: not answered'));
  const prof = await call(ctx, 'noema_tutor_profile', { answers: ANSWERS });
  assert.ok(!prof.error, prof.text);
  assert.ok(
    prof.text.includes('Method — Socratic') && prof.text.includes('Tone: demanding coach') && prof.text.includes('SEVEN RULES BODY'),
  );
  assert.ok(!prof.text.includes('name: noema-tutor'), 'the front matter is stripped');
  assert.ok((await call(ctx, 'noema_tutor_start', {})).text.includes("Last time's answers"));

  const st = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'Why things float', plan: PLAN, ontology: ONTOLOGY });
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
    const r = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'T' + String(i), plan: PLAN, ontology: ONTOLOGY });
    assert.ok(!r.error && r.text.includes('Free trial'), r.text);
  }
  const no = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'T4', plan: PLAN, ontology: ONTOLOGY });
  assert.ok(no.error && no.text.includes('/#/plans'));
  assert.ok((await call(ctx, 'noema_tutor_start', {})).text.includes('not open'));
});

test('the first reply: an exhaustive, connected ontology is required; maps; plan_add grows the map', async () => {
  const ctx = world();
  await call(ctx, 'noema_tutor_profile', { answers: ANSWERS });
  const none = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'T', plan: PLAN });
  assert.ok(none.error && none.text.includes('ontology'), none.text);
  const small = await call(ctx, 'noema_tutor_session', {
    action: 'start',
    topic: 'T',
    plan: PLAN,
    ontology: { ...ONTOLOGY, entities: ONTOLOGY.entities.slice(0, 10), relations: ONTOLOGY.relations.slice(0, 3) },
  });
  assert.ok(small.error && small.text.includes('at least 15'), small.text);
  const unlinked = await call(ctx, 'noema_tutor_session', {
    action: 'start',
    topic: 'T',
    plan: PLAN,
    ontology: { ...ONTOLOGY, relations: ONTOLOGY.relations.filter(r => r.from !== 'manometer') },
  });
  assert.ok(unlinked.error && unlinked.text.includes('in no relation: manometer'), unlinked.text);
  const cut = await call(ctx, 'noema_tutor_session', {
    action: 'start',
    topic: 'T',
    plan: PLAN,
    ontology: {
      ...ONTOLOGY,
      relations: [
        ...ONTOLOGY.relations.filter(r => r.to !== 'floating' && r.from !== 'floating'),
        R('ship', 'enables', 'floating'),
        R('floating', 'produces', 'ship'),
        R('ship', 'analogous_to', 'floating'),
      ],
    },
  });
  assert.ok(cut.error && cut.text.includes('not connected to the root') && cut.text.includes('floating'), cut.text);
  const noPlanId = await call(ctx, 'noema_tutor_session', {
    action: 'start',
    topic: 'T',
    plan: [...PLAN, { id: 'stability', title: 'Stability', needs: ['floating'] }],
    ontology: ONTOLOGY,
  });
  assert.ok(noPlanId.error && noPlanId.text.includes('"stability" is no entity'), noPlanId.text);
  // flat: everything straight under the root, only part_of and one other kind
  const flat = await call(ctx, 'noema_tutor_session', {
    action: 'start',
    topic: 'T',
    plan: PLAN,
    ontology: {
      ...ONTOLOGY,
      relations: [...ONTOLOGY.entities.slice(1).map(e => R(e['id'] ?? '', 'part_of', 'fluids')), R('depth', 'causes', 'pressure')],
    },
  });
  assert.ok(flat.error && flat.text.includes('1 level deep') && flat.text.includes('17 entities directly under it'), flat.text);
  assert.ok(
    flat.text.includes('2 kinds of relation') && flat.text.includes('2 of 18 entities have a relation beyond the hierarchy, needs >= 9'),
    flat.text,
  );

  const ok = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'Why things float', plan: PLAN, ontology: ONTOLOGY });
  assert.ok(!ok.error, ok.text);
  for (const want of [
    'THE FIRST TEACHING REPLY',
    '```mermaid\ngraph TD',
    'graph LR',
    'mindmap',
    'Outline',
    'manometer —measures→ pressure',
  ])
    assert.ok(ok.text.includes(want), want);
  const maps = await call(ctx, 'noema_tutor_session', { action: 'maps' });
  assert.ok(!maps.error && maps.text.includes('coloured') && maps.text.includes('classDef mastered'), maps.text);
  const add = await call(ctx, 'noema_tutor_session', {
    action: 'plan_add',
    plan: [{ id: 'stability', title: 'Stability of a floating body', needs: ['floating'] }],
  });
  assert.ok(!add.error, add.text);
  const maps2 = await call(ctx, 'noema_tutor_session', { action: 'maps' });
  assert.ok(maps2.text.includes('Stability of a floating body') && maps2.text.includes('stability —requires→ floating'), maps2.text);
});

test('an older profile without the "answering" answer must be completed before a session starts', async () => {
  const ctx = world();
  const old: Record<string, unknown> = { ...ANSWERS };
  delete old['answering'];
  await ctx.kv.put('a:tutor:profile', { v: 'tutor-2026.12.16-r1', saved: '2026-12-16', answers: { ...old, method: 'socratic' } });
  const r = await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'T', plan: PLAN, ontology: ONTOLOGY });
  assert.ok(r.error && r.text.includes('older rules') && r.text.includes('answering'), r.text);
});

test('the profile: guiding questions by taps run think → Reveal → options → pick + confidence → discussion', async () => {
  const ctx = world();
  const taps = await call(ctx, 'noema_tutor_profile', { answers: ANSWERS });
  for (const want of [
    'THINK and PREDICT',
    'Reveal the options',
    '2–5 options that ALL sound plausible',
    'mandatorily',
    'confidently wrong',
  ])
    assert.ok(taps.text.includes(want), want);
  assert.ok(taps.text.includes('WITHOUT TYPING'));
  const voice = await call(ctx, 'noema_tutor_profile', { answers: { ...ANSWERS, answering: 'voice' } });
  assert.ok(voice.text.includes('microphone') && voice.text.includes('THINK and PREDICT'));
  const typing = await call(ctx, 'noema_tutor_profile', { answers: { ...ANSWERS, answering: 'typing' } });
  assert.ok(typing.text.includes('in their own words') && !typing.text.includes('THINK and PREDICT'));
});

test('no typing: reveal and choice exercises, graded from the taps; Socratic steps with a mandatory confidence', async () => {
  const ctx = world();
  await call(ctx, 'noema_tutor_profile', { answers: ANSWERS });
  await call(ctx, 'noema_tutor_session', { action: 'start', topic: 'Why things float', plan: PLAN, ontology: ONTOLOGY });
  const four = ['names the cause', 'gives the direction', 'gives the size', 'names the limit'];
  const choice = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
    ex(['pressure'], 'predict', 'very_hard', 'c', {
      answer_mode: 'choice',
      options: ['It keeps its volume', 'It shrinks', 'It grows', 'It bursts at once'],
      correct: [2],
      ...extra,
    });

  // a prompt that asks to type, a choice without trap / with too few options / without its right one, a mode that is not one
  const bad = await call(ctx, 'noema_tutor_turn', {
    taught: ['pressure'],
    exercises: [
      ex(['pressure'], 'predict', 'hard', 'a', {
        prompt: long('A diver holds a sealed balloon at depth; type your answer in the chat below please.'),
      }),
      choice({ trap: '', options: ['Yes', 'No'], correct: [] }),
      ex(['pressure'], 'transfer', 'hard', 'b', { options: ['x', 'y', 'z'] }),
    ],
  });
  assert.ok(bad.error);
  for (const why of [
    'asks the learner to type',
    'needs its trap',
    '3–6 options',
    'the 1-based numbers of the right options',
    'only for answer_mode choice',
  ])
    assert.ok(bad.text.includes(why), why + '\n' + bad.text);
  const essay = await call(ctx, 'noema_tutor_turn', { exercises: [ex(['pressure'], 'transfer', 'hard', 'b', { answer_mode: 'essay' })] });
  assert.ok(essay.error && essay.text.includes('(got "essay")'), essay.text);
  const tooMany = await call(ctx, 'noema_tutor_turn', {
    taught: ['pressure'],
    exercises: [
      ex(['pressure'], 'predict', 'hard', 'a', { rubric: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'] }),
      choice(),
      ex(['pressure'], 'transfer', 'hard', 'b'),
    ],
  });
  assert.ok(tooMany.error && tooMany.text.includes('at most 6 points'), tooMany.text);

  const t1 = await call(ctx, 'noema_tutor_turn', {
    taught: ['pressure'],
    exercises: [
      ex(['pressure'], 'explain_why', 'hard', 'a', { rubric: four }),
      ex(['pressure'], 'transfer', 'hard', 'b', { rubric: four }),
      choice(),
      ex(['pressure'], 'error_hunt', 'hard', 'd', { rubric: four }),
    ],
  });
  assert.ok(!t1.error, t1.text);
  const hidden = await call(ctx, 'noema_tutor_session', { action: 'exercises', exercise_ids: ['e1.3', 'e1.1'] });
  assert.ok(hidden.text.includes('2. It shrinks ✔') && hidden.text.includes('3. gives the size'), hidden.text);

  const next = [
    ex(['buoyancy'], 'explain_why', 'hard', 'e', { builds_on: ['pressure'] }),
    ex(['buoyancy'], 'counterexample', 'challenge', 'f'),
    ex(['pressure'], 'design', 'hard', 'g'),
  ];
  // taps that do not fit the exercise, a grade with neither verdict nor taps, a Socratic step without its confidence
  const wrongTaps = await call(ctx, 'noema_tutor_turn', {
    taught: ['buoyancy'],
    grades: [{ exercise: 'e1.1', picked: [1] }, { exercise: 'e1.3', checked: [1] }, { exercise: 'e1.2' }],
    steps: [
      { concept: 'buoyancy', question: 'What pushes the balloon up?', options: ['The water above it'], correct: 1, picked: 1 },
      {
        concept: 'buoyancy',
        question: 'Which side of a block has the higher pressure?',
        options: ['Top', 'Bottom', 'Equal'],
        correct: 2,
        picked: 1,
      },
    ],
    exercises: next,
  });
  assert.ok(wrongTaps.error);
  for (const why of [
    'e1.1 is a reveal exercise',
    'e1.3 is a choice exercise',
    'e1.2.verdict must be',
    '2–5 plausible options',
    'steps[1].confidence: mandatory',
  ])
    assert.ok(wrongTaps.text.includes(why), why + '\n' + wrongTaps.text);

  const t2 = await call(ctx, 'noema_tutor_turn', {
    taught: ['buoyancy'],
    grades: [
      { exercise: 'e1.1', checked: [1, 2, 3, 4] },
      { exercise: 'e1.2', checked: [1, 3] },
      { exercise: 'e1.3', picked: [1], confidence: 'sure' },
      { exercise: 'e1.4', checked: [2] },
    ],
    steps: [
      {
        concept: 'buoyancy',
        question: 'Which side of a submerged block feels the higher pressure?',
        options: ['Top', 'Bottom', 'Equal on both'],
        correct: 2,
        picked: 3,
        confidence: 'sure',
      },
      {
        concept: 'buoyancy',
        question: 'What sets the size of the upward push?',
        options: ['The weight of the block', 'The weight of the water displaced'],
        correct: 2,
        picked: 2,
        confidence: 'guessing',
      },
      { concept: 'buoyancy', question: 'Does a ship float higher in salt water?', options: ['Higher', 'Lower'], correct: 1, picked: 0 },
    ],
    exercises: next,
  });
  assert.ok(!t2.error, t2.text);
  assert.ok(t2.text.includes('missed: gives the direction · names the limit'), t2.text);
  assert.ok(t2.text.includes('confidently wrong: chose “It keeps its volume”') && t2.text.includes('(trap:'), t2.text);
  assert.ok(t2.text.includes('confidently wrong: chose “Equal on both”'), t2.text);
  // confidently wrong → due for review at the very next turn (a plain wrong waits two turns)
  assert.ok(t2.text.includes('Review due') && t2.text.includes('[pressure]') && t2.text.includes('[buoyancy]'), t2.text);
  const res = await call(ctx, 'noema_tutor_session', { action: 'resume' });
  assert.ok(res.text.includes('✅ 1 · 🟡 1 · ❌ 2'), res.text);
  assert.ok(res.text.includes('Socratic steps 3 (right 1, confidently wrong 1)'), res.text);
  const t3 = await call(ctx, 'noema_tutor_turn', {
    taught: ['floating'],
    exercises: [
      ex(['floating'], 'synthesis', 'hard', 'h', { builds_on: ['buoyancy'] }),
      ex(['floating'], 'derive', 'very_hard', 'i'),
      ex(['floating'], 'critique', 'hard', 'j'),
    ],
  });
  assert.ok(!t3.error, 'buoyancy is built on, so the review owed is met: ' + t3.text);
});

test('review fixes: duplicate right options, prompts about types, distinct Mermaid ids, every entity drawn, deep trees, step deadlines', () => {
  const profile = { v: 'r2', saved: '', answers: checkAnswers(ANSWERS).answers };
  const s0 = newSession({ id: 'tabcdefg', topic: 'T', sources: [], profile, plan: PLAN, now: '2026-12-16' });
  const turn = (args: Record<string, unknown>): ReturnType<typeof checkTurn> => checkTurn(s0, readTurn(args));
  const dup = turn({
    exercises: [ex(['pressure'], 'predict', 'very_hard', 'a', { answer_mode: 'choice', options: ['w', 'x', 'y', 'z'], correct: [2, 2] })],
  });
  assert.ok(
    dup.problems.some(p => p.includes('listed twice')),
    dup.problems.join('\n'),
  );
  const types = turn({
    exercises: [
      ex(['pressure'], 'predict', 'hard', 'a', {
        prompt: long('A developer uses a union type in TypeScript to model pressure readings; work it out, then reveal.'),
      }),
    ],
  });
  assert.ok(!types.problems.some(p => p.includes('type or write')), types.problems.join('\n'));
  assert.ok(
    turn({
      exercises: [ex(['pressure'], 'predict', 'hard', 'a', { prompt: long('Think hard, then type your answer below.') })],
    }).problems.some(p => p.includes('type or write')),
  );
  for (const typing of ['Predict its volume change, then type the answer below.', 'Enter an explanation of the change below.'])
    assert.ok(
      turn({ exercises: [ex(['pressure'], 'predict', 'hard', 'a', { prompt: long(typing) })] }).problems.some(p =>
        p.includes('type or write'),
      ),
      typing,
    );

  const deep = Array.from({ length: 10 }, (_, i) => E(`l${String(i)}`, 'concept', `Level ${String(i)}`));
  const map = {
    root: 'root',
    entities: [
      E('root', 'domain', 'Root'),
      E('a-b', 'concept', 'Dash'),
      E('a_b', 'concept', 'Underscore'),
      E('lonely', 'tool', 'Lonely'),
      ...deep,
    ],
    relations: [
      R('a-b', 'part_of', 'root'),
      R('a_b', 'part_of', 'root'),
      R('lonely', 'used_for', 'a-b'),
      R('l0', 'part_of', 'root'),
      ...deep.slice(1).map((e, i) => R(e['id'] ?? '', 'part_of', `l${String(i)}`)),
    ],
  } as unknown as Parameters<typeof domainDiagrams>[0];
  const d = domainDiagrams(map);
  assert.ok(d.ontology.includes('n_a_2d_b[') && d.ontology.includes('n_a_5f_b['), d.ontology);
  assert.ok(d.ontology.includes('Lonely'), 'an entity outside the hierarchy is still drawn');
  assert.ok(d.outline.includes('Level 9') && d.mindmap.includes('Level 9'), 'the whole depth is walked');

  // a wrong Socratic step keeps its three-turn deadline even when a correct exercise on the concept doubles its gap
  const s1 = applyTurn(s0, readTurn({ taught: ['pressure'], exercises: [ex(['pressure'], 'predict', 'hard', 'a')] }), 'now').session;
  const pr = s1.mastery['pressure'];
  if (pr) Object.assign(pr, { due: 30, gap: 16 });
  const s2 = applyTurn(
    s1,
    readTurn({
      grades: [{ exercise: 'e1.1', verdict: 'correct' }],
      steps: [
        { concept: 'pressure', question: 'Which way does it go?', options: ['up', 'down'], correct: 1, picked: 2, confidence: 'unsure' },
      ],
      exercises: [],
    }),
    'now',
  ).session;
  assert.equal(s2.mastery['pressure']?.due, 2 + 3);
});
