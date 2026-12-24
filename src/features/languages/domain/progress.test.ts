/// <reference types="node" />
/* A language course's progress on the learning log: the migration of the KV records loses nothing (the fold gives back
   exactly what langcore toKV wrote, and langcore fromKV reads the same learner from it), the SM-2 → FSRS conversion, the
   answers scheduled by FSRS-6 in the shape the runtime reads, the merge of two copies, and the study fold passing them over.
   The runtime itself (src/features/languages/domain, the mini course of tests/fixtures/lang-mini) makes the progress. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { makeEvent, Projection, type EventDraft, type LearningEvent } from '../../study/domain/events/index.ts';
import * as API from './lang-api.ts';
import type { Grade } from './lang-learner.ts';
import type { Learner } from './lang-types.ts';
import { languageMigration, recordKind, splitKey } from './progress-migration.ts';
import {
  difficultyOfEase,
  easeOfDifficulty,
  fromSm2,
  LanguageFold,
  learnerOf,
  ratingOf,
  replayTrack,
  sm2Track,
  type Json,
} from './progress.ts';

/* ---------- the runtime (src/features/languages/domain), on the mini course ---------- */
type L = Learner;
const N = API;
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const MINI = join(ROOT, 'tests', 'fixtures', 'lang-mini');
const read = (rel: string): unknown =>
  existsSync(join(MINI, rel)) ? (JSON.parse(readFileSync(join(MINI, rel), 'utf8')) as unknown) : null;
const list = (rel: string): string[] =>
  existsSync(join(MINI, rel))
    ? readdirSync(join(MINI, rel))
        .filter(f => f.endsWith('.json'))
        .sort()
    : [];
const C = N.course(N.readCourse(read, list));
const COURSE = 'lang-mini';

/** A seeded random (mulberry32). */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A learner who studied for a while with the old runtime (SM-2): words, letters, checks, steps, grammar functions. */
function oldLearner(seed: number): L {
  const r = rng(seed),
    L = N.newLearner(C, { batch: 8 });
  const grades: Grade[] = [true, false, 'again', 'hard', 'good', 'easy', 0, 3, 5];
  for (const code of C.languages)
    for (const id of Object.keys(C.lang[code]?.lex ?? {})) {
      if (r() < 0.2) continue;
      N.introduce(C, L, code, id, Math.floor(r() * 5));
      for (let d = 0, n = Math.floor(r() * 5); d < n; d++)
        N.review(C, L, code, id, r() < 0.5 ? 'r' : 'p', grades[Math.floor(r() * grades.length)] ?? true, 5 + d * 3 + Math.floor(r() * 3));
    }
  for (const code of ['ar', 'he']) {
    const keys = Object.keys(N.scriptState(C, L, code)?.items ?? {}).slice(0, 6);
    for (const [i, k] of keys.entries()) N.reviewGlyph(C, L, code, k, i % 2 ? 'p' : 'r', i % 3 !== 0, 2 + i);
  }
  const lessons = Object.keys(C.nodes).filter(n => C.nodes[n]?.kind === 'lesson');
  for (const [i, nid] of lessons.entries()) {
    N.recordCheck(C, L, 'de', nid, 0.5 + i / 10, 10 + i);
    N.recordCheck(C, L, 'de', nid, 0.9, 12 + i);
    N.recordStep(C, L, 'de', nid, 'tr', 11 + i);
  }
  for (let d = 0; d < 70; d++) N.practiceFunction(C, L, 'zh', 'fn.measure', d % 4, 4, d); // more than the 60 days kept
  N.practiceFunction(C, L, 'de', 'fn.case', 3, 5, 7);
  return L;
}

/** The KV records as the device stored them: JSON text, read back (what the migration sees). */
function storedRecords(L: L, prefs: unknown): Json {
  const kv = N.toKV(C, L);
  kv['prefs'] = prefs;
  return JSON.parse(JSON.stringify(kv)) as Json;
}

const at = (wall: number, count = 0, device = 'dev1'): string =>
  `${String(wall).padStart(15, '0')}-${String(count).padStart(5, '0')}-${device}`;
