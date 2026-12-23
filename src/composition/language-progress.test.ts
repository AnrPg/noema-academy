/* The language courses' progress on the real learning log (memory adapters): the KV records of a course move into the log
   without loss and stay in the KV as a backup, a second open adds nothing, answers are folded at once and scheduled by
   FSRS-6, and another device that receives the events (the sync: the union of events by id) reads the same progress. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { memoryEventStore } from '../adapters/memory/event-store.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { LanguageProgress } from '../features/languages/application/progress.ts';
import { LearningLog } from '../features/study/application/learning-log.ts';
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
  return { clock, kv: storage.kv, log, progress };
}
const value = <T>(r: { ok: true; value: T } | { ok: false; error: Error }): T => {
  if (!r.ok) throw r.error;
  return r.value;
};

/* what engine/lang/00_base.js save() stored for a course (langcore toKV + prefs), SM-2 tracks */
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
