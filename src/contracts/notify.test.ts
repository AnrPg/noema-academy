import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelsFor, clockOf, defaultPrefs, isTimeZone, minutesOf, quietEnd } from './notify.ts';

const at = (iso: string): number => Date.parse(iso);
const night = { from: minutesOf('22:00'), to: minutesOf('07:00') };

test('quiet hours: outside them now; inside, their end in the person’s own time zone', () => {
  // Athens is UTC+2 in winter: 23:30 local = 21:30Z, the end is 07:00 local the next day = 05:00Z
  assert.equal(quietEnd(at('2026-12-23T21:30:00Z'), night, 'Europe/Athens'), at('2026-12-24T05:00:00Z'));
  // 03:00 local, after midnight: the end is the same day
  assert.equal(quietEnd(at('2026-12-24T01:00:00Z'), night, 'Europe/Athens'), at('2026-12-24T05:00:00Z'));
  // 12:00 local: not quiet
  assert.equal(quietEnd(at('2026-12-24T10:00:00Z'), night, 'Europe/Athens'), at('2026-12-24T10:00:00Z'));
  // the same instant is 16:30 in New York: not quiet there
  assert.equal(quietEnd(at('2026-12-23T21:30:00Z'), night, 'America/New_York'), at('2026-12-23T21:30:00Z'));
  // no quiet hours, or from = to: now
  assert.equal(quietEnd(at('2026-12-23T21:30:00Z'), null, 'Europe/Athens'), at('2026-12-23T21:30:00Z'));
  assert.equal(quietEnd(at('2026-12-23T21:30:00Z'), { from: 600, to: 600 }, 'Europe/Athens'), at('2026-12-23T21:30:00Z'));
  // within one day (13:00–15:00)
  assert.equal(quietEnd(at('2026-12-24T11:30:00Z'), { from: 780, to: 900 }, 'Europe/Athens'), at('2026-12-24T13:00:00Z'));
});

test('quiet hours across a change of the clocks', () => {
  // Athens puts its clocks forward on 2027-03-28 (03:00 → 04:00): 23:00 on the 27th (UTC+2) ends at 07:00 UTC+3
  assert.equal(quietEnd(at('2027-03-27T21:00:00Z'), night, 'Europe/Athens'), at('2027-03-28T04:00:00Z'));
  // and back on 2027-10-31 (04:00 → 03:00): 07:00 that morning is UTC+2
  assert.equal(quietEnd(at('2027-10-30T20:00:00Z'), night, 'Europe/Athens'), at('2027-10-31T05:00:00Z'));
  // New York, 2027-03-14 (02:00 → 03:00): quiet 01:00–02:30 ends at 02:30, a minute that does not exist: 03:30 EDT
  assert.equal(quietEnd(at('2027-03-14T06:15:00Z'), { from: 60, to: 150 }, 'America/New_York'), at('2027-03-14T07:30:00Z'));
  // and back on 2027-11-07 (02:00 → 01:00): quiet 00:00–01:30 ends at the later 01:30 (EST), in either 01:15
  assert.equal(quietEnd(at('2027-11-07T06:15:00Z'), { from: 0, to: 90 }, 'America/New_York'), at('2027-11-07T06:30:00Z'));
  assert.equal(quietEnd(at('2027-11-07T05:15:00Z'), { from: 0, to: 90 }, 'America/New_York'), at('2027-11-07T06:30:00Z'));
});

test('time zones, clock texts and default channels', () => {
  assert.ok(isTimeZone('Europe/Athens') && isTimeZone('UTC') && !isTimeZone('Mars/Olympus'));
  assert.equal(clockOf(minutesOf('07:05')), '07:05');
  const p = defaultPrefs('p1');
  assert.deepEqual(channelsFor(p, 'share.proposed'), ['email']);
  assert.deepEqual(channelsFor({ ...p, channels: { 'share.proposed': [] } }, 'share.proposed'), []);
  assert.deepEqual(channelsFor(p, 'class.posted'), []);
});
