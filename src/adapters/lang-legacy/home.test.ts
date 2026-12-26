/* The home of a combined course over a small fake of the older course runtime: the big card (today's session, the next
   lesson of a new learner, nothing to do), the next lessons under it, the compact map with its far part folded and its
   signs, today's languages, the sheets' links, and where the card and the switches go. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ClaudePort } from '../../ports/lang-screens/claude.ts';
import type { RunsPort } from '../../ports/lang-screens/runs.ts';
import type { WordsPort } from '../../ports/lang-screens/words.ts';
import { frameIcon, legacyHome } from './home.ts';
import type { LegacyLangRuntime } from './runtime.ts';

type Step = { kind: string; node?: string; langs?: string[]; items?: unknown[]; concepts?: { langs: string[] }[] };

function fake(o: { steps: Step[]; script?: number; answer?: string[] | null; none?: boolean; today?: string[] }) {
  const ran: string[] = [],
    saved: string[] = [];
  const order = ['l0', 'l1', 'l2', 'f1', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'];
  const nodes: Record<string, object> = Object.fromEntries(
    order.map((id, i) => [
      id,
      id === 'f1'
        ? { id, kind: 'field', title: 'Food', concepts: ['a', 'b'], prereqs: ['l2'] }
        : { id, kind: 'lesson', title: `Lesson ${id} — more`, step: i, stage: 'foundations', concepts: ['a'], prereqs: i ? ['l0'] : [] },
    ]),
  );
  const C = {
    languages: ['de', 'he'],
    lang: { de: {}, he: {} },
    nodes,
    order,
    explainLang: 'en',
    functions: {},
    data: {
      fields: [
        { field: 'food', title: 'Food and drink', subgroups: [{}, {}] },
        { field: 'one', title: 'One group', subgroups: [{}] },
      ],
      course: { added: { he: {}, xx: {} } },
    },
  };
  const states: Record<string, string> = { l0: 'passed', l1: 'learning', l2: 'open', f1: 'locked' };
  const UI = { acc: 'anr', id: 'poly', C, L: { settings: {} }, lang: 'de', scope: null, prefs: {} as Record<string, unknown> };
  const kv = new Map<string, string>();
  const reported: string[] = [];
  const deps = {
    frame: { sheet: () => undefined, icon: () => ({}) as Node },
    kv: { get: (k: string) => kv.get(k) ?? null, set: (k: string, v: string) => void kv.set(k, v) },
    report: (_e: unknown, where: string) => void reported.push(where),
  };
  const rt = {
    UI,
    FR: { on: true, base: '#/lang/poly', viewActs: [] },
    N: {
      planSession: () => ({ steps: o.steps }),
      nodeStates: (_C: unknown, _L: unknown, c: string) => (c === 'de' ? states : { l0: 'open' }),
    },
    LX: () => ({ applies: Object.fromEntries(order.map(x => [x, true])) }),
    LT: (k: string, p?: object) => k + (p ? JSON.stringify(p) : ''),
    LLIST: (a: string[]) => a.join(', '),
    info: (c: string) => ({ flag: c === 'de' ? '🇩🇪' : '🇮🇱', label: c === 'de' ? 'German' : 'Hebrew', name: c }),
    STATE_LABEL: { passed: '✓ passed', learning: '◑ learning', open: '○ open', locked: '🔒 locked' },
    today: () => 100,
    todayLangs: () => o.today ?? ['de', 'he'],
    activeLangs: () => ['de', 'he'],
    courseTitle: () => 'German · Hebrew',
    scriptSessionSteps: () => Array.from({ length: o.script ?? 0 }, () => ({ kind: 'script' })),
    studyChoice: () => ({ langs: ['de', 'he'], none: !!o.none }),
    studyAnswer: () => (o.answer === undefined ? ['de', 'he'] : o.answer),
    offeredLangs: () => ['de', 'he', 'fr'],
    save: () => saved.push(JSON.stringify(UI.prefs['today'])),
    render: () => undefined,
  } as unknown as LegacyLangRuntime;
  const runs = {
    session: (p: { steps: Step[] }) => ran.push('session ' + String(p.steps.length)),
    lesson: (nid: string, langs: string[]) => ran.push(`lesson ${nid} ${langs.join()}`),
  } as unknown as RunsPort;
  const words = { askNative: () => true, studyAll: () => ran.push('study') } as unknown as WordsPort;
  const claude = { removeAdded: (c: string) => ran.push('remove ' + c) } as unknown as ClaudePort;
  return { home: legacyHome(rt, { runs, words, claude, ...deps }), ran, saved, kv, UI, reported };
}

describe('legacy adapter · the home of a combined course', () => {
  test('a new learner: nothing due, the card starts the next lesson in its languages; the next lessons after it', () => {
    const { home, ran } = fake({
      steps: [
        { kind: 'lesson', node: 'l1', langs: ['de'] },
        { kind: 'lesson', node: 'l2', langs: ['de', 'he'] },
      ],
    });
    const m = home.home();
    assert.deepEqual(
      m.card,
      { kind: 'start', title: 'S01 Lesson l1 — more', flags: '🇩🇪', node: 'l1' },
      "the flags of the lesson's own languages",
    );
    assert.deepEqual(
      m.lessons.map(l => [l.node, l.langs]),
      [['l2', '🇩🇪 German · 🇮🇱 Hebrew']],
      'the card is the first lesson: the list holds the others',
    );
    assert.equal(m.sub, 'lang.frame.explainedIn{"lang":"en"}', 'the title names the languages: only the language it explains in');
    assert.equal(m.study, null);
    assert.equal(m.askNative, true);
    home.start();
    assert.deepEqual(ran, ['lesson l1 de']);
  });

  test("today's session: its counts on the card, every lesson listed; the card runs the session", () => {
    const { home, ran } = fake({
      steps: [
        { kind: 'review', items: [1, 2] },
        { kind: 'learn', node: 'l1', concepts: [{ langs: ['de', 'he'] }] },
        { kind: 'lesson', node: 'l1', langs: ['de'] },
      ],
      script: 3,
    });
    const m = home.home();
    assert.equal(m.card?.kind, 'session');
    assert.equal(m.card.title, 'lang.home.sessionCountsScript{"rev":2,"nNew":2,"script":3}');
    assert.equal(m.lessons.length, 1);
    home.start();
    assert.deepEqual(ran, ['session 3']);
  });

  test('nothing to do today: the quiet card', () => {
    const m = fake({ steps: [] }).home.home();
    assert.deepEqual(m.card, { kind: 'done', title: 'lang.home.nothingDue', flags: '🇩🇪 🇮🇱', node: null });
  });

  test('the map: lessons and fields with their states as signs; the far, locked part folded; the signs in words', () => {
    const m = fake({ steps: [] }).home.home();
    assert.equal(m.nodes.length, 10);
    assert.deepEqual(m.nodes[1]?.states[0], { code: 'de', flag: '🇩🇪', state: 'learning', sign: '◑', title: 'German: ◑ learning' });
    assert.equal(m.nodes[0]?.ideas, 'lang.home.ideas{"n":1}');
    assert.equal(m.nodes[3]?.ideas, 'lang.home.ideasAfter{"n":2,"after":"Lesson l2"}');
    assert.equal(m.nodes[3].lesson, false);
    assert.equal(m.near, 6, 'the last step near you (l2, third) and three more');
    assert.equal(m.legend, '✓ passed · ○ open · ◑ learning · 🔒 locked');
    assert.equal(m.lanes, true);
  });

  test("today's languages, the added ones, the sheets' links; a switch keeps one language at least", () => {
    const { home, saved } = fake({ steps: [], today: ['de'] });
    const m = home.home();
    assert.deepEqual(
      m.today?.map(x => [x.code, x.on]),
      [
        ['de', true],
        ['he', false],
      ],
    );
    assert.deepEqual(
      m.added.map(a => a.code),
      ['he'],
      'a language the course does not have is left out',
    );
    assert.deepEqual(
      m.drills.map(d => [d.href, d.icon]),
      [
        ['#/parts/de', 'gym'],
        ['#/sort/food', 'dots'],
      ],
    );
    assert.equal(m.across[0]?.href, '#/cmp');
    assert.deepEqual(
      m.across.slice(1).map(a => a.icon),
      ['globe', 'globe', 'edit', 'globe', 'globe'],
    );
    home.toggleToday('de');
    assert.deepEqual(saved, [], 'the last language of today stays');
    home.toggleToday('he');
    assert.deepEqual(saved, ['{"day":100,"langs":["de","he"]}']);
  });

  test('the study question: asked while unanswered, alone when the course has none of the chosen languages', () => {
    assert.deepEqual(fake({ steps: [], answer: null }).home.home().study, { none: false });
    const m = fake({ steps: [], none: true }).home.home();
    assert.deepEqual(m.study, { none: true });
    assert.equal(m.card, null);
    assert.equal(m.nodes.length, 0);
  });

  test('the next lesson is kept for the Languages tab and Today (device-local)', () => {
    const { home, kv } = fake({ steps: [{ kind: 'lesson', node: 'l2', langs: ['de'] }] });
    home.remember();
    const sum = JSON.parse(kv.get('noema1:anr:meta:langsum') ?? '{}') as Record<string, { next: unknown; title: string }>;
    assert.deepEqual(sum['poly']?.next, { node: 'l2', step: 'S02', title: 'Lesson l2 — more' });
    assert.equal(sum['poly'].title, 'German · Hebrew');
  });

  test('the summary: a one-language page leaves it to the whole course; a full store is reported, not thrown', () => {
    const one = fake({ steps: [{ kind: 'lesson', node: 'l2', langs: ['de'] }] });
    (one.UI as { scope: string | null }).scope = 'de';
    one.home.remember();
    assert.equal(one.kv.get('noema1:anr:meta:langsum'), undefined);
    const full = fake({ steps: [{ kind: 'lesson', node: 'l2', langs: ['de'] }] });
    full.kv.set = () => {
      throw new Error('QuotaExceededError');
    };
    assert.doesNotThrow(() => {
      full.home.remember();
    });
    assert.deepEqual(full.reported, ['lang.home.summary']);
  });

  test("the frame's icon of an action the course names", () => {
    assert.equal(frameIcon('🧩 Colours'), 'dots');
    assert.equal(frameIcon('Field map'), 'map');
    assert.equal(frameIcon('Reading'), 'book');
  });
});
