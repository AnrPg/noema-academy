import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ExercisePort } from '../../ports/lang-screens/exercises.ts';
import type { RunStep } from '../../ports/lang-screens/runs.ts';
import { legacyRuns, showRunOn, stepLabel, type RunsExtras } from './runs.ts';
import type { LegacyLangRuntime } from './runtime.ts';

/** A small course: one lesson (S03) with one concept in German, one grammar point; a fake langcore that logs its records. */
function fake(
  o: { readonly lessonDone?: readonly boolean[]; readonly speech?: boolean; readonly script?: boolean; readonly deep?: boolean } = {},
) {
  const log: string[] = [],
    went: string[] = [];
  let shown = 0,
    saves = 0;
  const lex = { w1: { lemma: 'Hund', senses: ['dog'], node: 'n1' } };
  const C = {
    nodes: { n1: { kind: 'lesson', title: 'Animals', step: 3, concepts: ['dog'] } },
    order: ['n1'],
    functions: { 'fn.art': { title: 'Articles' } },
    concepts: { dog: {} },
    data: {},
    lang: { de: {} },
  };
  const L = { settings: {}, langs: {} };
  const UI: Record<string, unknown> = { C, L, lang: 'de', prefs: {} };
  const item = (fn: string, prompt: string) => ({ type: 'choose', kind: 'meaning', lang: 'de', fn, prompt, options: [], answer: '' });
  const N = {
    LESSON_STEPS: ['wl', 'wp', 'tr', 'tp'],
    PASS: 0.8,
    known: () => ({ state: { w1: 'ready' } }),
    lessonSteps: () => ({ steps: (o.lessonDone ?? [false, false, false, false]).map(done => ({ done })) }),
    lessonFunctions: () => ['fn.art'],
    exercises: (_C: unknown, _L: unknown, c: string, fn: string) => [item(fn, 'a'), item(fn, 'b')].map(x => ({ ...x, lang: c })),
    introduce: (_C: unknown, _L: unknown, c: string, lex: string) => log.push(`introduce ${c} ${lex}`),
    review: (_C: unknown, _L: unknown, c: string, lex: string, mode: string, grade: string) =>
      log.push(`review ${c} ${lex} ${mode} ${grade}`),
    practiceFunction: (_C: unknown, _L: unknown, c: string, fn: string, right: number) => log.push(`practice ${c} ${fn} ${String(right)}`),
    recordStep: (_C: unknown, _L: unknown, c: string, nid: string, step: string) => log.push(`step ${c} ${nid} ${step}`),
    nodeStates: () => ({ n1: 'open' }),
    nextLessons: () => [],
    functionState: () => 'practicing',
    planSession: () => ({ steps: [] }),
    deepenPlan: (_C: unknown, _L: unknown, p: { languages: string[]; n: number }) =>
      o.deep ? [{ lang: p.languages[0], lex: 'w1', item: { type: 'vpick', kind: 'collocation', lang: 'de', n: p.n } }] : [],
  };
  const rt = {
    N,
    UI,
    LX: () => ({ lex, byConcept: { dog: ['w1'] }, byNode: { n1: ['w1'] }, applies: { n1: true } }),
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    LNUM: (n: number) => String(n),
    info: (c: string) => ({ flag: '🇩🇪', label: c.toUpperCase(), name: 'German' }),
    today: () => 100,
    save: () => {
      saves++;
    },
    go: (h: string) => went.push(h),
    render: () => undefined,
    metNew: new Map(),
    newWordsList: () => null,
    innerHash: () => '#/grammar/de',
    STATE_LABEL: {},
    scopeLangs: () => ['de'],
    todayLangs: () => ['de'],
    scriptSessionSteps: () => (o.script ? [{ kind: 'script', lang: 'de', lex: null, it: null, intro: 'ä' }] : []),
    activeLangs: () => ['de'],
    uniq: <T>(a: readonly T[]) => [...new Set(a)],
    shuffle: <T>(a: readonly T[]) => [...a],
  } as unknown as LegacyLangRuntime;
  const ex = { exercise: (spec: object) => ({ task: 'x-fake', spec }) } as unknown as ExercisePort;
  const extras: RunsExtras = {
    show: () => {
      shown++;
    },
    speechSteps: day => (o.speech ? [{ kind: 'item', lang: 'de', it: { type: 'listen_pick', kind: 'listen', lang: 'de', day } }] : []),
    scriptStep: (a, done) => {
      log.push(`script step ${String(a.intro)}`);
      done(true);
      return { nodeType: 1 } as Node;
    },
    deepLabel: kind => (kind === 'collocation' ? '🧲 collocations' : null),
  };
  return { rt, ex, extras, log, went, UI, shown: () => shown, saves: () => saves };
}
const ex1 = (s: RunStep) => (s.t === 'ex' ? s : assert.fail('an exercise expected, got ' + s.t));

