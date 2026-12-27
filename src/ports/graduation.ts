/**
 * GraduationStore (plan U1-GRAD, docs/adr/101, 102): a programme's graduation rule and its draft, the versions published
 * from it (frozen), a learner's saved what-if scenarios, and the transcripts issued (frozen). It runs inside a tenancy
 * unit of work (src/ports/tenancy.ts), as the person named there; row-level security (TABLE_POLICIES in
 * src/contracts/authz.ts, the triggers of cloud/sql/institutions/064_graduation.sql) decides: every member reads the
 * rules and versions; the office or a role that manages enrolments in the programme's unit writes them and issues
 * transcripts; a learner, whoever may see them, and the office keep the learner's scenarios; a learner, their guardian
 * and the office read the learner's transcripts. A version is never changed or deleted; a transcript changes only by its
 * revocation, once, and is never deleted (the erasure of its learner revokes and empties it, keeping its place in the
 * status list).
 */
import type { Revocation } from '../contracts/credentials.ts';
import type { GradRule, RuleVersion, Scenario, Transcript } from '../contracts/graduation.ts';

export interface GraduationStore {
  /** Keep a rule: new (`expected` 0) or at revision `expected`; programme_taken: the programme has another rule. */
  saveRule(r: GradRule, expected: number): Promise<'ok' | 'stale' | 'programme_taken'>;
  /** The tenant's rules (those named, those of the programmes named, or all), by name. */
  rules(
    tenantId: string,
    filter?: { readonly ids?: readonly string[]; readonly programmeIds?: readonly string[] },
  ): Promise<readonly GradRule[]>;
  /** Publish a version (taken: its number or its intake year is the rule's already). */
  publish(v: RuleVersion): Promise<'ok' | 'taken'>;
  /** The versions of these rules, by rule and number. */
  versions(tenantId: string, ruleIds: readonly string[]): Promise<readonly RuleVersion[]>;
  /** Keep a scenario: new (`expected` 0) or at revision `expected` (false: stale, or not allowed). */
  saveScenario(s: Scenario, expected: number): Promise<boolean>;
  /** Delete a scenario at revision `expected` (false: none, stale, or not allowed). */
  deleteScenario(tenantId: string, id: string, expected: number): Promise<boolean>;
  /** A learner's scenarios the person may read, newest first. */
  scenarios(tenantId: string, personId: string): Promise<readonly Scenario[]>;
  /** Keep an issued transcript, at the place in the status list CredentialStore.takePlace gave it in this unit of work. */
  issue(t: Transcript): Promise<void>;
  /**
   * Revoke a transcript not yet revoked, naming the one that replaces it, if any (false: none, revoked already, or not
   * allowed).
   */
  revokeTranscript(tenantId: string, id: string, r: Revocation, supersededBy: string | null): Promise<boolean>;
  /**
   * The transcripts the person may read (of a learner, those named, or of a programme), newest first; one emptied by an
   * erasure is no one's to read.
   */
  transcripts(
    tenantId: string,
    filter: { readonly personId?: string; readonly ids?: readonly string[]; readonly programmeId?: string },
  ): Promise<readonly Transcript[]>;
  /**
   * The signed-in person's own transcripts, of every institution, also one they left (for life in My learning,
   * docs/adr/102), newest first; one emptied by an erasure is no one's to read.
   */
  mineTranscripts(): Promise<readonly Transcript[]>;
}
