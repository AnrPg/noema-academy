/* The language runtime records through its progress hook (ADR 053): what the runtime does to the learner the page keeps
   becomes events of the learning log, an answer's track the one FSRS-6 scheduled; a page that reads the course again (a
   reload) and another device that receives the events read the same learner; a copy for a what-if records nothing; an
   account whose old KV records were moved in keeps every one of them. The TS runtime over the mini course of the tests. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createErrorReporter } from '../adapters/local/error-reporter.ts';
import { manualClock } from '../adapters/memory/clock.ts';
import { memoryEventStore } from '../adapters/memory/event-store.ts';
import { memoryStorage } from '../adapters/memory/storage.ts';
import { LanguageProgress, progressHook } from '../features/languages/application/progress.ts';
import * as N from '../features/languages/domain/lang-api.ts';
import { setProgressHook, type Grade, type ProgressHook } from '../features/languages/domain/lang-learner.ts';
import type { Course, Learner } from '../features/languages/domain/lang-types.ts';
import { LearningLog } from '../features/study/application/learning-log.ts';
import { deviceClock } from '../features/sync/application/device.ts';
import { noemaLang } from './langcore-api.ts';
import { pageProgressHook } from './langcore-progress.ts';
import { progressBoth } from './languages.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MINI = join(ROOT, 'tests', 'fixtures', 'lang-mini');
const read = (rel: string): unknown =>
  existsSync(join(MINI, rel)) ? (JSON.parse(readFileSync(join(MINI, rel), 'utf8')) as unknown) : null;
const list = (rel: string): string[] =>
  existsSync(join(MINI, rel))
    ? readdirSync(join(MINI, rel))
        .filter(f => f.endsWith('.json'))
        .sort()
    : [];
const C: Course = N.course(N.readCourse(read, list));
const ACC = 'anr';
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
/** A plain copy (JSON), as a page reads the stored state. */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** A learner who studied with SM-2 before the log (no hook): words, letters, a check, a step, a grammar function. */
function before(): Learner {
  const L = N.newLearner(C, { batch: 8 });
  const de = Object.keys(C.lang['de']?.lex ?? {}).slice(0, 6);
  for (const [i, id] of de.entries()) {
    N.introduce(C, L, 'de', id, 1);
    N.review(C, L, 'de', id, 'r', i % 3 !== 0, 2 + i);
  }
  const ar = Object.keys(N.scriptState(C, L, 'ar')?.items ?? {}).slice(0, 3);
  for (const k of ar) N.reviewGlyph(C, L, 'ar', k, 'r', true, 3);
  const lesson = Object.keys(C.nodes).find(n => C.nodes[n]?.kind === 'lesson') ?? '';
  N.recordCheck(C, L, 'de', lesson, 0.6, 4);
  N.practiceFunction(C, L, 'de', 'fn.case', 2, 3, 4);
  return L;
}

