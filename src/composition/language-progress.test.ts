/* The language courses' progress on the real learning log (memory adapters): the KV records of a course move into the log
   without loss and stay in the KV as a backup, a second open adds nothing, answers are folded at once and scheduled by
   FSRS-6, and another device that receives the events (the sync: the union of events by id) reads the same progress. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { memoryEventStore } from '../adapters/memory/event-store.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { LanguageProgress, progressHook, type ProgressLog } from '../features/languages/application/progress.ts';
import type { Learner } from '../features/languages/domain/lang-types.ts';
import { NoemaError } from '../kernel/errors.ts';
import { err } from '../kernel/result.ts';
import type { I18n } from '../ports/i18n.ts';
import type { Notifier } from '../ports/notifier.ts';
import type { KeyValueStore } from '../ports/storage.ts';
import { LearningLog } from '../features/study/application/learning-log.ts';
import type { LearningEvent } from '../features/study/domain/events/index.ts';
import { deviceClock } from '../features/sync/application/device.ts';

const T0 = Date.UTC(2026, 11, 20, 9);

function device(name: string) {
  const clock = manualClock(T0, 'Europe/Athens');
  const storage = memoryStorage();
  const errors = createErrorReporter({ now: () => clock.now(), console: { debug() {}, info() {}, warn() {}, error() {} } });
  let n = 0;
  const log = new LearningLog({
    store: memoryEventStore(),
    clock,
    kv: storage.kv,
    stamps: deviceClock(
      storage.kv,
      () => clock.now(),
      () => name,
    ),
    newId: () => `evt-${name}-${String(++n).padStart(6, '0')}`,
    errors,
  });
  const progress = new LanguageProgress({ log, kv: storage.kv, errors });
  return { clock, kv: storage.kv, log, progress, errors };
}
const value = <T>(r: { ok: true; value: T } | { ok: false; error: Error }): T => {
  if (!r.ok) throw r.error;
  return r.value;
};

/* what the course runtime's save() (src/adapters/lang-legacy/base-learner.ts) stored for a course (langcore toKV + prefs), SM-2 tracks */
const RECORDS: Record<string, unknown> = {
  settings: { languages: ['de', 'zh'], depth: { de: 3 }, batch: 12 },
  prefs: { translit: false },
  'lang:de:node:fd.00': {
    items: {
      'de:hallo': { seen: 3, r: { reps: 2, ivl: 3, ease: 2.6, lapses: 0, streak: 2, due: 20, last: 17 } },
      'de:ja': { seen: 4 },
    },
    check: { day: 9, score: 0.9, best: 0.9, tries: 2 },
    steps: { tr: 8 },
  },
  'lang:de:fn:fn.case': { log: [{ day: 5, c: 3, n: 4 }] },
  'lang:zh:script': { items: { 人: { seen: 2, p: { reps: 1, ivl: 1, ease: 2.36, lapses: 0, streak: 1, due: 3, last: 2 } } } },
};

test('the KV records move into the log without loss, stay as a backup, and move once', async () => {
  const A = device('dA');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(A.kv.set('noema1:anr:s:lang:poly:junk', '{'));
  value(await A.log.open('anr'));
  const first = value(await A.progress.open('anr'));
  assert.equal(first.migrated, Object.keys(RECORDS).length);
  assert.deepEqual(A.progress.records('poly'), RECORDS);
  assert.deepEqual(A.progress.courses(), ['poly']);
  assert.ok(value(A.kv.get('noema1:anr:s:lang:poly:lang:de:node:fd.00')), 'the old key is kept');
  assert.equal(value(await A.progress.migrate('anr')).migrated, 0, 'a second run adds nothing');
  assert.equal(A.log.hasProgress('lang:poly'), false, 'no knowledge subject is made of a course');
});

