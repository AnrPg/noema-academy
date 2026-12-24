/* ✨ The Claude screens of area 5 in a DOM (happy-dom), over fake ports: the queue page (its buttons, a task pasted and
   refused, the past folded after five), the refill card and its ⋮ action, the added languages with Remove, and the ✨ new
   course dialog (what it asks for, the three ways). The whole flow in a real browser: tests/lang_claude.js. The lang.*
   words are in i18n/lang/, not in the kit's catalogs: here they show as their last part. */
import './dom.ts';
import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { ClaudePort, ClaudeQueueModel, ClaudeRefillModel, NewCoursePort } from '../../ports/lang-screens/claude.ts';
import type { ViewAct } from '../../ports/lang-screens/views.ts';
import { defineUi } from '../index.ts';
import { defineArea5 } from '../screens/languages-activities.ts';
import type { NoemaLangNewCourse } from '../screens/languages/lang-claude.ts';
import { mount, settle } from './services.ts';

defineUi();
defineArea5();
afterEach(() => {
  document.body.replaceChildren();
});

const queue = (o: Partial<ClaudeQueueModel> = {}): ClaudeQueueModel => ({
  courseId: 'mine',
  account: true,
  work: { queued: 2, claimed: 0, done: 7, refused: 1 },
  needs: { nodes: 3, functions: 1, compare: 0 },
  coreMissing: false,
  hasKey: false,
  signedIn: true,
  open: [
    { id: 'n1', kind: 'node', night: false, claimed: false },
    { id: 'n2', kind: 'node', night: true, claimed: false },
  ],
  past: Array.from({ length: 8 }, (_, i) => ({
    id: 'p' + String(i),
    status: i ? 'done' : 'refused',
    error: i ? null : 'bad',
    errorInfo: null,
  })),
  log: [],
  ...o,
});

function fakePort(q: ClaudeQueueModel, refill: ClaudeRefillModel | null = null): ClaudePort & { log: string[]; acts: ViewAct[] } {
  const log: string[] = [],
    acts: ViewAct[] = [];
  return {
    log,
    acts,
    waitsForCore: () => false,
    queue: () => q,
    queueNext: () => log.push('next'),
    queueNight: () => {
      log.push('night');
      return 4;
    },
    queueCompare: () => log.push('compare'),
    runAll: () => Promise.resolve(),
    runTask: () => Promise.resolve(''),
    copyTask: t => Promise.resolve('task ' + t),
    paste: (t, text) => {
      log.push(`paste ${t} ${text}`);
      return Promise.resolve(text === 'good' ? { ok: true, line: t + ' merged' } : { errors: ['one', 'two'] });
    },
    fetch: () => Promise.resolve(0),
    message: () => 'msg',
    courseFile: () => ({ name: 'f.json', json: '{}' }),
    refill: () => refill,
    cellWords: (_c, t) => [t],
    askMore: (fn, code) => {
      log.push(`ask ${fn} ${String(code)}`);
      return 'r1';
    },
    added: () => [{ code: 'it', flag: '🇮🇹', label: 'Italian', name: 'Italiano', built: '2026-12-01' }],
    removeAdded: c => {
      log.push('remove ' + c);
      return Promise.resolve();
    },
    activateAdded: () => undefined,
    redraw: () => log.push('redraw'),
    go: h => log.push('go ' + h),
    menu: a => acts.push(...a),
    toast: m => log.push('toast ' + m),
  };
}

async function put(tag: string, props: Record<string, unknown>): Promise<HTMLElement> {
  const host = mount(),
    e = document.createElement(tag);
  Object.assign(e, props);
  host.append(e);
  await settle(host);
  return host;
}

const type = (root: HTMLElement, sel: string, v: string): void => {
  const e = root.querySelector<HTMLInputElement>(sel);
  assert.ok(e, sel);
  e.value = v;
};

const click = async (root: HTMLElement, sel: string): Promise<void> => {
  const b = root.querySelector<HTMLElement>(sel);
  assert.ok(b, sel);
  b.click();
  await settle(root);
  await new Promise(r => setTimeout(r, 0));
  await settle(root);
};