let seq = 0;
const T0 = Date.UTC(2026, 11, 1, 9);
function stamp(d: EventDraft, wall: number, device = 'dev1'): LearningEvent {
  const id = d.id ?? `evt-${String(++seq).padStart(8, '0')}`;
  const r = makeEvent(d, { id, hlc: at(wall, seq, device), day: '2026-12-01', device, account: 'anr' });
  if (!r.ok) throw r.error;
  return r.value;
}
function migrated(records: Json, wall = T0): LearningEvent[] {
  const plan = languageMigration('anr', COURSE, Object.entries(records));
  assert.deepEqual(plan.skipped, []);
  assert.deepEqual(plan.unknown, []);
  return plan.drafts.map((d, i) => stamp(d, wall + i));
}

test('no loss: the KV records → events → fold give back every record exactly, and fromKV reads the same learner', () => {
  for (const seed of [1, 2, 3]) {
    const L = oldLearner(seed),
      kv = storedRecords(L, { translit: true, markLevel: { ar: 'fading' } });
    assert.ok(Object.keys(kv).some(k => k.endsWith(':script')) && Object.keys(kv).some(k => k.includes(':fn:')));
    const fold = LanguageFold.fold(migrated(kv));
    assert.deepEqual(fold.records(COURSE), kv);
    assert.deepEqual(N.fromKV(C, fold.records(COURSE)), N.fromKV(C, kv));
    assert.deepEqual(fold.learner(COURSE), learnerOf(kv));
    // every word keeps its state (the runtime's own reading of it)
    const A = N.fromKV(C, kv),
      B = N.fromKV(C, fold.records(COURSE));
    for (const code of C.languages)
      for (const id of Object.keys(C.lang[code]?.lex ?? {})) assert.equal(N.itemState(C, B, code, id), N.itemState(C, A, code, id));
  }
});

test('the migration is idempotent and a changed copy merges as the old sync did', () => {
  const kv = storedRecords(oldLearner(4), {});
  const a = languageMigration('anr', COURSE, Object.entries(kv)),
    b = languageMigration('anr', COURSE, Object.entries(kv));
  assert.deepEqual(
    a.drafts.map(d => d.id),
    b.drafts.map(d => d.id),
  );
  // the same records twice (two runs, two devices): the same result
  const ev = migrated(kv);
  assert.deepEqual(LanguageFold.fold([...ev, ...migrated(kv, T0 + 10_000)]).records(COURSE), kv);
  // another device's copy: a word reviewed later there, a check with more tries here, a step earlier there
  const nodeKey = Object.keys(kv).find(k => k.includes(':node:') && Object.keys((kv[k] as Json)['items'] as Json).length > 0) ?? '';
  const mine = kv[nodeKey] as Json,
    id = Object.keys(mine['items'] as Json)[0] ?? '';
  const theirs: Json = JSON.parse(JSON.stringify(mine)) as Json;
  ((theirs['items'] as Json)[id] as Json)['r'] = { reps: 9, ivl: 40, ease: 2.6, lapses: 0, streak: 9, due: 500, last: 460 };
  ((theirs['items'] as Json)[id] as Json)['seen'] = 0;
  theirs['steps'] = { wl: 1 };
  const f = LanguageFold.fold([...ev, ...migrated({ [nodeKey]: theirs }, T0 + 20_000)]).records(COURSE);
  const got = ((f[nodeKey] as Json)['items'] as Json)[id] as Json;
  assert.deepEqual(got['r'], { reps: 9, ivl: 40, ease: 2.6, lapses: 0, streak: 9, due: 500, last: 460 });
  assert.equal(got['seen'], 0);
  assert.equal(((f[nodeKey] as Json)['steps'] as Json)['wl'], 1);
});