test('answers are folded at once (FSRS-6) and another device reads the same progress from the events', async () => {
  const A = device('dA'),
    B = device('dB');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  value(await A.progress.open('anr'));
  const ref = { lang: 'de', kind: 'word' as const, key: 'de:hallo', node: 'fd.00', day: 20 };
  const r = value(A.progress.review('poly', ref, 'r', true)) as Record<string, number>;
  assert.equal(r['last'], 20);
  assert.equal(r['streak'], 3);
  assert.ok((r['ivl'] ?? 0) > 3 && typeof r['s'] === 'number');
  assert.ok(!A.progress.review('poly', ref, 'r', 'maybe').ok);
  value(A.progress.introduce('poly', { lang: 'de', kind: 'word', key: 'de:neu', node: 'fd.00', day: 20 }));
  value(A.progress.check('poly', 'de', 'fd.00', 0.95, 20));
  value(A.progress.step('poly', 'de', 'fd.00', 'tp', 20));
  value(A.progress.practise('poly', 'de', 'fn.case', 2, 2, 20));
  assert.equal(value(A.progress.saveSettings('poly', RECORDS['settings'], { translit: true })), 1, 'only prefs changed');
  const recA = A.progress.records('poly');
  const node = recA['lang:de:node:fd.00'] as Record<string, Record<string, unknown>>;
  assert.deepEqual(node['check'], { day: 20, score: 0.95, best: 0.95, tries: 3 });
  assert.deepEqual(node['steps'], { tr: 8, tp: 20 });
  assert.deepEqual(node['items']?.['de:neu'], { seen: 20 });
  assert.deepEqual(recA['lang:de:fn:fn.case'], {
    log: [
      { day: 5, c: 3, n: 4 },
      { day: 20, c: 2, n: 2 },
    ],
  });
  assert.deepEqual(recA['prefs'], { translit: true });

  // the sync: B (no KV records of its own) receives A's events
  value(await B.log.open('anr'));
  value(await B.progress.open('anr'));
  const all = value(await A.log.events());
  assert.ok(value(await B.log.receive('anr', all as unknown as Record<string, unknown>[])) > 0);
  await B.progress.settled();
  assert.deepEqual(B.progress.records('poly'), recA);
});

/** The log as LanguageProgress sees it, with one of its reads failing (P1-R1-01). */
function failing(log: LearningLog, o: { readonly events?: boolean; readonly record?: boolean }): ProgressLog {
  return {
    get account() {
      return log.account;
    },
    record: d => log.record(d),
    recordIn: (acc, ds) => (o.record ? Promise.resolve(err(new NoemaError('storage.failed', 'disk'))) : log.recordIn(acc, ds)),
    eventsOf: acc => (o.events ? Promise.resolve(err(new NoemaError('storage.failed', 'idb'))) : log.eventsOf(acc)),
    onChange: f => log.onChange(f),
  };
}
const ITEM = { lang: 'de', kind: 'word' as const, key: 'de:hallo', node: 'fd.00', day: 20 };

test('a progress that cannot be read stays closed: the KV path stays, nothing is recorded, the error is languages.unavailable', async () => {
  const A = device('dA');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  const P = new LanguageProgress({ log: failing(A.log, { events: true }), kv: A.kv, errors: A.errors });
  const r = await P.open('anr');
  assert.ok(!r.ok && r.error.code === 'languages.unavailable', 'the failure is returned (the loader tells the learner)');
  assert.equal(P.isOpen('anr'), false, 'not open: the course runtime keeps the KV records');
  assert.equal(P.account, null);
  assert.deepEqual(P.records('poly'), {});
  assert.ok(!P.review('poly', ITEM, 'r', true).ok, 'nothing is recorded on an empty fold');
  const hook = progressHook(P, () => true, A.errors);
  assert.equal(hook.review({ course: 'poly' } as Learner, ITEM, 'r', true), null, 'the runtime schedules by SM-2 in L');
  assert.ok(value(A.kv.get('noema1:anr:s:lang:poly:lang:de:node:fd.00')), 'the KV records are untouched');
});

