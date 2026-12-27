/**
 * The institutions area without a server (docs/adr/054, docs/handoff/ui2-screens.md): noema-api itself (createApi, the
 * real operation bus, every handler, the memory adapters) answering in this process, reached through the app's real HTTP
 * transport (src/adapters/http-ops/transport.ts) — so a screen's test calls exactly what the app calls, and the server's
 * rules (roles, row-level rules, validation) answer as they do in the cluster. Node only (it bundles the server):
 * the browser tests route the page's calls to `fake.api.fetch` (tests/inst_harness.js).
 *
 *   const fake = fakeInstitutions();                 // an empty server, its clock at fake.now()
 *   const demo = await seedDemoSchool(fake);         // a demo school and a tutoring practice (DEMO below)
 *   const ops = fake.client(demo.people.teacher);    // the typed client as that person: ops.classListSpaces({ tenantId })
 *   const ctx = fake.context(demo.people.teacher, demo.school.id)  // an InstContext for mounting one screen
 *
 * Tokens are "fake:<person id>": the fake's verifier takes them as that person, with a signed-in person's scopes.
 */
import { BODY_QUERIES, createClient, type NoemaOpsClient } from '../contracts/generated/ops-sdk.ts';
import { kindOfOp, withAgreedOps } from './inst-agreed.ts';
import { agreedContracts } from './inst-fake-contracts.ts';
import { ok } from '../kernel/result.ts';
import type { Role } from '../contracts/tenancy.ts';
import { DPA_VERSION } from '../contracts/consent.ts';
import { httpOpsTransport, type HttpOpsTransport } from '../adapters/http-ops/transport.ts';
import { memoryInbox, memoryJobStore, memoryOutbox, memoryQueue } from '../adapters/memory/dispatch.ts';
import { discardTracer } from '../adapters/otel/tracer.ts';
import { qaPackJob } from '../features/analytics/application/qa/qa-exports.ts';
import { qaTemplateCatalog } from '../plugins/qa/catalog.ts';
import { createWorker } from './noema-worker.ts';
import { memoryTenancy, type MemoryTenancy } from '../adapters/memory/tenancy.ts';
import { memoryFiles, type MemoryFiles } from '../adapters/storage/memory-files.ts';
import type { InstContext, InstTenant } from '../ui/screens/inst/registry.ts';
import { instPeople } from '../ui/screens/inst/kit.ts';
import { createApi, forgetOf, type Api } from './api.ts';
import { instScreens } from './inst-screens.ts';
import { fakeLms, type FakeLms } from './inst-fake-lms.ts';

export const FAKE_API_URL = 'https://api.inst.test';
export const fakeToken = (person: string): string => 'fake:' + person;
/** how far the fake's clock moves on with each request of a browser page (tests/inst_harness.js, phase-4 review S3-28) */
export const FAKE_TICK_MS = 100;
/** the fake's key of the secret box (32 bytes of 7, base64): a test key, never a real one */
const FAKE_SECRETS_KEY = 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=';

export interface FakeInstitutions {
  readonly api: Api;
  /** the memory store behind the server (memberships and relations a seed adds directly, as the tests of the handlers do) */
  readonly store: MemoryTenancy;
  /** the file store behind the server: files.put(token, bytes, mime, now) stands for a device's upload of a part */
  readonly files: MemoryFiles;
  /** the learning platform the server reaches (its tool fetch; inst-fake-lms.ts) */
  readonly lms: FakeLms;
  now(): number;
  /** moves the server's clock (ms since the epoch) */
  setNow(t: number): void;
  /** runs the jobs waiting, as noema-worker does (the quality-assurance packs, docs/adr/106) → how many ran */
  runJobs(): Promise<number>;
  /** the app's HTTP transport, as this person (service: the platform's service acting for them), to the fake API */
  transport(person: string, service?: boolean): HttpOpsTransport;
  client(person: string, service?: boolean): NoemaOpsClient;
  /** what a screen gets from the area: as this person, in this tenant (their roles read from the server) */
  context(
    person: string,
    tenantId: string,
    route?: { params?: Readonly<Record<string, string>>; query?: Readonly<Record<string, string>> },
  ): Promise<InstContext>;
}

