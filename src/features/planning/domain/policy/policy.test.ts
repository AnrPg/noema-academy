import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRIORITY_LEVELS, REASON_CODES, type ClassPrediction, type PedagogyBinding } from '../../../../contracts/pedagogy-runtime.ts';
import type { SharedEvent } from '../../../../contracts/share.ts';
import { bindingProblem, coverageCounts, defaultBindings, draftBindings, standingOf, type TermLookup } from './bindings.ts';
import { explain, keepsTeacherChoices, selectPlan, type PlanInput } from './selector.ts';
import { calibration, compare } from './prediction.ts';

const TERMS: Record<string, string> = {
  'retrieval-based-learning': 'principle',
  'spaced-repetition': 'principle',
  'interleaved-practice': 'principle',
  'socratic-questioning': 'technique',
  'direct-instruction': 'technique',
  'timed-practice': 'technique',
  'learning-styles': 'myth',
  'think-pair-share': 'interaction-pattern',
};
const c: TermLookup = {
  term: id => (TERMS[id] ? { id, axis: TERMS[id] } : undefined),
  selection: axis => (axis === 'myth' ? 'never' : 'required'),
};
const B = (term: string, priority: number, rules: string[], coverage: PedagogyBinding['coverage'] = 'executable'): PedagogyBinding => ({
  term,
  priority,
  rules,
  coverage,
});
const POLICY = [
  B('retrieval-based-learning', 10, ['question_before_reveal', 'warm_up_with_recall']),
  B('spaced-repetition', 11, ['fsrs_schedule']),
  B('interleaved-practice', 12, ['then_mixed']),
  B('socratic-questioning', 21, ['questions_before_explanations']),
  B('direct-instruction', 22, ['explanation_first']),
  B('timed-practice', 40, ['timed_challenge']),
];

test('seven levels, in the order of the learning experience §6.3; every reason has a code', () => {
  assert.deepEqual(PRIORITY_LEVELS, ['law', 'accommodation', 'locked', 'assessment', 'restricted', 'policy', 'learner_preference']);
  assert.ok(REASON_CODES.includes('myth') && REASON_CODES.includes('teacher_locked'));
});

test('defaults: the catalogue’s bindings take the self-study priorities; a tenant’s own replace them', () => {
  const d = defaultBindings([
    { term: 'spaced-repetition', rules: ['fsrs_schedule', 'recheck_1_7_21_35'], coverage: 'executable' },
    { term: 'retrieval-based-learning', rules: ['question_before_reveal'], coverage: 'executable' },
    { term: 'new-thing', rules: ['unknown_rule'], coverage: 'rationale' },
  ]);
  assert.deepEqual(
    d.map(b => [b.term, b.priority]),
    [
      ['retrieval-based-learning', 10],
      ['spaced-repetition', 11],
      ['new-thing', 50],
    ],
  );
  const draft = draftBindings(d, [
    { ...B('spaced-repetition', 3, ['fsrs_schedule']), tenantId: 'tn_x', savedBy: 'o', savedAt: 1, revision: 1 },
  ]);
  assert.deepEqual(
    draft.map(b => [b.term, b.priority, b.origin]),
    [
      ['spaced-repetition', 3, 'tenant'],
      ['retrieval-based-learning', 10, 'default'],
      ['new-thing', 50, 'default'],
    ],
  );
});

test('a binding: a myth, an unknown term and the law’s rules are refused, each with its code', () => {
  assert.equal(bindingProblem(B('learning-styles', 30, ['match_style']), c), 'myth');
  assert.equal(bindingProblem(B('no-such-term', 30, ['x']), c), 'unknown_term');
  assert.equal(bindingProblem(B('socratic-questioning', 30, ['infer_emotion']), c), 'law');
  assert.equal(bindingProblem(B('socratic-questioning', 30, []), c), 'rules_required');
  assert.equal(bindingProblem(B('socratic-questioning', 30, [], 'pending'), c), 'pending_reason');
  assert.equal(bindingProblem({ ...B('socratic-questioning', 30, [], 'pending'), pendingReason: 'not built yet' }, c), null);
  assert.equal(bindingProblem(B('socratic-questioning', 1000, ['a']), c), 'priority');
  assert.equal(bindingProblem(B('socratic-questioning', 21, ['a', 'a']), c), 'duplicate_rule');
});