test('the runtime records through the hook: a reload and another device read the same learner, a copy records nothing', async () => {
  const A = device('dA'),
    B = device('dB');
  // the old records of the device (what the course runtime's save() wrote before the log)
  const old = N.toKV(C, before());
  old['prefs'] = { translit: true };
  for (const [k, v] of Object.entries(old)) value(A.kv.set(`noema1:${ACC}:s:lang:${C.id}:${k}`, JSON.stringify(v)));
  value(await A.log.open(ACC));
  const moved = value(await A.progress.open(ACC));
  assert.equal(moved.migrated, Object.keys(old).length);
  assert.deepEqual(N.fromKV(C, plain(A.progress.records(C.id))), N.fromKV(C, plain(old)), 'the migration keeps the learner');

  // the page: its learner read from the log, the hook installed as the page's composition does
  let UI: { L: Learner } = { L: N.fromKV(C, plain(A.progress.records(C.id))) };
  const told: string[][] = [];
  A.progress.onChange(cs => told.push([...cs]));
  setProgressHook(progressHook(A.progress, L => L === UI.L, A.errors));
  try {
    const L = UI.L,
      de = Object.keys(C.lang['de']?.lex ?? {}),
      day = 30;
    const fresh = de.find(id => !L.langs['de']?.items[id]) ?? '';
    N.introduce(C, L, 'de', fresh, day);
    N.introduce(C, L, 'de', fresh, day + 1); // met already: nothing more
    for (const [i, id] of de.slice(0, 8).entries())
      N.review(C, L, 'de', id, i % 2 ? 'p' : 'r', ['good', 'again', 'easy', 3, true][i % 5] ?? true, day);
    const t = L.langs['de']?.items[de[1] ?? '']?.p as Record<string, unknown> | undefined;
    assert.ok(t && typeof t['s'] === 'number' && typeof t['d'] === 'number', 'an answer on an imported track is scheduled by FSRS');
    const ar = Object.keys(N.scriptState(C, L, 'ar')?.items ?? {});
    N.introduceGlyph(C, L, 'ar', ar[5] ?? '', day);
    N.reviewGlyph(C, L, 'ar', ar[0] ?? '', 'p', 'hard', day);
    const lessons = Object.keys(C.nodes).filter(n => C.nodes[n]?.kind === 'lesson');
    N.recordCheck(C, L, 'de', lessons[0] ?? '', 0.9, day);
    N.recordStep(C, L, 'de', lessons[0] ?? '', 'tr', day);
    N.recordStep(C, L, 'de', lessons[0] ?? '', 'tr', day + 2); // done already: nothing more
    N.practiceFunction(C, L, 'de', 'fn.case', 4, 4, day);
    assert.deepEqual(told, [], 'the page is not told about its own changes');

    // a copy for a what-if (engine/lang/90_script.js): nothing recorded
    const count = (await A.log.events()).ok ? value(await A.log.events()).length : 0;
    const copy = plain(L);
    N.introduceGlyph(C, copy, 'ar', ar[6] ?? '', day);
    N.review(C, copy, 'de', de[0] ?? '', 'r', 'good', day + 5);
    assert.equal(value(await A.log.events()).length, count, 'a copy records nothing');
    assert.ok(copy.langs['de']?.items[de[0] ?? '']?.r, 'the copy is still scheduled (SM-2, in L alone)');

    // a reload: the learner read again from the log is the learner the page holds
    const reloaded = N.fromKV(C, plain(A.progress.records(C.id)));
    reloaded.settings = L.settings;
    assert.deepEqual(plain(reloaded), plain(L));
    // the same through a new log over the same store would be the same fold: another device receives the events
    value(await B.log.open(ACC));
    value(await B.progress.open(ACC));
    const toldB: string[][] = [];
    B.progress.onChange(cs => toldB.push([...cs]));
    assert.ok(value(await B.log.receive(ACC, value(await A.log.events()) as unknown as Record<string, unknown>[])) > 0);
    await B.progress.settled();
    assert.deepEqual(B.progress.records(C.id), A.progress.records(C.id), 'the other device folds the same records');
    assert.ok(
      toldB.some(cs => cs.includes(C.id)),
      'the other device is told its course changed',
    );
    // and B answers: A receives it and reads B's answer
    UI = { L: N.fromKV(C, plain(B.progress.records(C.id))) };
    setProgressHook(progressHook(B.progress, x => x === UI.L, B.errors));
    B.clock.advance(60_000);
    N.review(C, UI.L, 'de', de[2] ?? '', 'r', 'good', day + 3);
    setProgressHook(null);
    const fromB = value(await B.log.events()).filter(e => e.type === 'lang.reviewed' && e.device === 'dB');
    assert.equal(fromB.length, 1);
    value(await A.log.receive(ACC, fromB as unknown as Record<string, unknown>[]));
    await A.progress.settled();
    assert.deepEqual(A.progress.records(C.id), B.progress.records(C.id));
    assert.ok(
      (told as string[][]).some(cs => cs.includes(C.id)),
      'the page is told about the other device’s answer',
    );
    // the old keys are still there (the backup)
    assert.ok(value(A.kv.keys(`noema1:${ACC}:s:lang:`)).length >= Object.keys(old).length);
  } finally {
    setProgressHook(null);
  }
});

