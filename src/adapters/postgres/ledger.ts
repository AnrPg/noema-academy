/**
 * LedgerStore over cloud/sql/institutions/020_payments.sql (plan T1-TUT, docs/adr/043), in the tenancy transaction
 * (row-level security names the person; the triggers keep every entry and package to the client's own tutor, copy the
 * client's learner, and refuse a second charge of a booking, a covered lesson past its package, and a refund past its
 * payment). Append-only. Statements are parameterised.
 */
import type { LedgerEntry, LessonPackage } from '../../contracts/payments.ts';
import type { LedgerStore } from '../../ports/payments.ts';
import type { SqlClient } from '../../ports/sql.ts';

interface EntryRow {
  id: string;
  tenant_id: string;
  tutor_id: string;
  client_id: string;
  learner_id: string;
  kind: LedgerEntry['kind'];
  category: LedgerEntry['category'];
  amount: number | string;
  currency: string;
  booking_id: string | null;
  package_id: string | null;
  payment_id: string | null;
  provider: string;
  provider_ref: string | null;
  description: string;
  recorded_by: string;
  recorded_at: number | string;
}
const entryOf = (r: EntryRow): LedgerEntry => ({
  id: r.id,
  tenantId: r.tenant_id,
  tutorId: r.tutor_id,
  clientId: r.client_id,
  learnerId: r.learner_id,
  kind: r.kind,
  category: r.category,
  amount: Number(r.amount),
  currency: r.currency,
  bookingId: r.booking_id,
  packageId: r.package_id,
  paymentId: r.payment_id,
  provider: r.provider,
  providerRef: r.provider_ref,
  description: r.description,
  recordedBy: r.recorded_by,
  recordedAt: Number(r.recorded_at),
});
const ENTRY =
  'id, tenant_id, tutor_id, client_id, kind, category, amount, currency, booking_id, package_id, payment_id, provider, provider_ref, description, recorded_by, recorded_at';

interface PackageRow {
  id: string;
  tenant_id: string;
  tutor_id: string;
  client_id: string;
  learner_id: string;
  lessons: number;
  amount: number | string;
  currency: string;
  bought_at: number | string;
  expires_at: number | string | null;
}
const packageOf = (r: PackageRow): LessonPackage => ({
  id: r.id,
  tenantId: r.tenant_id,
  tutorId: r.tutor_id,
  clientId: r.client_id,
  learnerId: r.learner_id,
  lessons: r.lessons,
  amount: Number(r.amount),
  currency: r.currency,
  boughtAt: Number(r.bought_at),
  expiresAt: r.expires_at === null ? null : Number(r.expires_at),
});

export function pgLedgerStore(tx: SqlClient): LedgerStore {
  return {
    async append(entries) {
      // one statement per entry, in order (a refund may name a payment of the same call); the unit of work makes them
      // all or none
      for (const e of entries) {
        await tx.query(
          `insert into inst.tutor_ledger (${ENTRY}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            e.id,
            e.tenantId,
            e.tutorId,
            e.clientId,
            e.kind,
            e.category,
            e.amount,
            e.currency,
            e.bookingId,
            e.packageId,
            e.paymentId,
            e.provider,
            e.providerRef,
            e.description,
            e.recordedBy,
            e.recordedAt,
          ],
        );
      }
    },
    async entries(clientId) {
      const rows = await tx.query<EntryRow>(
        `select ${ENTRY}, learner_id from inst.tutor_ledger where client_id = $1 order by recorded_at, id`,
        [clientId],
      );
      return rows.map(entryOf);
    },
    async addPackage(p) {
      await tx.query(
        `insert into inst.tutor_packages (id, tenant_id, tutor_id, client_id, lessons, amount, currency, bought_at, expires_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [p.id, p.tenantId, p.tutorId, p.clientId, p.lessons, p.amount, p.currency, p.boughtAt, p.expiresAt],
      );
    },
    async packages(clientId) {
      const rows = await tx.query<PackageRow>(
        `select id, tenant_id, tutor_id, client_id, learner_id, lessons, amount, currency, bought_at, expires_at
           from inst.tutor_packages where client_id = $1 order by bought_at, id`,
        [clientId],
      );
      return rows.map(packageOf);
    },
  };
}
