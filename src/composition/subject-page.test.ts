/* The open subject's page as engine/engine.js opens it: every name of ENGINE_SCOPE is there (tools/build.py declares them
   all in engine.js), the indexes and S are the page's, t() asks the catalogs in S.settings.lang, a toast goes through the
   Notifier, and the results inbox's flag is written into a:caps once. */
import '../ui/test/dom.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { manualLifecycle } from '../adapters/memory/lifecycle.ts';
import type { Notifier } from '../ports/notifier.ts';
import { ENGINE_SCOPE, openSubjectPage } from './subject-page.ts';

test('openSubjectPage: every name engine.js declares, over the page globals', () => {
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
      accountSettings: () => ({}),
      putAccountSettings: () => undefined,
      openAccountMenu: () => undefined,
    },
    { errors: createErrorReporter(), clock, lifecycle: manualLifecycle(), notifier },
  );
  const s = scope as unknown as Record<string, unknown>;
  for (const name of ENGINE_SCOPE) assert.notEqual(s[name], undefined, name);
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

test('tools/build.py reads ENGINE_SCOPE as written (one quoted name per entry)', () => {
  const src = readFileSync(new URL('./subject-page.ts', import.meta.url), 'utf8');
  const m = /export const ENGINE_SCOPE = \[(.*?)\] as const;/s.exec(src);
  assert.ok(m?.[1]);
  assert.deepEqual(
    [...m[1].matchAll(/'([A-Za-z_$][\w$]*)'/g)].map(x => x[1]),
    [...ENGINE_SCOPE],
  );
});
