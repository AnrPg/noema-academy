/**
 * A learning platform for the institutions area without a server (docs/adr/103): the fake's noema-api reaches it through
 * its tool fetch (OAuth 2.0 tokens and the course's members, NRPS), and seedDemoLms links the demo school's class to one
 * of its courses — the platform registered by the owner, the course linked to the class, the people who launched, the
 * class's line item with grades sent, waiting and refused, a log of the class list, and two launches waiting to be taken
 * (a learner's first, a teacher's pick of content). Node only, as inst-fake.ts.
 */
import type { ToolFetch } from '../adapters/tool-http/rest.ts';
import { LTI, type LaunchFacts, type LtiLaunch } from '../contracts/lti.ts';
import type { DemoSchool, FakeInstitutions } from './inst-fake.ts';

export const DEMO_LMS = Object.freeze({
  issuer: 'https://moodle.demo-school.test',
  clientId: 'noema-demo',
  deploymentId: '1',
  contextId: 'course-101',
  /** a learner of the school who is in the course on the platform and launched, but not in the class yet (joins) */
  joiner: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0021',
  joinerName: 'Fotis Andreou',
  /** a learner who opens Noema from the course for the first time (the welcome) */
  newcomer: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0022',
  newcomerName: 'Gia Nikolaou',
});

export interface FakeLmsMember {
  readonly user_id: string;
  readonly roles: readonly string[];
  readonly status: 'Active' | 'Inactive' | 'Deleted';
}

export interface FakeLms {
  /** the course's members as the platform lists them (NRPS) */
  members: FakeLmsMember[];
  /** the platform's services answer 503 while set */
  down: boolean;
  readonly fetch: ToolFetch;
}

const answer = (status: number, body: unknown) => ({
  status,
  text: () => Promise.resolve(body === null ? '' : JSON.stringify(body)),
  header: () => null,
});

export function fakeLms(): FakeLms {
  const lms: FakeLms = {
    members: [],
    down: false,
    fetch: (url, init) => {
      if (lms.down) return Promise.resolve(answer(503, null));
      const u = new URL(url);
      if (!u.href.startsWith(DEMO_LMS.issuer)) return Promise.resolve(answer(404, null));
      if (u.pathname === '/mod/lti/token.php' && init.method === 'POST')
        return Promise.resolve(answer(200, { access_token: 'lms-token', token_type: 'Bearer', expires_in: 3600 }));
      if (u.pathname.endsWith('/memberships') && init.method === 'GET')
        return Promise.resolve(answer(200, { id: url, context: { id: DEMO_LMS.contextId }, members: lms.members }));
      if (u.pathname.endsWith('/lineitems')) return Promise.resolve(answer(200, []));
      return Promise.resolve(answer(404, null));
    },
  };
  return lms;
}

export interface DemoLms {
  readonly platformId: string;
  /** a learner's first launch into the class (a welcome) and a teacher's request to pick content */
  readonly learnerLaunch: string;
  readonly teacherPick: string;
}

const LEARNER = 'http://purl.imsglobal.org/vocab/lis/v2/membership#Learner';
const INSTRUCTOR = 'http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor';
const subOf = (personId: string): string => 'u-' + personId.slice(-4);

