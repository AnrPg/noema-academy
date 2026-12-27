/* The institutions area (docs/adr/054) in a DOM (happy-dom), over the fake server (noema-api in memory through the app's HTTP
   transport) and the demo school: the tenant switcher and its memory, the nav per role, the home per role, the states
   (signed out, no server, no membership, an address that is no screen), the crumbs, and the registry's rules. The layout
   at 320 px, axe and the five languages are checked in a real browser (tests/inst_shell.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { instRegistry, HOME_SCREENS, INST_AREAS, InstScreen, type NoemaInstArea } from '../ui/screens/inst/index.ts';
import { ERASURE_CONTEXTS, RETENTION_CATEGORIES } from '../contracts/retention.ts';
import { ROLES, TENANT_KINDS } from '../contracts/tenancy.ts';
import { CONSENT_PURPOSES } from '../contracts/consent.ts';
import type { InstPageDeps, InstSpaceReport } from './inst-door.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instRoot } from './inst-root.ts';
import { INST_MODULES } from './inst-screens.ts';
import { instCatalogs, instServices, mountInstScreen, until, INST_LOCALES } from './inst-test-kit.ts';
import { loadInstArea } from './inst-elements.ts';

let fake: FakeInstitutions, demo: DemoSchool;
before(async () => {
  fake = fakeInstitutions();
  demo = await seedDemoSchool(fake);
});
afterEach(() => {
  document.body.replaceChildren();
});

function page(person: string | null, o: Partial<InstPageDeps> = {}) {
  const kept = new Map<string, string>();
  const went: string[] = [];
  const deps: InstPageDeps = {
    apiUrl: 'https://api.inst.test',
    token: () => Promise.resolve(person ? 'fake:' + person : null),
    person: () => person,
    recall: () => kept.get(person ?? '') ?? null,
    remember: id => kept.set(person ?? '', id),
    go: h => went.push(h),
    toast: () => undefined,
    signIn: () => undefined,
    locale: () => 'en',
    loadArea: () => Promise.reject(new Error('the test hands the elements to instRoot')),
    ...o,
  };
  const piece = instRoot({
    services: instServices(),
    transport: () => (person ? fake.transport(person) : fake.transport('nobody')),
    loadArea: loadInstArea,
  });
  const host = document.createElement('div');
  document.body.append(host);
  const mount = (hash: string) => piece.mount(hash, host, deps);
  const area = (): NoemaInstArea => host.querySelector('noema-inst-area') as NoemaInstArea;
  return { mount, area, host, kept, went };
}

describe('the area', () => {
  test('a teacher in two tenants: the space remembered, the home, a switch from the frame', async () => {
    const told: InstSpaceReport[] = [];
    const p = page(DEMO.teacher, { space: s => told.push(s) });
    const chrome = p.mount('#/inst');
    // the space's name leads the frame's top bar: the crumbs start at the section
    assert.deepEqual(chrome.crumbs, [{ label: 'Today' }]);
    const h1 = await until(() => p.host.querySelector('noema-inst-home h1'));
    const first = h1.textContent;
    await until(() => told.length);
    assert.deepEqual(
      told
        .at(-1)
        ?.tenants.map(t => t.id)
        .sort(),
      [demo.school.id, demo.practice.id].sort(),
    );
    // the switcher (in the frame) remembers the other tenant, then opens #/inst again
    const other = told.at(-1)?.tenantId === demo.school.id ? demo.practice.id : demo.school.id;
    p.kept.set(DEMO.teacher, other);
    p.mount('#/inst');
    await until(() => p.host.querySelector('noema-inst-home h1')?.textContent !== first);
    assert.equal(p.area().tenant?.id, other);
    await until(() => told.at(-1)?.tenantId === other);
    // the home lists the role's pills
    const pills = [...p.host.querySelectorAll('noema-inst-home .ia-role')].map(x => x.textContent);
    assert.ok(pills.length >= 1);
    // no bar of the area's own: no title, no tenant menu, no row of sections
    assert.equal(p.host.querySelector('.ia-title, .ia-tenant-pick, nav.ia-top'), null);
  });

  test('the spaces of a person, each with its kind and sections, for the frame before an area opens', async () => {
    const piece = instRoot({ services: instServices(), transport: () => fake.transport(DEMO.teacher), loadArea: loadInstArea });
    const deps: InstPageDeps = {
      apiUrl: 'https://api.inst.test',
      token: () => Promise.resolve('fake:' + DEMO.teacher),
      person: () => DEMO.teacher,
      recall: () => null,
      remember: () => undefined,
      go: () => undefined,
      toast: () => undefined,
      signIn: () => undefined,
      locale: () => 'en',
      loadArea: () => Promise.reject(new Error('unused')),
    };
    const list = await piece.spaces(deps);
    assert.deepEqual(list.map(s => [s.name, s.kind]).sort(), [
      ['Demo School', 'work'],
      ['Demo Tutoring', 'tutor'],
    ]);
    assert.equal(list.find(s => s.kind === 'work')?.tabs[0]?.href, '#/inst');
    assert.deepEqual(await piece.spaces({ ...deps, person: () => null }), []);
  });

  test('a learner sees only their school; an address that is no screen says so', async () => {
    const p = page(DEMO.learners[2] ?? 'p_chloe');
    p.mount('#/inst/nowhere');
    await until(() => p.area().tenant);
    assert.equal(p.host.querySelector('.ia-tenant-pick'), null);
    assert.equal(p.area().tenant?.name, 'Demo School');
    assert.match(p.host.textContent, /does not exist/);
  });

  test('signed out, no server, no membership', async () => {
    const out = page(null);
    out.mount('#/inst');
    await until(() => out.host.querySelector('.ia-empty'));
    assert.match(out.host.textContent, /Sign in with your cloud account/);
    document.body.replaceChildren();
    const none = page(DEMO.teacher, { apiUrl: null });
    none.mount('#/inst');
    await until(() => none.host.querySelector('.ia-empty'));
    assert.match(none.host.textContent, /not connected/);
    document.body.replaceChildren();
    const lonely = page(DEMO.outsider);
    lonely.mount('#/inst');
    await until(() => lonely.host.querySelector('.ia-empty'));
    assert.match(lonely.host.textContent, /not in a school or tutoring practice/);
  });
});

describe('the frame (phase-2 review S3)', () => {
  const learnerCode = async (): Promise<string> =>
    (await fake.client(DEMO.teacher).enrolCreateInvitation({ tenantId: demo.school.id, role: 'learner', classId: demo.classId })).code;

  test('S3-01: a newcomer opens an invitation, joins with a name, and lands in the institution', async () => {
    const code = await learnerCode();
    const person = '3f2c9e1a-0b7d-4c55-8e21-6a1f0c9d0077';
    const p = page(person);
    p.mount('#/inst');
    await until(() => p.host.querySelector('.ia-join input[name="code"]'));
    assert.match(p.host.textContent, /not in a school or tutoring practice/);
    p.mount('#/inst/class/join/' + code);
    const form = await until(() => p.host.querySelector<HTMLFormElement>('noema-inst-class-join form'));
    (form.elements.namedItem('displayName') as HTMLInputElement).value = 'Nia';
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await until(() => p.area().tenant?.id === demo.school.id);
    assert.deepEqual(p.went, ['#/inst/class/' + encodeURIComponent(demo.classId)]);
    assert.match(p.area().flash, /You joined Demo School/);
    const names = await fake.client(DEMO.teacher).iamGetPeople({ tenantId: demo.school.id, personIds: [person] });
    assert.equal(names.items[0]?.displayName, 'Nia');
  });

  test('S3-04: a second invitation after a first never says "You joined" by itself', async () => {
    const [a, b] = [await learnerCode(), await learnerCode()];
    const p = page(DEMO.learners[3] ?? '');
    p.mount('#/inst/class/join/' + a);
    const first = await until(() => p.host.querySelector<HTMLFormElement>('noema-inst-class-join form'));
    (first.elements.namedItem('displayName') as HTMLInputElement).value = 'Dan';
    first.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await until(() => p.went.length);
    p.mount('#/inst/class/join/' + b);
    await until(() => p.host.querySelector('noema-inst-class-join form') !== first && p.host.querySelector('noema-inst-class-join form'));
    assert.ok(p.host.querySelector('noema-inst-class-join button[type="submit"]'), 'the second invitation asks again');
    assert.equal(p.host.querySelector('noema-inst-class-join [role="status"]'), null);
  });

  test('S3-03, S3-07, S3-08: sections per space, no tutoring in a school, the section stays current on a deep screen', async () => {
    const told: InstSpaceReport[] = [];
    const p = page(DEMO.teacher, { space: s => told.push(s) });
    p.kept.set(DEMO.teacher, demo.school.id);
    p.mount('#/inst');
    await until(() => told.length);
    const keys = (): string[] => (told.at(-1)?.tabs ?? []).map(t => t.key);
    // Teaching is a main section of the workspace (docs/adr/073)
    assert.deepEqual(keys(), [
      'inst:today',
      'inst:classes',
      'inst:work',
      'inst:grades',
      'inst:teaching',
      'inst:messages',
      'inst:timetable',
      'inst:reports',
    ]);
    p.mount(`#/inst/assign/c/${demo.classId}/${demo.assignmentId}/work`);
    await until(() => told.at(-1)?.tab === 'inst:work');
    p.mount(`#/inst/grades/class/${demo.classId}/record`);
    await until(() => told.at(-1)?.tab === 'inst:grades');
    await until(() => p.host.querySelector('nav.ia-sub a[aria-current="page"][data-screen="grades.dashboard"]'));
    // the practice has its clients
    const q: InstSpaceReport[] = [];
    const r = page(DEMO.teacher, { space: s => q.push(s) });
    r.kept.set(DEMO.teacher, demo.practice.id);
    r.mount('#/inst');
    await until(() => q.at(-1)?.tabs.some(t => t.key === 'inst:clients'));
  });

  test('S3-09: the title names the screen, and the focus moves to its heading after a move', async () => {
    const p = page(DEMO.owner);
    p.mount('#/inst');
    await until(() => p.host.querySelector('noema-inst-home h1'));
    p.mount('#/inst/admin/audit');
    await until(() => p.host.querySelector('noema-inst-admin-audit h1'));
    await until(() => document.activeElement?.tagName === 'H1');
    assert.match(document.title, /Audit log · Demo School/);
  });

  test('S3-29: an address for other roles says for whom; one of another tenant offers the switch', async () => {
    const g = page(DEMO.guardian);
    g.mount('#/inst/class/' + demo.classId + '/invite');
    await until(() => g.area().tenant);
    await until(() => /This page is for/.test(g.host.textContent));
    assert.match(g.host.textContent, /Teacher/);
    const t = page(DEMO.teacher);
    t.kept.set(DEMO.teacher, demo.school.id);
    t.mount('#/inst/tutor');
    await until(() => /This page is in Demo Tutoring/.test(t.host.textContent));
    assert.ok([...t.host.querySelectorAll('button')].some(b => /Switch to Demo Tutoring/.test(b.textContent)));
  });
});

describe('the registry', () => {
  class S extends InstScreen {}
  const def = {
    id: 'tutor.clients',
    area: 'tutor' as const,
    path: 'tutor',
    tag: 'noema-inst-x',
    element: S,
    title: 't',
    roles: ['teacher' as const],
  };
  test('routes, params, nav per role, crumbs of a nested screen', () => {
    const r = instRegistry([
      HOME_SCREENS,
      [
        { ...def, nav: { label: 'n', icon: 'user', order: 5 } },
        { ...def, id: 'tutor.client', path: 'tutor/client/:clientId', tag: 'noema-inst-y', parent: 'tutor.clients' },
      ],
    ]);
    assert.equal(r.match('#/inst/tutor/client/ct_1')?.screen.id, 'tutor.client');
    assert.equal(r.match('#/inst/tutor/client/ct_1?x=1')?.params['clientId'], 'ct_1');
    assert.equal(r.match('#/inst')?.screen.id, 'home.overview');
    assert.equal(r.href('tutor.client', { clientId: 'a b' }), '#/inst/tutor/client/a%20b');
    assert.deepEqual(
      r.nav(['teacher']).map(s => s.id),
      ['home.overview', 'tutor.clients'],
    );
    assert.deepEqual(
      r.nav(['learner']).map(s => s.id),
      ['home.overview'],
    );
  });
  test('refuses two screens with one id or tag, an id outside its area, a tag not noema-inst-*', () => {
    assert.throws(() => instRegistry([[def], [def]]), /two institution screens/);
    assert.throws(() => instRegistry([[{ ...def, id: 'class.x' }]]), /must start with its area/);
    assert.throws(() => instRegistry([[{ ...def, tag: 'x-y' }]]), /noema-inst-/);
  });
  test('the home and the twenty-one areas are listed, and their screens are valid together', () => {
    assert.equal(INST_MODULES.length, 22);
    assert.doesNotThrow(() => instRegistry(INST_MODULES));
  });
});

describe('the words', () => {
  test('every key of the area is in the five languages', () => {
    const cats = instCatalogs();
    const en = Object.keys(cats['en'] ?? {});
    assert.ok(en.includes('inst.tab'));
    for (const l of INST_LOCALES) for (const k of en) assert.ok(cats[l]?.[k], `${l} has ${k}`);
  });
  test('S3-10: every value of a contract enum drawn through t(prefix + value) has its words', () => {
    const en = instCatalogs()['en'] ?? {};
    const families: readonly (readonly [string, readonly string[]])[] = [
      ['inst.admin.retention.cat.', RETENTION_CATEGORIES.map(c => c.id)],
      ['inst.role.', ROLES],
      ['inst.kind.', TENANT_KINDS],
      ['inst.admin.purpose.', CONSENT_PURPOSES],
      ['inst.admin.context.', ERASURE_CONTEXTS],
      ['inst.area.', INST_AREAS.filter(a => a !== 'home')],
    ];
    const missing = families.flatMap(([prefix, values]) => values.filter(v => !en[prefix + v]).map(v => prefix + v));
    assert.deepEqual(missing, []);
  });
  test('S3-14: a count is never followed by its noun outside a plural (en)', () => {
    const en = instCatalogs()['en'] ?? {};
    // the message with its plural and select blocks taken out
    const flat = (v: string): string => {
      let out = '';
      for (let i = 0; i < v.length;) {
        if (/^\{\w+, (plural|select|selectordinal),/.test(v.slice(i))) {
          let depth = 0,
            j = i;
          for (; j < v.length; j++) {
            if (v[j] === '{') depth++;
            else if (v[j] === '}' && --depth === 0) break;
          }
          out += 'X';
          i = j + 1;
        } else out += v[i++] ?? '';
      }
      return out;
    };
    const COUNTS = new Set(['n', 'total', 'all', 'max', 'min', 'count', 'days', 'hours', 'minutes', 'points', 'learners']);
    const NOT_NOUNS = new Set(['of', 'to', 'from', 'until', 'used', 'right', 'and', 'or']);
    const bad = Object.entries(en).flatMap(([k, v]) =>
      [...flat(v).matchAll(/\{(\w+)\} ([a-z]+)/g)].filter(m => COUNTS.has(m[1] ?? '') && !NOT_NOUNS.has(m[2] ?? '')).map(() => k),
    );
    assert.deepEqual(bad, []);
  });
  test('a screen mounts alone with a context from the fake (the screens’ tests do the same)', async () => {
    const el = await mountInstScreen('home.overview', await fake.context(DEMO.owner, demo.school.id), instServices('de'));
    const h1 = await until(() => el.querySelector('h1'));
    assert.equal(h1.textContent, 'Demo School');
    assert.match(el.textContent, /Inhaber/);
  });
});