test('coverage: counts per coverage; a term without a binding is a label, a myth is never', () => {
  const bs = [...POLICY, { ...B('think-pair-share', 30, [], 'pending'), pendingReason: 'groups come in phase 4' }];
  assert.deepEqual(coverageCounts(bs), { executable: 6, constraint: 0, rationale: 0, counterexample: 0, pending: 1 });
  const m = new Map(bs.map(b => [b.term, b]));
  assert.equal(standingOf('think-pair-share', m, c), 'pending');
  assert.equal(standingOf('learning-styles', m, c), 'myth');
  assert.equal(standingOf('no-binding', new Map(), c), 'label');
});

test('the selector keeps the teacher’s locked choice: a different suggestion is rejected with a code, never applied', () => {
  const input: PlanInput = {
    choices: [{ axis: 'technique', mode: 'locked', terms: ['direct-instruction'] }],
    suggestions: [{ term: 'socratic-questioning', source: 'learner_model' }],
    preferences: [{ term: 'learning-styles' }],
  };
  const d = selectPlan(input, POLICY, c);
  assert.deepEqual(d.terms, [{ axis: 'technique', term: 'direct-instruction', level: 'locked', by: 'teacher' }]);
  assert.deepEqual(
    d.rejected.map(r => [r.term, r.code, r.by ?? null]),
    [
      ['socratic-questioning', 'teacher_locked', 'locked'],
      ['learning-styles', 'myth', null],
    ],
  );
  assert.ok(keepsTeacherChoices(input, d, c));
  assert.deepEqual(
    d.moves.map(m => [m.rule, m.term, m.level]),
    [['explanation_first', 'direct-instruction', 'locked']],
  );
  assert.ok(
    d.rejected.every(r => REASON_CODES.includes(r.code)),
    'every rejection has a code',
  );
});

test('levels: an accommodation removes a locked move (shown to the teacher); the assessment yields to a lock', () => {
  const input: PlanInput = {
    choices: [
      { axis: 'technique', mode: 'locked', terms: ['timed-practice', 'socratic-questioning'] },
      { axis: 'principle', mode: 'open', terms: [] },
    ],
    constraints: [
      { level: 'accommodation', forbid: ['timed_challenge'] },
      { level: 'assessment', forbid: ['questions_before_explanations'] },
    ],
  };
  const d = selectPlan(input, POLICY, c);
  const r = (rule: string) => d.rejected.find(x => x.rule === rule);
  assert.deepEqual(r('timed_challenge'), {
    what: 'move',
    rule: 'timed_challenge',
    term: 'timed-practice',
    from: 'locked',
    by: 'accommodation',
    code: 'accommodation',
    teacher: true,
  });
  assert.equal(r('questions_before_explanations')?.what, 'constraint');
  assert.equal(r('questions_before_explanations')?.code, 'teacher_locked');
  assert.ok(
    d.moves.some(m => m.rule === 'questions_before_explanations'),
    'the locked move stays',
  );
  assert.ok(
    d.terms.some(t => t.term === 'timed-practice' && t.by === 'teacher'),
    'the term itself stays the teacher’s',
  );
});

test('restricted: the policy fills it among the allowed terms; a suggestion outside is rejected; a pick is kept', () => {
  const open: PlanInput = {
    choices: [{ axis: 'principle', mode: 'restricted', terms: ['retrieval-based-learning', 'spaced-repetition'] }],
    suggestions: [{ term: 'interleaved-practice', source: 'class_data' }],
  };
  const d = selectPlan(open, POLICY, c);
  assert.deepEqual(
    d.terms.map(t => [t.term, t.by, t.level]),
    [
      ['retrieval-based-learning', 'selector', 'policy'],
      ['spaced-repetition', 'selector', 'policy'],
    ],
  );
  assert.equal(d.rejected[0]?.code, 'outside_restricted');
  const picked: PlanInput = {
    choices: [
      { axis: 'principle', mode: 'restricted', terms: ['retrieval-based-learning', 'spaced-repetition'], chosen: ['spaced-repetition'] },
    ],
    preferences: [{ term: 'retrieval-based-learning' }],
  };
  const p = selectPlan(picked, POLICY, c);
  assert.deepEqual(
    p.terms.map(t => [t.term, t.by]),
    [['spaced-repetition', 'teacher']],
  );
  assert.equal(p.rejected[0]?.code, 'teacher_choice');
  assert.deepEqual(selectPlan({ choices: [{ axis: 'technique', mode: 'restricted', terms: ['learning-styles'] }] }, POLICY, c).undecided, [
    'technique',
  ]);
});

