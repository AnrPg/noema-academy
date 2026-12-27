import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QaScope, QaTemplate } from '../../../../contracts/qa-exports.ts';
import { cohortMeasures, evaluationMeasures, graduateMeasures, median, registrationMeasures, resultsMeasures } from './measures.ts';
import { sha256Hex } from '../../../../kernel/bytes.ts';
import { buildPack, packFields, stableJson } from './pack.ts';

const T: QaTemplate = {
  id: 'test-board@1',
  version: '1.0.0',
  standard: { name: 'Test', version: '1', url: 'https://example.org' },
  title: { en: 'Test' },
  sections: [
    { id: 'A', title: { en: 'Numbers' } },
    { id: 'B', title: { en: 'Words' } },
  ],
  fields: [
    { key: 'a.active', section: 'A', measure: 'learners_active', required: true },
    { key: 'a.admitted', section: 'A', measure: 'learners_admitted', required: true },
    { key: 'a.graduates', section: 'A', measure: 'graduates', required: false },
    { key: 'a.grades', section: 'A', measure: 'grade_distribution', required: true },
    { key: 'b.policy', section: 'B', measure: 'manual', required: true },
  ],
};
const scope: QaScope = {
  tenantId: 'tn_abc123',
  programmeId: 'pg_000001',
  programmeCode: 'PHY',
  unitId: null,
  termIds: ['cp_term0001'],
  from: '2027-01-01',
  asOf: '2027-06-30',
  until: '2027-06-30T21:00:00.000Z',
  timeZone: 'Europe/Athens',
};
const member = (personId: string, from: number, until: number | null = null) => ({
  tenantId: 't',
  programmeId: 'p',
  personId,
  from,
  until,
  admittedBy: 's',
});

test('fields: a value, suppressed below five learners, or a gap with its reason; the gap check in the template’s order', () => {
  const people = ['a', 'b', 'c', 'd', 'e', 'f'].map((p, i) => member(p, i < 3 ? 10 : 100));
  const m = {
    ...cohortMeasures(people, 50, 1000),
    ...resultsMeasures(people.map((p, i) => ({ learnerId: p.personId, final: 4000 + i * 1000, passes: i > 0 }))),
  };
  assert.deepEqual(m.learners_active, { value: 6, learners: 6 });
  assert.deepEqual(m.learners_admitted, { value: 3, learners: 3 });
  const fields = packFields(T, m, new Set(['graduation.graduates']));
  assert.deepEqual(
    fields.map(f => [f.key, f.status, f.reason, f.value]),
    [
      ['a.active', 'ok', null, 6],
      ['a.admitted', 'suppressed', 'min_group', null],
      ['a.graduates', 'gap', 'switched_off', null],
      ['a.grades', 'ok', null, null],
      ['b.policy', 'gap', 'manual', null],
    ],
  );
  // small bins are merged with their neighbours: no bin holds 1 to 4 grades
  for (const b of fields[3]?.bins ?? []) assert.ok(b.count === 0 || b.count >= 5, JSON.stringify(fields[3]?.bins));
  assert.ok((fields[3]?.bins?.length ?? 0) > 0);
  const without = packFields(T, {}, new Set());
  assert.deepEqual(
    without.map(f => f.reason),
    ['no_data', 'no_data', 'no_data', 'no_data', 'manual'],
  );
});

test('the pack: the same input gives the same bytes; the manifest lists every file with its size and sha-256', () => {
  const m = cohortMeasures(
    ['a', 'b', 'c', 'd', 'e'].map(p => member(p, 10)),
    0,
    1000,
  );
  const one = buildPack(T, scope, packFields(T, m, new Set()));
  const two = buildPack(T, scope, packFields(T, { ...m }, new Set()));
  assert.equal(one.checksum, two.checksum);
  assert.deepEqual(one.files, two.files);
  assert.deepEqual(
    one.files.map(f => f.name),
    ['manifest.json', 'data.json', 'fields.csv', 'gaps.csv'],
  );
  assert.equal(one.checksum, sha256Hex(one.files[0]?.content ?? ''));
  for (const f of one.manifest.files) {
    const file = one.files.find(x => x.name === f.name);
    assert.equal(f.sha256, sha256Hex(file?.content ?? ''));
    assert.equal(f.bytes, new TextEncoder().encode(file?.content ?? '').length);
  }
  assert.deepEqual(one.manifest.counts, { fields: 5, ok: 2, suppressed: 0, gaps: 3 });
  assert.deepEqual(
    one.manifest.gaps.map(g => g.key),
    ['a.graduates', 'a.grades', 'b.policy'],
  );
  assert.match(one.files[2]?.content ?? '', /^section,key,measure,source,unit,learners,required,status,reason,value\r\n/);
  // another as-of day is another pack
  const later = buildPack(T, { ...scope, asOf: '2027-07-01' }, packFields(T, m, new Set()));
  assert.notEqual(later.checksum, one.checksum);
});