test('records that are not progress stay in the KV; keys of the old layout are read', () => {
  assert.deepEqual(splitKey('s:lang:poly-x:lang:de:node:fd.00'), { course: 'poly-x', record: 'lang:de:node:fd.00' });
  assert.deepEqual(splitKey('s:lang:poly-x:prefs'), { course: 'poly-x', record: 'prefs' });
  assert.equal(splitKey('s:demo:state'), null);
  assert.deepEqual(recordKind('lang:zh:script'), { kind: 'script', lang: 'zh' });
  assert.deepEqual(recordKind('lang:de:fn:fn.case'), { kind: 'fn', lang: 'de', key: 'fn.case' });
  const p = languageMigration('anr', COURSE, [
    ['other', { x: 1 }],
    ['lang:de:node:n1', 'not an object'],
    ['lang:DE!:node:n1', { items: {} }],
  ]);
  assert.deepEqual(p.unknown, ['other']);
  assert.deepEqual(p.skipped, ['lang:de:node:n1', 'lang:DE!:node:n1']);
});

test('SM-2 → FSRS: the interval is the stability, the ease the difficulty, the due day and last review stay', () => {
  assert.equal(fromSm2(undefined), null);
  assert.equal(fromSm2({ seen: 3 }), null);
  const m = fromSm2({ reps: 3, ivl: 8, ease: 2.5, lapses: 1, streak: 3, due: 120, last: 112 });
  assert.ok(m);
  assert.equal(m.phase, 'review');
  assert.equal(m.s, 8);
  assert.equal(m.d, 5);
  assert.equal(Math.floor(m.dueAt / 86_400_000), 120);
  assert.equal(Math.floor((m.last ?? 0) / 86_400_000), 112);
  assert.deepEqual([m.reps, m.lapses], [3, 1]);
  assert.equal(difficultyOfEase(1.3), 10);
  assert.equal(difficultyOfEase(3.7), 1);
  assert.equal(easeOfDifficulty(difficultyOfEase(2.12)), 2.12);
  assert.deepEqual([true, false, 'again', 'hard', 'good', 'easy', 0, 2, 3, 4, 5, 'x', 6].map(ratingOf), [
    3,
    1,
    1,
    2,
    3,
    4,
    1,
    1,
    2,
    3,
    4,
    null,
    null,
  ]);
});

test('answers after the migration are scheduled by FSRS-6, at day granularity, in the fields the runtime reads', () => {
  const seed = { reps: 2, ivl: 3, ease: 2.5, lapses: 0, streak: 2, due: 103, last: 100 };
  const t = replayTrack(seed, [{ day: 103, rating: 3, hlc: 'a' }]);
  assert.equal(t.last, 103);
  assert.equal(t.streak, 3);
  assert.ok(t.ivl > 3, 'a right answer on time: a longer interval');
  assert.equal(t.due, 103 + t.ivl);
  const lapse = replayTrack(t, [{ day: t.due, rating: 1, hlc: 'b' }]);
  assert.equal(lapse.streak, 0);
  assert.equal(lapse.lapses, 1);
  assert.equal(lapse.ivl, 1, 'forgotten: back the next day (no same-day steps)');
  const fresh = replayTrack(undefined, [{ day: 10, rating: 3, hlc: 'a' }]);
  assert.equal(fresh.due - fresh.last, fresh.ivl);
  assert.ok(fresh.ivl >= 1);

  // through the log: an old learner migrated, then answers recorded as events; the runtime reads the result
  const kv = storedRecords(oldLearner(5), {});
  const ev = migrated(kv);
  const code = 'de',
    lex = Object.keys(C.lang[code]?.lex ?? {})[0] ?? '',
    node = C.lang[code]?.lex[lex]?.node ?? '';
  const subject = 'lang:' + COURSE,
    item = `${code}:word:${lex}`;
  const more = [50, 53, 60, 75, 110].map((day, i) =>
    stamp(
      { type: 'lang.reviewed', subject, item, data: { lang: code, kind: 'word', key: lex, node, track: 'r', rating: 3, day } },
      T0 + 100_000 + i,
    ),
  );
  const fold = LanguageFold.fold([...ev, ...more]);
  const r = fold.track(COURSE, code, 'word', lex, 'r') as Json;
  assert.equal(r['last'], 110);
  assert.ok((r['ivl'] as number) >= 21 && typeof r['s'] === 'number' && typeof r['d'] === 'number');
  const learner = N.fromKV(C, fold.records(COURSE));
  assert.deepEqual(((((learner['langs'] as Json)[code] as Json)['items'] as Json)[lex] as Json)['r'], r);
  assert.notEqual(N.itemState(C, learner, code, lex), 'locked');
  // in place: the same answers applied one by one give the same records as the whole fold
  const inc = LanguageFold.fold(ev);
  for (const e of more) assert.ok(inc.apply(e));
  assert.deepEqual(inc.records(COURSE), fold.records(COURSE));
  // an earlier event (another device's, late): the caller folds again
  assert.equal(
    inc.apply(stamp({ type: 'lang.introduced', subject, item, data: { lang: code, kind: 'word', key: lex, node, day: 1 } }, T0)),
    false,
  );
});