test('open axes: suggestions and preferences fill them; moves that exclude each other keep the stronger', () => {
  const input: PlanInput = {
    choices: [],
    suggestions: [{ term: 'socratic-questioning' }],
    preferences: [{ term: 'direct-instruction' }],
  };
  const d = selectPlan(input, POLICY, c);
  assert.deepEqual(
    d.terms.map(t => [t.term, t.level]),
    [
      ['direct-instruction', 'learner_preference'],
      ['socratic-questioning', 'policy'],
    ],
  );
  const lost = d.rejected.find(r => r.rule === 'explanation_first');
  assert.equal(lost?.code, 'lower_priority');
  assert.equal(lost.by, 'policy');
  assert.deepEqual(explain(d, { rule: 'explanation_first' }).decision, 'rejected');
  assert.deepEqual(explain(d, { rule: 'questions_before_explanations' }).decision, 'applied');
  assert.deepEqual(explain(d, { term: 'spaced-repetition' }).decision, 'absent');
  assert.deepEqual(selectPlan(input, POLICY, c), d, 'deterministic');
});

test('an open-axis pick of the teacher outranks every suggestion: its move stays, the clash is shown as teacher_choice', () => {
  // the teacher picks direct instruction (explanation_first, priority 22) on an open axis; the class's data suggests
  // retrieval (question_before_reveal, priority 10), which excludes explanation_first
  const input: PlanInput = {
    choices: [{ axis: 'technique', mode: 'open', terms: [], chosen: ['direct-instruction'] }],
    suggestions: [{ term: 'retrieval-based-learning', source: 'class_data' }],
  };
  const d = selectPlan(input, POLICY, c);
  assert.deepEqual(
    d.terms.map(t => [t.term, t.by, t.level]),
    [
      ['retrieval-based-learning', 'selector', 'policy'],
      ['direct-instruction', 'teacher', 'restricted'],
    ],
  );
  assert.ok(d.moves.some(m => m.rule === 'explanation_first' && m.term === 'direct-instruction'));
  const lost = d.rejected.find(r => r.rule === 'question_before_reveal');
  assert.deepEqual([lost?.code, lost?.by, lost?.teacher], ['teacher_choice', 'restricted', false]);
  assert.ok(keepsTeacherChoices(input, d, c));
  assert.equal(explain(d, { term: 'direct-instruction' }).decision, 'applied');
  assert.equal(explain(d, { term: 'retrieval-based-learning' }).decision, 'partly', 'kept warm_up_with_recall, lost one move');
});

test('keepsTeacherChoices is truthful: a teacher’s move removed by the selector’s own level breaks the promise', () => {
  const input: PlanInput = { choices: [{ axis: 'technique', mode: 'open', terms: [], chosen: ['direct-instruction'] }] };
  const d = selectPlan(input, POLICY, c);
  const broken = {
    ...d,
    moves: [],
    rejected: [
      {
        what: 'move' as const,
        rule: 'explanation_first',
        term: 'direct-instruction',
        from: 'restricted' as const,
        by: 'policy' as const,
        code: 'lower_priority' as const,
        teacher: true,
      },
    ],
  };
  assert.equal(keepsTeacherChoices(input, broken, c), false);
  assert.equal(explain(broken, { term: 'direct-instruction' }).decision, 'kept_without_moves', 'chosen, but every move rejected');
  // a higher level (an accommodation) may remove it: shown to the teacher, not a silent change
  const acc = selectPlan({ ...input, constraints: [{ level: 'accommodation', forbid: ['explanation_first'] }] }, POLICY, c);
  assert.ok(acc.rejected.some(r => r.rule === 'explanation_first' && r.teacher && r.code === 'accommodation'));
  assert.ok(keepsTeacherChoices(input, acc, c));
  assert.equal(explain(acc, { term: 'direct-instruction' }).decision, 'kept_without_moves', 'still in the plan, as a label');
});

test('exclusions are resolved in order of strength: a move whose only rival was removed is given back (round 2 S2-R2-04)', () => {
  // A questions_before_explanations (30) ⟂ B explanation_first (20) ⟂ C question_before_reveal (5): C removes B, and with
  // B gone nothing excludes A (pair by pair, A was lost to B before B was lost to C)
  const chain = [
    B('socratic-questioning', 30, ['questions_before_explanations']),
    B('direct-instruction', 20, ['explanation_first']),
    B('retrieval-based-learning', 5, ['question_before_reveal']),
  ];
  const input: PlanInput = {
    choices: [],
    suggestions: [{ term: 'socratic-questioning' }, { term: 'direct-instruction' }, { term: 'retrieval-based-learning' }],
  };
  const d = selectPlan(input, chain, c);
  assert.deepEqual(d.moves.map(m => m.rule).sort(), ['question_before_reveal', 'questions_before_explanations']);
  assert.deepEqual(
    d.rejected.filter(r => r.what === 'move').map(r => [r.rule, r.term, r.code]),
    [['explanation_first', 'direct-instruction', 'lower_priority']],
  );
  assert.equal(explain(d, { term: 'socratic-questioning' }).decision, 'applied');
  assert.equal(explain(d, { term: 'direct-instruction' }).decision, 'kept_without_moves');
});

