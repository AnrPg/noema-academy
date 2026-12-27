/* The frame of the institutions area after the second phase-2 review (S3, round 2): the focus after every move, the menu's
   Escape, the badges' own words, the nav of a one-tutor practice, people's names read by 50 with a visible failure, and a
   members list that never hides an error. Over the fake server and the demo school, as inst-root.test.ts. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import type { NoemaOpsClient } from '../contracts/generated/ops-sdk.ts';
import { instPeople, PEOPLE_BATCH, tenantMembers, type NoemaInstArea } from '../ui/screens/inst/index.ts';
import type { InstContext } from '../ui/screens/inst/registry.ts';
import type { InstChrome, InstPageDeps, InstSpaceReport } from './inst-door.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instRoot } from './inst-root.ts';
import { instServices, until } from './inst-test-kit.ts';
import { loadInstArea } from './inst-elements.ts';
import { seedAdmin } from './inst-admin-seed.ts';

let fake: FakeInstitutions, demo: DemoSchool;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
});
afterEach(() => {
  document.body.replaceChildren();
});

/** the area as the shell drives it: every move draws a new page (a new host) and mounts the same area into it */
function shell(person: string, tenantId?: string) {
  const kept = new Map<string, string>();
  if (tenantId) kept.set(person, tenantId);
  let told: InstSpaceReport | null = null;
  const deps: InstPageDeps = {
    apiUrl: 'https://api.inst.test',
    token: () => Promise.resolve('fake:' + person),
    person: () => person,
    recall: () => kept.get(person) ?? null,
    remember: id => kept.set(person, id),
    go: () => undefined,
    toast: () => undefined,
    signIn: () => undefined,
    locale: () => 'en',
    loadArea: () => Promise.reject(new Error('the test hands the elements to instRoot')),
    space: s => {
      told = s;
    },
  };
  const piece = instRoot({ services: instServices(), transport: () => fake.transport(person), loadArea: loadInstArea });
  let host = document.createElement('div');
  const move = (hash: string): InstChrome => {
    (document.activeElement as HTMLElement | null)?.blur();
    const next = document.createElement('div');
    host.replaceWith(next);
    if (!next.isConnected) document.body.append(next);
    host = next;
    return piece.mount(hash, host, deps);
  };
  const area = (): NoemaInstArea => host.querySelector('noema-inst-area') as NoemaInstArea;
  /** what the area told the frame last (docs/adr/073): its space, sections and the one shown */
  const space = (): InstSpaceReport | null => told;
  return { move, area, host: () => host, space };
}
const keys = (s: InstSpaceReport | null): string[] => (s?.tabs ?? []).map(t => t.key.replace(/^inst:/, ''));

