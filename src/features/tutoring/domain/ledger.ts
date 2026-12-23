/**
 * A client's ledger worked out (plan T1-TUT, docs/adr/043): balances per currency, the lessons a package has left, the
 * package a lesson is covered by, and a late cancelling's charge. Money is integer minor units. Pure.
 */
import type { Balance, LedgerEntry, LessonPackage } from '../../../contracts/payments.ts';

/** Per currency: charged, paid, refunded; owed = charged − paid + refunded (negative: the client is in credit). */
export function balances(entries: readonly LedgerEntry[]): Balance[] {
  const by = new Map<string, { charged: number; paid: number; refunded: number }>();
  for (const e of entries) {
    const b = by.get(e.currency) ?? { charged: 0, paid: 0, refunded: 0 };
    if (e.kind === 'charge') b.charged += e.amount;
    else if (e.kind === 'payment') b.paid += e.amount;
    else b.refunded += e.amount;
    by.set(e.currency, b);
  }
  return [...by.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, b]) => ({ currency, ...b, owed: b.charged - b.paid + b.refunded }));
}

/** The lessons a package has left at `now` (0 once it expired). */
export function lessonsLeft(p: LessonPackage, entries: readonly LedgerEntry[], now: number): number {
  if (p.expiresAt !== null && now >= p.expiresAt) return 0;
  const used = entries.filter(e => e.packageId === p.id && e.kind === 'charge' && e.category === 'lesson').length;
  return Math.max(0, p.lessons - used);
}

/** The package that covers the next lesson: the one that expires first, of those with a lesson left (null: none). */
export function coveringPackage(packages: readonly LessonPackage[], entries: readonly LedgerEntry[], now: number): LessonPackage | null {
  const open = packages.filter(p => lessonsLeft(p, entries, now) > 0);
  open.sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.boughtAt - b.boughtAt);
  return open[0] ?? null;
}

/** What is still refundable of a payment. */
export function refundable(payment: LedgerEntry, entries: readonly LedgerEntry[]): number {
  const given = entries.filter(e => e.kind === 'refund' && e.paymentId === payment.id).reduce((s, e) => s + e.amount, 0);
  return Math.max(0, payment.amount - given);
}

/** A late cancelling's charge: the policy's percent of the lesson's price, rounded to the minor unit. */
export const lateCharge = (price: number, percent: number): number => Math.round((price * percent) / 100);
