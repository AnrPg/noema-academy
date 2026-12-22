/* The round's helps (exercise/helps.ts) and the Mistakes gym by pattern (screens/mistakes.ts): every hint's words come
   from the pack (the section, its hook or first paragraph, a flashcard or another exercise of the section), the solution
   is the card's reveal; the open mistakes group by the pattern on their learnable, the strongest first. */
import '../../../../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Exercise } from '../../domain/pack.ts';
import type { StudyApp } from '../app.ts';
import { hintView } from '../exercise/helps.ts';
import { patternGroups } from '../screens/mistakes.ts';

const ex = (id: string, lr: string, more: Partial<Exercise> = {}): Exercise => ({
  id,
  type: 'mcq',
  section: 's1',
  difficulty: 1,
  tags: [],
  lr,
  q: `Q ${id}`,
  explain: `E ${id}`,
  ...more,
});

function app(o: { flashcards?: unknown[]; hook?: string } = {}): StudyApp {
  const exercises = [ex('q1', 'L1'), ex('q2', 'L1'), ex('q3', 'L2'), ex('q4', 'L3')];
  const section = {
    id: 's1',
    title: 'Ohm’s law',
    ...(o.hook !== undefined ? { hook: o.hook } : {}),
    blocks: [{ t: 'p', text: 'Current is voltage over resistance.' }],
  };
  const chapter = {
    id: 'ch1',
    sections: [section],
    exercises,
    flashcards: o.flashcards ?? [],
    map: {
      learnables: [
        { id: 'L1', goal: 'Use Ohm’s law' },
        { id: 'L2', goal: 'Tell current from voltage' },
      ],
    },
  };
  return {
    t: (k: string, p?: Record<string, unknown>) => (p ? `${k}${JSON.stringify(p)}` : k),
    nf: (n: number) => String(n),
    course: {
      chapters: [chapter],
      section: (id: string) => (id === 's1' ? section : undefined),
      chapterOf: () => chapter,
    },
  } as unknown as StudyApp;
}

test('the hint ladder speaks with the pack’s own words', () => {
  const a = app({ hook: 'One law, three quantities.', flashcards: [{ q: 'R = ?', a: 'V / I', section: 's1' }] });
  const q1 = ex('q1', 'L1');
  assert.equal(hintView(a, q1, 1, 'notice')?.body, 'engine.hint.noticeBody');
  assert.equal(hintView(a, q1, 2, 'element')?.body, 'engine.hint.elementBody{"section":"Ohm’s law"}');
  assert.equal(hintView(a, q1, 3, 'principle')?.body, 'One law, three quantities.');
  assert.deepEqual(hintView(a, q1, 4, 'worked_example'), {
    level: 4,
    form: 'worked_example',
    label: 'engine.hint.example',
    body: 'R = ?',
    more: 'V / I',
  });
  assert.equal(hintView(a, q1, 5, 'solution'), null, 'the solution is the card’s reveal');
});

test('without a hook or a flashcard: the first paragraph, then another exercise of the section with its explanation', () => {
  const a = app();
  const q1 = ex('q1', 'L1');
  assert.equal(hintView(a, q1, 3, 'principle')?.body, 'Current is voltage over resistance.');
  const w = hintView(a, q1, 4, 'worked_example');
  assert.ok(w);
  assert.equal(w.body, 'Q q2');
  assert.equal(w.more, 'E q2');
});

test('the gym by pattern: strongest first, a confusion takes its neighbour’s mistakes, each mistake once, empty patterns left out', () => {
  const a = app();
  const list = [ex('q1', 'L1'), ex('q3', 'L2'), ex('q4', 'L3')];
  const groups = patternGroups(a, list, [
    { id: 'h1', kind: 'gap', learnable: 'L2', target: 'L2', support: 'weak' },
    { id: 'h2', kind: 'interference', learnable: 'L1', target: 'L2', support: 'strong' },
    { id: 'h3', kind: 'slip', learnable: 'L9', target: 'L9', support: 'moderate' },
  ]);
  assert.deepEqual(
    groups.map(g => [g.pattern.id, g.label, g.exercises.map(e => e.id)]),
    [['h2', 'Use Ohm’s law', ['q1', 'q3']]],
  );
});

test('an exercise without a learnable is its own unit, as in the diagnosis: named by its question', () => {
  const a = app();
  const lone: Exercise = { id: 'q9', type: 'mcq', section: 's1', difficulty: 1, tags: [], q: 'Which **law** links voltage and current?' };
  const groups = patternGroups(a, [lone], [{ id: 'h9', kind: 'gap', learnable: 'q9', target: 'q9', support: 'moderate' }]);
  assert.deepEqual(
    groups.map(g => [g.label, g.exercises.map(e => e.id)]),
    [['Which **law** links voltage and current?', ['q9']]],
  );
});
