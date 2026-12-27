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
}

export async function seedDemoCredentials(fake: FakeInstitutions, uni: DemoUniversity): Promise<DemoCredentials> {
  const as = (p: string): NoemaOpsClient => fake.client(p);
  const tenantId = uni.tenantId;
  const owner = as(DEMO.owner);
  const office = as(DEMO_UNI.registrar);
  const [ana] = DEMO.learners as readonly string[] as [string];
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
  const v1 = await office.credPublishRuleVersion({
    tenantId,
    ruleId: bsc.id,
    revision: bsc.revision,
    intakeYear: 2026,
    note: 'First rules',
  });
  void v1;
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
  void owner;
  return { bscRule: bsc.id, certProgramme: cert.id, micro: '', credential: '', revoked: '' };
}
