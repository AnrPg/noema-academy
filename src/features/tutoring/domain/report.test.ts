/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Booking } from '../../../contracts/tutoring.ts';
import { calendar, reportFigures, sameFigures } from './report.ts';

const H = 3_600_000;
const b = (id: string, startsAt: number, over: Partial<Booking> = {}): Booking => ({
  id,
  tenantId: 'tn_x',
  tutorId: 't',
  clientId: 'ct_1',
  learnerId: 'l',
  startsAt,
  endsAt: startsAt + H,
  status: 'confirmed',
  bookedBy: 't',
  bookedAt: 0,
  cancelledBy: null,
  cancelledAt: null,
  late: false,
  chargePercent: 0,
  reason: '',
  ...over,
});

test('figures: held, minutes, cancellings, to come, inside the period only', () => {
  const now = 10 * H;
  const f = reportFigures(
    [
      b('a', 1 * H),
      b('b', 3 * H, { endsAt: 4.5 * H }),
      b('c', 5 * H, { status: 'cancelled', late: true, cancelledAt: 4 * H }),
      b('d', 6 * H, { status: 'cancelled', cancelledAt: 1 }),
      b('e', 9.5 * H),
      b('f', 20 * H),
      b('g', -5 * H),
    ],
    [{ currency: 'EUR', charged: 5000, paid: 2500, refunded: 0, owed: 2500 }],
    0,
    12 * H,
    now,
  );
  assert.deepEqual(f, {
    lessons: 2,
    minutes: 150,
    cancelled: 2,
    lateCancelled: 1,
    upcoming: 1,
    balances: [{ currency: 'EUR', owed: 2500 }],
  });
  assert.ok(sameFigures(f, { ...f }));
  assert.ok(!sameFigures(f, { ...f, cancelled: 3 }));
});

test('calendar: RFC 5545, UTC times, escaped and folded, cancelled ones marked', () => {
  const t0 = Date.UTC(2027, 2, 22, 15);
  const ics = calendar(
    [b('bk_2', t0 + 24 * H, { status: 'cancelled', cancelledAt: 1 }), b('bk_1', t0)],
    () => 'Lena; maths, again',
    t0,
    'noema',
  );
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(lines.includes('DTSTART:20270322T150000Z') && lines.includes('DTEND:20270322T160000Z'));
  assert.ok(lines.includes('SUMMARY:Lena\\; maths\\, again'));
  assert.equal(lines.filter(l => l === 'BEGIN:VEVENT').length, 2);
  assert.ok(lines.indexOf('UID:bk_1@noema') < lines.indexOf('UID:bk_2@noema'), 'by start');
  assert.ok(lines.includes('STATUS:CANCELLED'));
  const long = calendar([b('bk_1', t0)], () => 'Ω'.repeat(80), t0);
  for (const l of long.split('\r\n')) assert.ok(new TextEncoder().encode(l).length <= 75, 'folded at 75 octets');
  assert.ok(long.includes('\r\n Ω'));
});
