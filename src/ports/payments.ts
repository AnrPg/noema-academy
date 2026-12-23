/**
 * The payments port (plan T1-TUT, docs/adr/043; TD-15): a PaymentProvider collects and refunds money for a tenant, and
 * reads a vendor's notifications; a registry holds every provider by id, so a vendor is added the day the owner
 * subscribes to it, and an account names which one it uses. Until then the only provider is `manual`
 * (src/adapters/payments/manual.ts): the tutor records what they received, and nothing is collected online.
 *
 * The LedgerStore keeps a tutor's charges, payments and refunds with each client, and lesson packages. It runs inside
 * a tenancy unit of work (src/ports/tenancy.ts), as the person named there; row-level security and the triggers of
 * cloud/sql/institutions/020_payments.sql decide: the client's tutor writes; the tutor, the client's learner, the
 * paying guardian and the tenant's managers read. Entries are never changed or deleted.
 */
import type { LedgerEntry, LessonPackage, PaymentMethod } from '../contracts/payments.ts';

export interface CollectRequest {
  readonly tenantId: string;
  readonly clientId: string;
  readonly amount: number;
  readonly currency: string;
  readonly method: PaymentMethod;
  /** what the payer quoted (a bank transfer's reference), or our own idempotency key */
  readonly reference: string;
}
export interface RefundRequest {
  readonly tenantId: string;
  readonly paymentRef: string | null;
  readonly amount: number;
  readonly currency: string;
  readonly reference: string;
}
/** settled: the money moved (or was recorded as moved); pending: the vendor will say (by a notification) */
export interface ProviderResult {
  readonly status: 'settled' | 'pending' | 'failed';
  readonly ref: string | null;
}
/** What a vendor's notification says about one of our payments. */
export interface ProviderEvent {
  readonly ref: string;
  readonly status: 'settled' | 'failed' | 'refunded';
}

export interface PaymentProvider {
  readonly id: string;
  /** the methods it takes */
  readonly methods: readonly PaymentMethod[];
  collect(r: CollectRequest): Promise<ProviderResult>;
  refund(r: RefundRequest): Promise<ProviderResult>;
  /** A vendor's notification, verified with its signature (null: not genuine, or the provider takes none). */
  notification(headers: Readonly<Record<string, string>>, body: string): Promise<readonly ProviderEvent[] | null>;
}

export interface PaymentProviders {
  get(id: string): PaymentProvider | null;
  ids(): readonly string[];
}

export interface LedgerStore {
  /** Append entries, all or none (refused when not the client's tutor; a booking is charged once). */
  append(entries: readonly LedgerEntry[]): Promise<void>;
  /** A client's entries the person may read, oldest first. */
  entries(clientId: string): Promise<readonly LedgerEntry[]>;
  addPackage(p: LessonPackage): Promise<void>;
  /** A client's packages the person may read, oldest first. */
  packages(clientId: string): Promise<readonly LessonPackage[]>;
}
