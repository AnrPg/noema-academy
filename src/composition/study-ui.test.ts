/* The study area's pages in a DOM (happy-dom) over a fake host: the routes it draws and the ones it leaves to the app,
   a one-exercise round answered with the keyboard and mouse (recorded, XP, the summary), a locked Roadmap step, the
   "only my level" filter, the source filter (the engine's indexes follow), the words for the engine, a boss battle's hearts,
   the Mistakes gym and the lightning round. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { testServices } from '../ui/test/services.ts';
import type { Course } from '../features/study/domain/course.ts';
import type { Chapter, Exercise, StudyState } from '../features/study/domain/pack.ts';
import type { StudyHost } from '../features/study/ui/host.ts';
import type { AiPort, TutorPort } from '../features/study/ui/parts.ts';
import { createStudyUi, type StudyUi } from '../features/study/ui/root.ts';
import { StudyApp } from '../features/study/ui/app.ts';
import { cardMemoryOf } from '../features/study/domain/fsrs.ts';

const ex = (id: string, section: string, level?: string): Exercise => ({
  id,
  type: 'mcq',
  section,
  difficulty: 1,
  tags: ['concept'],
  q: `Question ${id}`,
  options: ['right', 'wrong', 'also wrong'],
  answer: 0,
  explain: 'Because.',
  ...(level ? { level } : {}),
});
const chapter = (n: number): Chapter => ({
  id: `c${String(n)}`,
  num: n,
  title: `Chapter ${String(n)}`,
  objectives: [],
  src: n === 2 ? 'b' : 'a',
  sections: [{ id: `c${String(n)}-s1`, title: `Section ${String(n)}.1`, blocks: [{ t: 'p', text: `Theory of chapter ${String(n)}` }] }],
  exercises: [
    { ...ex(`c${String(n)}-e1`, `c${String(n)}-s1`, 'l1'), ...(n === 1 ? { lr: 'c1-L1' } : {}) },
    ex(`c${String(n)}-e2`, `c${String(n)}-s1`, 'l2'),
  ],
  ...(n === 1
    ? {
        map: {
          points: [
            { id: 'c1-p1', text: 'Energy is conserved', level: 'core', cats: ['pitfall'] },
            { id: 'c1-p2', text: 'Work moves energy', taughtIn: 'Chapter 0' },
          ],
          learnables: [{ id: 'c1-L1', kp: ['c1-p1'], goal: 'Use the conservation of energy' }],
        },
      }
    : {}),
  flashcards: [{ q: 'Front', a: 'Back', id: `c${String(n)}-f1` }],
  debug:
    n === 1
      ? [
          {
            id: 'c1-d1',
            title: 'The lamp stays dark',
            symptom: 'No light',
            askYourself: ['Is it plugged in?', 'Is the bulb whole?'],
            steps: [{ do: 'Check the plug', why: 'The cheapest cause first' }],
            rootCauses: ['A loose plug'],
            fix: 'Plug it in',
          },
        ]
      : [],
  pitfalls: [],
});

interface Fake {
  host: StudyHost & { readonly tutor: TutorPort; readonly ai: AiPort };
  state: StudyState;
  /** the events the pages recorded (type and item) */
  events: string[];
  xp: number[];
  followed: Course[];
  lock: { missing: readonly string[] } | null;
  level: string | null;
}