describe('legacy adapter · runs', () => {
  test('the step label of a lesson: S for the foundations, C for the core', () => {
    assert.equal(stepLabel({ step: 3 }), 'S03');
    assert.equal(stepLabel({ step: 20, stage: 'core' }), 'C02');
    assert.equal(stepLabel({}), '');
  });

  test('practice: every answer recorded with practiceFunction, a wrong one asked once more, the summary per function', () => {
    const f = fake();
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.practiseFn('de', 'fn.art');
    assert.equal(f.shown(), 1, 'the run is shown');
    const run = runs.current();
    assert.ok(run);
    assert.equal(run.kind, 'practice');
    assert.equal(run.title, '🇩🇪 Articles');
    ex1(run.next());
    assert.equal((f.UI['current'] as { it: { prompt: string } }).it.prompt, 'a', 'what is on screen, for the tests and the tutor');
    assert.equal(run.answer(false), 'wait');
    ex1(run.next()); // b
    assert.equal(run.answer(true), 'wait');
    const again = ex1(run.next()); // a, once more
    assert.match(again.which, /lang\.sess\.onceMore/);
    run.answer(true);
    const end = run.next();
    assert.deepEqual(f.log, ['practice de fn.art 0', 'practice de fn.art 1', 'practice de fn.art 1']);
    assert.equal(f.UI['current'], null, 'nothing on screen at the end');
    if (end.t !== 'end' || !end.summary) return assert.fail('a summary expected');
    assert.equal(end.summary.cls, 'lx-result lx-practicedone');
    assert.equal(end.summary.rows[0]?.text, '🇩🇪 Articles: 2/3 — ◑ lang.fn.practicing');
    end.summary.actions.find(a => !a.primary)?.run();
    assert.deepEqual(f.went, ['#/grammar/de'], 'Back returns where the practice started');
  });

  test('a lesson: its first open step introduces the words with "Got it" (introduce), then the result offers the next step', () => {
    const f = fake();
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.lesson('n1', ['de']);
    const run = runs.current();
    assert.ok(run);
    assert.equal(run.node, 'n1');
    assert.equal(run.title, 'S03 Animals · lang.step.wl');
    const s = ex1(run.next());
    assert.deepEqual((s.model as unknown as { spec: object }).spec, { kind: 'intro', lang: 'de', lex: 'w1' });
    assert.equal(run.answer(true), 'next', 'a word met: the run goes on at once');
    const end = run.next();
    assert.deepEqual(f.log, ['introduce de w1']);
    if (end.t !== 'end' || !end.lesson) return assert.fail('a lesson result expected');
    assert.equal(end.lesson.introduced, 1);
    assert.equal(end.lesson.actions[0]?.cls, 'lx-continue');
  });

  test('a lesson’s theory: the points to read, then the step is recorded as read in every language', () => {
    const f = fake({ lessonDone: [true, true, false, false] });
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.lesson('n1', ['de']);
    const run = runs.current();
    assert.ok(run);
    assert.deepEqual(run.next(), { t: 'read', fn: 'fn.art', langs: ['de'] });
    assert.equal(run.next().t, 'end');
    assert.deepEqual(f.log, ['step de n1 tr']);
  });

  test('a session with nothing to do goes home; the session’s grammar step comes from the plan', () => {
    const f = fake();
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.session({ day: 100, steps: [] });
    assert.deepEqual(f.went, ['#/']);
    assert.equal(runs.current(), null);
    const items = runs.grammarItems({ steps: [{ kind: 'grammar', lang: 'de', fn: 'fn.art' }] });
    assert.equal(items.length, 2);
  });

  test('a session: reviews recorded as reviews (recognition / production), a wrong one asked again', () => {
    const f = fake();
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.session({ steps: [{ kind: 'review', items: [{ lang: 'de', lex: 'w1', track: 'p' }] }] });
    const run = runs.current();
    assert.ok(run);
    ex1(run.next());
    run.answer(false);
    const again = ex1(run.next());
    assert.match(again.which, /onceMore/);
    run.answer(true);
    assert.equal(run.next().t, 'end');
    assert.deepEqual(f.log, ['review de w1 p again', 'review de w1 p good']);
  });
  test('the run on screen: the main area emptied and given the view "run"; no run to show: the home', () => {
    const calls: string[] = [];
    const main = { replaceChildren: () => calls.push('emptied') };
    const page = (shows: boolean) =>
      ({
        document: { querySelector: (sel: string) => (sel === '.lx-main' ? main : null) },
        scrollTo: () => calls.push('top'),
        NoemaShell: {
          area5: {
            now: () => ({
              view: (r: { name: string }, host: unknown) => {
                calls.push(`view ${r.name} ${host === main ? 'main' : '?'}`);
                return shows;
              },
            }),
          },
        },
      }) as unknown as Window;
    const went: string[] = [];
    const rt = { go: (h: string) => went.push(h) };
    showRunOn(page(true), rt);
    assert.deepEqual(calls, ['emptied', 'top', 'view run main']);
    assert.deepEqual(went, []);
    showRunOn(page(false), rt);
    assert.deepEqual(went, ['#/'], "nothing to show: the course's home");
    const bare = { document: { querySelector: () => null } } as unknown as Window;
    assert.throws(() => {
      showRunOn(bare, rt);
    }, /main area/);
  });

  test("the day's session: the speech group's listening step and the script group's letters join the queue", () => {
    const f = fake({ speech: true, script: true });
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.session({ day: 100, steps: [] });
    const run = runs.current();
    assert.ok(run, 'the session runs');
    const s1 = ex1(run.next());
    assert.deepEqual((s1.model as unknown as { spec: { it: { type: string } } }).spec.it.type, 'listen_pick', 'the listening item first');
    const s2 = ex1(run.next());
    assert.deepEqual(s2.data, { kind: 'script' });
    const m2 = s2.model.task === 'legacy' ? s2.model : assert.fail('the letters are drawn by their own element');
    m2.make(() => undefined);
    assert.ok(f.log.includes('script step ä'), 'the letter is drawn by the script group');
  });

  test("the day's session: 1–3 deepening items at the end, labelled with their kind", () => {
    const f = fake({ deep: true });
    const runs = legacyRuns(f.rt, f.ex, f.extras).port;
    runs.session({ day: 100, steps: [] });
    const run = runs.current();
    assert.ok(run, 'the session runs');
    const s1 = ex1(run.next());
    const spec = (s1.model as unknown as { spec: { it: { type: string; n: number } } }).spec;
    assert.equal(spec.it.type, 'vpick');
    assert.equal(spec.it.n, 3, 'twenty minutes a day (the default): three items');
    assert.match(s1.which, /🧲 collocations/);
  });
});