test('a migration that fails at open leaves it closed; a later open moves everything; a later failure keeps it open', async () => {
  const A = device('dA');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  const bad = new LanguageProgress({ log: failing(A.log, { record: true }), kv: A.kv, errors: A.errors });
  const r = await bad.open('anr');
  assert.ok(!r.ok && r.error.code === 'languages.unavailable');
  assert.equal(bad.isOpen('anr'), false, 'an empty fold is never shown as the learner');

  // the next start: everything moves in, and the page is told about every course the migration brought
  const told: string[][] = [];
  A.progress.onChange(cs => told.push([...cs]));
  assert.equal(value(await A.progress.open('anr')).migrated, Object.keys(RECORDS).length);
  assert.ok(A.progress.isOpen('anr'));
  assert.deepEqual(A.progress.records('poly'), RECORDS);
  assert.ok(told.flat().includes('poly'), 'the moved records are told to the open course');

  // a remote batch whose migration fails: the progress stays open (the rows stay in the KV, a later run moves them)
  const flags = { record: false };
  const P = new LanguageProgress({ log: failing(A.log, flags), kv: A.kv, errors: A.errors });
  value(await P.open('anr'));
  value(A.kv.set('noema1:anr:s:lang:poly:lang:de:fn:fn.new', JSON.stringify({ log: [{ day: 30, c: 1, n: 1 }] })));
  flags.record = true;
  assert.ok(!(await P.migrate('anr')).ok, 'a failed write is returned, not swallowed');
  assert.ok(P.isOpen('anr'), 'the fold is whole: it stays open');
  flags.record = false;
  assert.equal(value(await P.migrate('anr')).migrated, 1, 'the next run moves the row');
  assert.ok(P.records('poly')['lang:de:fn:fn.new']);
});

test('the learner is told when the progress cannot be opened (languages.unavailable → loader.languages.unavailable)', () => {
  const said: string[] = [];
  const errors = createErrorReporter({
    console: { debug() {}, info() {}, warn() {}, error() {} },
    notifier: { alert: (t: string) => void said.push(t), toast: (t: string) => void said.push(t) } as unknown as Notifier,
    i18n: { t: (k: string) => `[${k}]`, err: () => 'generic' } as unknown as I18n,
  });
  errors.report(new NoemaError('languages.unavailable', 'x'), { where: 'loader.languages.progress', notify: true });
  assert.deepEqual(said, ['⚠️ [loader.languages.unavailable]']);
});

test('settings and prefs are recorded field by field: a flag chip records prefs.lang, not the whole prefs (P1-R1-05)', async () => {
  const A = device('dA'),
    B = device('dB');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  value(await A.progress.open('anr'));
  const notes = { 'de|fn.case': Array.from({ length: 50 }, (_, i) => ({ for: 'el', text: 'a long AI note ' + String(i) })) };
  const prefs = { translit: false, aiNotes: notes, lang: 'de' };
  const before = value(await A.log.events()).length;
  assert.equal(value(A.progress.saveSettings('poly', undefined, prefs)), 2, 'two fields changed: aiNotes and lang');
  assert.equal(value(A.progress.saveSettings('poly', undefined, { ...prefs, lang: 'zh' })), 1);
  assert.equal(value(A.progress.saveSettings('poly', undefined, { ...prefs, lang: 'zh' })), 0, 'nothing changed: nothing recorded');
  const noTranslit = { aiNotes: notes, lang: 'zh' };
  assert.equal(value(A.progress.saveSettings('poly', undefined, noTranslit)), 1, 'a field removed');
  const evs = value(await A.log.events()).slice(before);
  assert.deepEqual(
    evs.map(e => (e.type === 'setting.changed' ? e.data.key : e.type)),
    ['prefs.aiNotes', 'prefs.lang', 'prefs.lang', 'prefs.translit'],
  );
  const flag = evs[2];
  assert.ok(flag && JSON.stringify(flag.data).length < 60, 'the flag chip records a few bytes, not the AI notes');
  assert.deepEqual(A.progress.records('poly')['prefs'], noTranslit);
  value(A.progress.saveSettings('poly', { ...(RECORDS['settings'] as object), batch: 20 }, undefined));
  assert.deepEqual(A.progress.records('poly')['settings'], { ...(RECORDS['settings'] as object), batch: 20 });
  // another device folds the same
  value(await B.log.open('anr'));
  value(await B.progress.open('anr'));
  value(await B.log.receive('anr', value(await A.log.events()) as unknown as Record<string, unknown>[]));
  await B.progress.settled();
  assert.deepEqual(B.progress.records('poly'), A.progress.records('poly'));
});