function fake(): Fake {
  const main = document.createElement('main');
  document.body.append(main);
  // a small fold of the events the tests look at (the real one: src/features/study/domain/events/projection.ts)
  const res: Record<string, { n: number; ok: number }> = {},
    read: Record<string, boolean> = {},
    fc: Record<string, unknown> = {},
    flags: Record<string, { why: string; note?: string }> = {};
  const state: StudyState = {
    xp: 0,
    read,
    res,
    pb: {},
    fc,
    boss: {},
    last: null,
    settings: { goal: 50, chunk: false, sound: false },
    flags,
  };
  const f: Fake = { state, events: [], xp: [], followed: [], lock: null, level: null, host: null as never };
  const learn: StudyHost['learn'] = (type, item, data = {}) => {
    f.events.push(`${type}:${item ?? ''}`);
    if (type === 'answer.given' && item) {
      const r = (res[item] ??= { n: 0, ok: 0 });
      r.n++;
      if (data['ok']) r.ok++;
    }
    if (type === 'section.read' && item) read[item] = true;
    if (type === 'card.reviewed' && item) fc[item] = { rating: data['rating'] };
    if (type === 'exercise.unflagged' && item) Reflect.deleteProperty(flags, item);
  };
  const noop = (): void => undefined;
  f.host = {
    subject: { id: 'subj', title: 'Physics' },
    account: { id: 'acc', name: 'Ada', kind: 'local' },
    chapters: [chapter(1), chapter(2)],
    media: {},
    sources: {
      sources: [
        { id: 'a', title: 'Book A' },
        { id: 'b', title: 'Book B' },
      ],
      chapters: {},
    },
    state,
    learn,
    save: noop,
    flush: noop,
    addXP: n => {
      f.xp.push(n);
      return { goal: false, level: false };
    },
    goal: 50,
    courseChanged: c => {
      f.followed.push(c);
    },
    restorePoint: () => Promise.resolve(),
    frame: {
      main: () => main,
      setupBanner: () => null,
      chrome: noop,
      menuButton: (_items, o) => {
        const b = document.createElement('button');
        b.textContent = o.label;
        return b;
      },
      sheet: () => noop,
      modal: build => {
        const m = document.createElement('div');
        m.className = 'modal';
        const box = document.createElement('div');
        box.className = 'box';
        m.append(box);
        const close = (): void => {
          m.remove();
        };
        build(box, close);
        document.body.append(m);
        return close;
      },
      toast: noop,
      confirm: () => Promise.resolve(true),
      navigate: href => {
        location.hash = href;
      },
      setActs: noop,
      noteRecent: noop,
      subjectTags: () => [],
      character: () => ({ face: '', name: 'Brick', avatar: '🦉', plural: false }),
      L: k => k,
    },
    feedback: { beep: noop, confetti: noop, big: noop, answered: noop, tick: noop, xpFloat: noop, reacts: false },
    roadmap: {
      station: () => null,
      openMap: noop,
      lock: () => f.lock,
      nextStep: () => null,
      ladder: () => [
        { id: 'l1', order: 0, name: 'Beginner' },
        { id: 'l2', order: 1, name: 'Advanced' },
      ],
      reachedLevel: () => f.level,
    },
    activities: { block: () => document.createElement('div'), asText: () => '', runnable: () => true, exercise: () => null },
    bridge: { section: noop, menuItem: () => null },
    subjectActions: { menu: () => [] },
    search: { step: () => null, after: () => null, page: '#/subject' },
    sourceFiles: {
      available: () => null,
      index: () => ({}),
      webUrl: () => null,
      get: () => Promise.resolve(null),
      put: () => Promise.resolve(),
      remove: () => Promise.resolve(),
      filePage: (_s, p) => p,
    },
    openFile: noop,
    refitFsrs: () => Promise.resolve(null),
    blockIds: blocks => blocks.map((_, i) => `b${String(i)}`),
    trapId: () => 'trap',
    tutor: { open: noop, close: noop, setContext: noop, askAbout: noop, explainable: el => el, intent: () => '' },
    ai: {
      grade: () => Promise.reject(new Error('offline')),
      question: () => Promise.reject(new Error('offline')),
      drillGrade: () => Promise.reject(new Error('offline')),
      md: s => {
        const d = document.createElement('div');
        d.textContent = s;
        return d;
      },
    },
  };
  return f;
}

let ui: StudyUi;
let f: Fake;
const { i18n, clock } = testServices();
const main = (): HTMLElement => f.host.frame.main();
const text = (): string => main().textContent;

beforeEach(() => {
  location.hash = '#/subject';
  f = fake();
  ui = createStudyUi(f.host, i18n, clock);
});
afterEach(() => {
  document.body.replaceChildren();
});

test('the subject page lists its chapters; an address that is not the study area’s is left to the app', () => {
  assert.equal(ui.show('#/subject'), true);
  assert.match(text(), /Chapter 1/);
  assert.match(text(), /Chapter 2/);
  assert.equal(main().dataset['page'], '@engine');
  assert.equal(ui.show('#/roadmaps'), false);
  assert.ok(ui.segments.has('ch') && ui.segments.has('ex') && !ui.segments.has('roadmaps'));
});