describe('the frame (phase-2 review S3, round 2)', () => {
  test('R2-S3-01: after every move, to a loaded area or a screen that draws its heading late, the focus is on its heading', async () => {
    const p = shell(DEMO.owner, demo.school.id);
    p.move('#/inst');
    await until(() => p.host().querySelector('noema-inst-home h1'));
    const moves = [
      ['#/inst/admin/audit', 'noema-inst-admin-audit'],
      ['#/inst/admin/settings', 'noema-inst-admin-settings'],
      ['#/inst/admin/members', 'noema-inst-admin-members'],
      [`#/inst/class/${demo.classId}`, 'noema-inst-class-space'],
      ['#/inst/class', 'noema-inst-class-list'],
      [`#/inst/class/${demo.classId}`, 'noema-inst-class-space'],
    ] as const;
    for (const [hash, tag] of moves) {
      p.move(hash);
      await until(() => p.host().querySelector(`${tag} h1`));
      const h = await until(() => (document.activeElement?.tagName === 'H1' ? document.activeElement : null), 4000).catch(() => null);
      assert.ok(
        h && p.host().contains(h),
        `${hash}: the focus is on its heading (it is on ${document.activeElement?.tagName ?? 'nothing'})`,
      );
    }
  });

  test('R2-S3-01: the area’s first screen leaves the focus where it is; a field the person chose keeps it', async () => {
    const p = shell(DEMO.owner, demo.school.id);
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    p.move('#/inst');
    await until(() => p.host().querySelector('noema-inst-home h1'));
    await new Promise(r => setTimeout(r, 50));
    assert.notEqual(document.activeElement?.tagName, 'H1');
  });

  test('the space tells the frame its sections; a section of several screens shows them as a row, the screen current', async () => {
    const p = shell(DEMO.owner, demo.school.id);
    p.move('#/inst/admin/settings');
    await until(() => p.space()?.tab === 'inst:org');
    assert.deepEqual(keys(p.space()), [
      'today',
      'classes',
      'work',
      'grades',
      'teaching',
      'messages',
      'timetable',
      'org',
      'reports',
      'compliance',
    ]);
    assert.equal(p.space()?.kind, 'work');
    assert.equal(p.space()?.name, 'Demo School');
    const sub = await until(() => p.host().querySelector('nav.ia-sub'));
    assert.equal(sub.querySelector('a[aria-current="page"]')?.getAttribute('href'), '#/inst/admin/settings');
    // a deep screen keeps its section current; Messages holds Notifications and, since phase 4, the screens of "comm"
    // (docs/adr/082, 088), so it shows them as a row with Notifications current
    p.move('#/inst/notify');
    await until(() => p.space()?.tab === 'inst:messages');
    const row = await until(() => p.host().querySelector('nav.ia-sub a[aria-current="page"]'));
    assert.equal(row.getAttribute('href'), '#/inst/notify');
    assert.ok(p.host().querySelector('nav.ia-sub a[href="#/inst/comm/messages"]'));
  });

  test('review 1 S2-04: the frame’s tab of a nested screen is its section, never Today, also when the area says nothing new', async () => {
    const p = shell(DEMO.owner, demo.school.id);
    p.move('#/inst/admin/settings');
    await until(() => p.space()?.tab === 'inst:org');
    // the same section again: the area tells the frame nothing new, so the tab must come with the chrome
    for (const hash of [
      '#/inst/school/rooms',
      '#/inst/lms',
      '#/inst/lms/connect',
      '#/inst/grad/transcripts',
      '#/inst/cred/issued',
      '#/inst/prog/programme/X',
    ])
      assert.equal(p.move(hash).tab, 'inst:org', hash);
    assert.equal(p.move(`#/inst/class/${demo.classId}`).tab, 'inst:classes');
    assert.equal(p.move('#/inst').tab, 'inst:today');
    const l = shell(DEMO.learners[0] ?? '', demo.school.id);
    l.move('#/inst');
    await until(() => l.space()?.kind === 'school');
    for (const hash of ['#/inst/prog/register', '#/inst/prog/catalogue', '#/inst/grad/audit'])
      assert.equal(l.move(hash).tab, 'inst:grades', hash);
  });

  test('R2-S3-14: a one-tutor practice with no class shows no work or grades, and its admin section is "Admin"', async () => {
    const t = shell(DEMO.teacher, demo.practice.id);
    t.move('#/inst');
    await until(() => t.space()?.kind === 'tutor');
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(keys(t.space()), ['today', 'calendar', 'clients', 'classes', 'teaching', 'messages', 'practice']);
    // the words follow the kind: a tutor's clients are its students, its classes groups
    assert.deepEqual(
      t
        .space()
        ?.tabs.filter(x => ['inst:clients', 'inst:classes', 'inst:practice'].includes(x.key))
        .map(x => x.label),
      ['Students', 'Groups', 'Admin'],
    );
    const l = shell(DEMO.learners[0] ?? '', demo.practice.id);
    l.move('#/inst');
    await until(() => l.space()?.kind === 'school');
    const mine = keys(l.space());
    assert.ok(!mine.includes('classes') && !mine.includes('work') && !mine.includes('grades'), mine.join());
    // the school keeps every section
    const s = shell(DEMO.teacher, demo.school.id);
    s.move('#/inst');
    await until(() => keys(s.space()).includes('grades'));
  });

  test('"Get started" leaves the nav once every setup step is done, and stays while it is open', async () => {
    const f = fakeInstitutions(),
      d = await seedDemoSchool(f);
    const was = fake;
    fake = f;
    try {
      const subs = (h: Element): string[] => [...h.querySelectorAll('nav a')].map(a => a.textContent.trim());
      const a = shell(DEMO.owner, d.school.id);
      // (phase-4 review S3-15: Settings has a group of its own; Get started sits in Setup, with the structure)
      a.move('#/inst/school/structure');
      await until(() => subs(a.host()).some(x => /Structure/.test(x)));
      await new Promise(r => setTimeout(r, 50));
      assert.ok(
        subs(a.host()).some(x => /Get started/.test(x)),
        'a step to do: it stays',
      );
      const now = await f.client(DEMO.owner).orgGetSettings({ tenantId: d.school.id });
      await f.client(DEMO.owner).orgUpdateSettings({ tenantId: d.school.id, revision: now.revision, lessonMinutes: 45 });
      const b = shell(DEMO.owner, d.school.id);
      b.move('#/inst/school/structure');
      await until(() => subs(b.host()).some(x => /Structure/.test(x)) && !subs(b.host()).some(x => /Get started/.test(x)));
      b.move('#/inst/admin');
      await until(() => subs(b.host()).some(x => /Get started/.test(x)));
    } finally {
      fake = was;
    }
  });

  test('the overview: one tile per thing that waits, each opening its list; every section folded below', async () => {
    const f = fakeInstitutions(),
      d = await seedDemoSchool(f);
    await seedAdmin(f, d);
    const was = fake;
    fake = f;
    try {
      const o = shell(DEMO.owner, d.school.id);
      o.move('#/inst');
      const approve = await until(() => o.host().querySelector<HTMLAnchorElement>('noema-inst-home a.ia-t-approve'));
      assert.equal(approve.getAttribute('href'), '#/inst/admin/oversight');
      assert.match(approve.textContent, /1\s*to approve/);
      const grade = await until(() => o.host().querySelector<HTMLAnchorElement>('noema-inst-home a.ia-t-grade'));
      assert.equal(grade.getAttribute('href'), '#/inst/grades/board');
      const all = o.host().querySelector('noema-inst-home details.ia-all');
      assert.ok(all && !all.hasAttribute('open'), 'the sections are folded');
      assert.ok([...all.querySelectorAll('a')].some(a => a.getAttribute('href') === '#/inst/admin/oversight'));
      // a teacher decides no oversight: no tile of it; the unread notifications are a tile that opens the inbox
      const t = shell(DEMO.teacher, d.school.id);
      t.move('#/inst');
      const unread = await until(() => t.host().querySelector<HTMLAnchorElement>('noema-inst-home a.ia-t-badge'));
      assert.equal(unread.getAttribute('href'), '#/inst/notify');
      assert.match(unread.textContent, /unread/);
      assert.equal(t.host().querySelector('noema-inst-home .ia-t-approve'), null);
    } finally {
      fake = was;
    }
  });

  test('R2-S3-15: the title takes the heading’s words; a page that does not open here has a heading, a title and the focus', async () => {
    const t = shell(DEMO.teacher, demo.school.id);
    t.move('#/inst');
    await until(() => t.host().querySelector('noema-inst-home h1'));
    t.move(`#/inst/class/${demo.classId}`);
    const h = await until(() => t.host().querySelector<HTMLElement>('noema-inst-class-space h1'));
    await until(() => document.title.startsWith(h.textContent.replace(/\s+/g, ' ').trim()));
    t.move('#/inst/tutor/mine');
    const closed = await until(() => t.host().querySelector<HTMLElement>('.ia-closed h1'));
    await until(() => document.activeElement === closed);
    assert.ok(document.title.startsWith(closed.textContent.trim()), document.title);
    t.move('#/inst/nowhere');
    const lost = await until(() =>
      /not found/.test(t.host().querySelector('.ia-closed h1')?.textContent ?? '') ? t.host().querySelector('.ia-closed h1') : null,
    );
    await until(() => document.activeElement === lost);
    assert.match(document.title, /^Page not found/);
  });

  test('R2-S3-17: a learner of the school has its own space: Today, Classes, My work, Grades, Messages', async () => {
    const p = shell(DEMO.learners[0] ?? '', demo.school.id);
    p.move('#/inst');
    await until(() => p.space()?.kind === 'school');
    assert.deepEqual(keys(p.space()), ['today', 'classes', 'work', 'grades', 'messages']);
    assert.equal(p.space()?.tabs.find(x => x.key === 'inst:work')?.label, 'My work');
  });
});

