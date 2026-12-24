/* The open subject's page as the loader opens it (NoemaCore.studyUi.openSubject()): the names the browser suites read of
   it are there, the indexes and S are the page's, t() asks the catalogs in S.settings.lang, a toast goes through the
   Notifier, the results inbox's flag is written into a:caps once, and the account's settings are read and written in one place. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { manualLifecycle } from '../adapters/memory/lifecycle.ts';
import type { Notifier } from '../ports/notifier.ts';
import { openSubjectPage } from './subject-page.ts';

test('openSubjectPage: the page over the page globals', () => {
  const kv = new Map<string, string>([['noema1:acc:a:settings', JSON.stringify({ lang: 'el', theme: 'dark' })]]);
  const toasts: string[] = [],
    asked: unknown[] = [];
  const progress = { fc: {}, res: {} };
  const log = {
    progress: () => progress,
    settings: () => ({}),
    record: (d: unknown) => d,
    recordOnce: () => Promise.resolve([]),
    setSubjectSetting: () => true,
    onSettings: () => () => undefined,
    onChange: () => () => undefined,
    flush: () => Promise.resolve(true),
    idFor: (p: string) => p,
    cardRating: (g: number) => g,
  };
  Object.assign(globalThis, {
    COURSE: [
      {
        id: 'ch01',
        num: 1,
        title: 'One',
        objectives: [],
        sections: [{ id: 's1', title: 'S', blocks: [] }],
        exercises: [],
        flashcards: [],
        debug: [],
        pitfalls: [],
      },
    ],
    NoemaCore: {
      learning: log,
      i18nRuntime: {
        t: (k: string, _v: unknown, pref: unknown) => {
          asked.push(pref);
          return '«' + k + '»';
        },
        lang: (pref: unknown) => String(pref),
      },
    },
    Noema: {
      subject: { id: 'phys', title: 'Physics' },
      account: { id: 'acc', kind: 'local' },
      local: {},
      config: {},
      kv: {
        get: (k: string) => kv.get(k) ?? null,
        set: (k: string, v: string) => kv.set(k, v),
        accountKey: (n: string) => 'noema1:acc:a:' + n,
      },
      geminiKey: { get: () => '', set: () => undefined, migrate: () => undefined },
      stats: { touchStreak: () => undefined },
      jget: <T>(_k: string, d: T): T => d,
    },
  });
  const clock = manualClock();
  const notifier = { toast: (t: string) => void toasts.push(t) } as unknown as Notifier;
  const scope = openSubjectPage(
    {
      route: () => undefined,
      fullCourse: () => [],
      study: () => null,
      openAccountMenu: () => undefined,
    },
    { errors: createErrorReporter(), clock, lifecycle: manualLifecycle(), notifier },
  );
  const s = scope as unknown as Record<string, unknown>;
  // what the browser suites read of the page (NoemaCore.studyUi.subject())
  for (const name of [
    'tE',
    'COURSE',
    'SUBJ',
    'ACCOUNT',
    'TUTOR',
    'CH',
    'SEC',
    'EX',
    'PB',
    'ALL_EX',
    '$',
    '$$',
    'LOG',
    'S',
    'learnt',
    'save',
    'flushSave',
    'openGuide',
    'checkInbox',
  ])
    assert.notEqual(s[name], undefined, name);
  assert.equal(scope.SEC['s1']?._ch, scope.CH['ch01']);
  assert.equal(scope.S.settings.theme, 'dark');
  assert.equal(scope.tE('engine.core.yes'), '«engine.core.yes»');
  assert.equal(asked.at(-1), 'el');
  assert.equal(scope.uiLang(), 'el');
  assert.equal(scope.APP_TITLE, 'Physics Quest');
  assert.equal(scope.TUTOR.domain, 'Physics');
  scope.toast('hi');
  assert.deepEqual(toasts, ['hi']);
  assert.deepEqual(JSON.parse(kv.get('noema1:acc:a:caps') ?? '{}'), { resultsInbox: 1 });
  assert.equal(scope.locateItem({ section: 's1' }).section && true, true);
  assert.equal(scope.errText(new Error('boom')), 'boom');
});

test('the account settings: one read and write of a:settings, the page copy follows', () => {
  const kv = new Map<string, string>([['noema1:acc:a:settings', JSON.stringify({ goal: 50, learner: 'me' })]]);
  (globalThis as unknown as { Noema: { kv: unknown } }).Noema.kv = {
    get: (k: string) => kv.get(k) ?? null,
    set: (k: string, v: string) => kv.set(k, v),
    accountKey: (n: string) => 'noema1:acc:a:' + n,
  };
  const scope = openSubjectPage(
    { route: () => undefined, fullCourse: () => [], study: () => null, openAccountMenu: () => undefined },
    {
      errors: createErrorReporter(),
      clock: manualClock(),
      lifecycle: manualLifecycle(),
      notifier: { toast: () => undefined } as unknown as Notifier,
    },
  );
  assert.equal(scope.accountSettings()['learner'], 'me');
  scope.putAccountSettings({ goal: 80 });
  const stored = JSON.parse(kv.get('noema1:acc:a:settings') ?? '{}') as Record<string, unknown>; // (what the page held was saved first)
  assert.deepEqual([stored['goal'], stored['learner']], [80, 'me']);
  assert.equal((scope.S.settings as { goal?: unknown }).goal, 80);
  kv.set('noema1:acc:a:settings', '{not json');
  assert.deepEqual(scope.accountSettings(), {});
});