test('a settings record imported late never rolls back what the learner set on the log; a newer one wins (P1-R1-06)', async () => {
  const A = device('dA');
  const key = 'noema1:anr:s:lang:poly:settings';
  value(A.kv.set(key, JSON.stringify({ languages: ['de', 'zh'], depth: { de: 3 }, batch: 12 })));
  value(await A.log.open('anr'));
  value(await A.progress.open('anr'));
  A.clock.advance(60_000);
  value(A.progress.saveSettings('poly', { languages: ['de'], depth: { de: 3 }, batch: 12 }, undefined)); // the learner's choice
  const chosen = A.progress.records('poly')['settings'];
  // an older app's row arrives later (the sync, or this page while the log was closed), written BEFORE the choice
  A.clock.advance(60_000);
  value(A.kv.set(key, JSON.stringify({ languages: ['de', 'zh', 'ar'], depth: { de: 3 }, batch: 12 })));
  value(A.kv.set('noema1:anr:meta:mtime', JSON.stringify({ 's:lang:poly:settings': T0 + 30_000 })));
  assert.equal(value(await A.progress.migrate('anr')).migrated, 1, 'imported (kept in the log) …');
  assert.deepEqual(A.progress.records('poly')['settings'], chosen, '… under the choice made on the log');
  // a row without a known time: what the learner set on the log stays; a field they never set there follows the imports
  // (as the old sync combined two copies: every field of both)
  value(A.kv.set(key, JSON.stringify({ languages: ['ar'], depth: { de: 1 }, batch: 5 })));
  value(A.kv.delete('noema1:anr:meta:mtime'));
  value(await A.progress.migrate('anr'));
  assert.deepEqual(A.progress.records('poly')['settings'], { languages: ['de'], depth: { de: 1 }, batch: 5 });
  // a row written AFTER the choice (the cloud copy's time, meta:base): the learner's latest, it wins
  A.clock.advance(60_000);
  const newer = { languages: ['zh'], depth: { de: 2 }, batch: 8 };
  value(A.kv.set(key, JSON.stringify(newer)));
  value(A.kv.set('noema1:anr:meta:base', JSON.stringify({ 's:lang:poly:settings': new Date(T0 + 150_000).toISOString() })));
  value(await A.progress.migrate('anr'));
  assert.deepEqual(A.progress.records('poly')['settings'], newer);
});

test('a KV record that cannot be read is reported and stays for a later run (P1-R1-07)', async () => {
  const A = device('dA');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  const bad = 'noema1:anr:s:lang:poly:lang:de:fn:fn.case';
  const kv: KeyValueStore = { ...A.kv, get: k => (k === bad ? err(new NoemaError('storage.failed', 'read')) : A.kv.get(k)) };
  const P = new LanguageProgress({ log: A.log, kv, errors: A.errors });
  assert.equal(value(await P.open('anr')).migrated, Object.keys(RECORDS).length - 1);
  assert.ok(A.errors.journal().some(e => e.where === 'languages.migrate.read' && e.message.includes('lang:de:fn:fn.case')));
  assert.equal(P.records('poly')['lang:de:fn:fn.case'], undefined);
  const again = new LanguageProgress({ log: A.log, kv: A.kv, errors: A.errors });
  assert.equal(value(await again.open('anr')).migrated, 1, 'readable again: moved then');
});

test('two reads of the log that end out of order: the later read’s fold stays (P1-R1-11)', async () => {
  const A = device('dA');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  const waiting: Array<() => void> = [];
  let hold = false;
  const listen: { refold?: (events: readonly LearningEvent[], why: 'refold') => void } = {};
  const log: ProgressLog = {
    get account() {
      return A.log.account;
    },
    record: d => A.log.record(d),
    recordIn: (acc, ds) => A.log.recordIn(acc, ds),
    eventsOf: async acc => {
      const now = await A.log.eventsOf(acc); // what the log holds when the read starts
      if (hold) await new Promise<void>(go => waiting.push(go));
      return now;
    },
    onChange: f => {
      listen.refold = f;
      return A.log.onChange(f);
    },
  };
  const P = new LanguageProgress({ log, kv: A.kv, errors: A.errors });
  value(await P.open('anr'));
  hold = true;
  listen.refold?.([], 'refold'); // read 1 (a restore, say)
  listen.refold?.([], 'refold'); // read 2, while read 1 is out
  await new Promise(r => setTimeout(r, 0));
  assert.equal(waiting.length, 2);
  // an answer recorded while both reads are out (another tab of this device: not P's own)
  value(
    A.log.record({
      type: 'lang.practised',
      subject: 'lang:poly',
      item: 'de:fn:fn.case',
      data: { lang: 'de', fn: 'fn.case', correct: 1, total: 1, day: 30 },
    }),
  );
  waiting[1]?.(); // the later read ends first …
  await new Promise(r => setTimeout(r, 0));
  waiting[0]?.(); // … the earlier one last
  await new Promise(r => setTimeout(r, 0));
  await P.settled();
  const fn = P.records('poly')['lang:de:fn:fn.case'] as { log: unknown[] };
  assert.equal(fn.log.length, 2, 'the later read’s fold is kept');
});