describe('✨ the Claude queue page', () => {
  test('the work, the queue buttons, no ▶ without a key, the inbox when signed in', async () => {
    const P = fakePort(queue()),
      host = await put('noema-lang-claude', { port: P });
    assert.equal(host.querySelectorAll('.lj-stats .lx-badge').length, 3);
    assert.ok(!host.querySelector('.lj-runall') && !host.querySelector('.lj-run'));
    assert.ok(host.querySelector('.lj-poll') && host.querySelector('.lj-msgbtn'));
    assert.deepEqual(
      [...host.querySelectorAll<HTMLElement>('.lj-task')].map(t => t.dataset['task']),
      ['n1', 'n2'],
    );
    await click(host, '.lj-queue .btn');
    await click(host, '.lj-night');
    assert.deepEqual(P.log.slice(0, 2), ['next', 'night']);
    assert.match(P.log[2] ?? '', /^toast 🌙 /);
    assert.ok(host.querySelector<HTMLButtonElement>('.lj-queue .btn:last-child')?.disabled, 'nothing to compare');
  });

  test('with a key: ▶ all of them; the other way (a course of the library) has no queue buttons', async () => {
    const host = await put('noema-lang-claude', { port: fakePort(queue({ hasKey: true, account: false, needs: null })) });
    assert.ok(host.querySelector('.lj-runall.primary'));
    assert.equal(host.querySelectorAll('.lj-run.primary').length, 0, 'one primary button');
    assert.ok(!host.querySelector('.lj-queue'));
  });

  test('📥 a pasted answer: refused with its problems, or merged and drawn again', async () => {
    const P = fakePort(queue()),
      host = await put('noema-lang-claude', { port: P });
    await click(host, '.lj-task[data-task="n2"] .lj-paste');
    const ta = host.querySelector<HTMLTextAreaElement>('.lj-task[data-task="n2"] .lj-answer');
    assert.ok(ta);
    ta.value = 'bad';
    await click(host, '.lj-task[data-task="n2"] .lj-check');
    assert.equal(host.querySelectorAll('.lj-errs li').length, 2);
    ta.value = 'good';
    await click(host, '.lj-task[data-task="n2"] .lj-check');
    assert.deepEqual(P.log.slice(-2), ['toast ✓ n2 merged', 'redraw']);
  });

  test('the past tasks: five shown, the others after More', async () => {
    const host = await put('noema-lang-claude', { port: fakePort(queue()) });
    assert.equal(host.querySelectorAll('li.lx-fhide').length, 3);
    await click(host, '.lx-fmorebtn');
    assert.equal(host.querySelectorAll('li.lx-fhide').length, 0);
    assert.ok(host.querySelector('li[data-task="p0"] .tiny'), 'a refused task says why');
  });

  test('no record: only the note', async () => {
    const host = await put('noema-lang-claude', { port: fakePort(queue({ work: null })) });
    assert.ok(host.querySelector('.lx-note') && !host.querySelector('.lj-ways2'));
  });
});

describe('✨ under a grammar page and in the settings', () => {
  test('the refill card and ⋮ “Ask Claude for more”, which queues and opens the queue', async () => {
    const P = fakePort(queue(), {
      compare: {
        title: 'Articles',
        langs: [{ code: 'de', flag: '', label: 'German', dir: 'ltr' }],
        rows: [{ aspect: 'a', cells: { de: 'der' } }],
      },
      card: { state: 'locked', sentences: 0, lockedBy: ['Nouns'], queued: 'r0' },
    });
    const host = await put('noema-lang-refill', { port: P, fn: 'fn.def', code: 'de' });
    assert.equal(host.querySelector('.lj-refill')?.getAttribute('data-state'), 'locked');
    assert.ok(host.querySelector('.lj-queued'));
    assert.equal(host.querySelector('.lj-cmp td[lang="de"]')?.textContent, 'der');
    assert.equal(P.acts.length, 1);
    P.acts[0]?.run();
    assert.equal(P.log.length, 3);
    assert.equal(P.log[0], 'ask fn.def de');
    assert.match(P.log[1] ?? '', /^toast ✨ /);
    assert.equal(P.log[2], 'go #/claude');
  });

  test('no card: nothing drawn, no ⋮ action', async () => {
    const P = fakePort(queue(), null),
      host = await put('noema-lang-refill', { port: P, fn: 'fn.def', code: '' });
    assert.ok(!host.querySelector('.lj-refill'));
    assert.equal(P.acts.length, 0);
  });

  test('the added languages, each with Remove', async () => {
    const P = fakePort(queue()),
      host = await put('noema-lang-added', { port: P });
    assert.ok(host.querySelector('.ns-panel .lj-addedrow[data-lang="it"]'));
    await click(host, '.lj-remove');
    assert.deepEqual(P.log, ['remove it']);
  });
});

