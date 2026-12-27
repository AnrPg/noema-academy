/**
 * The demo of the "Grades & reports" screens (phase 4, tests/inst_reports.js and the warnings of tests/inst_grades.js):
 * the demo school of seedDemoSchool (src/composition/inst-fake.ts), and on top of it what those screens show —
 *
 *  · the school's tree (the school, a maths department, Maths B and a second class, Maths C, of a second teacher with
 *    five learners) and its calendar (an autumn term and the spring term now);
 *  · early warnings: the first learner missed three lessons of the last fortnight (S1-CLS attendance); the school's rules
 *    let teachers normalise;
 *  · progress reports of the winter for Maths B: the first learner's approved and sent (the family's view), the
 *    others drafts;
 *  · the first learner's portfolio: a project shared with the family, a piece for the school, a starred piece for
 *    themselves; a teacher's comment;
 *  · an anonymous evaluation of Maths B, answered by all six and closed, with two comments waiting for review, and a
 *    second one open that nobody answered yet (the learner's form);
 *  · the school's learning: three outcomes, two taught in published plans, answers shared by eleven learners of two
 *    teachers, worked out by the worker (ProgrammeWork over the memory tables);
 *  · a learning record store configured (a test key seals its secret: FAKE_SECRETS_KEY);
 *  · a school counsellor (a unit role at the school) and wellbeing alerts of a scan: the third learner's hand-ins
 *    stopped, the fourth handed in late at night.
 */