test('the streak of an FSRS track counts days with a right answer (ADR 053: known only after a later day)', () => {
  const at = (xs: ReadonlyArray<readonly [number, 1 | 2 | 3 | 4]>) => xs.map(([day, rating], i) => ({ day, rating, hlc: `h${i}` }));
  assert.equal(
    replayTrack(
      undefined,
      at([
        [10, 3],
        [10, 3],
        [10, 4],
      ]),
    ).streak,
    1,
    'the same day counts once',
  );
  assert.equal(
    replayTrack(
      undefined,
      at([
        [10, 3],
        [11, 3],
      ]),
    ).streak,
    2,
  );
  assert.equal(
    replayTrack(
      undefined,
      at([
        [10, 1],
        [10, 3],
        [12, 2],
      ]),
    ).streak,
    2,
    'a wrong answer starts the count again',
  );
  assert.equal(
    replayTrack(
      undefined,
      at([
        [10, 3],
        [11, 3],
        [11, 1],
      ]),
    ).streak,
    0,
  );
  assert.equal(
    replayTrack(
      undefined,
      at([
        [20, 3],
        [10, 3],
        [11, 3],
        [20, 3],
      ]),
    ).streak,
    3,
    'reviews out of day order (another device, a back-dated answer): each day counts once',
  );
  // an imported SM-2 streak already counted its last day; a later day adds one
  const seed = { reps: 1, ivl: 1, ease: 2.5, lapses: 0, streak: 1, due: 11, last: 10 };
  assert.equal(replayTrack(seed, at([[10, 3]])).streak, 1);
  assert.equal(replayTrack(seed, at([[11, 3]])).streak, 2);
  assert.equal(replayTrack({ ...seed, streak: 0 }, at([[10, 3]])).streak, 1, 'after a wrong last answer the same day counts');
  // the states: an FSRS track by its days, an SM-2 track by its interval and answers (as before)
  const known = (t: Json): string => N.glyphTrackState({ seen: 1, r: t as never });
  assert.equal(
    known(
      replayTrack(
        undefined,
        at([
          [10, 4],
          [10, 4],
        ]),
      ) as unknown as Json,
    ),
    'learning',
  );
  assert.equal(
    known(
      replayTrack(
        undefined,
        at([
          [10, 3],
          [11, 3],
        ]),
      ) as unknown as Json,
    ),
    'known_r',
  );
  assert.equal(known({ reps: 2, ivl: 3, ease: 2.5, lapses: 0, streak: 2, due: 13, last: 10 }), 'known_r', 'SM-2: as before');
});