test('without a hook, or with the progress closed, the runtime schedules by SM-2 in L alone', async () => {
  const L0 = N.newLearner(C),
    id = Object.keys(C.lang['de']?.lex ?? {})[0] ?? '';
  N.review(C, L0, 'de', id, 'r', 'good', 5);
  const sm2 = plain(L0);
  const A = device('dA');
  value(await A.log.open(ACC)); // the progress not opened
  const L1 = N.newLearner(C);
  setProgressHook(progressHook(A.progress, () => true, A.errors));
  try {
    N.review(C, L1, 'de', id, 'r', 'good', 5);
    assert.deepEqual(plain(L1), sm2);
    assert.throws(() => N.review(C, L1, 'de', id, 'r', 'maybe', 6), /unknown grade/);
    assert.equal(value(await A.log.events()).length, 0);
  } finally {
    setProgressHook(null);
  }
  // the page's hook with no core: as without a hook
  setProgressHook(pageProgressHook({}));
  try {
    const L2 = N.newLearner(C);
    N.review(C, L2, 'de', id, 'r', 'good', 5);
    assert.deepEqual(plain(L2), sm2);
  } finally {
    setProgressHook(null);
  }
});

test('NoemaCore.languages.progress: called, a course’s progress; its members, the progress on the log (none made before use)', () => {
  let made = 0;
  const svc = { progress: (acc: string, m: { courseId: string }) => ({ acc, id: m.courseId }) } as unknown as Parameters<
    typeof progressBoth
  >[0];
  const surface = Object.freeze({
    isOpen: (acc: string) => acc === ACC,
    get hook() {
      made++;
      return null;
    },
  }) as unknown as Parameters<typeof progressBoth>[1];
  const both = progressBoth(svc, surface);
  assert.equal(made, 0, 'the hook is made on first use, not when the bridge is built');
  assert.deepEqual(both(ACC, { courseId: 'poly' } as never), { acc: ACC, id: 'poly' });
  assert.equal(both.isOpen(ACC), true);
  assert.equal(both.hook, null);
  assert.equal(made, 1);
});

test('saveSettings keeps a copy: the runtime changing its settings object in place is still a change', async () => {
  const A = device('dA');
  value(await A.log.open(ACC));
  value(await A.progress.open(ACC));
  const settings: Record<string, unknown> = { languages: ['de'] },
    prefs: Record<string, unknown> = {};
  assert.equal(value(A.progress.saveSettings(C.id, settings, prefs)), 2);
  settings['speaker'] = 'el';
  prefs['lang'] = 'de';
  assert.equal(value(A.progress.saveSettings(C.id, settings, prefs)), 2);
  assert.deepEqual(A.progress.records(C.id)['settings'], { languages: ['de'], speaker: 'el' });
  assert.equal(value(A.progress.saveSettings(C.id, settings, prefs)), 0);
});

/* P1-R1-02 (ADR 053, on purpose): under FSRS-6 a word is known only after a right answer on a later day than its first right
   one; the same answers without the log (SM-2) keep the old rule (an interval of 3 days and 2 right answers in a row). */
