import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ClassroomScenario, PracticumScenario, Text } from '../../contracts/tdev.ts';
import { classroomEngine } from './classroom.ts';
import { practicumEngine, WEEKS } from './practicum.ts';
import { evenness, scoreAgainst } from './reference.ts';

const t = (en: string): Text => ({ en, el: en, ru: en, de: en, fr: en });
const move = (id: string, kind: ClassroomScenario['moves'][number]['kind']) => ({
  id,
  kind,
  text: t(id),
  terms: ['group-work'],
  why: t(id),
});
const segs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `g${String(i)}`,
    text: t(`segment ${String(i)}`),
    demand: 2,
    reading: i === 3,
    disturbance: i === 1 ? 15 : 0,
  }));

const klass: ClassroomScenario = {
  id: 'test-class',
  version: '1.0.0',
  engine: 'classroom@1',
  audience: 'class',
  title: t('A class'),
  summary: t('A class'),
  terms: ['group-work'],
  minutes: 20,
  size: { min: 20, max: 25 },
  spread: 'mixed',
  chatty: 40,
  segments: segs(8),
  right: t('right'),
  misconceptions: [{ id: 'wrong-idea', share: 30, text: t('a wrong idea'), answer: t('the wrong answer') }],
  needs: [{ id: 'reading', kind: 'reading', share: 10, text: t('reading') }],
  moves: [
    move('explain', 'explain'),
    move('boards', 'whiteboards'),
    move('reteach', 'reteach'),
    move('pair', 'think-pair-share'),
    move('roles', 'group-roles'),
    move('tiered', 'tiered'),
    move('cold', 'cold-call'),
    move('near', 'proximity'),
    move('signal', 'nonverbal'),
    move('reset', 'reset'),
  ],
};

test('classroom@1: the seed makes a class of 20–25 at tables of four; the view never shows a hidden trait', () => {
  const sizes = new Set<number>();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const v = classroomEngine.view(klass, null, seed, [], 'en') as unknown as {
      room: { seats: Record<string, unknown>[]; tables: { seats: string[] }[] };
    };
    sizes.add(v.room.seats.length);
    assert.ok(v.room.seats.length >= 20 && v.room.seats.length <= 25);
    assert.ok(v.room.tables.every(x => x.seats.length <= 4));
    for (const s of v.room.seats) assert.deepEqual(Object.keys(s).sort(), ['answer', 'hand', 'id', 'onTask', 'table', 'talking']);
    const said = JSON.stringify(v);
    for (const hidden of ['prior', 'pace', 'attention', 'misconception', 'buddy', 'wrong-idea', 'knowledge'])
      assert.ok(!said.includes(hidden), hidden);
  }
  assert.ok(sizes.size > 1, 'other seeds, other sizes');
});

test('classroom@1: a move with a target names a seat or a table of this class; one without takes none', () => {
  assert.deepEqual(classroomEngine.check(klass, null, 3, ['cold']), { rule: 'target' });
  assert.deepEqual(classroomEngine.check(klass, null, 3, ['explain--s01']), { rule: 'target' });
  assert.deepEqual(classroomEngine.check(klass, null, 3, ['cold--s99']), { rule: 'target' });
  assert.deepEqual(classroomEngine.check(klass, null, 3, ['near--t9']), { rule: 'target' });
  assert.equal(classroomEngine.check(klass, null, 3, ['cold--s01', 'near--t1', 'signal--s02']), null);
  assert.deepEqual(classroomEngine.check(klass, null, 3, ['nope']), { rule: 'unknown_option' });
  assert.deepEqual(classroomEngine.check(klass, null, 3, Array(9).fill('explain')), { rule: 'finished' });
});

test('classroom@1: misconceptions show only after a check; one never checked shows at the exit ticket', () => {
  const seed = 11;
  const lecture = Array(8).fill('explain') as string[];
  const views = lecture.map(
    (_, k) =>
      classroomEngine.view(klass, null, seed, lecture.slice(0, k + 1), 'en') as unknown as { room: { seats: { answer: unknown }[] } },
  );
  assert.ok(
    views.every(v => v.room.seats.every(s => s.answer === null)),
    'no check: no answer is ever seen',
  );
  const d = classroomEngine.debrief(klass, null, seed, lecture, null, 'en') as {
    exitTicket: { hiddenUntilExit: number };
    learners: { misconception: unknown; surfacedAt: unknown }[];
  };
  assert.ok(
    d.learners.some(l => l.misconception !== null),
    'the class holds misconceptions',
  );
  assert.ok(d.exitTicket.hiddenUntilExit > 0, 'and they show at the exit ticket');
  const checked = ['explain', 'boards'];
  const v = classroomEngine.view(klass, null, seed, checked, 'en') as unknown as {
    room: { seats: { answer: { kind: string; text: string | null } | null }[] };
  };
  assert.ok(
    v.room.seats.some(s => s.answer?.kind === 'wrong' && s.answer.text === 'the wrong answer'),
    'after mini-whiteboards the wrong answers are on the boards',
  );
});

