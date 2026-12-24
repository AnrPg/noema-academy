/* The page shell of an open course over a small fake of the older course runtime, in a DOM (happy-dom): the router (an
   address parsed, the language of a page of one language, the same page for another language), opening a course inside the
   frame (its strip, the view drawn, the frame told where the learner is, its ⋮), the crumb of each view, the rail, the
   classic home's model (today's session, the lessons with their ladder, the map) and the course port's base. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { CourseRoute, LangScreenPorts, ViewAct } from '../../ports/lang-screens/views.ts';
import { inScopeOf, legacyShell, parseRoute, type ShellRuntime } from './shell.ts';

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
}

function fake(o: { lit?: (r: CourseRoute, host: HTMLElement) => boolean } = {}): Fake & { shell: ReturnType<typeof legacyShell> } {
  const f: Fake = { rt: null as unknown as ShellRuntime, views: [], routes: [], ran: [], saves: 0 };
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
  const FR = { on: false, base: '', host: null, onRoute: null, viewActs: [], pick: null, routeInfo: null, tidied: [] };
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
    toHash: (inner: string) => (FR.on ? FR.base + (inner.replace(/^#\/?/, '') ? '/' + inner.replace(/^#\/?/, '') : '') : inner),
    innerHash: (full: string) => {
      if (!FR.on) return full || '#/';
      if (full === FR.base || full === FR.base + '/') return '#/';
      return full.startsWith(FR.base + '/') ? '#/' + full.slice(FR.base.length + 1) : null;
    },
    VIEWS: {},
    frameTidy: (v: HTMLElement) => (v.querySelector('.lx-hero') ? [{ label: 'tidied', run: () => undefined }] : []),
    frameWatch: () => undefined,
    studyAsk: () => null,
    nativeAsk: () => null,
    polyHome: () => el('lx-polyhome'),
    scriptHomeButtons: () => [],
    scriptSessionSteps: () => [{}, {}],
    grammarLaneHome: () => el('lx-glane'),
    scopeLangs: () => ['de', 'he'],
  } as unknown as ShellRuntime;
  f.rt = rt;
  const ports = {
    runs: {
      session: (p: { steps: unknown[] }) => f.ran.push('session ' + String(p.steps.length)),
      lesson: (nid: string, langs: string[]) => f.ran.push(`lesson ${nid} ${langs.join()}`),
    },
  } as unknown as LangScreenPorts;
  (window as unknown as { NoemaShell: unknown }).NoemaShell = {
    area5: {
      now: () => ({
        view: (r: CourseRoute, host: HTMLElement) => {
          f.views.push(r);
          return o.lit ? o.lit(r, host) : false;
        },
        courseHome: (host: HTMLElement) => {
          host.append(el('lx-hero'));
          return true;
        },
      }),
      mount: () => Promise.resolve(null),
      part: (_n: string, host: HTMLElement) => {
        host.append(document.createElement('noema-lang-strip'));
        return Promise.resolve(true);
      },
    },
  };
  return { ...f, shell: legacyShell(rt, window, () => ports) };
}

describe('legacy adapter · the page shell of a course', () => {
  test('an address parsed; on a page of one language the language in it is that one', () => {
    assert.deepEqual(parseRoute('#/fn/fn.past/he', null), { name: 'fn', arg: 'fn.past', arg2: 'he' });
    assert.deepEqual(parseRoute('#/', null), { name: 'home', arg: null, arg2: null });
    assert.deepEqual(parseRoute('#/listen/de/speaking', 'he'), { name: 'listen', arg: 'he', arg2: 'speaking' });
    assert.deepEqual(parseRoute('#/fn/fn.past/de', 'he'), { name: 'fn', arg: 'fn.past', arg2: 'he' });
    assert.deepEqual(parseRoute('#/w/de/%E0%A4', null), { name: 'w', arg: 'de', arg2: '%E0%A4' }, 'a malformed escape stays as it is');
    assert.equal(
      inScopeOf('w/de/Hund', 'he', x => ['de', 'he'].includes(x)),
      'w/he/Hund',
    );
  });

  test('a course opened inside the frame: its strip, the home drawn, the frame told where the learner is and given its ⋮', () => {
    const f = fake();
    const host = document.createElement('div');
    document.body.append(host);
    const routes: unknown[] = [];
    location.hash = '#/lang/c1';
    f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} }, host, onRoute: r => routes.push(r) });
    assert.equal(f.rt.FR.on, true);
    assert.equal(f.rt.FR.base, '#/lang/c1');
    assert.ok(host.querySelector('nav.lx-top.lx-subbar .lx-strip noema-lang-strip'), 'the strip of languages in the frame’s sub-bar');
    assert.ok(host.querySelector('.lx-main > .view.lx-view > .lx-hero'), 'the home of all the languages');
    assert.deepEqual(f.views[0], { name: 'home', arg: null, arg2: null }, 'a Lit view is asked first');
    assert.equal(f.rt.UI.lang, 'de');
    const first = routes[0] as { view: string; label: string | null; home: boolean; acts: ViewAct[] };
    assert.deepEqual([first.view, first.label, first.home, first.acts.map(a => a.label)], ['home', null, true, ['tidied']]);
    // a Lit view's own ⋮: after the frame's tidying
    f.shell.frameMenu([{ label: 'mine', run: () => undefined }]);
    assert.deepEqual(
      (routes[1] as { acts: ViewAct[] }).acts.map(a => a.label),
      ['tidied', 'mine'],
    );
    // another view: an old one by name, else the home
    (f.rt.VIEWS as Record<string, (v: HTMLElement) => void>)['old'] = v => {
      v.append('old view');
    };
    location.hash = '#/lang/c1/old/x';
    f.shell.render();
    assert.equal(host.querySelector('.lx-view')?.textContent, 'old view');
    assert.equal(f.rt.UI.view, 'old');
  });

  test('the whole page (shell: false): its own top bar and main; go() changes the address or draws again', () => {
    const f = fake();
    f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} } });
    assert.ok(document.body.querySelector(':scope > header.topbar.lx-top > .lx-topbar'), 'the course’s top bar (lang-topbar)');
    assert.ok(document.body.querySelector(':scope > main.lx-main .lx-hero'));
    f.shell.go('#/c/dog');
    assert.equal(location.hash, '#/c/dog');
    const n = f.views.length;
    f.shell.go('#/c/dog');
    assert.equal(f.views.length, n + 1, 'the same address: drawn again');
  });

  test('the crumb of each view', () => {
    const f = fake();
    f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} } });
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

  test('the rail: none in the frame (the strip picks), the flags outside it', () => {
    const f = fake();
    f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} } });
    const picked: string[] = [];
    const r = f.shell.railModel('dog', 'he', c => picked.push(c));
    assert.deepEqual(
      r?.langs.map(l => [l.code, l.on, l.state]),
      [
        ['de', false, 'learning'],
        ['he', true, 'learning'],
      ],
    );
    f.rt.FR.on = true;
    assert.equal(
      f.shell.railModel('dog', 'he', c => picked.push(c)),
      null,
    );
    assert.equal((f.rt.FR as { pick: { cur: string } | null }).pick?.cur, 'he', 'the strip shows the language the page picks');
  });

  test('the classic home: today’s session, the lessons and their ladder, the map with each language’s state', () => {
    const f = fake();
    f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} } });
    const m = f.shell.page.courseHome();
    assert.ok(m);
    assert.deepEqual(m.due, { reviews: 2, newWords: 1, script: 2 });
    assert.equal(m.newFrom, 'Family — people');
    assert.deepEqual(
      m.lessons.map(l => [l.id, l.step, l.ladderStep, l.langs.map(x => x.code).join()]),
      [['s01', 'S01', 'wp', 'de,he']],
    );
    assert.equal(m.coreLesson, false);
    assert.deepEqual(m.sortFields, [{ field: 'food', title: 'Food' }]);
    assert.equal(m.libraries, null, 'no typology: no peculiarities');
    assert.deepEqual(
      m.nodes.map(n => [n.id, n.lesson, n.after, n.states.map(s => s.stateLabel).join('|')]),
      [
        ['s01', true, null, '✔ passed|✔ passed'],
        ['s02', true, 'Greetings', '○ open|locked'],
        ['f1', false, 'Family', 'locked|locked'],
      ],
    );
    f.shell.page.homeSession();
    f.shell.page.continueLesson('s01', ['de', 'he']);
    assert.deepEqual(f.ran.slice(-2), ['session 3', 'lesson s01 de,he']);
    f.rt.UI.scope = 'he';
    assert.equal(f.shell.page.courseHome(), null, 'a page of one language has its own home');
  });

  test('the top bar of the whole page and the course port’s base: a language as the screens name it, the strip, the home of one language', () => {
    const f = fake();
    f.shell.start({ acc: 'anr', id: 'c1', data: { course: {} } });
    assert.deepEqual(f.shell.page.topbar().chips, [
      { code: 'de', flag: '🇩🇪', name: 'German', known: 1, total: 2, on: true },
      { code: 'he', flag: '🇮🇱', name: 'Hebrew', known: 0, total: 1, on: false },
    ]);
    f.shell.page.pickLang('he');
    assert.equal(f.rt.UI.lang, 'he');
    assert.equal(f.rt.UI.prefs['lang'], 'he');
    const P = f.shell.course;
    assert.deepEqual(P.strip().current, null);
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
      h.tools.map(t => t.name),
      ['parts', 'recall'],
    );
    P.session('de');
    assert.equal(f.ran.at(-1), 'session 3');
  });
});
