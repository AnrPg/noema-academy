/* The page shell of an open course over a small fake of the older course runtime, in a DOM (happy-dom): the router (an
   address parsed, the language of a page of one language, the same page for another language), opening a course inside the
   frame (its strip, the view drawn, the frame told where the learner is, its ⋮), a part of a page that cannot be drawn,
   the crumb of each view, the strip that follows the language a page shows, and the course port's base. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { CourseRoute, LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { inScopeOf, legacyShell, parseRoute, type CourseScreens, type ShellRuntime } from './shell.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

afterEach(() => {
  document.body.replaceChildren();
  location.hash = '';
});

interface Fake {
  rt: ShellRuntime;
  views: CourseRoute[];
  routes: { view: string; label: string | null; home: boolean; acts: ViewAct[] }[];
  ran: string[];
  saves: number;
  plain: (HTMLElement | null)[];
  reported: string[];
}

function fake(o: { part?: CourseScreens['part'] } = {}): Fake & { shell: ReturnType<typeof legacyShell> } {
  const f: Fake = { rt: null as unknown as ShellRuntime, views: [], routes: [], ran: [], saves: 0, plain: [], reported: [] };
  const nodes = {
    s01: { id: 's01', kind: 'lesson', title: 'Greetings', step: 1, concepts: ['hi', 'bye'] },
    s02: { id: 's02', kind: 'lesson', title: 'Family — people', step: 2, concepts: ['mum'], prereqs: ['s01'] },
    f1: { id: 'f1', kind: 'field', title: 'Food', concepts: ['bread'], prereqs: ['s02'] },
  };
  const C = {
    languages: ['de', 'he'],
    lang: {
      de: { lex: { w1: { lemma: 'Hund' }, w2: { lemma: 'Katze' } }, applies: { s01: true, s02: true }, grammar: {}, language: {} },
      he: { lex: { w3: { lemma: 'כלב' } }, applies: { s01: true }, grammar: {}, language: {} },
    },
    nodes,
    order: ['s01', 's02', 'f1'],
    concepts: { dog: { gloss: 'dog' } },
    functions: { 'fn.past': { title: 'The past' } },
    explainLang: 'en',
    data: {
      fields: [
        {
          field: 'food',
          title: 'Food',
          subgroups: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
      ],
      course: {},
    },
  };
  const UI = {
    acc: null as string | null,
    id: null as string | null,
    C: null as unknown,
    L: null as unknown,
    lang: null as string | null,
    scope: null as string | null,
    view: 'home',
    prefs: {} as Record<string, unknown>,
    data: null,
    facade: null,
    profMap: null,
    profiles: false,
    day: 0,
  };
  const FR = { base: '', host: null, onRoute: null, viewActs: [], pick: null, routeInfo: null };
  const plan = {
    steps: [
      {
        kind: 'review',
        items: [
          { lang: 'de', lex: 'w1' },
          { lang: 'he', lex: 'w3' },
        ],
      },
      { kind: 'learn', node: 's02', concepts: [{ concept: 'mum', langs: [{ lang: 'de', lex: 'w2' }] }] },
      { kind: 'lesson', node: 's01', langs: ['de', 'he'] },
    ],
  };
  const el = (cls: string): HTMLElement => Object.assign(document.createElement('div'), { className: cls });
  const rt = {
    UI,
    FR,
    N: {
      course: () => C,
      known: (_C: unknown, _L: unknown, c: string) => ({ state: c === 'de' ? { w1: 'mastered', w2: 'seen' } : {} }),
      planSession: (_C: unknown, _L: unknown, p: { languages: string[] }) => (f.ran.push('plan ' + p.languages.join()), plan),
      nodeStates: (_C: unknown, _L: unknown, c: string) => ({ s01: 'passed', s02: c === 'de' ? 'open' : 'locked', f1: 'locked' }),
      lessonSteps: (_C: unknown, _L: unknown, c: string) => ({
        steps: [{ done: true }, { done: c === 'de' }, { done: false }, { done: false }],
      }),
      LESSON_STEPS: ['wl', 'wp', 'tr', 'tp'],
      conceptState: () => 'learning',
      explanationLocale: () => 'en',
      setExplainLocale: () => undefined,
      facadeUsable: () => true,
      addProfiles: () => 3,
    },
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    LLIST: (a: string[]) => a.join(', '),
    info: (c: string) => ({
      flag: c === 'de' ? '🇩🇪' : '🇮🇱',
      label: c === 'de' ? 'German' : 'Hebrew',
      name: c === 'de' ? 'German' : 'Hebrew',
    }),
    LX: (c: string) => C.lang[c as 'de'],
    STATE_LABEL: { passed: '✔ passed', open: '○ open' },
    activeLangs: () => ['de', 'he'],
    todayLangs: () => ['de'],
    today: () => 100,
    save: () => {
      f.saves++;
    },
    loadLearner: () => ({ settings: { minutes: 15 } }),
    studyChoice: () => ({ langs: ['de', 'he'] }),
    nativeL: () => null,
    courseTitle: () => 'German · Hebrew',
    toHash: (inner: string) => (FR.base ? FR.base + (inner.replace(/^#\/?/, '') ? '/' + inner.replace(/^#\/?/, '') : '') : inner),
    innerHash: (full: string) => {
      if (!FR.base) return full || '#/';
      if (full === FR.base || full === FR.base + '/') return '#/';
      return full.startsWith(FR.base + '/') ? '#/' + full.slice(FR.base.length + 1) : null;
    },
    scopeLangs: () => ['de', 'he'],
  } as unknown as ShellRuntime;
  f.rt = rt;
  const ports = {
    claude: { activateAdded: () => f.ran.push('activate added') },
    polyprod: { openTutor: () => undefined },
    runs: {
      session: (p: { steps: unknown[] }) => f.ran.push('session ' + String(p.steps.length)),
      lesson: (nid: string, langs: string[]) => f.ran.push(`lesson ${nid} ${langs.join()}`),
    },
  } as unknown as LangScreenPorts;
  (window as unknown as { NoemaCore: unknown }).NoemaCore = {
    errors: { report: (_e: unknown, x: { where: string }) => f.reported.push(x.where) },
  };
  const screens: CourseScreens = {
    view: (r, host) => {
      f.views.push(r);
      host.append(el(r.name === 'home' ? 'lx-fhome' : 'lx-' + r.name));
      return true;
    },
    part:
      o.part ??
      ((_n, host) => {
        host.append(document.createElement('noema-lang-strip'));
      }),
    framePlain: host => {
      f.plain.push(host);
    },
  };
  return { ...f, shell: legacyShell(rt, window, () => ports, screens) };
}

const open = (f: ReturnType<typeof fake>, onRoute?: (r: Fake['routes'][number]) => void): HTMLElement => {
  const host = document.createElement('div');
  document.body.append(host);
  location.hash = '#/lang/c1';
  f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} }, host, onRoute: onRoute ?? null });
  return host;
};

describe('legacy adapter · the page shell of a course', () => {
  test('an address parsed; on a page of one language the language in it is that one', () => {
    assert.deepEqual(parseRoute('#/fn/fn.past/he', null), { name: 'fn', arg: 'fn.past', arg2: 'he' });
    assert.deepEqual(parseRoute('#/', null), { name: 'home', arg: null, arg2: null });
    assert.deepEqual(parseRoute('#/listen/de/speaking', 'he'), { name: 'listen', arg: 'he', arg2: 'speaking' });
    assert.deepEqual(parseRoute('#/fn/fn.past/de', 'he'), { name: 'fn', arg: 'fn.past', arg2: 'he' });
    assert.deepEqual(
      parseRoute('#/recall/food.vegetables', 'he'),
      { name: 'recall', arg: 'food.vegetables', arg2: null },
      'name them all keeps its field',
    );
    assert.deepEqual(parseRoute('#/w/de/%E0%A4', null), { name: 'w', arg: 'de', arg2: '%E0%A4' }, 'a malformed escape stays as it is');
    assert.equal(
      inScopeOf('w/de/Hund', 'he', x => ['de', 'he'].includes(x)),
      'w/he/Hund',
    );
  });

  test('a course opened inside the frame: its strip, the home drawn, the frame told where the learner is and given its ⋮', () => {
    const f = fake();
    const routes: Fake['routes'] = [];
    const host = open(f, r => routes.push(r));
    assert.equal(f.rt.FR.base, '#/lang/c1');
    assert.equal(f.rt.FR.host, host);
    assert.deepEqual(f.plain, [host], 'the course drawn into the frame stays plain');
    assert.ok(f.ran.includes('activate added'), 'a language a package added is active');
    const bar = host.querySelector<HTMLElement>(':scope > nav.lx-top.lx-subbar');
    assert.ok(bar?.querySelector('.lx-strip noema-lang-strip'), 'the strip of languages in the frame’s sub-bar');
    assert.equal(bar?.hidden, false, 'two languages studied: the strip shows');
    assert.ok(host.querySelector(':scope > .lx-main > .view.lx-view > .lx-fhome'), 'the home drawn by the Lit view');
    assert.deepEqual(f.views[0], { name: 'home', arg: null, arg2: null });
    assert.equal(f.rt.UI.lang, 'de');
    const first = routes[0];
    assert.deepEqual([first?.view, first?.label, first?.home, first?.acts], ['home', null, true, []]);
    // a Lit view's own ⋮ (it draws after render() told the frame)
    f.shell.frameMenu([{ label: 'mine', run: () => undefined }]);
    assert.deepEqual(
      routes[1]?.acts.map(a => a.label),
      ['mine'],
    );
    // another address of the course: its view, its crumb
    location.hash = '#/lang/c1/lesson/s02';
    f.shell.render();
    assert.ok(host.querySelector('.lx-view > .lx-lesson'));
    assert.equal(f.rt.UI.view, 'lesson');
    assert.deepEqual([routes.at(-1)?.view, routes.at(-1)?.label, routes.at(-1)?.home], ['lesson', 'S02 Family — people', false]);
    // the frame shows another page: nothing is drawn
    const n = f.views.length;
    location.hash = '#/today';
    assert.equal(f.shell.shown(), false);
    f.shell.render();
    assert.equal(f.views.length, n);
  });

  test('go(): the course address inside the frame, or the same page drawn again', () => {
    const f = fake();
    open(f);
    f.shell.go('#/c/dog');
    assert.equal(location.hash, '#/lang/c1/c/dog');
    f.shell.render();
    const n = f.views.length;
    f.shell.go('#/c/dog');
    assert.equal(f.views.length, n + 1, 'the same address: drawn again');
    assert.deepEqual(f.views.at(-1), { name: 'c', arg: 'dog', arg2: null });
  });

  test('a part of a page that cannot be drawn: reported, a note in its place', () => {
    const f = fake({
      part: () => {
        throw new Error('no screens');
      },
    });
    const host = open(f);
    assert.equal(host.querySelector('.lx-strip > p.lx-note')?.textContent, 'lang.screen.failed');
    assert.ok(f.reported.includes('lang.screens'));
    assert.ok(host.querySelector('.lx-main .lx-fhome'), 'the page is drawn all the same');
  });

  test('the crumb of each view', () => {
    const f = fake();
    open(f);
    const L = (name: string, arg: string | null = null, arg2: string | null = null): string | null =>
      f.shell.viewLabel({ name, arg, arg2 });
    assert.equal(L('home'), null);
    assert.equal(L('c', 'dog'), 'dog');
    assert.equal(L('w', 'de', 'w1'), 'Hund');
    assert.equal(L('lesson', 's02'), 'S02 Family — people');
    assert.equal(L('node', 'f1'), 'Food');
    assert.equal(L('fn', 'fn.past'), 'The past');
    assert.equal(L('field', 'food'), 'Food');
    assert.equal(L('deepen', 's01'), 'lang.view.deepenOf{"title":"Greetings"}');
    assert.equal(L('listen', 'he'), '🇮🇱 lang.view.listen');
    assert.equal(L('xyz'), 'xyz');
  });

  test('the strip follows the language a page of all languages shows; its pick shows another', () => {
    const f = fake();
    open(f);
    const picked: string[] = [];
    f.shell.stripPick('he', c => picked.push(c));
    const P = f.shell.course;
    assert.equal(P.strip().current, 'he', 'the strip shows the language the page picks');
    P.pick('de');
    assert.deepEqual(picked, ['de']);
    f.rt.UI.scope = 'he';
    f.rt.FR.pick = null;
    f.shell.stripPick('de', c => picked.push(c));
    assert.equal(f.rt.FR.pick, null, 'a page of one language: the address carries the language');
  });

  test('the course port’s base: the strip of languages, the home of one language, its session', () => {
    const f = fake();
    open(f);
    const P = f.shell.course;
    assert.deepEqual(
      P.strip().langs.map(l => [l.code, l.known, l.total]),
      [
        ['de', 1, 2],
        ['he', 0, 1],
      ],
    );
    assert.equal(P.strip().current, null);
    const h = P.home('de');
    assert.deepEqual(
      [h.next?.id, h.next?.ladderStep, h.due, h.path.map(s => [s.id, s.done])],
      [
        's01',
        'tr',
        { reviews: 2, newWords: 1 },
        [
          ['s01', false],
          ['s02', false],
        ],
      ],
    );
    assert.deepEqual(
      h.tools.map(t => [t.name, t.href]),
      [
        ['parts', '#/parts/de'],
        ['recall', '#/recall/' + encodeURIComponent(h.topics[0]?.field ?? '')],
      ],
      'name them all opens a field of the shelf (never #/recall/<code>)',
    );
    P.session('de');
    assert.equal(f.ran.at(-1), 'session 3');
  });

  test('leaving the course: its watchers stop (the plain words, “Ask”); opening it again starts them again', () => {
    const f = fake();
    const host = open(f);
    assert.deepEqual(f.plain, [host]);
    location.hash = '#/lang/c1/lesson/s02';
    window.dispatchEvent(new Event('hashchange'));
    assert.deepEqual(f.plain, [host], 'an address of the course: nothing stops');
    location.hash = '#/me';
    window.dispatchEvent(new Event('hashchange'));
    assert.deepEqual(f.plain, [host, null], 'another page of the frame: the watcher of the course stops');
    const again = open(f);
    assert.deepEqual(f.plain, [host, null, again], 'the course opened again watches its new host');
  });
});