/** links the demo school's class to a course of the fake platform (see the header) */
export async function seedDemoLms(fake: FakeInstitutions, demo: DemoSchool): Promise<DemoLms> {
  const { owner, teacher, learners } = demo.people;
  const tenantId = demo.school.id;
  const base = DEMO_LMS.issuer;
  const ops = fake.client(owner);
  const now = fake.now();
  const H = 3_600_000;
  const platform = await ops.integRegisterLtiPlatform({
    tenantId,
    issuer: base,
    clientId: DEMO_LMS.clientId,
    authLoginUrl: base + '/mod/lti/auth.php',
    authTokenUrl: base + '/mod/lti/token.php',
    jwksUrl: base + '/mod/lti/certs.php',
    deploymentIds: [DEMO_LMS.deploymentId],
  });
  const course = `${base}/mod/lti/services.php/${DEMO_LMS.contextId}`;
  // a learner of the school, linked to the platform and in its course, not in the class yet
  await fake.store.transact(owner, tx =>
    tx.tenancy.addMembership({ tenantId, personId: DEMO_LMS.joiner, roles: ['learner'], status: 'active', createdAt: now, updatedAt: now }),
  );
  await fake.client(DEMO_LMS.joiner).iamSetDisplayName({ tenantId, displayName: DEMO_LMS.joinerName });
  // the homework grades of the class's work (Fractions) that went back to the platform: entries the gradebook took from
  // the work's marking (grade.record with the assignment), kept as such
  await fake.store.transact(teacher, async tx => {
    for (const [i, p] of learners.slice(0, 3).entries())
      await tx.gradebook.record({
        id: `ge_demo_lms_${String(i)}`,
        tenantId,
        classId: demo.classId,
        learnerId: p,
        category: 'homework',
        score: 7500,
        raw: '15.0',
        outcomes: [],
        assignmentId: demo.assignmentId,
        takenAt: now - 6 * H,
        replaces: null,
        reason: '',
        recordedBy: teacher,
        recordedAt: now - 6 * H,
      });
  });
  const linked = [teacher, ...learners.slice(0, 4), DEMO_LMS.joiner];
  const lineItemId = 'lli_demo_1';
  await fake.store
    .transact(owner, async tx => {
      for (const p of linked)
        await tx.lti.saveUser({
          tenantId,
          platformId: platform.platformId,
          sub: subOf(p),
          personId: p,
          createdAt: now - 48 * H,
          lastLaunchAt: now - 2 * H,
        });
      await tx.lti.linkContext({
        tenantId,
        platformId: platform.platformId,
        contextId: DEMO_LMS.contextId,
        classId: demo.classId,
        membershipsUrl: course + '/memberships',
        lineItemsUrl: course + '/lineitems',
        agsScopes: [LTI.scope.lineItem, LTI.scope.score],
        rosterSync: false,
        // newest first, as the store keeps it (roster.ts, docs/adr/103)
        rosterLog: [
          { at: now - 3 * H, trigger: 'launch', joined: 0, left: 0, same: 6, waiting: 2, error: null },
          { at: now - 26 * H, trigger: 'manual', joined: 5, left: 0, same: 1, waiting: 3, error: null },
        ],
        createdAt: now - 48 * H,
        updatedAt: now - 3 * H,
      });
      await tx.lti.saveLineItem({
        id: lineItemId,
        tenantId,
        platformId: platform.platformId,
        classId: demo.classId,
        contextId: DEMO_LMS.contextId,
        assignmentId: demo.assignmentId,
        lineItemUrl: course + '/lineitems/7',
        label: 'Fractions',
        scoreMaximum: 20,
        createdAt: now - 24 * H,
        updatedAt: now - 24 * H,
      });
      const score = (learner: string, status: 'sent' | 'pending' | 'failed', i: number) => ({
        id: `lsc_demo_${String(i)}`,
        tenantId,
        platformId: platform.platformId,
        lineItemId,
        classId: demo.classId,
        learnerId: learner,
        userSub: subOf(learner),
        score: 7500,
        entryId: `ge_demo_lms_${String(i - 1)}`,
        status,
        attempts: status === 'pending' ? 0 : status === 'failed' ? 5 : 1,
        nextAt: now + H,
        httpStatus: status === 'failed' ? 422 : status === 'sent' ? 200 : null,
        error: status === 'failed' ? 'refused' : null,
        requestedBy: teacher,
        createdAt: now - 5 * H,
        updatedAt: now - 4 * H,
      });
      return score;
    })
    .then(score =>
      // the class's teacher queues its grades (as integ.lti_post_score does)
      fake.store.transact(teacher, tx =>
        tx.lti.addScores([
          score(learners[0] ?? '', 'sent', 1),
          score(learners[1] ?? '', 'failed', 2),
          score(learners[2] ?? '', 'pending', 3),
        ]),
      ),
    );
  // on the platform's course: the teacher, the first three learners and the joiner active; the fourth learner left the
  // course (Inactive); two people who have not opened Noema yet (waiting). The fifth and sixth learners are only in Noema.
  fake.lms.members = [
    { user_id: subOf(teacher), roles: [INSTRUCTOR], status: 'Active' },
    ...learners.slice(0, 3).map(p => ({ user_id: subOf(p), roles: [LEARNER], status: 'Active' as const })),
    { user_id: subOf(learners[3] ?? ''), roles: [LEARNER], status: 'Inactive' },
    { user_id: subOf(DEMO_LMS.joiner), roles: [LEARNER], status: 'Active' },
    { user_id: 'u-new-1', roles: [LEARNER], status: 'Active' },
    { user_id: 'u-new-2', roles: [LEARNER], status: 'Active' },
  ];
  const facts = (person: string, role: 'teacher' | 'learner', pick: boolean): LaunchFacts => ({
    // what the platform shares about the newcomer (name and e-mail claims); the teacher's platform shares nothing
    issuer: base,
    clientId: DEMO_LMS.clientId,
    messageType: pick ? 'LtiDeepLinkingRequest' : 'LtiResourceLinkRequest',
    deploymentId: DEMO_LMS.deploymentId,
    sub: subOf(person),
    role,
    roles: [role === 'teacher' ? INSTRUCTOR : LEARNER],
    name: person === DEMO_LMS.newcomer ? DEMO_LMS.newcomerName : null,
    email: person === DEMO_LMS.newcomer ? 'gia.nikolaou@students.uni.example' : null,
    locale: null,
    context: { id: DEMO_LMS.contextId, title: 'Maths B (Moodle)' },
    resourceLinkId: pick ? null : 'rl-1',
    targetLinkUri: 'https://api.inst.test/lti/launch',
    target: pick ? null : 'class',
    ags: { lineItemsUrl: course + '/lineitems', lineItemUrl: null, scopes: [LTI.scope.lineItem, LTI.scope.score] },
    nrps: { membershipsUrl: course + '/memberships' },
    deepLinking: pick
      ? { returnUrl: base + '/mod/lti/contentitem_return.php', acceptTypes: ['ltiResourceLink'], acceptMultiple: true, data: null }
      : null,
    returnUrl: base + '/course/view.php?id=101',
    presentation: 'iframe',
  });
  const launch = (id: string, person: string, role: 'teacher' | 'learner', pick: boolean): LtiLaunch => ({
    id,
    tenantId,
    platformId: platform.platformId,
    nonce: 'nonce-' + id,
    personId: person,
    facts: facts(person, role, pick),
    createdAt: now,
    expiresAt: now + 600_000,
    usedAt: null,
    classId: null,
    answeredAt: null,
  });
  const learnerLaunch = 'll_demo_welcome';
  const teacherPick = 'll_demo_pick';
  // the learner's first launch: a member the launch's endpoint just linked (it adds them to the school as it does)
  const newcomer = DEMO_LMS.newcomer;
  await fake.store.transact(owner, tx =>
    tx.tenancy.addMembership({ tenantId, personId: newcomer, roles: ['learner'], status: 'active', createdAt: now, updatedAt: now }),
  );
  await fake.client(newcomer).iamSetDisplayName({ tenantId, displayName: DEMO_LMS.newcomerName });
  await fake.store.transact(owner, async tx => {
    await tx.lti.saveUser({
      tenantId,
      platformId: platform.platformId,
      sub: subOf(newcomer),
      personId: newcomer,
      createdAt: now,
      lastLaunchAt: now,
    });
    await tx.lti.addLaunch(launch(learnerLaunch, newcomer, 'learner', false));
    await tx.lti.addLaunch(launch(teacherPick, teacher, 'teacher', true));
  });
  return { platformId: platform.platformId, learnerLaunch, teacherPick };
}