test('a section draws its theory; the engine’s indexes follow the course', () => {
  ui.show('#/s/c1-s1');
  assert.match(text(), /Theory of chapter 1/);
  const last = f.followed.at(-1);
  assert.deepEqual(
    last?.chapters.map(c => c.id),
    ['c1', 'c2'],
  );
});

test('one exercise (#/ex/<id>): answered right, it is recorded, gives XP, and the round ends in its summary', () => {
  ui.show('#/ex/c1-e1');
  assert.equal(location.hash, '#/run');
  ui.show('#/run');
  const right = [...main().querySelectorAll<HTMLButtonElement>('.ex .opt')].find(
    b => b.textContent.includes('right') && !b.textContent.includes('wrong'),
  );
  assert.ok(right, 'the options are drawn');
  right.click();
  assert.equal(f.state.res['c1-e1']?.ok, 1);
  assert.ok(f.xp.reduce((a, b) => a + b, 0) > 0, 'XP for a right answer');
  const ctx = ui.app.round?.actor.snapshot;
  assert.equal(ctx?.state, 'answered');
  const next = main().querySelector<HTMLButtonElement>('.btn.primary[data-next]');
  assert.ok(next, 'Next is the page’s primary button (Enter presses it)');
  next.click();
  assert.equal(ui.app.round?.actor.snapshot.state, 'summary');
});

test('the 1–6 keys choose an option of the open exercise', () => {
  ui.show('#/ex/c1-e2');
  ui.show('#/run');
  const opts = [...main().querySelectorAll<HTMLButtonElement>('.ex .opt')];
  const k = opts.findIndex(b => b.textContent.includes('right') && !b.textContent.includes('wrong'));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: String(k + 1), bubbles: true }));
  assert.equal(f.state.res['c1-e2']?.ok, 1);
});

test('a locked Roadmap step: its theory opens, its exercises wait', () => {
  f.lock = { missing: ['Algebra'] };
  ui.show('#/practice/c1');
  assert.ok(main().querySelector('.locknote'));
  assert.equal(main().querySelector('.ex'), null);
  ui.show('#/s/c1-s1');
  assert.ok(main().querySelector('.lockbar'));
  assert.match(text(), /Theory of chapter 1/);
});

test('flashcards (#/cards): drawn at once, turned by a tap or the keyboard, rated, then done', () => {
  ui.show('#/cards');
  assert.equal(main().querySelector('h1')?.textContent, i18n.t('view.cards'), 'the title is there in the same task');
  const flash = (): HTMLElement | null => main().querySelector('.flash');
  assert.ok(flash()?.querySelector('.exask'), 'the quiet “Ask” is in the card’s corner');
  main().querySelector<HTMLElement>('.flash .inner')?.click();
  assert.ok(flash()?.classList.contains('flipped'), 'a tap turns it');
  const inner = main().querySelector<HTMLElement>('.flash .inner');
  inner?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.ok(!flash()?.classList.contains('flipped'), 'Enter turns it back');
  const first = flash()?.dataset['card'];
  [...main().querySelectorAll<HTMLButtonElement>('.rate .btn')][1]?.click();
  assert.ok(f.events.includes(`card.reviewed:${first ?? ''}`), 'Good is a card.reviewed event');
  assert.notEqual(flash()?.dataset['card'], first, 'the next card comes');
  assert.ok(!flash()?.classList.contains('flipped'), 'face up');
  main().querySelector<HTMLButtonElement>('.rate .btn.primary')?.click();
  assert.ok(main().querySelector('.empty'), 'the deck is done');
});