test('an imported SM-2 track without its last day: that day still counted (P1-R2-05); reviews replayed in day order (P1-R2-06)', () => {
  const at = (xs: ReadonlyArray<readonly [number, 1 | 2 | 3 | 4]>) => xs.map(([day, rating], i) => ({ day, rating, hlc: `h${i}` }));
  const known = (t: Json): string => N.glyphTrackState({ seen: 1, r: t as never });
  // an older record with no last: its day is due − ivl, as fromSm2 reads it — a right answer that same day is not a later day
  const noLast = { reps: 1, ivl: 1, ease: 2.5, lapses: 0, streak: 1, due: 11 };
  const same = replayTrack(noLast, at([[10, 3]]));
  assert.equal(same.streak, 1);
  assert.equal(known(same as unknown as Json), 'learning', 'not known the same day (the owner’s rule)');
  assert.equal(replayTrack(noLast, at([[11, 3]])).streak, 2, 'the next day: known');
  assert.equal(known(replayTrack(noLast, at([[11, 3]])) as unknown as Json), 'known_r');
  // a review that reaches the log after a later day's: answered on its own day, last and ivl measured from the latest day
  const late = replayTrack(
    undefined,
    at([
      [11, 3],
      [10, 3],
    ]),
  );
  const inOrder = replayTrack(
    undefined,
    at([
      [10, 3],
      [11, 3],
    ]),
  );
  assert.equal(late.last, 11);
  assert.deepEqual(late, inOrder, 'the same schedule as the answers in day order');
});

test('one more answer replays one track, not the course (P1-R1-04): the same records as a whole fold', () => {
  const subject = 'lang:' + COURSE;
  const review = (key: string, track: 'r' | 'p', day: number, i: number): LearningEvent =>
    stamp(
      {
        type: 'lang.reviewed',
        subject,
        item: `de:word:${key}`,
        data: { lang: 'de', kind: 'word', key, node: 'n1', track, rating: 3, day },
      },
      T0 + i,
    );
  const events: LearningEvent[] = [];
  let i = 0;
  for (let w = 0; w < 200; w++)
    for (const t of ['r', 'p'] as const) for (let d = 0; d < 10; d++) events.push(review(`w${w}`, t, 10 + d * 3, i++));
  const fold = LanguageFold.fold(events);
  const before = fold.records(COURSE)['lang:de:node:n1'] as { items: Record<string, Json> };
  const one = review('w7', 'r', 60, i++);
  assert.ok(fold.apply(one));
  const after = fold.records(COURSE)['lang:de:node:n1'] as { items: Record<string, Json> };
  assert.equal(after.items['w8']?.['r'], before.items['w8']?.['r'], 'an unchanged track is not replayed (the same object)');
  assert.equal(after.items['w7']?.['p'], before.items['w7']?.['p']);
  assert.notEqual(after.items['w7']?.['r'], before.items['w7']?.['r']);
  assert.deepEqual(fold.records(COURSE), LanguageFold.fold([...events, one]).records(COURSE), 'the same as the whole fold');
  // a track handed to the runtime is a copy: the runtime may change it without changing the fold
  const t = fold.track(COURSE, 'de', 'word', 'w7', 'r') as Json;
  t['ivl'] = -1;
  const kept = (fold.records(COURSE)['lang:de:node:n1'] as { items: Record<string, Json> }).items['w7']?.['r'] as Json;
  assert.notEqual(kept['ivl'], -1);
  assert.equal(fold.setting(COURSE, 'settings'), undefined);
});

test('a damaged imported track reaches the runtime as numbers; a sound one as it was (P1-R1-09)', () => {
  const sound = { reps: 2, ivl: 3, ease: 2.5, lapses: 0, streak: 2, due: 13, last: 10, extra: 'kept' };
  assert.equal(sm2Track(sound), sound);
  assert.deepEqual(sm2Track({ ...sound, ivl: '3', ease: 'x', streak: null }), { ...sound, ivl: 3, ease: 2.5, streak: 0 });
  assert.deepEqual(sm2Track({ due: 5 }), { due: 5 }, 'a field it lacks stays out');
  assert.equal(sm2Track({ ivl: 3 }), undefined, 'no due day: no track');
  assert.equal(sm2Track('r'), undefined);
  // through the fold: the runtime reads numbers
  const ev = migrated({ 'lang:de:node:n1': { items: { w: { seen: 1, r: { ...sound, ivl: '3' } } } } });
  const fold = LanguageFold.fold(ev);
  assert.equal((fold.track(COURSE, 'de', 'word', 'w', 'r') as Json)['ivl'], 3);
  assert.equal(fold.scheduled(COURSE, 'de', 'word', 'w', 'r'), null, 'only imported: not scheduled by FSRS');
});

