/**
 * The pedagogy catalogue's store (plan PD1-CAT, docs/adr/055): a registry of immutable releases and the corrections people
 * propose. Platform-wide (no tenant: the catalogue is reference data, nobody's personal data but a proposal's author).
 * PedagogyUnitOfWork runs the store and the outbox in one transaction, so a release or a proposal and its event commit
 * together (docs/adr/013). Memory: src/adapters/memory/pedagogy.ts; Postgres: src/adapters/postgres/pedagogy.ts over
 * cloud/sql/institutions/027_pedagogy.sql. Contract: src/ports/contract/pedagogy.contract.ts.
 */
import type { Correction, CorrectionDecision, CorrectionStatus, PedagogyRelease, ReleaseInfo } from '../contracts/pedagogy.ts';
import type { ServerOutbox } from './dispatch.ts';

/** what keeping a release did: kept now, already kept with the same content, or the version is taken by other content */
export type PutOutcome = 'created' | 'unchanged' | 'conflict';

export interface PedagogyCatalogStore {
  /** Keep a release under its version, once; a version never changes content. */
  put(release: PedagogyRelease, info: ReleaseInfo): Promise<PutOutcome>;
  /** The releases kept, by version (oldest first). */
  releases(): Promise<readonly ReleaseInfo[]>;
  /** A release's content (null: not kept). */
  release(version: string): Promise<PedagogyRelease | null>;
  /** Keep a proposal (its id is new). */
  propose(c: Correction): Promise<void>;
  /** Proposals, newest first: one person's (`by`), or everyone's; in one status or all. */
  corrections(filter: { readonly by?: string; readonly status?: CorrectionStatus; readonly limit: number }): Promise<readonly Correction[]>;
  /** Approve or reject proposals still proposed (a decided one keeps its decision); how many moved. */
  decide(decisions: readonly CorrectionDecision[], at: number, by: string): Promise<number>;
}

export interface PedagogyTx {
  readonly catalog: PedagogyCatalogStore;
  readonly outbox: ServerOutbox;
}
export type PedagogyUnitOfWork = <T>(work: (tx: PedagogyTx) => Promise<T>) => Promise<T>;
