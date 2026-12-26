import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReportTable } from '../../../contracts/school-reports.ts';
import { csvField, oneRosterResults, reportCsv, reportSheet, sha256Hex } from './export-formats.ts';

const table: ReportTable = {
  kind: 'results',
  unitId: null,
  termId: 'cp_t1',
  from: '2027-01-11',
  to: '2027-03-31',
  minGroup: 5,
  columns: [
    { key: 'learners', unit: 'count', learners: false },
    { key: 'mean', unit: 'bp', learners: true },
  ],
  rows: [
    {
      level: 'school',
      id: null,
      parentId: null,
      label: 'School',
      learners: 9,
      cells: { learners: 9, mean: 7000 },
      suppressed: [],
      distribution: [{ from: 0, to: 10_001, count: 9 }],
    },
    {
      level: 'class',
      id: 'cl_1',
      parentId: null,
      label: '=HYPERLINK("x")',
      learners: 3,
      cells: { learners: 3, mean: null },
      suppressed: ['mean'],
    },
  ],
};

test('a report as CSV: a header of keys, suppressed cells empty and named, no formula runs', () => {
  const c = reportCsv(table);
  const lines = c.content.trimEnd().split('\r\n');
  assert.equal(lines[0], 'level,id,parentId,label,learners,mean,suppressed');
  assert.equal(lines[1], 'school,,,School,9,7000,');
  assert.equal(lines[2], `class,cl_1,,"'=HYPERLINK(""x"")",3,,mean`);
  assert.equal(c.rows, 2);
  assert.equal(csvField('-1'), "'-1");
  assert.equal(csvField(-1), '-1', 'a number stays a number');
});

test('a report as rows for a spreadsheet, with its distributions apart', () => {
  const s = reportSheet(table);
  assert.equal(s.sheet.format, 'noema.sheet.v1');
  assert.equal(s.sheet.sheets.length, 2);
  assert.deepEqual(s.sheet.sheets[1]?.rows, [[null, 0, 10_000, 9]]);
});

test('OneRoster 1.2 results: sourcedIds, scores and dates only', async () => {
  const out = oneRosterResults({
    classId: 'cl_1',
    classSourcedId: 'SIS-C1',
    learnerSourcedId: l => (l === 'u_a' ? 'SIS-A' : l),
    categories: [{ key: 'tests', name: 'Tests' }],
    assignmentTitles: new Map([['as_1', 'Fractions']]),
    entries: [
      {
        entryId: 'ge_1',
        learnerId: 'u_a',
        category: 'tests',
        score: 8250,
        assignmentId: 'as_1',
        takenAt: Date.UTC(2027, 0, 20),
        recordedAt: Date.UTC(2027, 0, 21),
      },
      {
        entryId: 'ge_2',
        learnerId: 'u_b',
        category: 'tests',
        score: 6000,
        assignmentId: null,
        takenAt: Date.UTC(2027, 0, 22),
        recordedAt: Date.UTC(2027, 0, 22),
      },
    ],
  });
  assert.deepEqual(
    out.files.map(f => f.name),
    ['categories.csv', 'lineItems.csv', 'results.csv'],
  );
  const results = out.files[2]?.content ?? '';
  assert.match(results, /SIS-C1-li-as_1,SIS-A,fully graded,82\.50,2027-01-20/);
  assert.match(results, /SIS-C1-li-tests-2027-01-22,u_b,fully graded,60\.00/);
  assert.match(out.files[1]?.content ?? '', /Fractions/);
  assert.equal(out.rows, 2);
  assert.match(await sha256Hex('abc'), /^ba7816bf/);
});
