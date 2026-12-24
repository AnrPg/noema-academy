/* The words' screens (group "words" of P2) in a DOM (happy-dom), over fake ports: a node's one primary action and its ⋮,
   a word's card (the sections that open, examples past three behind More), the peculiarities (the first area open, the
   filter), ⏱️ name them all (a hit, a word already named, the result) and a deepening item (its pick reported once).
   The frame's look at 320px and in RTL is checked in a real browser (tests/lang_wordcard.js, lang_vocab2.js, lang_ui.js). */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { CoursePort } from '../../ports/lang-screens/course.ts';
import type {
  CardExample,
  DeepItem,
  DeepView,
  NodePage,
  PeculiarPage,
  RecallModel,
  WordCardModel,
  WordsPort,
} from '../../ports/lang-screens/words.ts';
import { defineUi } from '../index.ts';
import { defineArea5 } from '../screens/languages-activities.ts';
import { mount, settle } from './services.ts';

defineUi();
defineArea5();
afterEach(() => {
  document.body.replaceChildren();
});

/** A port whose members not given answer nothing (null), as a course with nothing to show. */
function fakeOf<T extends object>(given: Partial<T>): T {
  return new Proxy(given, {
    get: (o, k) =>
      k in o
        ? (o as Record<PropertyKey, unknown>)[k]
        : typeof k === 'symbol' || k === 'then' || k.startsWith('_$')
          ? undefined
          : () => null,
  }) as T;
}

function ports(words: Partial<WordsPort>): { W: WordsPort; P: CoursePort; log: string[] } {
  const log: string[] = [];
  const P = fakeOf<CoursePort>({
    go: (h: string) => {
      log.push('go ' + h);
    },
    menu: acts => {
      log.push('menu ' + acts.map(a => a.label).join(','));
    },
    hint: (t: string) => document.createTextNode(t),
    inFrame: () => true,
  });
  return { W: fakeOf<WordsPort>(words), P, log };
}

async function show<T extends HTMLElement>(tag: string, props: Record<string, unknown>): Promise<T> {
  const host = mount(),
    el = document.createElement(tag) as T;
  Object.assign(el, props);
  host.append(el);
  await settle(host);
  return el;
}

const nodePage = (o: Partial<NodePage> = {}): NodePage => ({
  id: 'n.food',
  title: 'Food',
  lang: { code: 'de', name: 'German' },
  rail: null,
  learn: true,
  fieldMap: '#/field/food/1',
  recall: '#/recall/food',
  deepen: { n: 2, href: '#/deepen/n.food/de' },
  unwritten: false,
  tutor: [],
  tiles: [],
  ...o,
});

describe('a node', () => {
  test('one primary action (learn); the field map, name them all and deepen in the ⋮', async () => {
    const { W, P, log } = ports({
      node: () => nodePage(),
      learnNode: id => {
        log.push('learn ' + id);
      },
    });
    const el = await show('noema-lang-node', { words: W, port: P, node: 'n.food' });
    const btns = el.querySelectorAll('.lx-actions button');
    assert.equal(btns.length, 1);
    assert.ok(btns[0]?.classList.contains('primary'));
    (btns[0] as HTMLButtonElement).click();
    assert.equal(log.filter(x => x.startsWith('menu')).length, 1);
    assert.match(log[0] ?? '', /^menu .+,.+,.+/);
    assert.equal(log.at(-1), 'learn n.food');
  });
  test('nothing to learn yet: the first other action stays on the page, the rest in the ⋮', async () => {
    const { W, P, log } = ports({ node: () => nodePage({ learn: false }) });
    const el = await show('noema-lang-node', { words: W, port: P, node: 'n.food' });
    const btns = el.querySelectorAll<HTMLButtonElement>('.lx-actions button');
    assert.equal(btns.length, 1);
    assert.ok(!btns[0]?.classList.contains('primary'));
    btns[0]?.click();
    assert.equal(log.at(-1), 'go #/field/food/1');
    assert.equal(log[0]?.split(',').length, 2);
  });
});

const ex = (i: number): CardExample => ({ text: 'Satz ' + String(i), tr: 'sentence ' + String(i), badges: [] });
const cardModel = (): WordCardModel => ({
  code: 'de',
  lex: 'de.apfel',
  lemma: 'Apfel',
  gloss: 'apple',
  explainLang: 'en',
  chips: ['★ mastered'],
  params: null,
  parts: [['Plural', 'Äpfel', false]],
  deep: '#/deep/de/de.apfel',
  feeling: null,
  sections: [
    { key: 'examples', title: '✏️ Examples', n: 5, open: true, items: [1, 2, 3, 4, 5].map(ex) },
    { key: 'antonyms', title: 'Antonyms', n: 1, open: false, items: [{ word: 'Birne', note: '' }] },
  ],
  notes: { yours: [], learning: [], others: [] },
  extras: null,
  synonymsNone: '',
  little: null,
});

describe("a word's card", () => {
  test('the examples open, three shown and the rest behind More; other sections closed; titles without pictographs', async () => {
    const { W, P } = ports({ card: () => cardModel() });
    const el = await show('noema-lang-wordcard', { words: W, port: P, code: 'de', lex: 'de.apfel', page: true });
    const secs = [...el.querySelectorAll('details.lx-sec')] as HTMLDetailsElement[];
    assert.deepEqual(
      secs.map(s => s.open),
      [true, false],
    );
    assert.doesNotMatch(secs[0]?.querySelector('summary')?.textContent ?? '', /✏️/);
    const items = [...(secs[0]?.querySelectorAll('.lx-ex') ?? [])];
    assert.equal(items.length, 5);
    assert.equal(items.filter(x => x.classList.contains('lx-fhide')).length, 2);
    const more = secs[0]?.querySelector<HTMLButtonElement>('.lx-fmorebtn');
    assert.ok(more);
    more.click();
    await settle(el);
    assert.equal(secs[0]?.querySelectorAll('.lx-fhide').length, 0);
  });
});