test('classroom@1: same seed and actions, the same run; scores 0 … 10 000 against the reference plays', () => {
  const plan = ['explain', 'boards', 'reteach', 'pair', 'boards', 'tiered', 'roles', 'cold--s03'];
  const a = classroomEngine.result(klass, null, 5, plan, null);
  const b = classroomEngine.result(klass, null, 5, plan, null);
  assert.deepEqual(a, b);
  assert.ok(a && !('rule' in a));
  assert.deepEqual(Object.keys(a.criteria).sort(), ['climate', 'learning', 'participation', 'time_on_task']);
  assert.ok(Object.values(a.criteria).every(x => x >= 0 && x <= 10_000));
  assert.equal(classroomEngine.result(klass, null, 5, plan.slice(0, 7), null), null, 'not over until the last segment');
  const lecture = classroomEngine.result(klass, null, 5, Array(8).fill('explain'), null);
  assert.ok(lecture && !('rule' in lecture) && a.total > lecture.total, 'a lesson that checks and acts on it beats a lecture');
  const d = classroomEngine.debrief(klass, null, 5, plan, null, 'en') as {
    references: { id: string }[];
    segments: { effects: { code: string; terms: string[] }[] }[];
  };
  assert.deepEqual(
    d.references.map(r => r.id),
    ['lecture', 'groups', 'reference'],
  );
  assert.ok(d.segments[1]?.effects.some(e => e.code === 'surfaced' && e.terms.includes('assessment-for-learning')));
});

const term: PracticumScenario = {
  id: 'test-term',
  version: '1.0.0',
  engine: 'practicum@1',
  audience: 'tutor',
  title: t('A term'),
  summary: t('A term'),
  terms: ['spacing-effect'],
  minutes: 30,
  units: 8,
  learners: ['a', 'b', 'c'].map(id => ({
    id,
    name: t(id),
    history: t(`${id} before`),
    capacity: 90,
    difficulty: 5,
    hidden: [
      { kind: 'shifts' as const, chance: 100, text: t('shifts in weeks {weeks}') },
      { kind: 'misconception' as const, chance: 100, text: t('a wrong rule') },
    ],
  })),
  questions: [
    { id: 'week', kind: 'shifts', text: t('your week?'), reply: t('as usual') },
    { id: 'how', kind: 'misconception', text: t('how?'), reply: t('by the rule') },
  ],
};
const all = (p: string) => [p, p, p].join('-');

test('practicum@1: one week is one plan for the three learners, checked', () => {
  assert.equal(practicumEngine.check(term, null, 1, [all('ne1')]), null);
  assert.deepEqual(practicumEngine.check(term, null, 1, ['ne1-ne1']), { rule: 'plan' });
  assert.deepEqual(practicumEngine.check(term, null, 1, [all('xe0')]), { rule: 'plan' }, 'rest has no feedback');
  assert.deepEqual(practicumEngine.check(term, null, 1, [all('ne3')]), { rule: 'question' });
  assert.deepEqual(practicumEngine.check(term, null, 1, Array(WEEKS + 1).fill(all('rc0'))), { rule: 'finished' });
});

test('practicum@1: hidden information is found only by asking; the view never shows it before', () => {
  const quiet = practicumEngine.view(term, null, 2, Array(3).fill(all('nc0')), 'en');
  assert.ok(!JSON.stringify(quiet).includes('shifts in weeks'), 'not asked: not shown');
  const asked = practicumEngine.view(term, null, 2, [all('nc1'), all('nc2')], 'en') as unknown as {
    learners: { found: { kind: string; text: string }[] }[];
  };
  assert.deepEqual(asked.learners[0]?.found.map(f => f.kind) ?? [], ['shifts', 'misconception']);
  assert.match(asked.learners[0]?.found[0]?.text ?? '', /^shifts in weeks \d/);
});

test('practicum@1: consequences come late, and acting on what was found scores', () => {
  const plain = Array(WEEKS).fill(all('nv0'));
  const v = practicumEngine.view(term, null, 4, plain.slice(0, 2), 'en') as unknown as { learners: { log: { check: unknown }[] }[] };
  assert.ok(
    v.learners[0]?.log.every(w => w.check === null),
    'no retention check before week 3',
  );
  const careful = Array.from({ length: WEEKS }, (_, w) => all(`${['n', 'r', 'n', 's'][w % 4] ?? 'n'}e${w < 2 ? String(w + 1) : '0'}`));
  const a = practicumEngine.result(term, null, 4, plain, null);
  const b = practicumEngine.result(term, null, 4, careful, null);
  assert.ok(a && b && !('rule' in a) && !('rule' in b));
  assert.deepEqual(Object.keys(b.criteria).sort(), ['hidden', 'progress', 'retention', 'workload']);
  assert.ok(b.criteria['hidden']! > a.criteria['hidden']!, 'asking and acting finds the hidden information');
  assert.ok(b.criteria['retention']! > a.criteria['retention']!, 'retrieval and spaced review keep more');
  assert.deepEqual(practicumEngine.result(term, null, 4, careful, null), b, 'and replays the same');
  const d = practicumEngine.debrief(term, null, 4, careful, null, 'en') as {
    learners: { hidden: { used: boolean }[]; model: { shiftWeeks: number[] } }[];
  };
  assert.ok(d.learners.every(l => l.model.shiftWeeks.length > 0));
  assert.ok(
    d.learners.every(l => l.hidden.some(h => h.used)),
    'the misconception was put right with elaborated feedback once found',
  );
});

test('scoring against references: worst 0, best 10 000, beyond the best still 10 000; evenness of participation', () => {
  const r = scoreAgainst(['x', 'y'], { x: 0.5, y: null }, [
    { x: 0.2, y: 0.1 },
    { x: 0.4, y: 0.9 },
  ]);
  assert.deepEqual(r.result, { criteria: { x: 10_000 }, total: 10_000 });
  assert.equal(scoreAgainst(['x'], { x: 0.3 }, [{ x: 0.2 }, { x: 0.4 }]).result.criteria['x'], 5000);
  assert.equal(evenness([1, 1, 1, 1]), 1);
  assert.ok(evenness([4, 0, 0, 0]) < 0.3);
  assert.equal(evenness([0, 0]), 0);
});