test('explain: a move a term asked for too (alsoFrom) and lost counts against that term (round 2 S2-R2-15)', () => {
  // both retrieval and think-pair-share ask for question_before_reveal; the teacher's direct instruction removes it
  const both = [
    B('retrieval-based-learning', 10, ['question_before_reveal', 'warm_up_with_recall']),
    B('think-pair-share', 21, ['question_before_reveal']),
    B('direct-instruction', 22, ['explanation_first']),
  ];
  const input: PlanInput = {
    choices: [{ axis: 'technique', mode: 'open', terms: [], chosen: ['direct-instruction'] }],
    suggestions: [{ term: 'retrieval-based-learning' }, { term: 'think-pair-share' }],
  };
  const d = selectPlan(input, both, c);
  const lost = d.rejected.find(r => r.rule === 'question_before_reveal');
  assert.deepEqual([lost?.term, lost?.alsoFrom], ['retrieval-based-learning', ['think-pair-share']]);
  const e = explain(d, { term: 'think-pair-share' });
  assert.ok(
    e.rejected.some(r => r.rule === 'question_before_reveal'),
    'the rejection it asked for is in its explanation',
  );
  assert.equal(e.decision, 'kept_without_moves', 'its only move is gone (it was applied before)');
});

test('the selector’s promise holds as a property: random choices, suggestions and policies (round 2 S2-R2-12)', () => {
  const ids = Object.keys(TERMS);
  const rules = [
    'question_before_reveal',
    'questions_before_explanations',
    'explanation_first',
    'warm_up_with_recall',
    'timed_challenge',
    'fsrs_schedule',
  ];
  let seed = 7;
  const rnd = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const some = <T>(xs: readonly T[], p: number): T[] => xs.filter(() => rnd() < p);
  for (let run = 0; run < 2000; run++) {
    const policy = ids
      .filter(t => TERMS[t] !== 'myth')
      .map(t =>
        B(
          t,
          1 + Math.floor(rnd() * 50),
          some(rules, 0.3),
          pick(['executable', 'executable', 'constraint', 'rationale', 'pending'] as const),
        ),
      );
    const axes = [...new Set(Object.values(TERMS))].filter(a => a !== 'myth');
    const choices = some(axes, 0.5).map(axis => {
      const on = ids.filter(t => TERMS[t] === axis);
      const mode = pick(['open', 'restricted', 'locked'] as const);
      return mode === 'locked'
        ? { axis, mode, terms: [pick(on)] }
        : { axis, mode, terms: mode === 'restricted' ? some(on, 0.6) : [], chosen: some(on, 0.4) };
    });
    const input: PlanInput = {
      choices,
      suggestions: some(ids, 0.3).map(term => ({ term })),
      preferences: some(ids, 0.2).map(term => ({ term })),
      ...(rnd() < 0.3 ? { constraints: [{ level: pick(['accommodation', 'assessment'] as const), forbid: some(rules, 0.3) }] } : {}),
    };
    const d = selectPlan(input, policy, c);
    assert.ok(keepsTeacherChoices(input, d, c), `run ${run}: the promise`);
    // no two kept moves exclude each other, and every move removed for a rival names a rival that is kept
    const kept = new Set(d.moves.map(m => m.rule));
    for (const [a, b] of [
      ['questions_before_explanations', 'explanation_first'],
      ['question_before_reveal', 'explanation_first'],
    ] as const)
      assert.ok(!(kept.has(a) && kept.has(b)), `run ${run}: ${a} and ${b} both kept`);
    for (const r of d.rejected.filter(x => x.what === 'move' && ['lower_priority', 'teacher_choice', 'teacher_locked'].includes(x.code)))
      if (r.rule === 'explanation_first')
        assert.ok(kept.has('questions_before_explanations') || kept.has('question_before_reveal'), `run ${run}: lost to nothing`);
      else if (r.rule === 'questions_before_explanations' || r.rule === 'question_before_reveal')
        assert.ok(kept.has('explanation_first'), `run ${run}: lost to nothing`);
  }
});

test('a myth or an unknown term in the teacher’s own choice is taken out with its code', () => {
  const input: PlanInput = { choices: [{ axis: 'technique', mode: 'locked', terms: ['learning-styles', 'socratic-questioning', 'nope'] }] };
  const d = selectPlan(input, POLICY, c);
  assert.deepEqual(
    d.rejected.map(r => [r.term, r.code, r.teacher]),
    [
      ['learning-styles', 'myth', true],
      ['nope', 'unknown_term', true],
    ],
  );
  assert.ok(keepsTeacherChoices(input, d, c));
});

