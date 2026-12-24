/**
 * More of the demo for the tutor's screens (docs/handoff/ui2-screens.md §Tests), on top of seedDemoSchool: in the teacher's
 * practice, a second learner who is not a client yet (to add) and the guardian of the first learner; the first client's
 * payment and a progress report sent to her, so the learner's side (My lessons, found through her notifications) has
 * something to show. Start the fake at the real time (fakeInstitutions({ now: Date.now() })) so that the screens' "now"
 * (the browser's clock) and the server's agree.
 */
import type { Role } from '../contracts/tenancy.ts';
import { DEMO, DEMO_NAMES, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';

const DAY = 86_400_000;
const iso = (t: number): string => new Date(t).toISOString();

export interface TutorDemo {
  /** a learner of the practice who is no client yet */
  readonly newLearner: string;
  readonly paymentId: string;
  readonly reportId: string;
}

export async function seedTutoring(fake: FakeInstitutions, demo: DemoSchool): Promise<TutorDemo> {
  const practice = demo.practice.id;
  const ana = DEMO.learners[0] ?? 'p_ana',
    ben = DEMO.learners[1] ?? 'p_ben';
  const member = (personId: string, role: Role): Promise<void> =>
    fake.store.transact(DEMO.teacher, tx =>
      tx.tenancy.addMembership({
        tenantId: practice,
        personId,
        roles: [role],
        status: 'active',
        createdAt: fake.now(),
        updatedAt: fake.now(),
      }),
    );
  await member(ben, 'learner');
  await member(DEMO.guardian, 'guardian');
  for (const p of [ben, DEMO.guardian]) {
    const displayName = DEMO_NAMES[p];
    if (displayName) await fake.client(p).iamSetDisplayName({ tenantId: practice, displayName });
  }
  await fake.store.transact(DEMO.teacher, tx =>
    tx.access.addRelation({
      tenantId: practice,
      subjectId: DEMO.guardian,
      relation: 'guardian_of',
      objectId: ana,
      createdBy: DEMO.teacher,
      createdAt: fake.now(),
    }),
  );
  const teacher = fake.client(DEMO.teacher);
  const pay = await teacher.tutorRecordPayment({
    tenantId: practice,
    clientId: demo.clientId,
    amount: 5000,
    currency: 'EUR',
    method: 'cash',
  });
  const draft = await teacher.tutorPreviewProgressReport({
    tenantId: practice,
    clientId: demo.clientId,
    from: iso(fake.now() - 30 * DAY),
    to: iso(fake.now()),
    message: 'Good progress',
  });
  await teacher.tutorSendProgressReport({ tenantId: practice, reportId: draft.id });
  return { newLearner: ben, paymentId: pay.entry?.id ?? '', reportId: draft.id };
}