test('a record written with its keys in another order is not imported again; two migrations at once add each record once (P1-R1-12)', async () => {
  const A = device('dA');
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(v)));
  value(await A.log.open('anr'));
  value(await A.progress.open('anr'));
  const n0 = value(await A.log.events()).length;
  // another device's merge wrote the same records, its keys in another order
  const reorder = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(reorder)
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.keys(x)
              .reverse()
              .map(k => [k, reorder((x as Record<string, unknown>)[k])]),
          )
        : x;
  for (const [k, v] of Object.entries(RECORDS)) value(A.kv.set(`noema1:anr:s:lang:poly:${k}`, JSON.stringify(reorder(v))));
  assert.equal(value(await A.progress.migrate('anr')).migrated, 0);
  assert.equal(value(await A.log.events()).length, n0, 'the log did not grow');

  // the open and a sync batch together: one new record, added once
  value(A.kv.set('noema1:anr:s:lang:poly:lang:de:fn:fn.two', JSON.stringify({ log: [{ day: 31, c: 1, n: 2 }] })));
  const [a, b] = await Promise.all([A.progress.migrate('anr'), A.progress.migrate('anr')]);
  assert.equal(value(a).migrated + value(b).migrated, 1);
  assert.equal(value(await A.log.events()).length, n0 + 1);
});

test('work done while the progress could not be opened is recorded on top of the log at the next open (P1-R2-01)', async () => {
  const A = device('dA');
  const P = 'noema1:anr:s:lang:poly:';
  const stale = {
    settings: { languages: ['de'], expl: 'en' },
    node: { items: { 'de:hallo': { seen: 3, r: { reps: 2, ivl: 3, ease: 2.5, lapses: 0, streak: 2, due: 13, last: 10 } } } },
  };
  value(A.kv.set(P + 'settings', JSON.stringify(stale.settings)));
  value(A.kv.set(P + 'lang:de:node:fd.00', JSON.stringify(stale.node)));
  value(await A.log.open('anr'));
  value(await A.progress.open('anr'));
  // answers and a setting on the log: an FSRS history the stale KV rows know nothing of
  const ref = { lang: 'de', kind: 'word' as const, key: 'de:hallo', node: 'fd.00', day: 0 };
  for (const day of [13, 20, 35, 60]) value(A.progress.review('poly', { ...ref, day }, 'r', 'good'));
  value(A.progress.saveSettings('poly', { languages: ['de'], expl: 'de' }, undefined));
  const onLog = A.progress.records('poly');
  await A.log.flush();

  // the next start: the log cannot be read, the page works on this device's copy (the stale rows)
  const down = new LanguageProgress({ log: failing(A.log, { events: true }), kv: A.kv, errors: A.errors });
  assert.ok(!(await down.open('anr')).ok);
  const L = { course: 'poly' } as Learner;
  const hook = progressHook(
    down,
    x => x === L,
    A.errors,
    () => 'anr',
  );
  const copy = down.offlineRecords('anr', 'poly');
  assert.deepEqual(copy['settings'], stale.settings, 'the page reads its copy');
  assert.equal(hook.review(L, { ...ref, day: 70 }, 'r', 'good'), null, 'SM-2 schedules in the page');
  hook.introduce(L, { lang: 'de', kind: 'word', key: 'de:neu', node: 'fd.00', day: 70 });
  assert.equal(hook.review({ course: 'poly' } as Learner, { ...ref, day: 70 }, 'r', 'good'), null, 'a what-if copy: nothing kept');
  // the page's save (langcore toKV from the stale state + the SM-2 answer, a setting changed)
  const sm2 = {
    items: { 'de:hallo': { seen: 3, r: { reps: 3, ivl: 8, ease: 2.5, lapses: 0, streak: 3, due: 78, last: 70 } }, 'de:neu': { seen: 70 } },
  };
  assert.equal(
    value(down.offlineSave('anr', 'poly', { settings: { languages: ['de'], expl: 'en', batch: 5 }, 'lang:de:node:fd.00': sm2 })),
    1,
  );
  assert.deepEqual(down.offlineRecords('anr', 'poly')['lang:de:node:fd.00'], sm2, 'a reload in the same state reads what it saved');
  assert.deepEqual(JSON.parse(value(A.kv.get(P + 'lang:de:node:fd.00')) ?? 'null'), stale.node, 'the s:lang: rows are never written over');
  assert.deepEqual(JSON.parse(value(A.kv.get(P + 'settings')) ?? 'null'), stale.settings);

  // the next good open: the log's history stays, the answer of the fallback is on top of it, the setting changed is the field
  A.clock.advance(5000);
  const up = new LanguageProgress({ log: A.log, kv: A.kv, errors: A.errors });
  value(await up.open('anr'));
  const node = up.records('poly')['lang:de:node:fd.00'] as { items: Record<string, { seen?: number; r?: Record<string, number> }> };
  const r = node.items['de:hallo']?.r ?? {};
  const before = (onLog['lang:de:node:fd.00'] as typeof node).items['de:hallo']?.r ?? {};
  assert.equal(r['last'], 70);
  assert.equal(r['reps'], (before['reps'] ?? 0) + 1, 'one more answer on top of the log’s');
  assert.ok(typeof r['s'] === 'number' && r['s'] > (before['s'] ?? 0), 'the FSRS memory goes on from the log’s');
  assert.deepEqual(node.items['de:neu'], { seen: 70 });
  assert.deepEqual(up.records('poly')['settings'], { languages: ['de'], expl: 'de', batch: 5 }, 'expl stays as set on the log');
  assert.deepEqual(value(A.kv.keys('noema1:anr:meta:langfb:')), [], 'the kept changes and the copy are gone once recorded');
  const n = value(await A.log.events()).length;
  value(await new LanguageProgress({ log: A.log, kv: A.kv, errors: A.errors }).open('anr'));
  assert.equal(value(await A.log.events()).length, n, 'a later open adds nothing');
});

