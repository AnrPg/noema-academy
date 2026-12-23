import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countedTime, partProblem, resultsProblem, uploadMatches } from './submission.ts';

const H = 3_600_000;
const T0 = Date.UTC(2027, 0, 11, 9);

test('the device time counts when believable, else the arrival', () => {
  assert.deepEqual(countedTime(null, T0, T0 - H), { at: T0, source: 'server', offline: false });
  assert.deepEqual(countedTime(T0 - 30_000, T0, T0 - H), { at: T0 - 30_000, source: 'device', offline: false });
  assert.deepEqual(countedTime(T0 - 5 * H, T0, T0 - 10 * H), { at: T0 - 5 * H, source: 'device', offline: true });
  // after the arrival, more than 72 hours before it, before publishing: the arrival
  assert.equal(countedTime(T0 + 1, T0, null).source, 'server');
  assert.equal(countedTime(T0 - 73 * H, T0, null).source, 'server');
  assert.equal(countedTime(T0 - 72 * H, T0, null).source, 'device');
  assert.equal(countedTime(T0 - 2 * H, T0, T0 - H).source, 'server');
});

test('a part has a type its kind takes and a size up to 250 MB; what arrived matches', () => {
  assert.equal(partProblem('photo', 'image/JPEG', 10), null);
  assert.equal(partProblem('photo', 'application/pdf', 10), 'part_type');
  assert.equal(partProblem('audio', 'audio/webm', 0), 'part_size');
  assert.equal(partProblem('file', 'application/pdf', 250 * 1024 * 1024 + 1), 'part_size');
  assert.equal(uploadMatches({ size: 10, mime: 'image/png' }, { size: 10, mime: 'image/png' }), true);
  assert.equal(uploadMatches({ size: 10, mime: 'image/png' }, { size: 11, mime: 'image/png' }), false);
  assert.equal(uploadMatches({ size: 10, mime: 'image/png' }, { size: 10, mime: 'image/jpeg' }), false);
  assert.equal(uploadMatches({ size: 10, mime: 'image/png' }, null), false);
});

test('results name the learner’s own items, once each', () => {
  assert.equal(resultsProblem(['a', 'b'], [{ item: 'a' }, { item: 'b' }]), null);
  assert.equal(resultsProblem(['a'], [{ item: 'c' }]), 'unknown_item');
  assert.equal(resultsProblem([], [{ item: 'c' }, { item: 'c' }]), 'duplicate_item');
  assert.equal(resultsProblem([], [{ item: 'c' }]), null);
});
