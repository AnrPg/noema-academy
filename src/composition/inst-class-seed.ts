/**
 * The demo of the class area's tests (src/composition/inst-class.test.ts, tests/inst_class.js): the demo school of
 * seedDemoSchool (src/composition/inst-fake.ts), and on top of it what the class screens show —
 *
 *  · two posts in Maths B (one pinned) and a Roadmap attached to it;
 *  · share contracts proposed by the teacher to every learner (answers, raw, in "maths"); the first five consented and
 *    accepted and shared their answers, the sixth (DEMO.learners[5]) has consented and not answered yet;
 *  · answers that make a picture: q1 known, q2 stuck with option 1 given by five learners (a group to teach again), and
 *    the first learner wrong on q3–q7 (needs help);
 *  · a second class, Physics, with a learner invitation (its code), for the join page.
 */
import { consentVersion } from '../features/org/ui/inst-consent.ts';
import { DEMO, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';

export interface ClassDemo extends DemoSchool {
  /** the contract of each learner, by person id */
  readonly contracts: Readonly<Record<string, string>>;
  /** Physics, a second class of the school, and an invitation to it */
  readonly physicsId: string;
  readonly physicsCode: string;
}

const iso = (t: number): string => new Date(t).toISOString();

export async function seedClassDemo(fake: FakeInstitutions): Promise<ClassDemo> {
  const demo = await seedDemoSchool(fake);
  const tenantId = demo.school.id,
    classId = demo.classId;
  const teacher = fake.client(DEMO.teacher);
  await teacher.classPost({ tenantId, classId, body: 'Welcome to Maths B. Bring a ruler on Monday.', pinned: true });
  await teacher.classPost({ tenantId, classId, body: 'The fractions homework is out: due in two days.' });
  await teacher.classAttachRoadmap({ tenantId, classId, roadmapId: 'cfractions01', title: 'Fractions' });

  const T = fake.now() - 3_600_000;
  const terms = { subjects: ['maths'], types: ['answer.given' as const], detail: 'raw' as const, from: iso(T - 86_400_000) };
  const contracts: Record<string, string> = {};
  let k = 0;
  const answer = (item: string, ok: boolean, choice: number, t: number) => {
    k++;
    return {
      eventId: `ev_${String(k).padStart(4, '0')}`,
      type: 'answer.given' as const,
      subject: 'maths-s01',
      item,
      day: iso(t).slice(0, 10),
      hlc: `${String(t).padStart(15, '0')}-${String(k).padStart(5, '0')}-dev`,
      data: { ok, choice },
    };
  };
  for (const [i, p] of DEMO.learners.entries()) {
    const enrolment = (await fake.store.transact(p, tx => tx.enrolment.myEnrolments(tenantId))).find(e => e.classId === classId);
    if (!enrolment) throw new Error(`${p} is not enrolled in the class`);
    const sc = await teacher.learnSetShareContract({ tenantId, action: 'propose', enrolmentId: enrolment.id, terms });
    contracts[p] = sc.id;
    const me = fake.client(p);
    await me.iamRecordConsent({ tenantId, learnerId: p, purpose: 'learning_data', textVersion: consentVersion('learning_data') });
    if (i >= 5) continue;
    await me.learnSetShareContract({ tenantId, action: 'accept', contractId: sc.id });
    const events = [answer('q1', true, 0, T + 10 + i), answer('q2', false, 1, T + 20 + i)];
    if (i === 0) for (const [j, q] of ['q3', 'q4', 'q5', 'q6', 'q7'].entries()) events.push(answer(q, false, 2, T + 30 + j));
    await me.learnShareEvents({ tenantId, contractId: sc.id, events });
  }

  const physics = await teacher.classCreateSpace({ tenantId, title: 'Physics' });
  const inv = await teacher.enrolCreateInvitation({ tenantId, role: 'learner', classId: physics.id });
  return { ...demo, contracts, physicsId: physics.id, physicsCode: inv.code };
}
