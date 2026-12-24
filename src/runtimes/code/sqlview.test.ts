import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ident, planHint, planTree } from './sqlview.ts';

// rows as SQLite 3.49 (sql.js 1.13.0) gives them: (id, parent, notused, detail), notused dropped
const row = (id: number, parent: number, detail: string): { id: number; parent: number; detail: string } => ({ id, parent, detail });

test('planTree: a flat plan stays flat, in order', () => {
  const t = planTree([
    row(9, 0, 'SCAN s'),
    row(13, 0, 'SEARCH g USING INDEX idx_grades_student (student_id=?)'),
    row(48, 0, 'USE TEMP B-TREE FOR ORDER BY'),
  ]);
  assert.deepEqual(
    t.map(n => n.detail),
    ['SCAN s', 'SEARCH g USING INDEX idx_grades_student (student_id=?)', 'USE TEMP B-TREE FOR ORDER BY'],
  );
  assert.ok(t.every(n => n.children.length === 0));
});

test('planTree: children hang under their parent, nested', () => {
  const t = planTree([
    row(1, 0, 'COMPOUND QUERY'),
    row(2, 1, 'LEFT-MOST SUBQUERY'),
    row(5, 2, 'SCAN students'),
    row(11, 1, 'UNION USING TEMP B-TREE'),
    row(13, 11, 'SCAN grades'),
  ]);
  assert.equal(t.length, 1);
  const root = t[0];
  assert.ok(root);
  assert.equal(root.detail, 'COMPOUND QUERY');
  assert.deepEqual(
    root.children.map(c => c.detail),
    ['LEFT-MOST SUBQUERY', 'UNION USING TEMP B-TREE'],
  );
  assert.equal(root.children[0]?.children[0]?.detail, 'SCAN students');
  assert.equal(root.children[1]?.children[0]?.detail, 'SCAN grades');
});

test('planTree: a parent that is not in the plan (or the row itself) makes a root; nothing is lost', () => {
  const t = planTree([row(4, 99, 'SCAN a'), row(5, 5, 'SCAN b'), row(6, 4, 'SCAN c')]);
  assert.deepEqual(
    t.map(n => n.detail),
    ['SCAN a', 'SCAN b'],
  );
  assert.equal(t[0]?.children[0]?.detail, 'SCAN c');
  assert.deepEqual(planTree([]), []);
});

test('planHint: SCAN reads every row; with an alias and the older TABLE wording', () => {
  assert.deepEqual(planHint('SCAN students'), { kind: 'scan', key: 'scan', vars: { table: 'students' } });
  assert.deepEqual(planHint('SCAN s'), { kind: 'scan', key: 'scan', vars: { table: 's' } });
  assert.deepEqual(planHint('SCAN TABLE students AS s'), { kind: 'scan', key: 'scan', vars: { table: 's' } });
  assert.equal(planHint('SCAN grades USING INDEX idx_g').key, 'scanIndex');
  assert.deepEqual(planHint('SCAN grades USING COVERING INDEX idx_g'), {
    kind: 'index',
    key: 'scanCovering',
    vars: { table: 'grades', index: 'idx_g' },
  });
  assert.equal(planHint('SCAN CONSTANT ROW').key, 'constant');
});

test('planHint: SEARCH jumps by an index, the rowid, or an automatic index', () => {
  assert.deepEqual(planHint('SEARCH g USING INDEX idx_grades_student (student_id=?)'), {
    kind: 'index',
    key: 'searchIndex',
    vars: { table: 'g', index: 'idx_grades_student' },
  });
  assert.equal(planHint('SEARCH g USING COVERING INDEX ix (a=? AND b>?)').key, 'searchCovering');
  assert.deepEqual(planHint('SEARCH students USING INTEGER PRIMARY KEY (rowid=?)'), {
    kind: 'index',
    key: 'searchRowid',
    vars: { table: 'students' },
  });
  assert.deepEqual(planHint('SEARCH t2 USING AUTOMATIC COVERING INDEX (student_id=?)'), {
    kind: 'scan',
    key: 'autoIndex',
    vars: { table: 't2' },
  });
  assert.equal(planHint('SEARCH TABLE grades AS g USING INDEX ix (a=?)').vars.table, 'g');
});

test('planHint: temporary B-trees sort', () => {
  assert.equal(planHint('USE TEMP B-TREE FOR ORDER BY').key, 'sortOrder');
  assert.equal(planHint('USE TEMP B-TREE FOR GROUP BY').key, 'sortGroup');
  assert.equal(planHint('USE TEMP B-TREE FOR DISTINCT').key, 'sortDistinct');
  assert.equal(planHint('USE TEMP B-TREE FOR RIGHT PART OF ORDER BY').key, 'sortPartOrder');
  assert.equal(planHint('USE TEMP B-TREE FOR LAST TERM OF ORDER BY').key, 'sortPartOrder');
  assert.equal(planHint('USE TEMP B-TREE FOR ORDER BY').kind, 'sort');
});

test('planHint: subqueries, compound queries and the rest', () => {
  assert.equal(planHint('SCALAR SUBQUERY 1').key, 'subScalar');
  assert.equal(planHint('CORRELATED SCALAR SUBQUERY 1').key, 'subCorrelated');
  assert.equal(planHint('LIST SUBQUERY 1').key, 'subList');
  assert.deepEqual(planHint('MATERIALIZE t'), { kind: 'sub', key: 'materialize', vars: { name: 't' } });
  assert.deepEqual(planHint('CO-ROUTINE sub'), { kind: 'sub', key: 'coroutine', vars: { name: 'sub' } });
  assert.equal(planHint('COMPOUND QUERY').key, 'compound');
  assert.equal(planHint('UNION USING TEMP B-TREE').key, 'compoundPart');
  assert.equal(planHint('LEFT-MOST SUBQUERY').key, 'compoundPart');
  assert.equal(planHint('MULTI-INDEX OR').key, 'multiIndex');
  assert.deepEqual(planHint('BLOOM FILTER ON t2 (student_id=?)'), { kind: 'other', key: 'bloom', vars: { table: 't2' } });
  assert.equal(planHint('CREATE BLOOM FILTER').key, 'bloomBuild');
  assert.deepEqual(planHint('SOMETHING NEW IN 3.60'), { kind: 'other', vars: {} });
});

test('ident: plain words as they are, others quoted', () => {
  assert.equal(ident('students'), 'students');
  assert.equal(ident('_a1'), '_a1');
  assert.equal(ident('order items'), '"order items"');
  assert.equal(ident('a"b'), '"a""b"');
  assert.equal(ident('1st'), '"1st"');
});
