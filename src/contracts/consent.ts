/**
 * Consent and the data processing agreement (plan I1-CONS, docs/adr/023; GDPR art. 6–8 and 28), shared by the
 * operations' schemas, the ConsentStore port and its adapters, and the identity and compliance features.
 *
 *  · A consent is for one purpose and one version of its text, given by the learner or, while they are under the age of
 *    consent, by a guardian (a person in a guardian_of relation to them). Withdrawing it stops the processing for that
 *    purpose from the next event on (`withConsent` in src/features/identity/application/consent.ts).
 *  · Who is under the age of consent is marked by the tenant's managers or a guardian, with an optional date the learner
 *    comes of age; no birth date is stored (data minimisation; the coordinator's choice, 2026-12-23).
 *  · A tenant's owner signs the DPA, version by version.
 */

/** What a learner (or their guardian) consents to, one by one. */
export const CONSENT_PURPOSES = [
  // the institution sees and processes the learner's learning activity (shared view, progress, class insight)
  'learning_data',
  // AI agents and the tutor act on the learner's data
  'ai_features',
  // messages to the learner or guardian by e-mail or push
  'communications',
  // photos, audio and video of the learner (submissions, lessons)
  'media',
  // anonymised analysis to improve the content
  'research',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** A version of a consent or DPA text: its id and date, e.g. learning_data@2026-12-23. */
export const TEXT_VERSION_PATTERN = '^[a-z0-9_.-]{1,48}@[0-9]{4}-[0-9]{2}-[0-9]{2}$';
/**
 * The version of the data processing agreement in force (docs/compliance/DPA.md, its **Version:** line). A tenant's
 * owner signs this version; a learner is admitted only once it is signed (inst.dpa_version() in 005_consent.sql says the
 * same; tests/compliance_file.py checks the three agree). A new text gets a new date here, in the SQL and in DPA.md.
 */
export const DPA_VERSION = 'dpa@2026-12-23';
/**
 * The SHA-256 of the text of DPA_VERSION (docs/compliance/DPA.md, byte for byte), kept with every signature so the
 * record names the very text signed (phase-2 review S1-30). src/contracts/contracts.test.ts checks the file still has
 * it: a changed text is a new version.
 */
export const DPA_TEXT_SHA256 = '42848195a36808132ee7695bb5454d279b351f36efd8c2c343ab985c8eee1983';

/** A calendar day, YYYY-MM-DD. */
export const DAY_PATTERN = '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';

/**
 * The age of consent for online services per country (GDPR art. 8 and the national laws; 16 where a country set none).
 * The tenant's country picks it (consent.age_threshold in the settings catalogue, Greece 15).
 */
export const CONSENT_AGE: Readonly<Record<string, number>> = Object.freeze({
  AT: 14,
  BE: 13,
  BG: 14,
  CY: 14,
  CZ: 15,
  DE: 16,
  DK: 13,
  EE: 13,
  ES: 14,
  FI: 13,
  FR: 15,
  GB: 13,
  GR: 15,
  HR: 16,
  HU: 16,
  IE: 16,
  IT: 14,
  LT: 14,
  LU: 16,
  LV: 13,
  MT: 13,
  NL: 16,
  NO: 13,
  PL: 16,
  PT: 13,
  RO: 16,
  SE: 13,
  SI: 15,
  SK: 16,
});
export const consentAge = (country: string): number => CONSENT_AGE[country.toUpperCase()] ?? 16;

export interface Consent {
  readonly id: string;
  readonly tenantId: string;
  /** the learner it is about */
  readonly subjectId: string;
  readonly purpose: ConsentPurpose;
  readonly textVersion: string;
  /** self: the learner gave it; guardian: a guardian did, for a learner under the age of consent */
  readonly basis: 'self' | 'guardian';
  readonly givenBy: string;
  readonly status: 'given' | 'withdrawn';
  /** epoch ms */
  readonly givenAt: number;
  readonly withdrawnBy: string | null;
  readonly withdrawnAt: number | null;
}

/** A learner marked as under the age of consent in a tenant (until `adultOn`, when given). */
export interface UnderAge {
  readonly tenantId: string;
  readonly personId: string;
  /** YYYY-MM-DD: from this day the learner consents for themselves; null: until a manager or guardian lifts it */
  readonly adultOn: string | null;
  readonly markedBy: string;
  readonly markedAt: number;
}

/** A request that a guardian consent for a learner. */
export interface GuardianRequest {
  readonly id: string;
  readonly tenantId: string;
  readonly subjectId: string;
  readonly guardianId: string;
  readonly purposes: readonly ConsentPurpose[];
  readonly requestedBy: string;
  readonly requestedAt: number;
}

/** A tenant's signature of one version of the DPA. */
export interface DpaSignature {
  readonly tenantId: string;
  readonly textVersion: string;
  readonly signedBy: string;
  /** the signer's name and role as written on the agreement (never in events) */
  readonly signerName: string;
  readonly signerRole: string;
  readonly signedAt: number;
  /** the SHA-256 of the text signed (DPA_TEXT_SHA256 of its version; absent on signatures made before it was kept) */
  readonly textSha256?: string;
}

/** Whether a marked learner is still under the age of consent on `today` (YYYY-MM-DD). */
export const underAgeOn = (u: UnderAge | null, today: string): boolean => !!u && (u.adultOn === null || u.adultOn > today);

/** The consent in force for each purpose: the newest given one (a withdrawal ends it). */
export function currentConsents(all: readonly Consent[]): ReadonlyMap<ConsentPurpose, Consent> {
  const out = new Map<ConsentPurpose, Consent>();
  for (const c of [...all].sort((a, b) => a.givenAt - b.givenAt || a.id.localeCompare(b.id))) out.set(c.purpose, c);
  for (const [p, c] of out) if (c.status !== 'given') out.delete(p);
  return out;
}