const pec = (filter: PeculiarPage['filter']): PeculiarPage => ({
  lang: { code: 'de', flag: 'DE', label: 'German', name: 'German' },
  rail: null,
  catalogue: true,
  nNew: 1,
  nFam: 1,
  from: 'English',
  filter,
  areas: [
    {
      area: 'morphology',
      label: 'Morphology',
      items: [
        {
          id: 'p.case',
          title: 'Cases',
          lacks: false,
          isNew: true,
          familiarFrom: '',
          what: ['Four cases'],
          examples: [],
          notes: { yours: [], learning: [], others: [] },
          when: '',
        },
      ],
    },
    { area: 'syntax', label: 'Syntax', items: [] },
  ],
});

describe('the peculiarities', () => {
  test('the first area open; the filter stored and the page drawn again', async () => {
    let filter: PeculiarPage['filter'] = 'all';
    const { W, P } = ports({
      peculiar: () => pec(filter),
      setPeculiarFilter: f => {
        filter = f;
      },
    });
    const el = await show('noema-lang-peculiar', { words: W, port: P, code: 'de' });
    const areas = [...el.querySelectorAll<HTMLDetailsElement>('details.lx-sec')];
    assert.deepEqual(
      areas.map(a => a.open),
      [true, false],
    );
    const seg = [...el.querySelectorAll<HTMLButtonElement>('.lx-fseg button')];
    assert.equal(seg.length, 3);
    assert.ok(seg[0]?.classList.contains('primary'));
    seg[1]?.click();
    await settle(el);
    assert.equal(filter, 'new');
    assert.ok(el.querySelectorAll<HTMLButtonElement>('.lx-fseg button')[1]?.classList.contains('primary'));
  });
});

describe('name them all', () => {
  test('a hit joins the list, a word named twice is said so, Done shows the result', async () => {
    const finished: string[][] = [];
    const model: RecallModel = {
      field: { id: 'food', title: 'Food' },
      code: 'de',
      lang: { flag: 'DE', label: 'German', name: 'German' },
      total: 3,
      input: () => {
        const input = document.createElement('input');
        return { el: input, input };
      },
      find: (typed, found) =>
        typed === 'apfel'
          ? found.has('de.apfel')
            ? { kind: 'already' }
            : { kind: 'hit', id: 'de.apfel', lemma: 'Apfel', gloss: 'apple' }
          : { kind: 'none' },
      finish: got => {
        finished.push([...got]);
        return { got: got.length, taught: 2, named: 1, bonus: 0, missed: [] };
      },
    };
    const { W, P } = ports({ recall: () => model });
    const el = await show('noema-lang-recall', { words: W, port: P, field: 'food' });
    const input = el.querySelector('input');
    assert.ok(input);
    const enter = async (v: string): Promise<void> => {
      input.value = v;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await settle(el);
    };
    await enter('apfel');
    assert.equal(el.querySelectorAll('.lx-hit').length, 1);
    await enter('apfel');
    assert.equal(el.querySelectorAll('.lx-hit').length, 1);
    assert.match(el.textContent, /lang\.recall\.already|already/i);
    el.querySelector<HTMLButtonElement>('.row button')?.click();
    await settle(el);
    assert.deepEqual(finished, [['de.apfel']]);
    assert.ok(el.querySelector('.lx-result'));
    assert.equal(input.disabled, true);
    el.remove(); // stops the clock
  });
});

describe('a deepening item', () => {
  test('a pick: marked right or wrong, the answer reported once, the why shown', async () => {
    const item: DeepItem = { kind: 'root_family', type: 'vpick', lang: 'de', lex: 'de.apfel' };
    const view: DeepView = {
      item,
      code: 'de',
      flag: 'DE',
      label: 'Root family',
      ask: ['Which word shares the root?'],
      prompt: { kind: 'text', text: ['Apfel'] },
      tr: '',
      trAfter: '',
      hint: '',
      lit: '',
      unknown: [],
      options: [
        { value: 'a', lang: null, text: ['Äpfelchen'] },
        { value: 'b', lang: null, text: ['Birne'] },
      ],
      answer: 'a',
      steps: [],
      cards: [],
      buckets: [],
      fill: null,
      why: ['Same root'],
    };
    const done: boolean[] = [];
    const { W, P } = ports({ deepView: () => view });
    const el = await show('noema-lang-deep-item', {
      words: W,
      port: P,
      item,
      done: (ok: boolean) => {
        done.push(ok);
      },
    });
    assert.ok(el.classList.contains('lx-ex') && el.classList.contains('lx-vpick'));
    const opts = () => [...el.querySelectorAll<HTMLButtonElement>('.lx-opt')];
    opts()[1]?.click();
    await settle(el);
    opts()[0]?.click();
    await settle(el);
    assert.deepEqual(done, [false]);
    assert.ok(opts()[1]?.classList.contains('wrong'));
    assert.ok(opts()[0]?.classList.contains('right'));
    assert.match(el.querySelector('.lx-fb')?.textContent ?? '', /Same root/);
  });
});