describe('✨ a new course', () => {
  function fakeNew(): NewCoursePort & { made: unknown[] } {
    const made: unknown[] = [];
    return {
      made,
      langs: () => ['de', 'fr'].map(code => ({ code, flag: '', label: code.toUpperCase() })),
      lang: code => ({ code, flag: '', label: code.toUpperCase() }),
      langName: c => c,
      explain: () => [['en', 'English']],
      hasKey: () => false,
      create: o => {
        made.push(o);
        return Promise.resolve({ id: 'u-x', title: o.title, languages: o.languages, message: 'the message' });
      },
      coworkBrief: o => 'brief ' + o.title,
    };
  }
  const dialog = async (P: NewCoursePort, created: unknown[] = []): Promise<HTMLElement> =>
    put('noema-lang-new-course', { port: P, onCreated: (r: unknown) => created.push(r) });

  test('a title and a language first; ▶ needs a key', async () => {
    const P = fakeNew(),
      host = await dialog(P);
    assert.ok(host.querySelector<HTMLButtonElement>('.lj-way[data-way="claude"]')?.disabled);
    await click(host, '.lj-create');
    assert.match(host.querySelector('.lj-msg')?.textContent ?? '', /⚠️/);
    type(host, '.lj-title', 'Mine');
    await click(host, '.lj-create');
    assert.equal(P.made.length, 0, 'no language yet');
    await click(host, '.lj-lang[data-lang="de"]');
    assert.equal(host.querySelector('.lj-lang[data-lang="de"]')?.getAttribute('aria-pressed'), 'true');
    assert.ok(host.querySelector('.lj-depths select[data-lang="de"]'));
  });

  test('💬 the Claude app: the course is made, its message to copy, then it opens', async () => {
    const P = fakeNew(),
      created: unknown[] = [],
      host = await dialog(P, created);
    type(host, '.lj-title', 'Mine');
    await click(host, '.lj-lang[data-lang="fr"]');
    await click(host, '.lj-create');
    assert.deepEqual(P.made, [
      { title: 'Mine', languages: ['fr'], explainLang: 'en', depth: { fr: 3 }, knownLanguages: [], provider: 'claudeapp' },
    ]);
    assert.equal(host.querySelector<HTMLTextAreaElement>('.lj-text')?.value, 'the message');
    await click(host, '.lj-box .btn.primary');
    assert.deepEqual(created, [{ k: 'waiting', id: 'u-x', title: 'Mine', languages: ['fr'], message: 'the message' }]);
    assert.ok(!host.querySelector('noema-lang-new-course'), 'closed');
  });

  test('🧑‍💻 Cowork: no course is made, the brief to copy; Escape closes', async () => {
    const P = fakeNew(),
      host = await dialog(P);
    type(host, '.lj-title', 'Lib');
    await click(host, '.lj-lang[data-lang="de"]');
    await click(host, '.lj-way[data-way="cowork"]');
    await click(host, '.lj-create');
    assert.equal(P.made.length, 0);
    assert.equal(host.querySelector<HTMLTextAreaElement>('.lj-text')?.value, 'brief Lib');
    const d = host.querySelector<NoemaLangNewCourse>('noema-lang-new-course'),
      closed: string[] = [];
    assert.ok(d);
    d.onClose = () => closed.push('closed');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    assert.deepEqual(closed, ['closed']);
    assert.ok(!host.querySelector('noema-lang-new-course'));
  });
});