test('known after a right answer on a later day (FSRS-6); two right answers the same day are not enough; SM-2 as before', async () => {
  const A = device('dA');
  value(await A.log.open(ACC));
  value(await A.progress.open(ACC));
  const de = Object.keys(C.lang['de']?.lex ?? {}),
    lesson = (id: string): string => String(C.lang['de']?.lex[id]?.node);
  /** a scripted session: [word, [grade, day]…] answered on the r track → the word's state */
  const run = (L: Learner, id: string, answers: ReadonlyArray<readonly [Grade, number]>): string => {
    for (const [g, day] of answers) N.review(C, L, 'de', id, 'r', g, day);
    return N.itemState(C, L, 'de', id, { [lesson(id)]: 'open' });
  };
  const scripts: ReadonlyArray<readonly [string, ReadonlyArray<readonly [Grade, number]>, string, string]> = [
    // what, answers, FSRS-6 (the hook), SM-2 (no hook)
    [
      'good twice the same day',
      [
        ['good', 10],
        ['good', 10],
      ],
      'learning',
      'known_r',
    ],
    [
      'easy twice the same day',
      [
        ['easy', 10],
        ['easy', 10],
      ],
      'learning',
      'known_r',
    ],
    [
      'good, then good the next day',
      [
        ['good', 10],
        ['good', 11],
      ],
      'known_r',
      'known_r',
    ],
    [
      'hard, then hard the next day',
      [
        ['hard', 10],
        ['hard', 11],
      ],
      'known_r',
      'known_r',
    ],
    [
      'again, good the same day, good the next day',
      [
        ['again', 10],
        ['good', 10],
        ['good', 11],
      ],
      'known_r',
      'known_r',
    ],
    [
      'good, good the next day, then again',
      [
        ['good', 10],
        ['good', 11],
        ['again', 12],
      ],
      'learning',
      'learning',
    ],
    [
      'four right answers the same day',
      [
        [true, 10],
        [true, 10],
        [true, 10],
        [true, 10],
      ],
      'learning',
      'known_r',
    ],
  ];
  setProgressHook(progressHook(A.progress, () => true, A.errors));
  try {
    for (const [i, [what, answers, fsrs]] of scripts.entries()) {
      const L = N.newLearner(C);
      assert.equal(run(L, de[i] ?? '', answers), fsrs, 'FSRS-6: ' + what);
      assert.equal(typeof L.langs['de']?.items[de[i] ?? '']?.r?.['s'], 'number', 'scheduled by the hook');
    }
  } finally {
    setProgressHook(null);
  }
  for (const [i, [what, answers, , sm2]] of scripts.entries())
    assert.equal(run(N.newLearner(C), de[i] ?? '', answers), sm2, 'SM-2: ' + what);

  // what follows: the known set P (production) and the node states read the same rule
  setProgressHook(progressHook(A.progress, () => true, A.errors));
  try {
    const L = N.newLearner(C),
      id = de[scripts.length] ?? '';
    run(L, id, [
      ['good', 20],
      ['good', 20],
    ]);
    assert.ok(!N.known(C, L, 'de').P.has(id), 'not asked in production on the day it was learned');
    run(L, id, [['good', 21]]);
    assert.ok(N.known(C, L, 'de').P.has(id), 'asked in production from the next day');
  } finally {
    setProgressHook(null);
  }
});

/* The golden of the FSRS-6 hook path (tools/lang_golden.mjs runs the runtime without a hook): a scripted course of answers
   through the runtime, the progress hook and the learning log, and the tracks it gives — pinned. A change of these numbers is
   a change of the learner's schedule: deliberate, with its ADR. */
