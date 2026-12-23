/**
 * ConsentStore (plan I1-CONS, docs/adr/023): a learner's consents per purpose and text version, who is under the age of
 * consent, requests to guardians, and the tenant's DPA signatures. It runs inside a tenancy unit of work
 * (src/ports/tenancy.ts), as the person named there; row-level security (generated from src/contracts/authz.ts) decides
 * which rows that person reads and writes, and an adapter without a database keeps the same rules in code.
 */
import type { Consent, ConsentPurpose, DpaSignature, GuardianRequest, UnderAge } from '../contracts/consent.ts';

export interface ConsentStore {
  /** Record a given consent (refused unless the person may give it: see the table's rules). */
  record(c: Consent): Promise<void>;
  /** Withdraw the learner's given consents for a purpose; the ones withdrawn (none the person may withdraw: []). */
  withdraw(tenantId: string, subjectId: string, purpose: ConsentPurpose, at: number): Promise<readonly Consent[]>;
  /** The learner's consents the person may see, oldest first (history included). */
  list(tenantId: string, subjectId: string): Promise<readonly Consent[]>;
  /**
   * Whether the learner's consent for a purpose is in force: a yes or no, for anyone in the tenant (the processing of an
   * event asks it; it shows nothing else about the learner).
   */
  allows(tenantId: string, subjectId: string, purpose: ConsentPurpose): Promise<boolean>;
  /** Mark a learner under the age of consent, or change the mark (a manager or a guardian). */
  markUnderAge(u: UnderAge): Promise<void>;
  /** The learner's mark, if the person may see it. */
  underAge(tenantId: string, personId: string): Promise<UnderAge | null>;
  request(r: GuardianRequest): Promise<void>;
  /** Requests about the learner the person may see, oldest first. */
  requests(tenantId: string, subjectId: string): Promise<readonly GuardianRequest[]>;
  /** Sign a version (the owner); false: this version is signed already (also when another signing got there first). */
  signDpa(s: DpaSignature): Promise<boolean>;
  /** The tenant's newest DPA signature (any member sees it). */
  dpa(tenantId: string): Promise<DpaSignature | null>;
}
