import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { BADGE_CRITERIA, DAY_MS, OVERALL, type StudyEntry, type UnitState } from '../../../contracts/tdev-community.ts';
import type { Simulation } from '../../../contracts/tdev.ts';
import { changedRecords, dueUnits, foldProgress, reviewSteps, sameJson } from './progress.ts';
import { RUBRIC_FILE, notesProblem, rubricProblems } from './observation.ts';
import { badgeCredential } from './badges.ts';
import { subjectKey, subjectLabel } from './groups.ts';
import { SCENARIOS } from './scenarios.ts';

const D0 = Date.UTC(2027, 0, 4, 15); // a Monday afternoon
const study = (id: string, kind: StudyEntry['kind'], at: number, unit = 'wait-time'): StudyEntry => ({
  id,
  tenantId: 'tn_x',
  personId: 't',
  unit,
  kind,
  at,
});
const day = (n: number, h = 9) => Date.UTC(2027, 0, 4 + n, h);

test('the spaced review: due 1, 3, 7, 16 and 35 days after learning, at the start of each UTC day', () => {
  const steps = reviewSteps(D0, []);
  assert.deepEqual(
    steps.map(s => s.dueAt),
    [day(1, 0), null, null, null, null],
    'only the next step has a due day',
  );
  const onTime = reviewSteps(
    D0,
    [1, 3, 7, 16, 35].map((n, k) => study(`tst_r${String(k)}`, 'reviewed', day(n))),
  );
  assert.deepEqual(
    onTime.map(s => [s.day, s.dueAt, s.doneAt !== null]),
    [1, 3, 7, 16, 35].map(n => [n, day(n, 0), true]),
  );
  // early reviews do no step; a late one keeps the gap to the next
  const late = reviewSteps(D0, [study('tst_a', 'reviewed', D0 + 3_600_000), study('tst_b', 'reviewed', day(4))]);
  assert.equal(late[0]?.studyId, 'tst_b', 'a review before its day does no step');
  assert.equal(late[1]?.dueAt, day(4, 0) + 2 * DAY_MS, 'the next step keeps its gap (3 − 1 days) from the late one');
});

const run = (id: string, scenarioId: string, seed: number, at: number): Simulation => ({
  id,
  tenantId: 'tn_x',
  personId: 't',
  rehearsalId: null,
  scenarioId,
  scenarioVersion: SCENARIOS.find(s => s.id === scenarioId)?.version ?? '1.0.0',
  engine: 'dialogue@1',
  seed,
  actions: ['x'],
  status: 'completed',
  result: { criteria: {}, total: 5000 },
  startedAt: at,
  updatedAt: at,
  completedAt: at,
  revision: 2,
});

test('progress records: one count per scenario and seed; learned, practised, reviewed; badge criteria; a new engine recomputes', () => {
  const sc = SCENARIOS.find(s => s.terms.includes('wait-time'));
  assert.ok(sc);
  const sims = [run('sim_aaaaaa1', sc.id, 7, D0), run('sim_aaaaaa2', sc.id, 7, D0 + 1), run('sim_aaaaaa3', sc.id, 8, D0 + 2)];
  const studies = [study('tst_l', 'learned', D0), study('tst_r', 'reviewed', day(1))];
  const base = { tenantId: 'tn_x', personId: 't', sims, scenarios: SCENARIOS, studies, plans: [], current: [] };
  const drafts = foldProgress(base);
  assert.equal(drafts[0]?.unit, OVERALL);
  const unit = drafts.find(r => r.unit === 'wait-time');
  assert.ok(unit);
  const s = unit.state as UnitState;
  assert.equal(s.practised, 2, 'the same scenario and seed count once');
  assert.deepEqual(unit.sources.runs, ['sim_aaaaaa1', 'sim_aaaaaa3']);
  assert.equal(s.reviewed, 1);
  assert.equal(s.badgeReady, true);
  assert.equal(s.nextReviewAt, day(3, 0));
  const kept = drafts.map((dr, k) => ({ ...dr, id: `tpr_${String(k).padStart(6, '0')}`, computedAt: D0 }));
  assert.deepEqual(changedRecords(foldProgress({ ...base, current: kept }), kept), [], 'the same sources: nothing to write');
  // as PostgreSQL's jsonb gives them back: the keys of every object in another order (review R1-02)
  const reorder = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(reorder)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .reverse()
              .map(([k, x]) => [k, reorder(x)]),
          )
        : v;
  const stored = kept.map(r => ({ ...r, state: reorder(r.state) as typeof r.state, sources: reorder(r.sources) as typeof r.sources }));
  assert.notEqual(JSON.stringify(stored[1]?.state), JSON.stringify(kept[1]?.state), 'the keys are in another order');
  assert.deepEqual(changedRecords(foldProgress({ ...base, current: stored }), stored), [], 'read back from jsonb: nothing to write');
  assert.ok(sameJson({ runs: [1, 2], plans: null, studies: [0, 0] }, { plans: null, studies: [0, 0], runs: [1, 2] }));
  assert.ok(!sameJson({ runs: [1, 2] }, { runs: [2, 1] }), 'the order of an array counts');
  assert.equal(
    changedRecords(foldProgress({ ...base, current: kept, engine: 'tdev-progress@2' }), kept).length,
    kept.length,
    'a new engine: all',
  );
  assert.deepEqual(
    dueUnits(kept, day(3, 1)).map(x => x.unit),
    ['wait-time'],
  );
  assert.deepEqual(dueUnits(kept, day(2)), []);
});