test('compaction keeps the learner’s own settings and every import apart; a record already imported is not imported again (P1-R2-02, -03)', async () => {
  const A = device('dA');
  const P = 'noema1:anr:s:lang:poly:';
  value(await A.log.open('anr'));
  value(await A.progress.open('anr'));
  value(A.progress.saveSettings('poly', { languages: ['de'], expl: 'fr' }, undefined));
  A.clock.advance(1000);
  value(A.progress.saveSettings('poly', { languages: ['de'], expl: 'de' }, undefined));
  A.clock.advance(60_000);
  // an older app on another device writes the settings later (the cloud copy's time): the learner's latest, it wins
  value(A.kv.set(P + 'settings', JSON.stringify({ languages: ['de'], expl: 'en' })));
  value(A.kv.set('noema1:anr:meta:base', JSON.stringify({ 's:lang:poly:settings': new Date(A.clock.now()).toISOString() })));
  A.clock.advance(1000);
  assert.ok(value(await A.progress.migrate('anr')).migrated > 0);
  assert.deepEqual(A.progress.records('poly')['settings'], { languages: ['de'], expl: 'en' });
  A.clock.advance(60_000);
  assert.equal(value(await A.progress.migrate('anr')).migrated, 0, 'the same record again: nothing (P1-R2-03)');
  // stamped again with a newer time and the same value (a copy to the cloud account): still nothing
  value(A.kv.set('noema1:anr:meta:mtime', JSON.stringify({ 's:lang:poly:settings': A.clock.now() + 1000 })));
  A.clock.advance(5000);
  assert.equal(value(await A.progress.migrate('anr')).migrated, 0, 'a record stamped again is not a new choice');
  // an older import arrives too (no time known): kept in the log, under the learner's whole value
  value(A.kv.set(P + 'settings', JSON.stringify({ languages: ['de', 'zh'], expl: 'el', batch: 7 })));
  value(A.kv.delete('noema1:anr:meta:base'));
  value(A.kv.delete('noema1:anr:meta:mtime'));
  assert.equal(value(await A.progress.migrate('anr')).migrated, 1);
  const want = { languages: ['de'], expl: 'en' };
  assert.deepEqual(A.progress.records('poly')['settings'], want);
  value(await A.log.flush());
  value(await A.log.compact());
  const again = new LanguageProgress({ log: A.log, kv: A.kv, errors: A.errors });
  value(await again.open('anr'));
  assert.deepEqual(again.records('poly')['settings'], want, 'the same after compaction');
});
