/**
 * LedgerStore in memory, as cloud/sql/institutions/020_payments.sql: the generated row rules (policyOf) and the
 * triggers (every entry and package of the client's own tutor, the learner copied from the client; a booking's charge
 * for that client's booking, once, a late cancelling only for a booking cancelled late; a covered lesson only while the
 * package has one left; a refund of a payment of the client, never more than was paid). Append-only. Its tables live in
 * the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { LedgerEntry, LessonPackage } from '../../contracts/payments.ts';
import type { Booking, Client } from '../../contracts/tutoring.ts';
import type { LedgerStore } from '../../ports/payments.ts';

// the triggers' arithmetic (adapters may not reach the features' domain)
const lessonsLeft = (p: LessonPackage, all: readonly LedgerEntry[], at: number): number =>
  p.expiresAt !== null && at >= p.expiresAt
    ? 0
    : p.lessons - all.filter(e => e.packageId === p.id && e.kind === 'charge' && e.category === 'lesson').length;
const refundable = (pay: LedgerEntry, all: readonly LedgerEntry[]): number =>
  pay.amount - all.filter(e => e.kind === 'refund' && e.paymentId === pay.id).reduce((s, e) => s + e.amount, 0);

export interface LedgerTables {
  tutorClients: Map<string, Client>;
  tutorBookings: Map<string, Booking>;
  tutorPackages: LessonPackage[];
  tutorLedger: LedgerEntry[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));

export function ledgerFor(db: { t: LedgerTables }, f: RowFacts): LedgerStore {
  const pl = policyOf('tutor_ledger');
  const pp = policyOf('tutor_packages');
  const lrow = (e: LedgerEntry) => ({ tenant_id: e.tenantId, tutor_id: e.tutorId, learner_id: e.learnerId, recorded_by: e.recordedBy });
  const prow = (p: LessonPackage) => ({ tenant_id: p.tenantId, tutor_id: p.tutorId, learner_id: p.learnerId });
  const own = (x: { clientId: string; tenantId: string; tutorId: string }): Client | null => {
    const c = db.t.tutorClients.get(x.clientId);
    return c && c.tenantId === x.tenantId && c.tutorId === x.tutorId ? c : null;
  };
  return {
    append(entries) {
      const done: LedgerEntry[] = [];
      for (const raw of entries) {
        const c = own(raw);
        if (!c) return refused("an entry of another tutor's client");
        const e: LedgerEntry = { ...raw, learnerId: c.learnerId };
        if (!rowAllowed(pl.insert, lrow(e), f)) return refused('this entry');
        const all = [...db.t.tutorLedger, ...done];
        if (all.some(x => x.id === e.id)) return fails(`entry ${e.id} exists`);
        if (e.bookingId !== null) {
          const b = db.t.tutorBookings.get(e.bookingId);
          if (!b || b.clientId !== e.clientId) return fails("the booking is the client's");
          if (e.category === 'late_cancel' && !(b.status === 'cancelled' && b.late))
            return fails('a late cancelling only for a booking cancelled late');
          if (e.category === 'lesson' && b.status !== 'confirmed') return fails('a lesson only for a confirmed booking');
          if (
            e.kind === 'charge' &&
            all.some(x => x.bookingId === e.bookingId && x.kind === 'charge' && (x.category === 'lesson' || x.category === 'late_cancel'))
          )
            return fails('a booking is charged once');
        }
        if (e.packageId !== null) {
          const p = db.t.tutorPackages.find(x => x.id === e.packageId);
          if (!p || p.clientId !== e.clientId) return fails("the package is the client's");
          if (e.kind === 'charge' && e.category === 'lesson' && (lessonsLeft(p, all, e.recordedAt) <= 0 || e.amount !== 0))
            return fails('the package has no lesson left');
          if (e.kind === 'charge' && e.category === 'package' && all.some(x => x.packageId === e.packageId && x.category === 'package'))
            return fails('a package is charged once');
        }
        if (e.kind === 'refund') {
          const pay = all.find(x => x.id === e.paymentId);
          if (!pay || pay.kind !== 'payment' || pay.clientId !== e.clientId || pay.currency !== e.currency)
            return fails('a refund gives back a payment of the client, in its currency');
          if (e.amount > refundable(pay, all)) return fails('a refund is never more than was paid');
        }
        done.push(e);
      }
      db.t.tutorLedger = [...db.t.tutorLedger, ...done];
      return Promise.resolve();
    },
    entries(clientId) {
      return Promise.resolve(
        db.t.tutorLedger
          .filter(e => e.clientId === clientId && rowAllowed(pl.select, lrow(e), f))
          .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1)),
      );
    },
    addPackage(raw) {
      const c = own(raw);
      if (!c) return refused("a package of another tutor's client");
      const p: LessonPackage = { ...raw, learnerId: c.learnerId };
      if (!rowAllowed(pp.insert, prow(p), f)) return refused('this package');
      if (db.t.tutorPackages.some(x => x.id === p.id)) return fails(`package ${p.id} exists`);
      db.t.tutorPackages = [...db.t.tutorPackages, p];
      return Promise.resolve();
    },
    packages(clientId) {
      return Promise.resolve(
        db.t.tutorPackages
          .filter(p => p.clientId === clientId && rowAllowed(pp.select, prow(p), f))
          .sort((a, b) => a.boughtAt - b.boughtAt || (a.id < b.id ? -1 : 1)),
      );
    },
  };
}
