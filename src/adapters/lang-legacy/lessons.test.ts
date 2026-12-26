/* A lesson's page over a small fake of the older course runtime: its head (states, the ladder, Deepen, Aa·), the theory
   once its words are done, the other languages' own points, its words, and the frame's ⋮ actions. */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { RunsPort } from '../../ports/lang-screens/runs.ts';
import type { LangScreenPorts } from '../../ports/lang-screens/views.ts';
import { legacyLessons } from './lessons.ts';
import type { LegacyLangRuntime } from './runtime.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'http://localhost/' });

function fake(done: readonly boolean[], lang = 'he', frame = true) {
  const went: string[] = [],
    ran: string[] = [];
  const C = {
    nodes: { n1: { kind: 'lesson', title: 'Animals', step: 3, concepts: ['dog'] }, f1: { kind: 'field', title: 'Food', concepts: [] } },
    functions: { 'fn.art': { title: 'Articles' }, 'fn.case': { title: 'Cases' } },
    data: {},
    lang: { de: {}, he: {} },
    languages: ['de', 'he'],
  };
  const UI = { C, L: { settings: {}, langs: { de: { checks: { n1: { best: 0.9 } } } } }, lang, prefs: {} };
  const rt = {
    UI,
    FR: { on: frame },
    N: {
      LESSON_STEPS: ['wl', 'wp', 'tr', 'tp'],
      known: () => ({ state: {} }),
      nodeStates: (_C: unknown, _L: unknown, c: string) => ({ n1: c === 'de' ? 'passed' : 'locked' }),
      lessonSteps: () => ({ steps: done.map(d => ({ done: d })) }),
      lessonFunctions: (_C: unknown, c: string) => (c === 'de' ? ['fn.art', 'fn.case'] : ['fn.art']),
    },
    LX: () => ({ lex: { w1: { lemma: 'Hund', senses: ['dog'] } }, byNode: { n1: ['w1'] }, applies: { n1: true } }),
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    LNUM: (n: number) => String(n),
    info: (c: string) => ({ flag: c === 'de' ? '🇩🇪' : '🇮🇱', label: c, name: c }),
    scopeLangs: () => ['de', 'he'],
    STATE_LABEL: { passed: '✔ passed' },
    hasTranslit: () => true,
    setTranslit: () => undefined,
    aspectOf: (f: string) => (f === 'fn.case' ? 'sounds' : 'grammar'),
    courseLang: (c: string) => ({ code: c }),
    railModel: () => null,
    save: () => undefined,
    render: () => undefined,
    go: (h: string) => went.push(h),
    planFor: (langs: string[]) => ({ for: langs }),
  } as unknown as LegacyLangRuntime;
  const runs = {
    lesson: (nid: string, langs: string[]) => ran.push(`lesson ${nid} ${langs.join()}`),
    session: (plan: object) => ran.push('session ' + JSON.stringify(plan)),
  } as unknown as RunsPort;
  const ports = {
    words: { deepenCount: () => 2 },
    course: {},
    polyprod: { openTutor: (ctx: { intent?: string }) => went.push(ctx.intent ?? '') },
  } as unknown as LangScreenPorts;
  return { lessons: legacyLessons(rt, runs, () => ports), went, ran };
}

describe('legacy adapter · lessons', () => {
  test('the head: the lesson in every language, the ladder of the ones that can learn it, Deepen and Aa·', () => {
    const { lessons } = fake([true, false, false, false]);
    const h = lessons.lessonHead('n1');
    assert.ok(h);
    assert.equal(h.step, 'S03');
    assert.deepEqual(h.can, ['de']);
    assert.deepEqual(
      h.langs.map(l => [l.code, l.stateLabel, l.pct]),
      [
        ['de', '✔ passed', 90],
        ['he', 'locked', null],
      ],
    );
    assert.equal(h.ladder?.next, 'wp');
    assert.deepEqual(h.deepen, { n: 2, href: '#/deepen/n1/he' });
    assert.equal(lessons.lessonHead('f1'), null, 'a field is not a lesson');
  });

  test('the page: the theory waits for the words; the other languages’ own points; the tutor’s questions, Deepen and Aa· in the frame’s ⋮', () => {
    const { lessons, went } = fake([true, false, false, false]);
    const p = lessons.lessonPage('n1');
    assert.ok(p);
    assert.ok(p.theory, 'in a language that cannot learn it yet (he) the theory shows');
    assert.deepEqual(p.extra, [{ code: 'de', flag: '🇩🇪', fns: [{ id: 'fn.case', title: 'Cases' }] }]);
    assert.deepEqual(
      p.acts.map(a => a.label),
      ['lang.tutor.intent.quiz', 'lang.tutor.intent.chat', 'lang.deep.deepenN{"n":2}', 'lang.translit.hide'],
    );
    assert.equal(p.tutor, null, 'in the frame the tutor’s questions are items of its ⋮, not a row on the page');
    p.acts[0]?.run();
    p.acts[2]?.run();
    assert.deepEqual(went, ['quiz', '#/deepen/n1/he']);
    assert.equal(p.words?.tiles.length, 1, 'the concept (the word with a sense is not listed again)');
    assert.equal((p.words.tiles[0] as HTMLElement).tagName, 'NOEMA-LANG-TILE');
  });

  test('outside the frame the tutor’s questions are a row under the lesson’s head', () => {
    const p = fake([true, false, false, false], 'he', false).lessons.lessonPage('n1');
    const row = p?.tutor as (HTMLElement & { intents?: readonly string[]; ctx?: object }) | null;
    assert.equal(row?.tagName, 'NOEMA-LANG-TUTORROW');
    assert.deepEqual(row.intents, ['quiz', 'chat']);
    assert.deepEqual(row.ctx, { lang: 'he', node: 'n1' });
    assert.deepEqual(
      p?.acts.map(a => a.label),
      ['lang.deep.deepenN{"n":2}', 'lang.translit.hide'],
    );
  });

  test('the theory in the language shown once its words are done, ordered by aspect; Continue and the session go to the runs', () => {
    const { lessons, ran } = fake([true, true, false, false], 'de');
    assert.deepEqual(lessons.lessonPage('n1')?.theory, {
      overview: false,
      cards: [
        { id: 'fn.case', title: 'Cases' },
        { id: 'fn.art', title: 'Articles' },
      ],
    });
    lessons.continueLesson('n1', ['de']);
    lessons.session('de');
    assert.deepEqual(ran, ['lesson n1 de', 'session {"for":["de"]}']);
  });

  test('the theory is closed in a language that has not done the words yet (D22)', () => {
    assert.equal(fake([false, false, false, false], 'de').lessons.lessonPage('n1')?.theory, null);
  });
});