describe('names and members (R2-S3-02, R2-S3-03)', () => {
  const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `3f2c9e1a-0b7d-4c55-8e21-${String(i).padStart(12, '0')}`);

  test('iam.get_people is asked by 50 ids at most, and a failed batch is kept, said and asked again', async () => {
    const asked: number[] = [];
    let fail = true;
    let told = 0;
    const ops = {
      iamGetPeople: (input: { personIds: readonly string[] }) => {
        asked.push(input.personIds.length);
        if (fail) return Promise.reject(Object.assign(new Error('down'), { code: 'dependency.unavailable' }));
        return Promise.resolve({ items: input.personIds.map(personId => ({ personId, displayName: 'N ' + personId.slice(-2) })) });
      },
    } as unknown as NoemaOpsClient;
    const people = instPeople(ops, 'tn_1', () => {
      told++;
    });
    await people.load(ids(120));
    assert.equal(PEOPLE_BATCH, 50);
    assert.deepEqual(asked, [50, 50, 20]);
    assert.equal(people.failed(), 120);
    assert.equal(told, 1);
    fail = false;
    await people.retry();
    assert.equal(people.failed(), 0);
    assert.equal(people.name(ids(120)[119] ?? ''), 'N 19');
  });

  test('the area says when names could not be loaded, with Try again', async () => {
    const p = shell(DEMO.owner, demo.school.id);
    p.move('#/inst');
    await until(() => p.area().tenant);
    const ctx = (p.host().querySelector('noema-inst-home') as HTMLElement & { ctx: InstContext }).ctx;
    const orig = ctx.ops.iamGetPeople.bind(ctx.ops);
    (ctx.ops as { iamGetPeople: unknown }).iamGetPeople = () =>
      Promise.reject(Object.assign(new Error('x'), { code: 'dependency.unavailable' }));
    await ctx.people.load(['3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0aaa']);
    await until(() => p.host().querySelector('.ia-names-lost'));
    (ctx.ops as { iamGetPeople: unknown }).iamGetPeople = orig;
    p.host().querySelector<HTMLButtonElement>('.ia-names-lost button')?.click();
    await until(() => !p.host().querySelector('.ia-names-lost'));
  });

  test('tenantMembers answers none only to a refusal; any other failure is thrown, and a cut list says so', async () => {
    const ctx = await fake.context(DEMO.owner, demo.school.id);
    const all = await tenantMembers(ctx);
    assert.ok(all.length >= 9 && !all.truncated);
    const learner = await fake.context(DEMO.learners[1] ?? '', demo.school.id);
    const few = await tenantMembers(learner); // a learner lists what the server lets them (or nothing): never an error
    assert.ok(few.length < all.length);
    const broken = {
      ...ctx,
      ops: { ...ctx.ops, iamListMembers: () => Promise.reject(Object.assign(new Error('down'), { code: 'dependency.unavailable' })) },
    } as InstContext;
    await assert.rejects(tenantMembers(broken), (e: unknown) => (e as { code?: string }).code === 'dependency.unavailable');
  });
});