test('debug drills: the list, a drill revealed with its checklist, rated as a playbook.reviewed event', () => {
  ui.show('#/drills');
  const tile = main().querySelector<HTMLButtonElement>('.pb');
  assert.match(tile?.textContent ?? '', /The lamp stays dark/);
  ui.show('#/drill/c1-d1');
  assert.match(text(), /No light/);
  const reveal = main().querySelector<HTMLButtonElement>('.drillacts .btn.primary');
  reveal?.click();
  const boxes = [...main().querySelectorAll<HTMLInputElement>('.rubric input[type=checkbox]')];
  assert.equal(boxes.length, 2, 'the checklist');
  assert.match(text(), /A loose plug/);
  const one = boxes[0];
  assert.ok(one);
  one.checked = true;
  const nailed = [...main().querySelectorAll<HTMLButtonElement>('.reader .row .btn.primary')].at(-1);
  nailed?.click();
  assert.ok(f.events.includes('playbook.reviewed:c1-d1'));
});

test('“Only my level” keeps a round at the learner’s level', () => {
  f.level = 'l1';
  ui = createStudyUi(f.host, i18n, clock);
  assert.equal(ui.app.offersLevelFilter(), true);
  ui.app.onlyMyLevel = true;
  ui.app.startRound([...ui.app.course.exercises]);
  const list = ui.app.round?.actor.snapshot.context.list ?? [];
  assert.ok(list.length > 0 && list.every(e => e.level === 'l1'));
  ui.app.onlyMyLevel = false;
  ui.app.startRound([...ui.app.course.exercises]);
  assert.ok((ui.app.round?.actor.snapshot.context.list ?? []).some(e => e.level === 'l2'));
});

test('the source filter: only one book’s chapters, the engine follows, and back to all', () => {
  ui.app.setFilter(['b']);
  assert.deepEqual(
    ui.app.course.chapters.map(c => c.id),
    ['c2'],
  );
  assert.deepEqual(
    f.followed.at(-1)?.chapters.map(c => c.id),
    ['c2'],
  );
  ui.app.setFilter(null);
  assert.equal(ui.app.course.chapters.length, 2);
});

test('the sources deck: a card per source, unfolded to its file, a source left out filters the course', () => {
  ui.show('#/subject');
  ui.app.sourcesUi.toggleDeck(true);
  const deck = (): HTMLElement | null => document.querySelector('.srcdeck');
  assert.ok(deck()?.classList.contains('open'));
  assert.equal(deck()?.querySelectorAll('.srccard').length, 2);
  deck()?.querySelector<HTMLButtonElement>('.srccard .srcmain')?.click();
  assert.equal(deck()?.querySelectorAll('.srccard.exp').length, 1, 'a tap unfolds the card');
  assert.ok(deck()?.querySelector('.srccard.exp .srcfile input[type=file]'), 'with 📎 Attach (no file yet)');
  const include = deck()?.querySelectorAll<HTMLInputElement>('.srccard .switch input')[0];
  assert.ok(include);
  include.checked = false;
  include.dispatchEvent(new Event('change', { bubbles: true }));
  assert.deepEqual(
    ui.app.course.chapters.map(c => c.id),
    ['c2'],
  );
  assert.ok(main().querySelector('.filterbar'), 'the page says it is filtered');
  assert.ok(deck()?.querySelector('.srccard.off'), 'the source left out is pale');
  main().querySelector<HTMLButtonElement>('.filterbar .btn.primary')?.click();
  assert.equal(ui.app.course.chapters.length, 2, 'Show everything');
  ui.app.sourcesUi.toggleDeck(false);
  assert.equal(deck()?.querySelector('.srccard'), null);
  assert.equal(document.querySelectorAll('.srcdeck').length, 1, 'one deck');
});

test('the knowledge map: the chapter’s learnables by level, their points and traps; one starts a round of its exercises', () => {
  ui.inspect.knowledgeMap('c1');
  const box = (): HTMLElement | null => document.querySelector('.modal .box.kmapbox');
  assert.ok(box()?.querySelector('details.kmapch[open]'), 'the chapter asked for is unfolded');
  assert.match(box()?.textContent ?? '', /Use the conservation of energy/);
  assert.match(box()?.textContent ?? '', /Energy is conserved/);
  assert.equal(box()?.querySelectorAll('.kmapcats .pill').length, 1, 'its trap’s category');
  assert.match(box()?.textContent ?? '', /Work moves energy — Chapter 0/);
  box()?.querySelector<HTMLButtonElement>('.kmaplr .btn')?.click();
  assert.equal(box(), null, 'the map closes');
  assert.equal(location.hash, '#/run');
  assert.deepEqual(
    ui.app.round?.actor.snapshot.context.list.map(e => e.id),
    ['c1-e1'],
  );
});