test('measures: registrations as of a day, evaluations shown, graduates and their time to degree', () => {
  const rec = (courseId: string, termId: string, from: number, until: number | null, completed: boolean) => ({
    courseId,
    code: courseId,
    ects: 6,
    classId: 'c',
    enrolmentId: `${courseId}${String(from)}`,
    termId,
    state: completed ? 'graduated' : 'active',
    completed,
    from,
    until,
  });
  const records = new Map([
    ['a', [rec('c1', 't1', 1, 5, true), rec('c2', 't1', 1, 50, true), rec('cX', 't1', 1, 5, true)]],
    ['b', [rec('c1', 't1', 1, 6, false), rec('c1', 't2', 1, 7, true)]],
  ]);
  const r = registrationMeasures(records, new Set(['c1', 'c2']), new Set(['t1']), 10, 2);
  assert.deepEqual(r.course_registrations, { value: 3, learners: 2 });
  assert.deepEqual(r.course_completion_rate, { value: 5000, learners: 2 }, 'c2 ended after the as-of instant: still running');
  assert.deepEqual(r.ects_earned_per_learner, { value: 3, learners: 2 });
  const q = [{ id: 'q1', kind: 'likert' as const, prompt: 'x', options: [], multiple: false, required: true }];
  const e = evaluationMeasures([
    { questions: q, answers: [4, 5, 5, 3, 4].map(v => ({ values: { q1: v } })) },
    { questions: q, answers: null },
  ]);
  assert.deepEqual(e.evaluations_held?.value, 2);
  assert.deepEqual(e.evaluations_shown?.value, 1);
  assert.deepEqual(e.evaluation_likert_mean, { value: 420, learners: 5 });
  const month = 86_400_000 * 30.4375;
  const g = graduateMeasures(
    [
      { personId: 'a', issuedAt: 48 * month },
      { personId: 'a', issuedAt: 50 * month },
      { personId: 'b', issuedAt: 40 * month },
    ],
    [member('a', 0), member('b', 2 * month)],
  );
  assert.deepEqual(g.graduates, { value: 2, learners: 2 });
  assert.deepEqual(g.time_to_degree_months, { value: 43, learners: 2 });
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([]), null);
});

test('stable JSON: keys sorted at every level, the same text for the same value', () => {
  assert.equal(stableJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } }), stableJson({ a: { c: null, d: [2, { y: 2, z: 1 }] }, b: 1 }));
  assert.match(stableJson({ b: 1, a: 2 }), /^\{\n {2}"a": 2,\n {2}"b": 1\n\}\n$/);
});

test('S1-22: a grade distribution counts each learner once — five finals of two learners are not a group of five', () => {
  // two learners with three and two sections in the 80–100 band, five more learners in the 40–60 band
  const finals = [
    ...[9000, 9100, 9200].map(final => ({ learnerId: 'p_a', final, passes: true })),
    ...[8500, 8600].map(final => ({ learnerId: 'p_b', final, passes: true })),
    ...['p_c', 'p_d', 'p_e', 'p_f', 'p_g'].map(learnerId => ({ learnerId, final: 5000, passes: true })),
  ];
  const bins = resultsMeasures(finals).grade_distribution?.value as { from: number; to: number; count: number }[];
  assert.equal(
    bins.reduce((s, b) => s + b.count, 0),
    7,
    'one count per learner',
  );
  assert.ok(
    bins.every(b => b.count === 0 || b.count >= 5),
    `no bin holds fewer than five learners: ${JSON.stringify(bins)}`,
  );
  assert.ok(!bins.some(b => b.from === 8000 && b.count > 0), 'the two learners at the top are merged into a bigger bin');
});