test('golden: a scripted session through the hook gives the pinned FSRS-6 tracks and states', async () => {
  const A = device('dA');
  value(await A.log.open(ACC));
  value(await A.progress.open(ACC));
  const de = Object.keys(C.lang['de']?.lex ?? {}),
    id = de[0] ?? '';
  const UI = { L: N.newLearner(C) };
  setProgressHook(progressHook(A.progress, L => L === UI.L, A.errors));
  const seen: unknown[] = [];
  try {
    const script: ReadonlyArray<readonly ['r' | 'p', Grade, number]> = [
      ['r', 'good', 100],
      ['r', 'good', 100],
      ['p', 'hard', 100],
      ['r', 'good', 102],
      ['p', 'again', 102],
      ['p', 'good', 103],
      ['r', 'easy', 109],
      ['p', 'good', 106],
      ['p', 'good', 115],
    ];
    for (const [track, g, day] of script) {
      N.review(C, UI.L, 'de', id, track, g, day);
      const it = UI.L.langs['de']?.items[id];
      seen.push([track, plain(it?.[track]), N.itemState(C, UI.L, 'de', id, { [String(C.lang['de']?.lex[id]?.node)]: 'open' })]);
    }
  } finally {
    setProgressHook(null);
  }
  assert.deepEqual(seen, GOLDEN_HOOK);
  // the log's fold reads the same learner
  assert.deepEqual(plain(N.fromKV(C, plain(A.progress.records(C.id))).langs['de']?.items[id]), plain(UI.L.langs['de']?.items[id]));
});
/** [track, the track after the answer, the word's state] per answer of the script */
const GOLDEN_HOOK: unknown[] = [
  ['r', { reps: 1, lapses: 0, streak: 1, ease: 3.192, ivl: 2, due: 102, last: 100, s: 2.3065, d: 2.1181 }, 'learning'],
  ['r', { reps: 2, lapses: 0, streak: 1, ease: 3.193, ivl: 2, due: 102, last: 100, s: 2.3065, d: 2.1112 }, 'learning'],
  ['p', { reps: 1, lapses: 0, streak: 1, ease: 2.473, ivl: 1, due: 101, last: 100, s: 1.2931, d: 5.1122 }, 'learning'],
  ['r', { reps: 3, lapses: 0, streak: 2, ease: 3.195, ivl: 11, due: 113, last: 102, s: 10.971, d: 2.1043 }, 'known_r'],
  ['p', { reps: 2, lapses: 1, streak: 0, ease: 1.689, ivl: 1, due: 103, last: 102, s: 0.4072, d: 8.3786 }, 'known_r'],
  ['p', { reps: 3, lapses: 1, streak: 1, ease: 1.692, ivl: 2, due: 105, last: 103, s: 1.5919, d: 8.3655 }, 'known_r'],
  ['r', { reps: 4, lapses: 0, streak: 3, ease: 3.46, ivl: 58, due: 167, last: 109, s: 58.1298, d: 1 }, 'known_r'],
  ['p', { reps: 4, lapses: 1, streak: 2, ease: 1.695, ivl: 5, due: 111, last: 106, s: 4.7704, d: 8.3523 }, 'known_p'],
  ['p', { reps: 5, lapses: 1, streak: 3, ease: 1.699, ivl: 13, due: 128, last: 115, s: 12.7485, d: 8.3392 }, 'known_p'],
];

test('noemaLang({ hook }) is where a root hands the hook over; another root of the realm does not take it away (P1-R1-08)', () => {
  const seen: string[] = [];
  const hook: ProgressHook = {
    introduce: (_L, ref) => void seen.push(ref.key),
    review: () => null,
    check: () => {},
    step: () => {},
    practise: () => {},
  };
  try {
    const R = noemaLang({ hook });
    noemaLang(); // e.g. the connector next to a page
    const L = R.newLearner(C),
      id = Object.keys(C.lang['de']?.lex ?? {})[0] ?? '';
    R.introduce(C, L, 'de', id, 3);
    assert.deepEqual(seen, [id]);
  } finally {
    setProgressHook(null);
  }
});

test('SM-2 takes an FSRS track back without its derived ease (the progress closed meanwhile, P1-R1-10)', () => {
  const fsrs = { reps: 1, lapses: 0, streak: 1, ease: 3.192, ivl: 2, due: 102, last: 100, s: 2.3065, d: 2.1181 };
  const t = N.sm2(fsrs, 'good', 102);
  assert.equal(t.ease, 2.5, 'the ease clamped to SM-2’s start');
  assert.equal(t.ivl, 3, 'reps 2: SM-2’s 3 days, not 2 × 3.19');
  assert.ok(!('s' in t) && !('d' in t), 'an SM-2 track again (its states by SM-2’s rule)');
  assert.equal(N.sm2({ ...fsrs, s: undefined, d: undefined, ease: 2.7 }, 'good', 102).ease, 2.7, 'an SM-2 track keeps its ease');
});