export function fakeInstitutions(o: { readonly now?: number } = {}): FakeInstitutions {
  let now = o.now ?? Date.UTC(2027, 1, 1, 9);
  let n = 0;
  const clock = (): number => now;
  // ids shaped like the cluster's (UUIDs), so a screen that draws an id is caught by the gates (S3-30)
  const newId = (): string => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const outbox = memoryOutbox(clock);
  const jobs = memoryJobStore();
  const store = memoryTenancy(outbox, { forgetJobs: forgetOf(jobs) });
  const files = memoryFiles();
  const lms = fakeLms();
  const made = createApi(
    // a fixed test key seals the tenants' secrets (a school's LRS, docs/adr/097), so their screens can be tried
    { NOEMA_API_VERSION: 'fake', NOEMA_ENVIRONMENT: 'development', NOEMA_API_ORIGINS: '*', NOEMA_SECRETS_KEY: FAKE_SECRETS_KEY },
    {
      now: clock,
      newId,
      jobs,
      outbox,
      tenancy: store.transact,
      files,
      toolFetch: lms.fetch,
      verifier: {
        // "fake:<id>" is that person; "fake-service:<id>" the platform's service acting for them (what creates a school)
        verify: token =>
          Promise.resolve(
            ok({
              subject: token.replace(/^fake(-service)?:/, ''),
              role: token.startsWith('fake-service:') ? 'service_role' : 'authenticated',
              scopes: [],
              expiresAt: now + 3_600_000,
            }),
          ),
      },
    },
  );
  // the contracts agreed in the second review that this tree's server does not answer yet (inst-fake-contracts.ts)
  const served = agreedContracts(req => made.fetch(req), store);
  const api: Api = { ...made, fetch: served };
  const transport = (person: string, service = false): HttpOpsTransport =>
    httpOpsTransport({
      baseUrl: FAKE_API_URL,
      fetch: req => api.fetch(req),
      token: () => Promise.resolve(service ? 'fake-service:' + person : fakeToken(person)),
      kindOf: kindOfOp,
      inBody: op => BODY_QUERIES.has(op),
      newKey: () => `key-${newId()}`,
      sleep: () => Promise.resolve(),
    });
  const client = (person: string, service = false): NoemaOpsClient => {
    const t = transport(person, service);
    return withAgreedOps(createClient(t), t);
  };
  const registry = instScreens();
  // the worker's job runner on the same store, with the handlers noema-worker-node.ts registers that the screens start
  const worker = createWorker({
    outbox,
    queue: memoryQueue(clock),
    inbox: memoryInbox(),
    jobs,
    tracer: discardTracer(clock, b => {
      crypto.getRandomValues(b as Uint8Array<ArrayBuffer>);
      return b;
    }),
    now: clock,
    worker: 'fake',
  });
  worker.handleJob('report.export_qa_pack', qaPackJob({ transact: store.transact, now: clock, newId, templates: qaTemplateCatalog() }));
  return {
    api,
    store,
    files,
    lms,
    now: clock,
    setNow: t => {
      now = t;
    },
    async runJobs() {
      let ran = 0;
      while (await worker.runJob()) ran++;
      return ran;
    },
    transport,
    client,
    async context(person, tenantId, route = {}) {
      const ops = client(person);
      const all = (await ops.iamListMyMemberships({})).memberships;
      const tenants: InstTenant[] = all.map(x => ({
        id: x.tenantId,
        name: x.tenantName ?? '',
        kind: x.tenantKind ?? null,
        roles: x.roles,
      }));
      const tenant = tenants.find(x => x.id === tenantId);
      if (!tenant) throw new Error(`${person} is not a member of ${tenantId}`);
      return {
        ops,
        tenant,
        person,
        params: route.params ?? {},
        query: route.query ?? {},
        can: (...roles) => roles.some(r => tenant.roles.includes(r)),
        href: (id, params, query) => registry.href(id, params, query),
        go: () => undefined,
        toast: () => undefined,
        people: instPeople(ops, tenant.id),
        tenants,
        switchTo: () => undefined,
        refresh: () => Promise.resolve(),
      };
    },
  };
}

