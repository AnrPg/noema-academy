/* The connector's learner bus counts the learner's local day (docs/adr/005, "On the connector"): the offset from UTC is
   read off the learner's own log, never the Worker's UTC date. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeEvent, type LearningEvent } from '../../features/study/domain/events/index.ts';
import { EMPTY_CONTENT } from '../../features/study/domain/learner/index.ts';
import { learnerBus, learnerLocal } from './learning.ts';

let n = 0;
/** an event the app wrote at `wall` (UTC ms) on the learner's local `day` */
function at(wall: number, day: string, origin?: 'inbox' | 'migration'): LearningEvent {
  n++;
  const r = makeEvent(
    { type: 'section.opened', subject: 'phys', item: 's1', data: {}, ...(origin ? { origin } : {}) },
    {
      id: `evt-${String(n).padStart(6, '0')}`,
      hlc: `${String(wall).padStart(15, '0')}-00000-dev1`,
      day,
      device: 'dev1',
      account: 'u1',
    },
  );
  assert.ok(r.ok, r.ok ? '' : r.error.message);
  return r.value;
}
const H = 3_600_000;
const D20 = Date.UTC(2026, 11, 20);

test('learnerLocal: a learner in Athens (UTC+2): two events around their midnight pin the offset', () => {
  // 23:30 on the 20th and 00:30 on the 21st, Athens time
  const local = learnerLocal([at(D20 + 21.5 * H, '2026-12-20'), at(D20 + 22.5 * H, '2026-12-21')]);
  // 23:00 UTC on the 20th is already 01:00 on the 21st in Athens
  assert.deepEqual(local(D20 + 23 * H), { day: '2026-12-21', minutes: 60 });
  assert.deepEqual(local(D20 + 12 * H), { day: '2026-12-20', minutes: 14 * 60 });
});

test('learnerLocal: a learner in New York (UTC−5) studying in the evening is still on the day before the UTC date', () => {
  const local = learnerLocal([at(D20 + 23.5 * H, '2026-12-20'), at(D20 + 29.5 * H, '2026-12-21')]);
  assert.equal(local(D20 + 26 * H).day, '2026-12-20'); // 02:00 UTC on the 21st = 21:00 on the 20th
});

test('learnerLocal: the newest zone wins after a journey; imports and the inbox do not count; no event → UTC', () => {
  // first in Athens (two events pin +2), then in New York: the newest events disagree with the older ones
  const evs = [
    at(D20 + 21.5 * H, '2026-12-20'),
    at(D20 + 22.5 * H, '2026-12-21'),
    at(D20 + 2 * 24 * H + 3 * H, '2026-12-21'),
    at(D20 + 2 * 24 * H + 6 * H, '2026-12-22'),
  ];
  assert.equal(learnerLocal(evs)(D20 + 2 * 24 * H + 4 * H).day, '2026-12-21'); // 04:00 UTC on the 22nd, still the 21st there
  // an imported event's day is the day it was studied, not the day of its stamp; the chat tutor's grades carry the UTC day
  assert.deepEqual(learnerLocal([at(D20 + 23 * H, '2026-12-01', 'migration'), at(D20 + 23 * H, '2026-12-20', 'inbox')])(D20 + 23 * H), {
    day: '2026-12-20',
    minutes: 23 * 60,
  });
  assert.deepEqual(learnerLocal([])(D20 + 23 * H), { day: '2026-12-20', minutes: 23 * 60 });
});

test('learnerBus: the streak freeze is judged on the learner’s local day, not the server’s UTC date', async () => {
  const evs = [at(D20 + 21.5 * H, '2026-12-20'), at(D20 + 22.5 * H, '2026-12-21')];
  const call = (now: number, day: string) =>
    learnerBus(evs, () => Promise.resolve(EMPTY_CONTENT), now).call(
      'learn.use_streak_freeze',
      { day },
      { principal: { id: 'u1', kind: 'learner', scopes: ['learn:*'] } },
    );
  // 23:00 UTC on the 20th: the 20th is already past in Athens, so the freeze passes its checks and only the
  // read-only log refuses it (on the UTC date it would be "only a past day can be frozen")
  const r = await call(D20 + 23 * H, '2026-12-20');
  assert.ok(!r.ok);
  assert.equal(r.error.code, 'dependency.unavailable');
  const today = await call(D20 + 23 * H, '2026-12-21');
  assert.ok(!today.ok);
  assert.equal(today.error.code, 'input.constraint');
  assert.equal(today.error.params['rule'], 'past');
});
