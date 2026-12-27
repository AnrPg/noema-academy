/**
 * The demo university's graduation, credentials and quality assurance for the institutions area without a server
 * (docs/adr/101–106, the screens of "grad", "cred" and "qa", docs/adr/103), on top of seedDemoUniversity: the BSc's rules
 * published for the 2026 intake with a draft changed since, a short Certificate in Foundations that the first learner
 * meets (two courses passed), her what-if scenario; learning outcomes of the term's courses with the gradebook's
 * evidence, a micro-credential held for review, a certificate issued and one revoked; the term in the calendar for a
 * quality-assurance pack. Node only, as inst-fake.ts.
 */
import type { NoemaOpsClient } from '../contracts/generated/ops-sdk.ts';
import { DEMO, type FakeInstitutions } from './inst-fake.ts';
import { DEMO_UNI, type DemoUniversity } from './inst-fake-university.ts';

export interface DemoCredentials {
  readonly bscRule: string;
  readonly certProgramme: string;
  /** a micro-credential held for review, and one awarded automatically */
  readonly micro: string;
  /** a certificate issued to the first learner, and one revoked */
  readonly credential: string;
  readonly revoked: string;
  /** the year's terms (Autumn 2026, Spring 2027) */
  readonly terms: readonly string[];
}

export async function seedDemoCredentials(fake: FakeInstitutions, uni: DemoUniversity): Promise<DemoCredentials> {
  const as = (p: string): NoemaOpsClient => fake.client(p);
  const tenantId = uni.tenantId;
  const owner = as(DEMO.owner);
  const office = as(DEMO_UNI.registrar);
  const teacher = as(DEMO.teacher);
  const [ana] = DEMO.learners as [string];
  // the BSc's rules: every compulsory course, the options, 240 ECTS — published for 2026, the draft changed since
  const bsc = await office.credDefineRule({
    tenantId,
    programmeId: uni.programmeId,
    name: 'BSc in Physics',
    tree: {
      kind: 'all_of',
      children: [
        { kind: 'all_passed', id: 'compulsory', label: 'Compulsory courses', from: { programmeId: uni.programmeId, kind: 'compulsory' } },
        { kind: 'min_ects', id: 'options', label: 'Options', min: 10, from: { programmeId: uni.programmeId, kind: 'elective' } },
        { kind: 'min_ects', id: 'total', label: 'Total', min: 240 },
        {
          kind: 'any_of',
          id: 'final',
          label: 'Final project',
          children: [
            { kind: 'course_passed', id: 'thesis', courseId: uni.courses['PHY400'] ?? '' },
            { kind: 'course_passed', id: 'computational', courseId: uni.courses['PHY301'] ?? '' },
          ],
        },
      ],
    },
  });
  await office.credPublishRuleVersion({
    tenantId,
    ruleId: bsc.id,
    revision: bsc.revision,
    intakeYear: 2026,
    note: 'First rules',
  });
  const draft = bsc.draft as { children: Record<string, unknown>[] };
  await office.credDefineRule({
    tenantId,
    ruleId: bsc.id,
    revision: bsc.revision,
    programmeId: uni.programmeId,
    name: 'BSc in Physics',
    tree: { ...bsc.draft, children: draft.children.map(c => (c['id'] === 'options' ? { ...c, min: 15 } : c)) },
  });
  // a short certificate the first learner meets: Mechanics and Calculus passed
  const cert = await office.enrolDefineProgramme({
    tenantId,
    code: 'CERT-FND',
    name: 'Certificate in Foundations',
    ects: 12,
    maxTermEcts: 30,
    unitId: uni.departments.physics,
    courses: [
      { courseId: uni.courses['PHY101'] ?? '', kind: 'compulsory', semester: 1 },
      { courseId: uni.courses['MAT101'] ?? '', kind: 'compulsory', semester: 1 },
    ],
  });
  for (const p of DEMO.learners.slice(0, 4)) await office.enrolAdmitToProgramme({ tenantId, programmeId: cert.id, personId: p });
  const certRule = await office.credDefineRule({
    tenantId,
    programmeId: cert.id,
    name: 'Certificate in Foundations',
    tree: {
      kind: 'all_of',
      children: [
        { kind: 'all_passed', from: { programmeId: cert.id, kind: 'compulsory' } },
        { kind: 'min_ects', min: 12 },
      ],
    },
  });
  await office.credPublishRuleVersion({ tenantId, ruleId: certRule.id, revision: certRule.revision, intakeYear: 2026 });
  // the first learner keeps a scenario: with Numerical Methods
  await as(ana).credSaveScenario({
    tenantId,
    name: 'With Numerical Methods',
    changes: { planned: [{ courseId: uni.courses['MAT310'] ?? '' }] },
  });
  // the modules' learning outcomes (subject: the course's code) and a Roadmap's (subject: its own)
  await owner.planImportFramework({
    tenantId,
    name: 'Module outcomes',
    version: '2027',
    outcomes: [
      { code: 'EM1', text: 'Apply Gauss’s and Ampère’s laws to symmetric fields', subject: 'PHY201' },
      { code: 'EM2', text: 'Solve circuits with RC and RL transients', subject: 'PHY201' },
      { code: 'LA1', text: 'Solve linear systems by elimination', subject: 'MAT201' },
      { code: 'LA2', text: 'Describe a linear map by its eigenvalues', subject: 'MAT201' },
      { code: 'SIM1', text: 'Write a simulation of a mechanical system', subject: 'simulation' },
      { code: 'SIM2', text: 'Judge the error of a numerical method', subject: 'simulation' },
    ],
  });
  const outs = (await office.planListOutcomes({ tenantId, limit: 200 })).outcomes;
  const lo = (code: string): string => outs.find(o => o.code === code)?.id ?? '';
  // the Roadmap the simulation outcomes belong to, on the Computational Physics section's class
  await teacher.classAttachRoadmap({ tenantId, classId: uni.sections['PHY201'] ?? '', roadmapId: 'csimphys', title: 'Simulating physics' });
  // the gradebooks' evidence: Ana in Electromagnetism; Ben and Chloe in Linear Algebra
  const book = (classId: string) =>
    teacher.gradeDefineCategories({ tenantId, classId, categories: [{ key: 'tests', name: 'Tests', weight: 100 }], scale: 'gr10' });
  const mark = (classId: string, learnerId: string, value: string, code: string) =>
    teacher.gradeRecord({ tenantId, classId, learnerId, category: 'tests', value, outcomes: [lo(code)] });
  const em = uni.sections['PHY201'] ?? '';
  const la = uni.sections['MAT201'] ?? '';
  const [, ben, chloe] = DEMO.learners as [string, string, string];
  await book(em);
  await mark(em, ana, '9', 'EM1');
  await mark(em, ana, '7', 'EM2');
  await book(la);
  for (const [p, l1, l2] of [
    [ben, '9', '9'],
    [chloe, '9', '6'],
  ] as const) {
    await mark(la, p, l1, 'LA1');
    await mark(la, p, l2, 'LA2');
  }
  // (by a manager: the evidence is in the gradebooks, which managers read, docs/adr/104)
  // a micro-credential from the module PHY201, held for review (Ana waits), and one from MAT201 awarded automatically (Ben)
  const micro = await owner.credDefineMicro({
    tenantId,
    name: 'Electromagnetism essentials',
    description: 'Applies the laws of electromagnetism to fields and circuits.',
    source: { kind: 'course', courseId: uni.courses['PHY201'] ?? '' },
    criteria: [
      { kind: 'outcome', outcomeId: lo('EM1'), min: 'mastered' },
      { kind: 'outcome', outcomeId: lo('EM2'), min: 'developing' },
    ],
    awardMode: 'review',
    ects: 2,
    eqfLevel: 6,
    language: 'en',
    formats: ['ob3', 'pdf'],
  });
  await owner.credAwardMicro({ tenantId, microId: micro.id, action: 'sweep' });
  const algebra = await owner.credDefineMicro({
    tenantId,
    name: 'Linear algebra toolkit',
    source: { kind: 'course', courseId: uni.courses['MAT201'] ?? '' },
    criteria: [
      { kind: 'outcome', outcomeId: lo('LA1'), min: 'mastered' },
      { kind: 'outcome', outcomeId: lo('LA2'), min: 'mastered' },
    ],
    awardMode: 'auto',
    ects: 1,
    language: 'en',
    formats: ['ob3', 'pdf'],
  });
  await owner.credAwardMicro({ tenantId, microId: algebra.id, action: 'sweep' });
  // a course certificate for Ana's Calculus, and one issued to Ben in error, revoked
  const calculus = uni.courses['MAT101'] ?? '';
  const issued = await owner.credIssueCertificate({
    tenantId,
    personIds: [ana],
    courseId: calculus,
    language: 'en',
    formats: ['pdf', 'ob3'],
  });
  const wrong = await owner.credIssueCertificate({
    tenantId,
    personIds: [ben],
    courseId: calculus,
    language: 'en',
    formats: ['pdf', 'ob3'],
  });
  const revoked = wrong.credentials[0]?.id ?? '';
  await owner.credRevoke({ tenantId, credentialId: revoked, reason: 'issued_in_error', note: 'Wrong course' });
  // the year's two terms, for a quality-assurance pack (on the root of the university's tree)
  const tree = await owner.orgGetTree({ tenantId });
  const cal = await owner.orgDefineCalendar({
    tenantId,
    unitId: tree.rootId ?? '',
    revision: 0,
    schoolDays: [1, 2, 3, 4, 5],
    periods: [
      { kind: 'term', name: 'Autumn 2026', startsOn: '2026-09-01', endsOn: '2027-01-31' },
      { kind: 'term', name: 'Spring 2027', startsOn: '2027-02-15', endsOn: '2027-06-30' },
    ],
  });
  const terms = cal.periods.filter(x => x.kind === 'term').map(x => x.id);
  return { bscRule: bsc.id, certProgramme: cert.id, micro: micro.id, credential: issued.credentials[0]?.id ?? '', revoked, terms };
}
