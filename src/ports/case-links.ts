/**
 * CaseLinkStore (plan U1-PROG, docs/adr/094): the anti-corruption layer's memory of a CASE 1.1 framework imported into
 * learning outcomes. Each CASE identifier (a CFDocument's, a CFItem's, a CFAssociation's) is kept with the framework and
 * the outcome it became, so a package imported again is recognised by its identifiers, and the CFItems of a newer
 * version of a document are the same items as before. Row-level security: a tenant's members read them, its managers
 * write them, with the framework's import.
 */
export const CASE_LINK_KINDS = ['document', 'item', 'association'] as const;
export type CaseLinkKind = (typeof CASE_LINK_KINDS)[number];

export interface CaseLink {
  readonly tenantId: string;
  readonly frameworkId: string;
  /** the CASE identifier (a UUID) */
  readonly caseId: string;
  readonly kind: CaseLinkKind;
  /** an item: the outcome it became */
  readonly outcomeId: string | null;
  /** an item: its parent in the document (isChildOf) */
  readonly parentCaseId: string | null;
  /** an item: its CFItemType; an association: its associationType */
  readonly type: string | null;
  /** an association: its origin and destination identifiers */
  readonly originCaseId: string | null;
  readonly destinationCaseId: string | null;
  /** the CASE lastChangeDateTime it carried (ISO) */
  readonly changedAt: string | null;
}

export interface CaseLinkStore {
  /** The links kept under these CASE identifiers (any framework), or of one framework. */
  caseLinks(tenantId: string, query: { readonly caseIds?: readonly string[]; readonly frameworkId?: string }): Promise<readonly CaseLink[]>;
  /** Keep a framework's links, with its import (a manager). */
  addCaseLinks(links: readonly CaseLink[]): Promise<void>;
}