const answer = (person: string, item: string, ok: boolean, t: number, n: number): SharedEvent => ({
  tenantId: 'tn_x',
  contractId: 'sc_' + person,
  enrolmentId: 'en_' + person,
  personId: person,
  classId: 'cl_x',
  eventId: `ev_${String(n)}`,
  type: 'answer.given',
  subject: 'phys-s01',
  item,
  day: '2027-02-02',
  hlc: `${String(t).padStart(15, '0')}-${String(n).padStart(5, '0')}-dev`,
  detail: 'raw',
  data: { ok },
  receivedAt: t,
});

test('predictions: compared with the last answers since the lesson; under 5 learners it waits; calibration', () => {
  const p: ClassPrediction = {
    id: 'pr_aaaaaa',
    tenantId: 'tn_x',
    classId: 'cl_x',
    madeBy: 't',
    lessonRef: null,
    subject: 'phys-s01',
    item: 'q1',
    predictedBp: 8000,
    from: 1000,
    to: 100_000,
    recordedAt: 900,
  };
  const L = ['a', 'b', 'c', 'd', 'e', 'f'];
  const ev = [
    answer('a', 'q1', true, 500, 1), // before the lesson: not counted
    ...L.map((l, i) => answer(l, 'q1', i < 3, 2000 + i, 10 + i)),
    answer('a', 'q1', false, 3000, 30), // a's last answer is wrong
    answer('b', 'q1', false, 100_000, 31), // after the window: not counted (S2-R2-01)
  ];
  const o = compare(p, ev, L);
  assert.equal(o.status, 'compared');
  assert.equal(o.learners, 6);
  assert.equal(o.actualBp, 3333);
  assert.equal(o.gapBp, 8000 - 3333);
  assert.equal(o.close, false);
  assert.equal(compare(p, ev, ['a', 'b', 'c', 'd']).status, 'waiting', 'four learners: held back');
  assert.deepEqual(calibration([o, { status: 'waiting', learners: 0 }]), { compared: 1, meanGapBp: 4667, biasBp: 4667, close: 0 });
  assert.equal(calibration([]), null);
});

test('a subject prediction counts learners who get it, over the subject or its prefix, with a range over learners', () => {
  const p: ClassPrediction = {
    id: 'pr_bbbbbb',
    tenantId: 'tn_x',
    classId: 'cl_x',
    madeBy: 't',
    lessonRef: null,
    subject: 'phys',
    item: null,
    predictedBp: 2000,
    from: 1000,
    to: 100_000,
    recordedAt: 900,
  };
  const L = ['a', 'b', 'c', 'd', 'e'];
  // a: 20 right; b–e: two wrong each — 20 of 28 answers right, 1 learner of 5 gets it
  const ev = [
    ...Array.from({ length: 20 }, (_, i) => answer('a', 'w' + String(i), true, 2000 + i, i + 1)),
    ...L.slice(1).flatMap((l, i) => [answer(l, 'w0', false, 3000 + i, 100 + i), answer(l, 'w1', false, 3100 + i, 200 + i)]),
  ];
  const o = compare(p, ev, L);
  assert.equal(o.status, 'compared');
  assert.equal(o.learners, 5);
  assert.equal(o.actualBp, 2000);
  assert.deepEqual(compare({ ...p, subject: 'phys-s01' }, ev, L), o, 'the exact subject: the same');
  assert.ok(o.range[1] - o.range[0] > 4000, 'five learners: a wide range');
  assert.equal(compare({ ...p, subject: 'chem' }, ev, L).status, 'waiting');
  // S2-R2-14: one answer is not evidence enough: a sixth learner with one right answer is not counted
  const one = compare(p, [...ev, answer('f', 'w0', true, 4000, 300)], [...L, 'f']);
  assert.equal(one.status === 'compared' && one.learners, 5, 'a single answer counts no learner');
  const two = compare(p, [...ev, answer('f', 'w0', true, 4000, 300), answer('f', 'w1', true, 4001, 301)], [...L, 'f']);
  assert.equal(two.status === 'compared' && two.actualBp, 3333, 'two right answers do: 2 of 6 get it');
  // S2-R2-01: answers after the window's end change nothing
  const later = Array.from({ length: 40 }, (_, i) => answer(L[i % 5] ?? 'a', 'x' + String(i), true, 200_000 + i, 400 + i));
  assert.deepEqual(compare(p, [...ev, ...later], L), o, 'weeks of later practice do not move it');
});