import { consentVersion } from '../features/org/ui/inst-consent.ts';
import { refreshProgrammeLearning } from '../features/analytics/application/programme.ts';
import { memoryProgrammeWork } from '../adapters/memory/tenancy.ts';
import { DEMO, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';

/** the people the reports' demo adds to the demo school */
export const REPORTS_DEMO = Object.freeze({
  counsellor: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0004',
  teacher2: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0005',
  learnersC: Object.freeze([
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0021',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0022',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0023',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0024',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0025',
  ]),
});

const NAMES: Readonly<Record<string, string>> = {
  [REPORTS_DEMO.counsellor]: 'Sofia Marinou',
  [REPORTS_DEMO.teacher2]: 'Petros Alexiou',
  [REPORTS_DEMO.learnersC[0] ?? '']: 'Fay Nikolaou',
  [REPORTS_DEMO.learnersC[1] ?? '']: 'Gus Petrou',
  [REPORTS_DEMO.learnersC[2] ?? '']: 'Hara Vlachou',
  [REPORTS_DEMO.learnersC[3] ?? '']: 'Ilias Kara',
  [REPORTS_DEMO.learnersC[4] ?? '']: 'Jo Stavrou',
};

export interface ReportsDemo extends DemoSchool {
  readonly extra: typeof REPORTS_DEMO;
  readonly mathsCId: string;
  readonly rootUnitId: string;
  /** the current term (spring) */
  readonly termId: string;
  /** the first learner's winter report, approved and sent */
  readonly sentReportId: string;
  /** the closed evaluation (results, comments to review) and the open one nobody answered */
  readonly closedEvaluationId: string;
  readonly openEvaluationId: string;
  /** the first wellbeing alert of the scan */
  readonly alertId: string;
}

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();
const day = (t: number): string => iso(t).slice(0, 10);

export async function seedReportsDemo(fake: FakeInstitutions): Promise<ReportsDemo> {
  const demo = await seedDemoSchool(fake);
  const NOW = fake.now();
  const tenantId = demo.school.id,
    classId = demo.classId;
  const owner = fake.client(DEMO.owner),
    teacher = fake.client(DEMO.teacher);
  const L = DEMO.learners;
  const member = async (personId: string, role: 'teacher' | 'staff' | 'learner'): Promise<void> => {
    await fake.store.transact(DEMO.owner, tx =>
      tx.tenancy.addMembership({ tenantId, personId, roles: [role], status: 'active', createdAt: NOW, updatedAt: NOW }),
    );
    const name = NAMES[personId];
    if (name) await fake.client(personId).iamSetDisplayName({ tenantId, displayName: name });
  };

  /* the tree, the calendar, a second teacher and class */
  await member(REPORTS_DEMO.counsellor, 'staff');
  await member(REPORTS_DEMO.teacher2, 'teacher');
  const teacher2 = fake.client(REPORTS_DEMO.teacher2);
  const mathsC = await teacher2.classCreateSpace({ tenantId, title: 'Maths C' });
  const invC = await teacher2.enrolCreateInvitation({ tenantId, role: 'learner', classId: mathsC.id });
  for (const p of REPORTS_DEMO.learnersC) {
    await fake.client(p).enrolAcceptInvitation({ code: invC.code });
    await fake.client(p).iamSetDisplayName({ tenantId, displayName: NAMES[p] ?? '' });
  }
  const root = await owner.orgCreateUnit({ tenantId, kind: 'school', name: 'Demo School' });
  const maths = await owner.orgCreateUnit({ tenantId, parentId: root.id, kind: 'department', name: 'Mathematics' });
  await owner.orgCreateUnit({ tenantId, parentId: maths.id, kind: 'class', name: 'Maths B', classId });
  await owner.orgCreateUnit({ tenantId, parentId: maths.id, kind: 'class', name: 'Maths C', classId: mathsC.id });
  const cal = await owner.orgDefineCalendar({
    tenantId,
    unitId: root.id,
    revision: 0,
    periods: [
      { kind: 'term', name: 'Autumn term', startsOn: day(NOW - 150 * DAY), endsOn: day(NOW - 45 * DAY) },
      { kind: 'term', name: 'Spring term', startsOn: day(NOW - 35 * DAY), endsOn: day(NOW + 70 * DAY) },
    ],
  });
  const spring = (cal as { periods?: readonly { id: string; name: string }[] }).periods?.find(p => p.name === 'Spring term');
  if (!spring) throw new Error('the spring term was not kept');
  await owner.iamAssignRole({ tenantId, unitId: root.id, personId: REPORTS_DEMO.counsellor, role: 'counsellor' });

  /* the wellbeing signals and the hand-ins of the month: six sheets; the third learner hands in four in the first
     fortnight, then nothing; the fourth two early, four late at night */
  fake.setNow(NOW - 30 * DAY);
  const sheets: string[] = [];
  for (let i = 1; i <= 6; i++) {
    const a = await teacher.assignCreateFromBank({
      tenantId,
      classId,
      title: `Sheet ${String(i)}`,
      dueAt: iso(NOW + 10 * DAY),
      items: ['q1'],
      points: 10,
      latePolicy: { kind: 'accept' },
    });
    await teacher.assignPublish({ tenantId, assignmentId: a.id });
    sheets.push(a.id);
  }
  const hand = async (p: string, assignmentId: string, at: number): Promise<void> => {
    fake.setNow(at);
    const ops = fake.client(p);
    await ops.assignStartSubmission({ tenantId, assignmentId });
    await ops.assignSubmit({ tenantId, assignmentId, clientKey: `wb-${p}-${assignmentId}`.slice(0, 60), text: 'My work' });
  };
  const [, , third = '', fourth = ''] = L;
  for (const [i, d] of [27, 25, 23, 21].entries()) await hand(third, sheets[i] ?? '', NOW - d * DAY);
  for (const [i, d] of [26, 24].entries()) await hand(fourth, sheets[i] ?? '', NOW - d * DAY);
  for (const [i, d] of [10, 8, 6, 4].entries()) await hand(fourth, sheets[i + 2] ?? '', NOW - d * DAY - 9 * 3_600_000);
  fake.setNow(NOW);

  /* the school lets its teachers normalise their classes' grades (the default: managers and assessors) */
  await owner.gradeSetRules({ tenantId, normalisers: 'teachers', revision: 0 });

  /* early warnings: the first learner missed three lessons */
  for (const d of [3, 6, 9])
    await teacher.classRecordAttendance({
      tenantId,
      classId,
      startsAt: iso(NOW - d * DAY),
      marks: L.map(p => ({ learnerId: p, mark: p === L[0] ? ('absent' as const) : ('present' as const) })),
    });

  /* progress reports of the winter (the grades, hand-ins and attendance of the last weeks) */
  const period = { label: 'Winter report', from: iso(NOW - 40 * DAY), to: iso(NOW + DAY) };
  const made = await teacher.gradeCreateProgressReport({ tenantId, classId, period });
  const listed = (await teacher.gradeListReports({ tenantId, classId })) as unknown as {
    reports: readonly { id: string; learnerId: string; revision: number }[];
  };
  const first = listed.reports.find(r => r.learnerId === L[0]);
  if (!first || !made.created.includes(first.id)) throw new Error('no report for the first learner');
  let rev = first.revision;
  const step = async (s: 'submit' | 'approve', by = teacher): Promise<void> => {
    const r = (await by.gradeReviewReport({ tenantId, reportId: first.id, revision: rev, step: s })) as { revision?: number };
    rev = r.revision ?? rev + 1;
  };
  const upd = (await teacher.gradeUpdateReport({
    tenantId,
    reportId: first.id,
    revision: rev,
    comment: 'Ana works steadily and asks good questions. Next term: more practice with fractions.',
  })) as { revision?: number };
  rev = upd.revision ?? rev + 1;
  await step('submit');
  await step('approve', owner);
  await teacher.gradePublishReport({ tenantId, reportIds: [first.id] });

  /* the first learner's portfolio */
  const ana = fake.client(L[0] ?? '');
  const piece = (await ana.reportAddPortfolioPiece({
    tenantId,
    kind: 'project',
    title: 'Fractions poster',
    note: 'A poster that explains equivalent fractions with pizzas.',
    takenAt: iso(NOW - 20 * DAY),
    visibility: 'family',
    starred: true,
    classId,
  })) as { id?: string; piece?: { id: string } };
  await ana.reportAddPortfolioPiece({
    tenantId,
    kind: 'evidence',
    title: 'Geometry quiz',
    takenAt: iso(NOW - 9 * DAY),
    visibility: 'school',
  });
  await ana.reportAddPortfolioPiece({
    tenantId,
    kind: 'work',
    title: 'Fractions homework',
    refId: demo.assignmentId,
    takenAt: iso(NOW - 3 * DAY),
    visibility: 'self',
  });
  const pieceId = piece.piece?.id ?? piece.id;
  if (pieceId) await teacher.reportCommentPortfolioPiece({ tenantId, pieceId, body: 'A clear explanation — well done.' });

  /* the anonymous evaluations */
  const questions = [
    { id: 'q1', kind: 'likert' as const, prompt: 'The lessons were clear', options: [], multiple: false, required: true },
    { id: 'q2', kind: 'choice' as const, prompt: 'The pace was', options: ['Slow', 'Right', 'Fast'], multiple: false, required: true },
    { id: 'q3', kind: 'text' as const, prompt: 'What would you change?', options: [], multiple: false, required: false },
  ];
  const form = await owner.reportSaveEvaluationForm({ tenantId, title: 'End of term', questions, revision: 0 });
  const closed = await owner.reportOpenEvaluation({ tenantId, formId: form.id, classId, closesAt: iso(NOW + 7 * DAY) });
  const texts: Record<number, string> = { 0: 'More worked examples please', 1: 'Slower on Fridays' };
  for (const [i, p] of L.entries())
    await fake.client(p).reportSubmitEvaluation({
      tenantId,
      evaluationId: closed.id,
      answers: { q1: 1 + ((i + 2) % 5), q2: i % 3, ...(texts[i] ? { q3: texts[i] } : {}) },
    });
  await owner.reportCloseEvaluation({ tenantId, evaluationId: closed.id });
  const form2 = await owner.reportSaveEvaluationForm({ tenantId, title: 'Mid-term check', questions, revision: 0 });
  const open = await owner.reportOpenEvaluation({ tenantId, formId: form2.id, classId, closesAt: iso(NOW + 14 * DAY) });

  /* the school's learning: outcomes, plans, shared answers, the worker's run */
  const db = (fake.store as unknown as { db: { t: ProgrammeTables } }).db.t;
  const outcome = (id: string, code: string, text: string) => ({
    id,
    tenantId,
    frameworkId: null,
    code,
    text,
    lang: 'en',
    subject: 'maths',
    taxonomy: null,
    levels: [],
    release: null,
    madeBy: DEMO.owner,
    madeAt: NOW,
  });
  db.learningOutcomes.push(
    outcome('lo_frac00001', 'M1', 'Compares fractions'),
    outcome('lo_deci00001', 'M2', 'Adds decimals'),
    outcome('lo_geom00001', 'M3', 'Names angles'),
  );
  for (const [o, item] of [
    ['lo_frac00001', 'q1'],
    ['lo_frac00001', 'q2'],
    ['lo_deci00001', 'q3'],
    ['lo_deci00001', 'q4'],
  ] as const)
    db.outcomeMaps.push({
      id: `om_${o}${item}`,
      tenantId,
      outcomeId: o,
      kind: 'item',
      subject: 'maths',
      item,
      target: null,
      madeBy: DEMO.owner,
      madeAt: NOW,
    });
  db.lessonPlans.set('lp_demo_b0001', { id: 'lp_demo_b0001', tenantId, classId, status: 'published', outcomes: ['lo_frac00001'] });
  db.lessonPlans.set('lp_demo_c0001', {
    id: 'lp_demo_c0001',
    tenantId,
    classId: mathsC.id,
    status: 'published',
    outcomes: ['lo_frac00001', 'lo_deci00001'],
  });
  const terms = { subjects: ['maths'], types: ['answer.given' as const], detail: 'raw' as const, from: iso(NOW - 40 * DAY) };
  let k = 0;
  const answer = (item: string, ok: boolean, t: number) => {
    k++;
    return {
      eventId: `ev_pl_${String(k).padStart(5, '0')}`,
      type: 'answer.given' as const,
      subject: 'maths',
      item,
      day: day(t),
      hlc: `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`,
      data: { ok },
    };
  };
  const share = async (by: typeof teacher, cls: string, people: readonly string[]): Promise<void> => {
    for (const [i, p] of people.entries()) {
      const enrolment = (await fake.store.transact(p, tx => tx.enrolment.myEnrolments(tenantId))).find(e => e.classId === cls);
      if (!enrolment) throw new Error(`${p} is not enrolled`);
      const me = fake.client(p);
      await me.iamRecordConsent({ tenantId, learnerId: p, purpose: 'learning_data', textVersion: consentVersion('learning_data') });
      const sc = await by.learnSetShareContract({ tenantId, action: 'propose', enrolmentId: enrolment.id, terms });
      await me.learnSetShareContract({ tenantId, action: 'accept', contractId: sc.id });
      const events = [];
      for (const [w, back] of [20, 13, 6].entries()) {
        const t = NOW - back * DAY + i * 60_000;
        events.push(answer('q1', w > 0 || i % 2 === 0, t), answer('q2', w === 2 || i % 3 === 0, t + 1000));
        events.push(answer('q3', i % 2 === 1, t + 2000), answer('q4', false, t + 3000));
      }
      await me.learnShareEvents({ tenantId, contractId: sc.id, events });
    }
  };
  await share(teacher, classId, L);
  await share(teacher2, mathsC.id, REPORTS_DEMO.learnersC);
  // the misconceptions that persist (phase-4 review S3-04): two quizzes of both classes, diagnoses a person approved; and
  // a pedagogy policy published half-way through the window (the policies view)
  const dx = (examId: string, learnerId: string, cls: string, at: number, codes: readonly string[]) =>
    db.examDiagnoses.set(`${tenantId}\u0000${examId}\u0000${learnerId}`, {
      tenantId,
      examId,
      classId: cls,
      unitId: null,
      learnerId,
      finalisedAt: at,
      round: 1,
      comparable: true,
      outcomes: [
        {
          outcomeId: 'lo_frac00001',
          independent: null,
          supported: null,
          state: 'no_evidence',
          misconceptions: codes.map(m => ({ misconception: m, subtype: null, families: 2, support: 'moderate', positions: [1] })),
          nextStep: null,
        },
      ],
      criteria: [],
      status: 'approved',
      note: null,
      computedBy: DEMO.teacher,
      computedAt: at,
      approvedBy: DEMO.teacher,
      approvedAt: at,
      updatedBy: DEMO.teacher,
      updatedAt: at,
      revision: 1,
    });
  for (const [cls, people] of [
    [classId, L],
    [mathsC.id, REPORTS_DEMO.learnersC],
  ] as const)
    for (const [i, p] of people.entries()) {
      dx('ex_quiz_a0001', p, cls, NOW - 18 * DAY, ['bigger_denominator_bigger', ...(i % 2 ? ['decimal_longer_bigger'] : [])]);
      dx('ex_quiz_b0001', p, cls, NOW - 4 * DAY, i % 3 === 0 ? ['bigger_denominator_bigger'] : []);
    }
  db.pedagogyPolicies.push({
    tenantId,
    id: 'retrieval-starters@1.0.0',
    name: 'retrieval-starters',
    version: '1.0.0',
    release: 'demo',
    bindings: [],
    coverage: { executable: 0, constraint: 0, rationale: 0, counterexample: 0, pending: 0 },
    complete: true,
    publishedBy: DEMO.owner,
    publishedAt: NOW - 14 * DAY,
  });
  let pn = 0;
  await refreshProgrammeLearning({ work: memoryProgrammeWork(fake.store), now: () => fake.now(), newId: () => `pl_run_${String(++pn)}` });

  /* the learning record store */
  await owner.integConfigureLrs({
    tenantId,
    endpoint: 'https://lrs.example.org/xapi/',
    version: '2.0.0',
    key: 'demo-key-0001',
    secret: 'demo-secret-0001',
    revision: 0,
  });

  /* the school's reports of this term, kept */
  for (const kind of ['attendance', 'results', 'homework', 'exams', 'workload'] as const)
    await owner.reportRefresh({ tenantId, termId: spring.id, kind });

  /* the counsellor's scan */
  const counsellor = fake.client(REPORTS_DEMO.counsellor);
  await counsellor.agentsScanWellbeing({ tenantId });
  const alerts = await counsellor.agentsListWellbeingAlerts({ tenantId });
  const alert = alerts.alerts[0];
  if (!alert) throw new Error('the scan raised no wellbeing alert');

  return {
    ...demo,
    extra: REPORTS_DEMO,
    mathsCId: mathsC.id,
    rootUnitId: root.id,
    termId: spring.id,
    sentReportId: first.id,
    closedEvaluationId: closed.id,
    openEvaluationId: open.id,
    alertId: alert.id,
  };
}

/** the memory tables the seed fills as the tests of LX-INST do (no operation writes outcomes' maps or plans' outcomes) */
interface ProgrammeTables {
  learningOutcomes: unknown[];
  outcomeMaps: unknown[];
  lessonPlans: Map<string, unknown>;
  examDiagnoses: Map<string, unknown>;
  pedagogyPolicies: unknown[];
}
