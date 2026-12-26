/* The page around an open language course in a DOM (happy-dom), over a fake shell port: the home of all its languages, drawn
   at once (the frame tidies it in the same turn: engine/lang/99z_frame.js frameHome reads its classes and its buttons' words),
   and the top bar of a course that takes the whole page. The whole flow in a real browser: tests/lang_frame.js, lang_home.js,
   lang_sync.js (shell: false). The lang.* words are in i18n/lang/, not in the kit's catalogs: here they show as their keys. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { CourseHomeModel, CourseShellPort } from '../../ports/lang-screens/shell.ts';
import { defineUi } from '../index.ts';
import { defineArea5 } from '../screens/languages-activities.ts';
import { drawCourseHome } from '../screens/languages/lang-course-home.ts';
import { mount, settle } from './services.ts';

defineUi();
defineArea5();
afterEach(() => {
  document.body.replaceChildren();
});

const t = (k: string, p?: object): string => k + (p ? JSON.stringify(p) : '');
const de = { code: 'de', flag: '🇩🇪', label: 'German' },
  he = { code: 'he', flag: '🇮🇱', label: 'Hebrew' };

function home(o: Partial<CourseHomeModel> = {}): CourseHomeModel {
  const poly = document.createElement('div');
  poly.className = 'lx-polyhome';
  return {
    title: 'German · Hebrew',
    ask: null,
    none: false,
    langs: [de, he],
    explainName: 'English',
    due: { reviews: 2, newWords: 1, script: 0 },
    newFrom: 'Family',
    nativeAsk: null,
    poly,
    lessons: [{ id: 's01', step: 'S01', title: 'Greetings', langs: [de, he], ladderStep: 'wp' }],
    coreLesson: false,
    lang: 'de',
    scriptButtons: [],
    sortFields: [{ field: 'food', title: 'Food' }],
    libraries: [de],
    grammarLane: null,
    lanes: true,
    nodes: [
      {
        id: 's01',
        lesson: true,
        step: 'S01',
        title: 'Greetings',
        ideas: 2,
        after: null,
        states: [{ ...de, state: 'passed', stateLabel: '✔ passed' }],
      },
      {
        id: 'f1',
        lesson: false,
        step: '',
        title: 'Food',
        ideas: 1,
        after: 'Greetings',
        states: [{ ...de, state: 'locked', stateLabel: '' }],
      },
    ],
    ...o,
  };
}

function port(m: CourseHomeModel | null, did: string[]): CourseShellPort {
  return {
    courseHome: () => m,
    homeSession: () => did.push('session'),
    topbar: () => ({
      title: 'German · Hebrew',
      explainName: 'English',
      chips: [
        { code: 'de', flag: '🇩🇪', name: 'German', known: 1, total: 4, on: true },
        { code: 'he', flag: '🇮🇱', name: 'Hebrew', known: 0, total: 0, on: false },
      ],
    }),
    pickLang: c => did.push('pick ' + c),
    openSubjects: () => did.push('subjects'),
    go: h => did.push(h),
    continueLesson: (id, langs) => did.push(`continue ${id} ${langs.join()}`),
  };
}

const click = (root: Element, sel: string): void => {
  const b = root.querySelector<HTMLElement>(sel);
  assert.ok(b, sel);
  b.click();
};

describe('the home of a whole language course', () => {
  test('drawn at once: the hero with ▶ today’s session, the lessons, the drills, the map — the classes the frame reads', () => {
    const did: string[] = [],
      v = document.createElement('div');
    assert.equal(drawCourseHome(v, port(home(), did), t), true);
    const go = v.querySelector<HTMLButtonElement>('.lx-hero h1 + p.lx-sub + .row > button.btn.primary.lx-go');
    assert.ok(go, 'the one primary action, in the same turn');
    assert.equal(go.dataset['go'], 'session');
    assert.equal(go.dataset['rest'], 'lang.home.sessionCounts{"rev":2,"nNew":1,"script":0}');
    assert.equal(go.textContent.trim(), '▶ lang.home.session{"counts":"lang.home.sessionCounts{\\"rev\\":2,\\"nNew\\":1,\\"script\\":0}"}');
    assert.equal(go.disabled, false);
    assert.equal(v.querySelector('.lx-hero .row > .tiny')?.textContent, 'lang.home.newFrom{"title":"Family"}');
    assert.ok(v.querySelector(':scope > .lx-polyhome'), 'the polyglot part of the course, as it is');
    const lesson = v.querySelector<HTMLElement>('.lx-lessons > .lx-card.lx-lessonbtn[data-node="s01"]');
    assert.ok(lesson);
    assert.equal(lesson.querySelector('.tiny')?.textContent, '🇩🇪 German · 🇮🇱 Hebrew');
    assert.equal(lesson.querySelector('.lx-continue')?.getAttribute('data-step'), 'wp');
    assert.equal(
      [...v.querySelectorAll(':scope > .row.lx-drills > button.btn')].map(b => b.textContent.trim()).join(' | '),
      '🔁 lang.view.parts | 🧩 Food',
    );
    assert.equal(v.querySelector(':scope > .row.lx-drills > .tiny')?.textContent, '🏋️ lang.home.drills ');
    assert.ok(v.querySelector(':scope > .row.lx-libraries'));
    assert.ok(v.querySelector(':scope > .row.lx-maphead > h2.lx-h2 + button.lx-tolanes'));
    const nodes = [...v.querySelectorAll(':scope > .lx-nodes > button.lx-node')];
    assert.equal(nodes.length, 2);
    assert.ok(nodes[0]?.classList.contains('lx-lessonnode'));
    assert.equal(nodes[0]?.querySelector('.lx-nodetitle > b')?.textContent.trim(), 'S01 Greetings');
    assert.equal(nodes[1]?.querySelector('.lx-nodetitle > .tiny')?.textContent, 'lang.home.ideasAfter{"n":1,"after":"Greetings"}');
    assert.equal(v.querySelector('.lx-node:not(.lx-lessonnode) .lx-ns.ns-locked')?.getAttribute('title'), 'German: locked');
    click(v, '.lx-go');
    click(v, '.lx-lessonbtn .btn.ghost');
    click(v, '.lx-continue');
    click(v, '.lx-drills button[data-icon="gym"]');
    click(v, '.lx-tolanes');
    click(v, '.lx-node:not(.lx-lessonnode)');
    assert.deepEqual(did, ['session', '#/lesson/s01', 'continue s01 de,he', '#/parts/de', '#/lanes', '#/node/f1']);
  });

  test('nothing due: ✅ and disabled; none of the chosen languages in the course: its title and the question only', () => {
    const v = document.createElement('div');
    drawCourseHome(v, port(home({ due: { reviews: 0, newWords: 0, script: 0 }, lessons: [], libraries: null, lanes: false }), []), t);
    const go = v.querySelector<HTMLButtonElement>('.lx-go');
    assert.ok(go);
    assert.equal(go.disabled, true);
    assert.equal(go.dataset['go'], 'none');
    assert.equal(go.textContent.trim(), '✅ lang.home.nothingDue');
    assert.equal(v.querySelector('.lx-lessons, .lx-libraries, .lx-tolanes'), null);
    const ask = document.createElement('div');
    ask.className = 'lx-study-ask';
    const w = document.createElement('div');
    drawCourseHome(w, port(home({ none: true, ask }), []), t);
    assert.deepEqual(
      [...w.children].map(x => x.tagName.toLowerCase() + '.' + x.className),
      ['h1.', 'div.lx-study-ask'],
    );
    assert.equal(drawCourseHome(document.createElement('div'), port(null, []), t), false, 'a page of one language: its own home');
  });
});

describe('the top bar of a course that takes the whole page', () => {
  test('the title (home), the language it explains in, a chip per language with its ring, ⚙️ and 📚', async () => {
    const did: string[] = [],
      host = mount(),
      e = document.createElement('noema-lang-topbar');
    Object.assign(e, { port: port(null, did) });
    host.append(e);
    await settle(host);
    assert.equal(e.querySelector('.brand .lx-title')?.textContent, 'German · Hebrew');
    assert.equal(e.querySelector('.chip.lx-explain')?.textContent, '💬 English');
    const chips = [...e.querySelectorAll<HTMLElement>('button.chip.lx-flagchip')];
    assert.deepEqual(
      chips.map(c => [c.dataset['lang'], c.classList.contains('on'), c.textContent.trim()]),
      [
        ['de', true, '🇩🇪DE'],
        ['he', false, '🇮🇱HE'],
      ],
    );
    assert.equal(chips[0]?.querySelector<HTMLElement>('.lx-ring')?.style.getPropertyValue('--p'), '25');
    click(e, '.brand');
    click(e, '.lx-flagchip[data-lang="he"]');
    for (const b of e.querySelectorAll<HTMLElement>('button.iconbtn')) b.click();
    assert.deepEqual(did, ['#/', 'pick he', '#/settings', 'subjects']);
  });
});
