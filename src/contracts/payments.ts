/**
 * Payments (plan T1-TUT, docs/adr/043; TD-15), context C12: shared by the operations' schemas, the PaymentProvider and
 * LedgerStore ports, their adapters and the tutoring feature.
 *
 *  · Money is an integer number of the currency's minor units (cents) with its ISO 4217 code; nothing is a float.
 *  · A tutor's dealings with a client are a ledger, append-only: charges (a lesson, a late cancelling, a package, other),
 *    payments received and refunds given. Nothing is changed or deleted; a mistake is put right by a new entry. The
 *    balance is worked out from the entries, per currency.
 *  · A lesson package (e.g. 10 lessons) is charged once; each lesson charged against it is covered, at no money.
 *  · Payments and refunds go through a PaymentProvider. Until the owner subscribes to a vendor (TD-15), the only one is
 *    `manual`: the tutor records what they received (cash, a bank transfer) and nothing is collected online.
 */

export const LEDGER_ID_PATTERN = '^le_[A-Za-z0-9_-]{6,64}$';
export const PACKAGE_ID_PATTERN = '^pk_[A-Za-z0-9_-]{6,64}$';
export const CURRENCY_PATTERN = '^[A-Z]{3}$';
/** 1 000 000.00 in a two-decimal currency */
export const MAX_AMOUNT = 100_000_000;
export const MAX_DESCRIPTION = 500;
export const MAX_REFERENCE = 200;
export const MAX_PACKAGE_LESSONS = 200;

export const ENTRY_KINDS = ['charge', 'payment', 'refund'] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** what a charge is for */
export const CHARGE_FOR = ['lesson', 'late_cancel', 'package', 'other'] as const;
export type ChargeFor = (typeof CHARGE_FOR)[number];
/** how a payment came in */
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card', 'online', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface LedgerEntry {
  readonly id: string;
  readonly tenantId: string;
  readonly tutorId: string;
  readonly clientId: string;
  /** the client's learner (copied from the client) */
  readonly learnerId: string;
  readonly kind: EntryKind;
  /** a charge: what it is for; a payment or a refund: its method */
  readonly category: ChargeFor | PaymentMethod;
  /** minor units, ≥ 0 (a lesson covered by a package is 0) */
  readonly amount: number;
  readonly currency: string;
  readonly bookingId: string | null;
  readonly packageId: string | null;
  /** a refund: the payment it gives back */
  readonly paymentId: string | null;
  /** the PaymentProvider that handled it, and its reference there */
  readonly provider: string;
  readonly providerRef: string | null;
  readonly description: string;
  readonly recordedBy: string;
  readonly recordedAt: number;
}

export interface LessonPackage {
  readonly id: string;
  readonly tenantId: string;
  readonly tutorId: string;
  readonly clientId: string;
  readonly learnerId: string;
  readonly lessons: number;
  readonly amount: number;
  readonly currency: string;
  readonly boughtAt: number;
  readonly expiresAt: number | null;
}

/** A client's balance in one currency: what was charged, paid and refunded, and what is owed (negative: in credit). */
export interface Balance {
  readonly currency: string;
  readonly charged: number;
  readonly paid: number;
  readonly refunded: number;
  readonly owed: number;
}