test("checks, ladder steps and grammar functions follow langcore's rules; settings: the latest", () => {
  const subject = 'lang:' + COURSE;
  const evs = [
    stamp({ type: 'lang.checked', subject, item: 'de:node:n1', data: { lang: 'de', node: 'n1', score: 0.61234, day: 3 } }, T0 + 1),
    stamp({ type: 'lang.checked', subject, item: 'de:node:n1', data: { lang: 'de', node: 'n1', score: 0.5, day: 4 } }, T0 + 2),
    stamp({ type: 'lang.stepped', subject, item: 'de:node:n1', data: { lang: 'de', node: 'n1', step: 'tr', day: 4 } }, T0 + 3),
    stamp({ type: 'lang.stepped', subject, item: 'de:node:n1', data: { lang: 'de', node: 'n1', step: 'tr', day: 6 } }, T0 + 4),
    stamp({ type: 'lang.practised', subject, item: 'de:fn:f', data: { lang: 'de', fn: 'f', correct: 2, total: 3, day: 4 } }, T0 + 5),
    stamp({ type: 'lang.practised', subject, item: 'de:fn:f', data: { lang: 'de', fn: 'f', correct: 1, total: 1, day: 4 } }, T0 + 6),
    stamp({ type: 'lang.practised', subject, item: 'de:fn:f', data: { lang: 'de', fn: 'f', correct: 0, total: 2, day: 5 } }, T0 + 7),
    stamp({ type: 'setting.changed', subject, data: { key: 'settings', value: { batch: 8 } } }, T0 + 8),
    stamp({ type: 'setting.changed', subject, data: { key: 'settings', value: { batch: 12 } } }, T0 + 9),
  ];
  const rec = LanguageFold.fold(evs).records(COURSE);
  // the same through the runtime's own functions
  const L = N.newLearner(C, { batch: 12 });
  const lesson = Object.keys(C.nodes).find(n => C.nodes[n]?.kind === 'lesson') ?? '';
  N.recordCheck(C, L, 'de', lesson, 0.61234, 3);
  N.recordCheck(C, L, 'de', lesson, 0.5, 4);
  N.recordStep(C, L, 'de', lesson, 'tr', 4);
  N.recordStep(C, L, 'de', lesson, 'tr', 6);
  N.practiceFunction(C, L, 'de', 'f', 2, 3, 4);
  N.practiceFunction(C, L, 'de', 'f', 1, 1, 4);
  N.practiceFunction(C, L, 'de', 'f', 0, 2, 5);
  const kv = N.toKV(C, L);
  assert.deepEqual((rec['lang:de:node:n1'] as Json)['check'], (kv[`lang:de:node:${lesson}`] as Json)['check']);
  assert.deepEqual((rec['lang:de:node:n1'] as Json)['steps'], (kv[`lang:de:node:${lesson}`] as Json)['steps']);
  assert.deepEqual(rec['lang:de:fn:f'], kv['lang:de:fn:f']);
  assert.deepEqual(rec['settings'], { batch: 12 });
});

test('the study fold passes language events over; a reset of the course and a restore count', () => {
  const kv = storedRecords(oldLearner(6), {});
  const ev = migrated(kv);
  const p = Projection.fold(ev);
  assert.equal(p.hasSubject('lang:' + COURSE), false);
  const reset = stamp({ type: 'subject.reset', subject: 'lang:' + COURSE, data: {} }, T0 + 500_000);
  assert.deepEqual(LanguageFold.fold([...ev, reset]).records(COURSE), {});
  const f = LanguageFold.fold(ev);
  assert.equal(f.apply(reset), false, 'a reset: fold again');
  const restored = stamp({ type: 'log.restored', data: { upTo: at(T0 - 1) } }, T0 + 600_000);
  assert.deepEqual(LanguageFold.fold([...ev, restored]).records(COURSE), {});
});
