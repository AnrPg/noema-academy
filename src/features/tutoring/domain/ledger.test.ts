/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LedgerEntry, LessonPackage } from '../../../contracts/payments.ts';
import { balances, coveringPackage, lateCharge, lessonsLeft, refundable } from './ledger.ts';

const e = (id: string, kind: LedgerEntry['kind'], amount: number, over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id,
  tenantId: 'tn_x',
  tutorId: 't',
  clientId: 'ct_1',
  learnerId: 'l',
  kind,
  category: kind === 'charge' ? 'other' : 'cash',
  amount,
  currency: 'EUR',
  bookingId: null,
  packageId: null,
  paymentId: null,
  provider: 'manual',
  providerRef: null,
  description: '',
  recordedBy: 't',
  recordedAt: 0,
  ...over,
});
const p = (id: string, lessons: number, expiresAt: number | null, boughtAt = 0): LessonPackage => ({
  id,
  tenantId: 'tn_x',
  tutorId: 't',
  clientId: 'ct_1',
  learnerId: 'l',
  lessons,
  amount: 1000,
  currency: 'EUR',
  boughtAt,
  expiresAt,
});

test('balances per currency: owed = charged − paid + refunded', () => {
  const b = balances([
    e('a', 'charge', 5000),
    e('b', 'payment', 3000),
    e('c', 'refund', 500, { paymentId: 'b' }),
    e('d', 'payment', 2000, { currency: 'CHF' }),
  ]);
  assert.deepEqual(b, [
    { currency: 'CHF', charged: 0, paid: 2000, refunded: 0, owed: -2000 },
    { currency: 'EUR', charged: 5000, paid: 3000, refunded: 500, owed: 2500 },
  ]);
  assert.deepEqual(balances([]), []);
});

test('packages: lessons left, none once expired; the one that expires first covers', () => {
  const a = p('pk_a', 2, null);
  const b = p('pk_b', 1, 100);
  const used = [e('x', 'charge', 0, { category: 'lesson', packageId: 'pk_a' })];
  assert.equal(lessonsLeft(a, used, 50), 1);
  assert.equal(lessonsLeft(b, used, 50), 1);
  assert.equal(lessonsLeft(b, used, 100), 0, 'expired');
  assert.equal(coveringPackage([a, b], used, 50)?.id, 'pk_b', 'expiring first');
  assert.equal(coveringPackage([a, b], used, 100)?.id, 'pk_a');
  assert.equal(coveringPackage([a], [...used, e('y', 'charge', 0, { category: 'lesson', packageId: 'pk_a' })], 0), null);
});

test('refundable and the late charge', () => {
  const pay = e('pay', 'payment', 3000);
  assert.equal(refundable(pay, [pay, e('r', 'refund', 1000, { paymentId: 'pay' })]), 2000);
  assert.equal(lateCharge(2500, 50), 1250);
  assert.equal(lateCharge(1999, 50), 1000, 'rounded to the minor unit');
});