/** The people of the demo (ids are what the fake's tokens name: UUIDs, as Supabase's user ids are). */
export const DEMO = Object.freeze({
  owner: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0001',
  teacher: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0002',
  guardian: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0003',
  learners: Object.freeze([
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0011',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0012',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0013',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0014',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0015',
    '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0016',
  ]),
  outsider: '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0099',
});

/** the names the demo's people give themselves in each tenant (iam.set_display_name); the sixth learner gives none */
export const DEMO_NAMES: Readonly<Record<string, string>> = Object.freeze({
  [DEMO.owner]: 'Eleni Papadaki',
  [DEMO.teacher]: 'Nikos Georgiou',
  [DEMO.guardian]: 'Maria Pappa',
  [DEMO.learners[0] ?? '']: 'Ana Pappa',
  [DEMO.learners[1] ?? '']: 'Ben Ioannou',
  [DEMO.learners[2] ?? '']: 'Chloe Dimou',
  [DEMO.learners[3] ?? '']: 'Dan Kostas',
  [DEMO.learners[4] ?? '']: 'Eva Lamprou',
});

export interface DemoSchool {
  readonly people: typeof DEMO;
  /** a school: owner, a teacher, six learners in one class, a guardian of the first learner */
  readonly school: { readonly id: string; readonly name: string };
  readonly classId: string;
  /** an assignment of the class (20 points, due in two days, published), handed in by the first two learners */
  readonly assignmentId: string;
  /** the class's gradebook: categories homework (30) and tests (70), a test grade for every learner */
  readonly categories: readonly string[];
  /** the teacher's own tutoring practice: the first learner as a client, with a booking tomorrow */
  readonly practice: { readonly id: string; readonly name: string };
  readonly clientId: string;
  readonly bookingId: string;
}

const iso = (t: number): string => new Date(t).toISOString();
const DAY = 86_400_000;

/**
 * Builds the demo every screen test starts from (the same each time: the fake's ids and clock are deterministic).
 * The teacher belongs to two tenants (the school and their practice), so the tenant switcher has something to switch.
 */