test('the common rubric is sound in five languages with catalogue terms; an answer is one note per criterion of its focus', () => {
  const release = JSON.parse(readFileSync(new URL('../../../../library/pedagogy/1.3.0.json', import.meta.url), 'utf8')) as {
    terms: { id: string }[];
  };
  assert.deepEqual(rubricProblems(RUBRIC_FILE, new Set(release.terms.map(t => t.id))), []);
  const o = {
    id: 'tob_x',
    tenantId: 'tn_x',
    personId: 't',
    observerId: 'u',
    kind: 'peer' as const,
    classId: null,
    lessonAt: null,
    classTitle: null,
    planTitle: null,
    planId: null,
    focus: ['feedback'],
    rubric: 'common',
    rubricVersion: RUBRIC_FILE.version,
    status: 'requested' as const,
    notes: [],
    comment: null,
    requestedAt: 0,
    answeredAt: null,
    revision: 1,
  };
  assert.equal(notesProblem(o, [{ criterion: 'feedback', level: 2, evidence: 'Saw it.' }], null), null);
  assert.equal(notesProblem(o, [{ criterion: 'feedback', level: 5, evidence: 'Saw it.' }], null), 'level');
  assert.equal(notesProblem(o, [{ criterion: 'climate', level: 2, evidence: 'Saw it.' }], null), 'notes');
  assert.equal(notesProblem(o, [{ criterion: 'feedback', level: 2, evidence: ' ' }], null), 'evidence');
});

test('a badge is an unsigned Open Badges 3.0 AchievementCredential', () => {
  const c = badgeCredential({
    badgeId: 'tbg_x',
    tenantId: 'tn_x',
    tenantName: 'School',
    personId: 't',
    unit: 'wait-time',
    name: { en: 'Wait time', el: 'Χρόνος αναμονής' },
    issuedAt: D0,
  });
  assert.deepEqual(c['type'], ['VerifiableCredential', 'OpenBadgeCredential']);
  assert.equal(c['proof'], undefined, 'never signed here');
  const subject = c['credentialSubject'] as { achievement: { id: string; 'noema:texts': { name: Record<string, string> } } };
  assert.equal(subject.achievement.id, `urn:noema:tdev:achievement:wait-time:${BADGE_CRITERIA}`);
  assert.equal(subject.achievement['noema:texts'].name['el'], 'Χρόνος αναμονής');
  assert.equal(subject.achievement['noema:texts'].name['fr'], 'Wait time', 'English where the catalogue has none');
});

test('one practice group per subject, however it is written', () => {
  assert.equal(subjectLabel('  Φυσική   Β΄ '), 'Φυσική Β΄');
  assert.equal(subjectKey('Φυσική'), subjectKey('ΦΥΣΙΚΗ'));
  assert.equal(subjectKey('Mathématiques'), subjectKey('mathematiques'));
  assert.equal(subjectLabel('   '), null);
  assert.equal(subjectLabel('x'.repeat(81)), null);
});
