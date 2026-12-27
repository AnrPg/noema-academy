/**
 * CredentialStore (plan C1-CRED, docs/adr/104, 105): micro-credentials, the credentials issued, the awards of
 * micro-credentials and wallet offers. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named
 * there; row-level security (TABLE_POLICIES in src/contracts/authz.ts, cloud/sql/institutions/066_credentials.sql)
 * decides: every member reads the micro-credentials; the office or a role that manages enrolments in the unit defines
 * them, awards them, issues and revokes credentials; a holder (also after leaving), their guardians and that staff read
 * credentials and awards; a holder or the office makes a wallet offer. A credential never changes but for its revocation,
 * once.
 *
 * The last six methods answer nobody (wallets, verifiers, the public check page) through 066's security-definer
 * functions, whoever the unit of work names: only what a stranger may know.
 */
import type {
  Award,
  Credential,
  MicroCredential,
  PublicFacts,
  RedeemedOffer,
  Revocation,
  WalletConfiguration,
  WalletOffer,
} from '../contracts/credentials.ts';

export type OfferTaken =
  | { readonly ok: true; readonly offerId: string; readonly tenantId: string; readonly configurations: readonly WalletConfiguration[] }
  | { readonly ok: false; readonly reason: 'invalid' | 'tx_needed' | 'tx_unexpected' | 'tx_code' };

export interface PeekedOffer {
  readonly tenantId: string;
  readonly configurations: readonly WalletConfiguration[];
  readonly txCode: boolean;
  readonly expiresAt: number;
}

/** What anyone may know of an institution that has issued: its name, and its time zone and country (the day a PDF prints). */
export interface IssuerFacts {
  readonly name: string;
  /** its own setting (null: none set, the country's default applies) */
  readonly timeZone: string | null;
  readonly country: string;
}

/** A micro-credential the worker sweeps, as the person who defined it last (phase-5 review S1-05). */
export interface DueSweep {
  readonly tenantId: string;
  readonly microId: string;
  readonly updatedBy: string;
}

/** The worker's (no person's) micro-credentials awarded automatically (auto, review). */
export interface MicroSweepDue {
  /**
   * The active ones of active tenants whose daily sweep is due (never swept, or longer ago than `every`), claimed: marked
   * swept now, so another replica does not take them (inst.cred_sweep_claim); the oldest first, at most `limit` (≤ 200).
   */
  claim(now: number, every: number, limit: number): Promise<readonly DueSweep[]>;
  /** A tenant's active ones, to sweep for the learners an event names (inst.cred_sweep_micros). */
  micros(tenantId: string): Promise<readonly DueSweep[]>;
}

export interface CredentialStore {
  /** Keep a micro-credential: new (`expected` 0) or at revision `expected` (false: stale, or not allowed). */
  saveMicro(m: MicroCredential, expected: number): Promise<boolean>;
  /** The tenant's micro-credentials (those named, or all), by name. */
  micros(tenantId: string, filter?: { readonly ids?: readonly string[] }): Promise<readonly MicroCredential[]>;
  /** Keep an issued credential, at the place in the status list `takePlace` gave it in this unit of work. */
  issue(c: Credential): Promise<void>;
  /**
   * A free place in the tenant's status lists for one credential or transcript (inst.cred_take_place): counted over all
   * of the tenant's credentials and transcripts whoever asks, the first list under three quarters full or a new one, the
   * index at random; the place is held to the end of the unit of work, so no two issues take one place (phase-5 review
   * S1-09, S1-14), and no issue waits for another (review 2 S1-R2-12). Only a member of the tenant asks.
   */
  takePlace(tenantId: string): Promise<{ readonly list: number; readonly index: number }>;
  /**
   * The classes each learner named is or was enrolled in as a learner (inst.cred_learner_classes): ids only, for any
   * member of the tenant, whoever else may read those enrolments; a learner with none is absent (review 2 S1-R2-11).
   */
  learnerClasses(tenantId: string, personIds: readonly string[]): Promise<ReadonlyMap<string, readonly string[]>>;
  /** The credentials the person may read in a tenant (of a holder, those named, of a micro-credential), newest first. */
  credentials(
    tenantId: string,
    filter: { readonly personId?: string; readonly ids?: readonly string[]; readonly microId?: string; readonly limit?: number },
  ): Promise<readonly Credential[]>;
  /** The person's own credentials in every institution, also those they have left, newest first. */
  mine(): Promise<readonly Credential[]>;
  /** Revoke a credential not yet revoked (false: none, revoked already, or not allowed). */
  revoke(tenantId: string, id: string, r: Revocation): Promise<boolean>;
  /**
   * For each micro-credential named: how many credentials were issued for it and how many awards wait for review, of
   * those the person may read, counted by the store (phase-5 review S1-10); only the micro-credentials they may read, by id.
   */
  microCounts(
    tenantId: string,
    microIds: readonly string[],
  ): Promise<readonly { readonly microId: string; readonly issued: number; readonly held: number }[]>;
  /** Keep an award: new (`expected` 0) or at revision `expected` (false: stale, an open award exists, or not allowed). */
  saveAward(a: Award, expected: number): Promise<boolean>;
  /** The awards the person may read (of a micro-credential, of a learner, those named), newest first. */
  awards(
    tenantId: string,
    filter: { readonly microId?: string; readonly personId?: string; readonly ids?: readonly string[] },
  ): Promise<readonly Award[]>;
  /** Keep a wallet offer. */
  addOffer(o: WalletOffer): Promise<void>;
  /** The offers the person may read (of a credential, those named), newest first. */
  offers(tenantId: string, filter: { readonly credentialId?: string; readonly ids?: readonly string[] }): Promise<readonly WalletOffer[]>;

  /* as nobody */
  /** A credential (cr_…) or transcript (tr_…) for the public check page, or null. */
  publicFacts(id: string): Promise<PublicFacts | null>;
  /** The issuer's public name, once it has issued a credential (null: no such issuer). */
  issuer(tenantId: string): Promise<IssuerFacts | null>;
  /** The revoked indexes of a status list (null: the issuer has no such list). */
  revokedIndexes(tenantId: string, list: number): Promise<readonly number[] | null>;
  /** A wallet fetching an offer: the offer of a pre-authorized code (its SHA-256) while it waits (null: none). */
  peekOffer(codeHash: string, now: number): Promise<PeekedOffer | null>;
  /**
   * The token endpoint of a tenant: a pre-authorized code's SHA-256 (and a transaction code's) for its offer, once; an
   * offer of another tenant is not touched (phase-5 review S1-16).
   */
  takeOffer(tenantId: string, codeHash: string, txCodeHash: string | null, now: number, maxAttempts: number): Promise<OfferTaken>;
  /** The credential endpoint: an offer whose token is fresh issues its copy to the holder, once (null: not so). */
  redeemOffer(offerId: string, holder: string, now: number, tokenTtlMs: number): Promise<RedeemedOffer | null>;
}