export async function seedDemoSchool(fake: FakeInstitutions): Promise<DemoSchool> {
  const as = (p: string): NoemaOpsClient => fake.client(p);
  const member = async (tenantId: string, personId: string, role: Role, by: string = DEMO.owner): Promise<void> => {
    const t = fake.now();
    await fake.store.transact(by, tx =>
      tx.tenancy.addMembership({ tenantId, personId, roles: [role], status: 'active', createdAt: t, updatedAt: t }),
    );
  };
  const owner = as(DEMO.owner),
    teacher = as(DEMO.teacher);
  // a school is created by the platform's service, for its owner
  const school = await fake
    .client(DEMO.owner, true)
    .orgCreateTenant({ kind: 'school', name: 'Demo School', country: 'GR', ownerId: DEMO.owner });
  await member(school.id, DEMO.teacher, 'teacher');
  await member(school.id, DEMO.guardian, 'guardian');
  const first = DEMO.learners[0] ?? '';
  await fake.store.transact(DEMO.owner, tx =>
    tx.access.addRelation({
      tenantId: school.id,
      subjectId: DEMO.guardian,
      relation: 'guardian_of',
      objectId: first,
      createdBy: DEMO.owner,
      createdAt: fake.now(),
    }),
  );
  await owner.auditSignDpa({ tenantId: school.id, textVersion: DPA_VERSION, signerName: 'Demo Owner', signerRole: 'Owner' });
  const space = await teacher.classCreateSpace({ tenantId: school.id, title: 'Maths B' });
  const inv = await teacher.enrolCreateInvitation({ tenantId: school.id, role: 'learner', classId: space.id });
  for (const p of DEMO.learners) await as(p).enrolAcceptInvitation({ code: inv.code });
  // the third demo learner gave the consent purpose `media`, which photos and recordings in a hand-in need (S2-02)
  for (const p of DEMO.learners.slice(2, 3))
    await fake.store.transact(p, tx =>
      tx.consent.record({
        id: `cs_media_${p}`,
        tenantId: school.id,
        subjectId: p,
        purpose: 'media',
        textVersion: 'media@2026-12-23',
        basis: 'self',
        givenBy: p,
        status: 'given',
        givenAt: fake.now(),
        withdrawnBy: null,
        withdrawnAt: null,
      }),
    );
  const assignment = await teacher.assignCreateFromBank({
    tenantId: school.id,
    classId: space.id,
    title: 'Fractions',
    dueAt: iso(fake.now() + 2 * DAY),
    items: ['q1', 'q2'],
    points: 20,
    latePolicy: { kind: 'accept' },
  });
  await teacher.assignPublish({ tenantId: school.id, assignmentId: assignment.id });
  for (const p of DEMO.learners.slice(0, 2)) {
    const ops = as(p);
    await ops.assignStartSubmission({ tenantId: school.id, assignmentId: assignment.id });
    await ops.assignSubmit({ tenantId: school.id, assignmentId: assignment.id, clientKey: 'demo-' + p, text: 'My answers' });
  }
  const categories = [
    { key: 'homework', name: 'Homework', weight: 30 },
    { key: 'tests', name: 'Tests', weight: 70 },
  ];
  await teacher.gradeDefineCategories({ tenantId: school.id, classId: space.id, categories });
  for (const [i, p] of DEMO.learners.entries())
    await teacher.gradeRecord({ tenantId: school.id, classId: space.id, learnerId: p, category: 'tests', value: String(12 + i) });
  // the teacher's own practice, with the first learner as a client and a lesson tomorrow
  const practice = await teacher.orgCreateTenant({ kind: 'tutor', name: 'Demo Tutoring', country: 'GR' });
  await member(practice.id, first, 'learner', DEMO.teacher);
  await teacher.auditSignDpa({ tenantId: practice.id, textVersion: DPA_VERSION, signerName: 'Demo Teacher', signerRole: 'Owner' });
  const client = await teacher.tutorAddClient({ tenantId: practice.id, learnerId: first, name: 'Ana' });
  await teacher.tutorSetAvailability({
    tenantId: practice.id,
    timeZone: 'Europe/Athens',
    rules: [1, 2, 3, 4, 5, 6, 7].map(day => ({ day, start: '08:00', end: '21:00' })),
    lessonMinutes: 60,
  });
  // every member names themselves in each tenant (the sixth learner does not: "No name yet")
  for (const [tenantId, people] of [
    [school.id, [DEMO.owner, DEMO.teacher, DEMO.guardian, ...DEMO.learners]],
    [practice.id, [DEMO.teacher, first]],
  ] as const)
    for (const p of people) {
      const name = DEMO_NAMES[p];
      if (name) await as(p).iamSetDisplayName({ tenantId, displayName: name });
    }
  // the lesson is tomorrow at noon on this device's calendar, whatever the hour now (a test that reads "Next: tomorrow"
  // must not depend on the time of day it runs at: at 22:00 UTC, now + 26 h was the day after tomorrow)
  const noon = new Date(fake.now());
  noon.setDate(noon.getDate() + 1);
  noon.setHours(12, 0, 0, 0);
  const booking = await teacher.tutorBook({ tenantId: practice.id, clientId: client.id, startsAt: iso(noon.getTime()) });
  return {
    people: DEMO,
    school: { id: school.id, name: school.name },
    classId: space.id,
    assignmentId: assignment.id,
    categories: categories.map(c => c.key),
    practice: { id: practice.id, name: practice.name },
    clientId: client.id,
    bookingId: booking.id,
  };
}
