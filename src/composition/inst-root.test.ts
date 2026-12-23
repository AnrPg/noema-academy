/* The institutions area (docs/adr/053) in a DOM (happy-dom), over the fake server (noema-api in memory through the app's HTTP
   transport) and the demo school: the tenant switcher and its memory, the nav per role, the home per role, the states
   (signed out, no server, no membership, an address that is no screen), the crumbs, and the registry's rules. The layout
   at 320 px, axe and the five languages are checked in a real browser (tests/inst_shell.js). */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, before, describe, test } from 'node:test';
import { instRegistry, HOME_SCREENS, InstScreen, type NoemaInstArea } from '../ui/screens/inst/index.ts';
import type { InstPageDeps } from './inst-door.ts';
import { DEMO, fakeInstitutions, seedDemoSchool, type DemoSchool, type FakeInstitutions } from './inst-fake.ts';
import { instRoot } from './inst-root.ts';
import { INST_MODULES, instScreens } from './inst-screens.ts';
import { instCatalogs, instServices, mountInstScreen, until, INST_LOCALES } from './inst-test-kit.ts';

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
    ...o,
  };
  const piece = instRoot({ services: instServices(), transport: () => (person ? fake.transport(person) : fake.transport('nobody')) });
  const host = document.createElement('div');
  document.body.append(host);
  const mount = (hash: string) => piece.mount(hash, host, deps);
  const area = (): NoemaInstArea => host.querySelector('noema-inst-area') as NoemaInstArea;
  return { mount, area, host, kept, went };
}

describe('the area', () => {
  test('a teacher in two tenants: the switcher, the home, the choice remembered', async () => {
    const p = page(DEMO.teacher);
    const chrome = p.mount('#/inst');
    assert.deepEqual(chrome.crumbs, [{ label: 'Institutions' }]);
    const pick = await until(() => p.host.querySelector<HTMLSelectElement>('select.ia-tenant-pick'));
    assert.deepEqual(
      [...pick.options].map(o => o.textContent),
      ['Demo School', 'Demo Tutoring'],
    );
    const h1 = await until(() => p.host.querySelector('noema-inst-home h1'));
    const first = h1.textContent;
    const other = [...pick.options].find(o => o.textContent !== first)?.value ?? '';
    pick.value = other;
    pick.dispatchEvent(new Event('change'));
    await until(() => p.host.querySelector('noema-inst-home h1')?.textContent !== first);
    assert.equal(p.kept.get(DEMO.teacher), other);
    assert.equal(p.area().tenant?.id, other);
    // the home lists the role's pills and, with no area screens yet, what each role will find
    const pills = [...p.host.querySelectorAll('noema-inst-home .ia-role')].map(x => x.textContent);
    assert.ok(pills.length >= 1);
    // the nav: the overview first for every role, then the areas' entries the role sees
    const hrefs = [...p.host.querySelectorAll('nav a')].map(a => a.getAttribute('href') ?? '');
    assert.equal(hrefs[0], '#/inst');
    assert.ok(hrefs.every(h => h.startsWith('#/inst')));
  });

  test('a learner sees only their school; an address that is no screen says so', async () => {
    const p = page(DEMO.learners[2] ?? 'p_chloe');
    p.mount('#/inst/nowhere');
    await until(() => p.area().tenant);
    assert.equal(p.host.querySelector('select.ia-tenant-pick'), null);
    assert.equal(p.area().tenant?.name, 'Demo School');
    assert.match(p.host.textContent, /does not exist or is not for your role/);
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
  test('the modules of the five areas are listed, and their screens are valid together', () => {
    assert.equal(INST_MODULES.length, 6);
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
  test('a screen mounts alone with a context from the fake (the screens’ tests do the same)', async () => {
    const el = await mountInstScreen('home.overview', await fake.context(DEMO.owner, demo.school.id), instServices('de'));
    const h1 = await until(() => el.querySelector('h1'));
    assert.equal(h1.textContent, 'Demo School');
    assert.match(el.textContent, /Inhaber/);
  });
});