test('⚑ the reported exercises: listed, one cleared (the list follows), the last one cleared closes it', () => {
  const flags = f.state.flags as Record<string, { why: string; note?: string }>;
  flags['c1-e1'] = { why: 'wrong', note: 'the answer is B' };
  flags['c2-e1'] = { why: 'unclear' };
  ui.inspect.reported();
  const box = (): HTMLElement | null => document.querySelector('.modal .box');
  assert.equal(box()?.querySelectorAll('.flaglist li').length, 2);
  assert.match(box()?.textContent ?? '', /the answer is B/);
  box()?.querySelector<HTMLButtonElement>('.flaglist li .btn')?.click();
  assert.ok(f.events.includes('exercise.unflagged:c1-e1'));
  assert.equal(box()?.querySelectorAll('.flaglist li').length, 1, 'the list follows');
  box()?.querySelector<HTMLButtonElement>('.flaglist li .btn')?.click();
  assert.equal(box(), null, 'nothing left: it closes');
});

test('the words for the engine: an exercise and a section as text for the AI; progress is recorded as events', () => {
  const e = f.host.chapters[0]?.exercises[0];
  assert.ok(e);
  assert.match(ui.exerciseText(e), /Exercise \(mcq\): Question c1-e1/);
  const sec = f.host.chapters[0]?.sections[0];
  assert.ok(sec);
  assert.match(ui.sectionText(sec), /## Section 1\.1\n[\s\S]*Theory of chapter 1/);
  ui.show('#/s/c1-s1');
  assert.ok(
    f.events.includes('section.opened:c1-s1') && f.events.includes('section.read:c1-s1'),
    'opening and reading a section are events',
  );
});

const optionClick = (word: string): void => {
  const b = [...main().querySelectorAll<HTMLButtonElement>('.ex .opt')].find(
    x => !x.closest('[hidden]') && x.textContent.trim().endsWith(word) && !x.textContent.includes('also'), // the card in play, not one looked back at
  );
  assert.ok(b, `the option “${word}”`);
  b.click();
};
const nextButton = (): HTMLButtonElement => {
  const b = main().querySelector<HTMLButtonElement>('.btn.primary[data-next]');
  assert.ok(b, 'Next');
  return b;
};

test('a boss battle: each mistake costs a heart; with none left the round ends in the boss’s summary', () => {
  ui.app.startRound([...ui.app.course.exercises], { boss: 'c1', keepOrder: true, back: '#/ch/c1' });
  ui.show('#/run');
  assert.equal(main().querySelector('.hearts')?.textContent, '❤️❤️❤️');
  assert.equal(nextButton().style.display, 'none', 'Next waits for the answer');
  for (let k = 1; k <= 3; k++) {
    optionClick('wrong');
    assert.equal(ui.app.round?.actor.snapshot.context.lives, 3 - k);
    assert.equal(main().querySelector('.hearts')?.textContent, '❤️'.repeat(3 - k) + '🤍'.repeat(k));
    assert.equal(nextButton().style.display, '');
    if (k === 3) assert.equal(nextButton().textContent.trim(), ui.app.t('engine.run.seeResult'));
    nextButton().click();
  }
  assert.equal(ui.app.round?.actor.snapshot.state, 'summary');
  assert.equal(main().querySelector('.summary .big')?.textContent, '👾');
  assert.equal(main().querySelectorAll('.summary li').length, 3, 'the three mistakes to review');
});

test('the Mistakes gym: the wrong answers by chapter, each a round that comes back to the gym', () => {
  ui.show('#/mistakes');
  assert.ok(main().querySelector('.empty'), 'nothing to train yet');
  Object.assign(f.state.res, { 'c1-e1': { n: 1, ok: 0, last: false } }); // its last answer wrong (the fake's fold keeps no "last")
  ui.show('#/mistakes');
  const node = main().querySelector<HTMLButtonElement>('button.node');
  assert.ok(node);
  assert.match(node.textContent, /Chapter 1/);
  node.click();
  const R = ui.app.round;
  assert.equal(R?.back, '#/mistakes');
  assert.deepEqual(
    R.actor.snapshot.context.list.map(e => e.id),
    ['c1-e1'],
  );
});

test('the lightning round: ← is true; the game stops when its page leaves', () => {
  const c1 = f.host.chapters[0];
  assert.ok(c1);
  (c1.exercises as Exercise[]).push({
    id: 'c1-t1',
    type: 'tf',
    section: 'c1-s1',
    difficulty: 1,
    tags: [],
    q: 'Sky is blue',
    answer: true,
    explain: 'It is.',
  });
  ui = createStudyUi(f.host, i18n, clock);
  ui.show('#/lightning');
  assert.equal(main().querySelectorAll('.lightning select option').length, 3, 'every chapter, or all of them');
  ui.show('#/lightning/c1');
  assert.match(main().querySelector('.stmt')?.textContent ?? '', /Sky is blue/);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  const answer = f.state.res['c1-t1'];
  assert.equal(answer?.ok, 1);
  ui.show('#/subject');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  assert.equal(answer.n, 1, 'no answer after the game left');
});

test('📇 a card copied from the app’s glossary: one memory for every pack’s copy; the pack’s own memory is taken over, never lost', () => {
  const mem = (reps: number) => ({ phase: 'review', step: null, s: 4, d: 5, dueAt: 0, last: reps, reps, lapses: 0 });
  const shared: Record<string, unknown> = {};
  const got: string[] = [];
  const card = (id: string, term: string, more: Record<string, unknown> = {}) => ({
    id,
    kind: 'term',
    term,
    short: `What ${term} is.`,
    explain: 'x',
    ...more,
  });
  const host: StudyHost = {
    ...f.host,
    lexicon: { glossary: { entries: [card('helicase', 'helicase', { shared: { id: 'e-1', hash: 'abc123' } }), card('primer', 'primer')] } },
    sharedCards: () => shared,
    learn: (type, item, data = {}, more = {}) => {
      got.push(`${more.subject ?? 'subj'} ${type} ${item ?? ''}`);
      if (more.subject === StudyApp.SHARED_CARDS && item)
        shared[item] = type === 'card.imported' ? data['state'] : mem((cardMemoryOf(shared[item])?.reps ?? 0) + 1);
    },
  };
  (f.state.fc as Record<string, unknown>)['gl:helicase'] = mem(3);
  const app = new StudyApp(host, i18n, clock);
  assert.deepEqual(app.termPlace('helicase'), { key: 'gs:e-1', subject: 'app:glossary' });
  assert.deepEqual(app.termPlace('primer'), { key: 'gl:primer' }, 'a card of the pack’s own: its memory stays in the pack');
  assert.equal(app.termNew('helicase'), false, 'the pack’s own reviews count before the shared memory exists');
  app.termRecord('helicase', 3);
  assert.deepEqual(got, ['app:glossary card.imported gs:e-1', 'app:glossary card.reviewed gs:e-1'], 'moved over, then reviewed');
  assert.equal(cardMemoryOf(app.termMemory('helicase'))?.reps, 4);
  got.length = 0;
  app.termRecord('helicase', 3);
  assert.deepEqual(got, ['app:glossary card.reviewed gs:e-1'], 'once over, reviewed there only');
  app.termRecord('primer', 3);
  assert.equal(got.at(-1), 'subj card.reviewed gl:primer');
  // another pack's copy of the same entry reads the same memory, and never imports its own over it (whatever its reviews)
  const more = { ...f.state, fc: { 'gl:helicase': mem(9) } };
  const other = new StudyApp({ ...host, state: more }, i18n, clock);
  assert.equal(cardMemoryOf(other.termMemory('helicase'))?.reps, 5);
  got.length = 0;
  other.termRecord('helicase', 3);
  assert.deepEqual(got, ['app:glossary card.reviewed gs:e-1'], 'the shared memory exists: no import');
  // an app without the shared memories keeps every card in its pack
  const plain: StudyHost = Object.fromEntries(Object.entries(host).filter(([k]) => k !== 'sharedCards')) as unknown as StudyHost;
  assert.deepEqual(new StudyApp(plain, i18n, clock).termPlace('helicase'), { key: 'gl:helicase' });
});
