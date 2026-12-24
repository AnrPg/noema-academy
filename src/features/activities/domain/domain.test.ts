/* The activities' pure parts: the protocol's checks (sizes, types, payloads, a newer version), the words and states of an item,
   the box's size, the exercises an app can run, and the two graders. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boxSize,
  fallbackText,
  missingRequires,
  readActivities,
  resized,
  restoredState,
  runtimesNeeded,
  splitRunnable,
  stringsFor,
  type ActivityItem,
} from './activity.ts';
import { checksGrader, hintBonus, hintFactor, reportedGrader, type GradedSession } from './grading.ts';
import { check, LIMITS, out, size } from './protocol.ts';

const M = (type: string, payload?: unknown, extra?: Record<string, unknown>): Record<string, unknown> => ({
  p: 'noema.activity',
  v: 1,
  type,
  payload,
  ...extra,
});

test('the protocol: what an activity may send, and nothing else', () => {
  assert.ok(check(M('ready', { protocols: [1] })).ok);
  assert.equal(check({ p: 'other', v: 1, type: 'ready' }).ok, false);
  const v2 = check(M('ready', {}, { v: 2 }));
  assert.ok(!v2.ok && v2.version);
  assert.equal(check(M('result', { score: 2, passed: true })).ok, false);
  assert.equal(check(M('result', { score: 0.5 })).ok, false);
  assert.ok(check(M('result', { score: 1, passed: true, detail: 'fs=10' })).ok);
  const unknown = check(M('nonsense', {}));
  assert.ok(!unknown.ok && unknown.ignore);
  assert.equal(check(M('state', { version: 1, data: 'x'.repeat(300 * 1024) })).ok, false);
  assert.equal(check(M('state', { version: 1, data: undefined })).ok, false, 'a state without JSON data is refused');
  assert.equal(check(M('event', { name: 'x', data: 'y'.repeat(70 * 1024) })).ok, false);
  assert.ok(check(M('resize', { h: 300 })).ok && !check(M('resize', { h: 'tall' })).ok);
  assert.equal(check(null).ok, false);
  assert.equal(check('hello').ok, false);
  assert.equal(check(M('event', { name: 'x' }, { id: 'y'.repeat(65) })).ok, false, 'an id over 64 characters');
  assert.ok(check(M('sim:run', { spec: { parts: [] }, inputs: { D: 1 }, seed: 3 })).ok && !check(M('sim:run', { spec: 'x' })).ok);
  const ok = check(M('a11y:announce', { text: 'hi' }, { id: 'm1' }));
  assert.deepEqual(ok, { ok: true, msg: { type: 'a11y:announce', id: 'm1', payload: { text: 'hi' } } });
  assert.deepEqual(out('ping'), { p: 'noema.activity', v: 1, type: 'ping', payload: {} });
  assert.deepEqual(out('hint', { text: null }, { re: 'm1' }), {
    p: 'noema.activity',
    v: 1,
    type: 'hint',
    payload: { text: null },
    re: 'm1',
  });
  assert.equal(size(undefined), Infinity);
  assert.equal(LIMITS.state, 256 * 1024);
});

const item = (o: Record<string, unknown>): ActivityItem => ({ id: 'a', runtime: 'sim-spec@1', ...o });

test('an item: its words in the language read, its state, the runtimes it needs', () => {
  const { items, parts } = readActivities({ items: [item({}), { nope: 1 }, null], parts: { p1: {} } });
  assert.deepEqual(Object.keys(items), ['a']);
  assert.deepEqual(parts, { p1: {} });
  assert.deepEqual(readActivities(null), { items: {}, parts: {} });
  const a = item({ fallback: { text: 'own', i18n: { el: { text: 'ελληνικά' } } }, strings: { en: { k: 'K' }, el: { k: 'Κ' } } });
  assert.equal(fallbackText(a, { language: 'el', sourceLanguage: 'en' }), 'ελληνικά');
  assert.equal(fallbackText(a, { language: 'el' }), 'own', 'not a translation: the pack’s own words');
  assert.deepEqual(stringsFor(a, { language: 'el' }), { locale: 'el', table: { k: 'Κ' } });
  assert.deepEqual(stringsFor(a, { language: 'fr' }), { locale: 'en', table: { k: 'K' } });
  assert.deepEqual(stringsFor(item({}), { language: 'fr' }), { locale: 'fr', table: {} });
  assert.deepEqual(restoredState({ v: 1, data: 3 }, undefined), { state: { version: 1, data: 3 }, newer: false });
  assert.deepEqual(restoredState({ v: 1, data: 3 }, 2), { state: { version: 1, data: 3, migrateFrom: 1 }, newer: false });
  assert.deepEqual(restoredState({ v: 3, data: 3 }, 2), { state: null, newer: true });
  assert.deepEqual(runtimesNeeded(item({})), ['sim-spec@1']);
  assert.deepEqual(runtimesNeeded(item({ runtime: 'py-module@1', spec: {} })), ['py-module@1', 'sim-spec@1']);
  assert.deepEqual(runtimesNeeded(item({ runtime: 'html-app@1' })), ['html-app@1']);
});

test('the box: as tall as the runtime draws, a block’s height or aspect, else the item’s height', () => {
  assert.deepEqual(boxSize(item({}), {}, true), { height: '', aspectRatio: '' });
  assert.deepEqual(boxSize(item({}), { height: 50 }, false), { height: '120px' });
  assert.deepEqual(boxSize(item({}), { height: 'auto', aspect: '16:9' }, false), { aspectRatio: '16 / 9' });
  assert.deepEqual(boxSize(item({ height: 5000 }), {}, false), { height: '2000px' });
  assert.deepEqual(boxSize(item({}), {}, false), { height: '360px' });
  assert.equal(resized(50, 800), 160);
  assert.equal(resized(1500, 800), 1200);
});

test('the exercises an app can run, and what a pack requires that it lacks', () => {
  const ex = [
    { id: '1', type: 'mcq' },
    { id: '2', type: 'sim', activity: 'off' },
    { id: '3', type: 'future' },
  ];
  const { keep, hidden } = splitRunnable(ex, e => e.type === 'mcq');
  assert.deepEqual(
    keep.map(e => e.id),
    ['1'],
  );
  assert.deepEqual(
    hidden.map(e => e.id),
    ['2', '3'],
  );
  assert.deepEqual(missingRequires(['activities/v1', 'runtime:x@1', 3], new Set(['activities/v1'])), ['runtime:x@1']);
});

const sess = (o: Partial<GradedSession>): GradedSession => ({ result: null, events: 0, hintsUsed: 0, values: () => null, ...o });

test('the graders: the activity’s own result, or the checks on its values', () => {
  assert.equal(reportedGrader.grade(sess({}), null, 0), null);
  assert.deepEqual(reportedGrader.grade(sess({ result: { score: 0.5, passed: false, detail: null, t: 1 } }), null, 0), {
    grade: { ok: false, score: 0.5 },
  });
  assert.equal(
    reportedGrader.grade(sess({ result: { score: 1, passed: true, detail: 'stale', t: 1 } }), null, 0),
    null,
    'stale code waits',
  );
  const g = checksGrader(
    () => (expr, vals) =>
      expr === 'boom'
        ? (() => {
            throw new Error('bad');
          })()
        : vals[expr],
  );
  const grading = {
    mode: 'checks',
    checks: [
      { expr: 'a', label: 'A' },
      { expr: 'b', weight: 3 },
      { expr: 'boom', label: 'C' },
    ],
    pass: 0.5,
  };
  assert.equal(g.grade(sess({ values: () => ({ a: 1 }) }), grading, 0), null, 'nothing done yet');
  const r = g.grade(sess({ events: 1, hintsUsed: 1, values: () => ({ a: 1, b: true }) }), grading, 7);
  assert.ok(r);
  assert.equal(r.grade.ok, true);
  assert.equal(r.grade.score, Math.round((4 / 5) * 0.85 * 1e4) / 1e4);
  assert.deepEqual(r.grade.checks, [
    { label: 'A', ok: true },
    { label: null, ok: true },
    { label: 'C', ok: false },
  ]);
  assert.equal(r.result?.detail, '+A + -C');
  assert.equal(r.result.t, 7);
  assert.equal(hintFactor(10), 0.5);
  assert.equal(hintBonus(1, 0) + 0, 0);
  assert.equal(hintBonus(1, 1), -Math.round(8 * 0.15));
});
