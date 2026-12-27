/** The logic of phase 4's "Grades & reports" screens (src/features/analytics/ui, src/features/gradebook/ui): the views
 *  of an address, a form's fields, a report cell's words, an export's file, a learner's answers, the periods of the
 *  progress reports, normalisation's parameters and the portfolio's filters. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { field, viewOf } from './inst-p4.ts';
import { cellText } from './inst-school.ts';
import { fileOf } from './inst-exports.ts';
import { answersOf } from './inst-evaluations.ts';
import { persisting, type Misconception } from './inst-learning.ts';
import { periodsOf } from '../../gradebook/ui/inst-reports.ts';
import { paramsOf } from '../../gradebook/ui/inst-normalise.ts';
import { filterPieces } from '../../gradebook/ui/inst-portfolio.ts';

test('a view of the address: one of the screen’s, else its first (the chosen option)', () => {
  assert.equal(viewOf({ view: 'heatmap' }, ['coverage', 'heatmap', 'trend']), 'heatmap');
  assert.equal(viewOf({ view: 'nope' }, ['coverage', 'heatmap']), 'coverage');
  assert.equal(viewOf({}, ['cards', 'list']), 'cards');
});

test('a form’s text field: its text, else empty (absent or a file)', () => {
  const f = { get: (n: string) => ({ a: 'x', b: null, c: { size: 1 } })[n] ?? null } as unknown as FormData;
  assert.equal(field(f, 'a'), 'x');
  assert.equal(field(f, 'b'), '');
  assert.equal(field(f, 'c'), '');
});

test('a report cell in words: counts, basis points as a percent, minutes, days; null and the wrong type not shown', () => {
  const f = {
    number: (n: number) => `#${String(n)}`,
    percent: (n: number) => `${String(Math.round(n * 100))}%`,
    date: (x: string) => `d:${x}`,
  };
  const min = (n: number) => `${String(n)} min`;
  assert.equal(cellText(f, 'count', 12, min), '#12');
  assert.equal(cellText(f, 'bp', 8_250, min), '83%');
  assert.equal(cellText(f, 'minutes', 45, min), '45 min');
  assert.equal(cellText(f, 'day', '2027-02-01', min), 'd:2027-02-01');
  assert.equal(cellText(f, 'count', null, min), null);
  assert.equal(cellText(f, 'count', '3', min), null);
});

test('an export’s file: its kind and day in the name, CSV or JSON by what came back', () => {
  assert.deepEqual(fileOf('attendance', '2027-02-01T09:00:00Z', { content: 'a,b' }), {
    name: 'attendance-2027-02-01.csv',
    mime: 'text/csv',
    content: 'a,b',
  });
  assert.equal(fileOf('xapi', '2027-02-01T09:00:00Z', { content: '[]', mediaType: 'application/json' }).name, 'xapi-2027-02-01.json');
  assert.equal(fileOf('results', '2027-02-01', { sheet: { rows: [] } }).mime, 'application/json');
  const many = fileOf('oneroster', '2027-02-01', {
    files: [
      { name: 'a.csv', content: '1' },
      { name: 'b.csv', content: '2' },
    ],
  });
  assert.equal(many.content, '# a.csv\n1\n# b.csv\n2');
});

test('a learner’s answers: Likert as a number, a choice’s index, several picks, text trimmed; blanks left out', () => {
  const qs = [
    { id: 'q1', kind: 'likert', prompt: '', options: [], multiple: false, required: true },
    { id: 'q2', kind: 'choice', prompt: '', options: ['a', 'b'], multiple: false, required: true },
    { id: 'q3', kind: 'choice', prompt: '', options: ['a', 'b', 'c'], multiple: true, required: false },
    { id: 'q4', kind: 'text', prompt: '', options: [], multiple: false, required: false },
    { id: 'q5', kind: 'text', prompt: '', options: [], multiple: false, required: false },
  ] as const;
  const v: Record<string, string[]> = { q1: ['4'], q2: ['1'], q3: ['0', '2'], q4: ['  More examples '], q5: ['  '] };
  const form = { get: (n: string) => v[n]?.[0] ?? null, getAll: (n: string) => v[n] ?? [] };
  assert.deepEqual(answersOf(qs as never, form), { q1: 4, q2: 1, q3: [0, 2], q4: 'More examples' });
});

test('the periods of the progress reports: each once, the newest first', () => {
  const p = (label: string, from: string, to: string) => ({ period: { label, from, to } });
  const out = periodsOf([
    p('Autumn', '2026-09-01', '2026-12-20'),
    p('Spring', '2027-01-08', '2027-04-10'),
    p('Autumn', '2026-09-01', '2026-12-20'),
  ]);
  assert.deepEqual(
    out.map(x => x.label),
    ['Spring', 'Autumn'],
  );
});

test('normalisation’s parameters: percent of full marks in basis points, the curves’ defaults, IRT needs an exam', () => {
  assert.deepEqual(paramsOf('z', { mean: '60', spread: '15' }), { mean: 6000, spread: 1500 });
  assert.deepEqual(paramsOf('t', {}), {});
  assert.deepEqual(paramsOf('curve_add', {}), { curve: 'add', points: 500 });
  assert.deepEqual(paramsOf('curve_top', { top: '90' }), { curve: 'top', top: 9000 });
  assert.equal(paramsOf('irt_rasch', {}), null);
  assert.deepEqual(paramsOf('irt_2pl', { exam: 'ex_1' }), { model: '2pl', examId: 'ex_1' });
  assert.equal(paramsOf('nope', {}), null);
});

test('the portfolio’s filters: by kind, starred only, the newest first', () => {
  const piece = (id: string, kind: string, takenAt: string, starred = false) => ({ id, kind, takenAt, starred }) as never;
  const all = [piece('a', 'project', '2027-01-02'), piece('b', 'work', '2027-01-05', true), piece('c', 'project', '2027-01-09', true)];
  assert.deepEqual(
    filterPieces(all, '', false).map((p: { id: string }) => p.id),
    ['c', 'b', 'a'],
  );
  assert.deepEqual(
    filterPieces(all, 'project', false).map((p: { id: string }) => p.id),
    ['c', 'a'],
  );
  assert.deepEqual(
    filterPieces(all, '', true).map((p: { id: string }) => p.id),
    ['c', 'b'],
  );
});

test('the misconceptions that persist: none still is left out, fewer than five still is kept after the shares, held back last', () => {
  const rows = persisting([
    { code: 'a', seen: 10, classes: 2, still: 0, stillShare: 0 },
    { code: 'b', seen: 12, classes: 1, stillFew: true },
    { code: 'c', hidden: 'few_learners' },
    { code: 'd', seen: 20, classes: 3, still: 6, stillShare: 3000 },
  ] as Misconception[]);
  assert.deepEqual(
    rows.map(m => m.code),
    ['d', 'b', 'c'],
  );
});
