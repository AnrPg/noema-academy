/**
 * Certificates, verifiable credentials, micro-credentials, wallet offers and revocation (plan C1-CRED, docs/adr/104,
 * 105), context C10: shared by the operations' schemas, the CredentialStore port and its adapters, and the credentials
 * feature.
 *
 *  · A micro-credential (`mc_…`) is defined by the office from learning outcomes, from a course (a module) or from a
 *    Roadmap: its criteria are outcomes reached (from the gradebook's entries tagged with the outcome and the approved
 *    exam diagnoses) and courses completed (with a grade at least). It is awarded by hand, held for a person to confirm
 *    (review), or issued as soon as its criteria are met (auto); each award is logged (`aw_…`).
 *  · A credential (`cr_…`) is what was issued to a learner: a certificate (of a course, a programme or an achievement
 *    the office names) or a micro-credential. Every credential is an Open Badges 3.0 OpenBadgeCredential (a W3C
 *    Verifiable Credential 2.0), signed by the institution's key (the Signer port, Ed25519) twice — with an embedded
 *    Data Integrity proof (eddsa-jcs-2022) and as a VC-JWT —, has a place in the institution's Bitstring Status List,
 *    and may also be printed as a PDF with a QR code to the public check page and mapped to the European Learning Model
 *    (EDC). Its id is the code printed on the certificate.
 *  · A wallet offer (`of_…`) is OpenID for Verifiable Credential Issuance 1.0's pre-authorized code flow: a short-lived,
 *    single-use code (kept as its SHA-256 only), optionally with a transaction code; the wallet's key proof binds the
 *    copy it gets to the holder's key.
 *  · Revoking sets the credential's bit in the status list (never undone, as the Bitstring Status List says of the
 *    purpose `revocation`); the list is served with a time to live of one minute, so every verifier sees it within five.
 */
import type { TranscriptLanguage } from './graduation.ts';

export const CRED_ID = Object.freeze({
  micro: '^mc_[A-Za-z0-9_-]{6,64}$',
  credential: '^cr_[A-Za-z0-9_-]{16,64}$',
  award: '^aw_[A-Za-z0-9_-]{6,64}$',
  offer: '^of_[A-Za-z0-9_-]{16,64}$',
});

export const CRED_LIMITS = Object.freeze({
  maxName: 200,
  maxDescription: 2000,
  maxCriteriaText: 2000,
  maxCriteria: 40,
  maxSubjects: 20,
  /** credentials issued (or awards decided) in one call */
  maxBatch: 100,
  /** learners weighed in one look at a micro-credential's candidates */
  /** the learners one call weighs (candidates) or sweeps, then `next` (phase-5 review S1-10) */
  pageSize: 100,
  /** the automatic sweep of a micro-credential (auto, review): once a day, and for a learner an event names (S1-05) */
  sweepEveryMs: 86_400_000,
  maxNote: 500,
  maxEcts: 720,
  /** a credential checked by its file (the PDF, the JSON or the JWT): base64 in a body a stranger sends, under 1 MiB */
  maxFileBytes: 700_000,
  /** a wallet offer's pre-authorized code lives ten minutes, the access token five, a c_nonce five */
  offerTtlMs: 600_000,
  tokenTtlMs: 300_000,
  nonceTtlMs: 300_000,
  /** a key proof's iat may be this far from the server's clock */
  proofSkewMs: 300_000,
  txCodeLength: 6,
  /** wrong transaction codes before the offer stops answering */
  maxTxAttempts: 5,
  /** the bodies a wallet posts: a token request (a code and a transaction code), a credential request (a key proof) */
  maxTokenBodyBytes: 8 * 1024,
  maxCredentialBodyBytes: 64 * 1024,
  /** the entries of one status list (the Bitstring Status List's minimum, 16 KiB) */
  statusListSize: 131_072,
  /** the status list's ttl and its HTTP max-age: a revocation is seen within revocationVisibleMs */
  statusTtlMs: 60_000,
  revocationVisibleMs: 300_000,
});

/** Where a micro-credential's criteria came from (the definition's view A, B or C). */
export type MicroSource =
  | { readonly kind: 'outcomes' }
  | { readonly kind: 'course'; readonly courseId: string }
  | { readonly kind: 'roadmap'; readonly roadmapId: string; readonly subjects: readonly string[] };
export const MICRO_SOURCES = ['outcomes', 'course', 'roadmap'] as const;

/** An outcome is reached at `mastered` (or at least `developing`); a course is completed (with a grade at least `minGrade`). */
export type Criterion =
  | { readonly kind: 'outcome'; readonly outcomeId: string; readonly min: 'mastered' | 'developing' }
  | { readonly kind: 'course'; readonly courseId: string; readonly minGrade?: string; readonly scale?: string };

/** manual: a person awards; review: met learners are held for a person to confirm; auto: issued once met */
export const AWARD_MODES = ['manual', 'review', 'auto'] as const;
export type AwardMode = (typeof AWARD_MODES)[number];

export const CREDENTIAL_FORMATS = ['pdf', 'ob3', 'edc'] as const;
export type CredentialFormat = (typeof CREDENTIAL_FORMATS)[number];
/** The languages a credential is issued in (its printed words and its achievement's language). */
export type CredentialLanguage = TranscriptLanguage;

export interface MicroCredential {
  readonly id: string;
  readonly tenantId: string;
  /** the unit that keeps it (null: the institution's) */
  readonly unitId: string | null;
  readonly name: string;
  readonly description: string;
  readonly source: MicroSource;
  readonly criteria: readonly Criterion[];
  readonly awardMode: AwardMode;
  readonly ects: number | null;
  /** the European Qualifications Framework level (1–8), when it has one */
  readonly eqfLevel: number | null;
  readonly language: CredentialLanguage;
  /** what an award issues: the digital credential always; the PDF and the EDC mapping when named */
  readonly formats: readonly CredentialFormat[];
  readonly status: 'active' | 'retired';
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** OB3's AchievementType values this app issues */
export const ACHIEVEMENT_TYPES = ['Certificate', 'MicroCredential', 'Course', 'Degree', 'Achievement'] as const;
export type AchievementType = (typeof ACHIEVEMENT_TYPES)[number];

/** What was achieved, as the credential says it (frozen at issue). */
export interface Achievement {
  readonly name: string;
  readonly description: string;
  /** the criteria in words (OB3 Criteria.narrative) */
  readonly criteria: string;
  readonly type: AchievementType;
  readonly ects: number | null;
  readonly eqfLevel: number | null;
  /** the learning outcomes it shows (OB3 alignment; EDC learningOutcome) */
  readonly outcomes: readonly { readonly id: string; readonly code: string | null; readonly text: string }[];
  readonly microId: string | null;
  readonly courseId: string | null;
  readonly programmeId: string | null;
}

export const CREDENTIAL_KINDS = ['certificate', 'micro'] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export const REVOKE_REASONS = ['issued_in_error', 'misconduct', 'replaced', 'withdrawn', 'other'] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

/** The words a certificate prints, by key (`inst.cred.certificate.<key>` in i18n/inst-cred), kept with it. */
export const CERTIFICATE_WORDS = [
  'title',
  'title_micro',
  'awarded_to',
  'for',
  'issued',
  'valid_until',
  'ects',
  'level',
  'outcomes',
  'signed',
  'check',
  'code',
  'preview',
] as const;
export type CertificateWord = (typeof CERTIFICATE_WORDS)[number];

export interface Revocation {
  readonly at: number;
  readonly by: string;
  readonly reason: RevokeReason;
  readonly note: string;
}

export interface Credential {
  readonly id: string;
  readonly tenantId: string;
  /** the unit that issued it (a micro-credential's, a course's or a programme's; null: the institution's) */
  readonly unitId: string | null;
  readonly personId: string;
  /** the holder's name as printed (the public page shows only their initials, or says whether a name given matches) */
  readonly holderName: string;
  readonly kind: CredentialKind;
  readonly achievement: Achievement;
  readonly language: CredentialLanguage;
  readonly formats: readonly CredentialFormat[];
  /** the status list (1, 2 …) and the index in it */
  readonly statusList: number;
  readonly statusIndex: number;
  readonly validFrom: number;
  readonly validUntil: number | null;
  /** the OpenBadgeCredential with its Data Integrity proof (eddsa-jcs-2022) */
  readonly vc: Readonly<Record<string, unknown>>;
  /** the same credential as a VC-JWT (compact JWS, EdDSA) */
  readonly jwt: string;
  /** the European Learning Model mapping (unsigned: an EDC issuer seals it), when asked for */
  readonly edc: Readonly<Record<string, unknown>> | null;
  /** the printed words (when a PDF is issued) and the PDF's SHA-256 (hex) */
  readonly words: Readonly<Record<CertificateWord, string>> | null;
  readonly pdfDigest: string | null;
  readonly kid: string;
  readonly awardId: string | null;
  readonly issuedBy: string;
  readonly issuedAt: number;
  readonly revoked: Revocation | null;
}

/** What a criterion found for one learner, and why. */
export type Evidence =
  | {
      readonly source: 'gradebook';
      readonly classId: string;
      readonly entries: number;
      /** the mean of the entries tagged with the outcome, in basis points, against the class's mastery threshold */
      readonly mean: number;
      readonly mastery: number;
    }
  | { readonly source: 'exam'; readonly examId: string; readonly state: 'mastered' | 'developing' | 'not_yet' | 'no_evidence' }
  | { readonly source: 'course'; readonly completed: boolean; readonly grade: string | null; readonly scale: string | null };

export interface CriterionResult {
  readonly index: number;
  readonly criterion: Criterion;
  readonly met: boolean;
  /** an outcome's best state; a course's: mastered when met */
  readonly state: 'mastered' | 'developing' | 'not_yet' | 'no_evidence';
  readonly evidence: readonly Evidence[];
}

export const AWARD_STATES = ['held', 'issued', 'declined'] as const;
export type AwardState = (typeof AWARD_STATES)[number];

/** An award of a micro-credential to a learner: held for review, issued (with its credential), or declined. */
export interface Award {
  readonly id: string;
  readonly tenantId: string;
  readonly microId: string;
  readonly unitId: string | null;
  readonly personId: string;
  readonly state: AwardState;
  /** how it came: a person's award, the automatic one, or held by the automatic one for review */
  readonly by: 'person' | 'auto';
  readonly results: readonly CriterionResult[];
  readonly credentialId: string | null;
  readonly note: string;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly decidedBy: string | null;
  readonly decidedAt: number | null;
  readonly revision: number;
}

/** The credential configurations a wallet may ask for (OID4VCI 1.0 credential_configurations_supported). */
export const WALLET_CONFIGURATIONS = ['OpenBadgeCredential_ldp_vc', 'OpenBadgeCredential_jwt_vc_json'] as const;
export type WalletConfiguration = (typeof WALLET_CONFIGURATIONS)[number];

export const OFFER_STATES = ['offered', 'token', 'issued'] as const;
export type OfferState = (typeof OFFER_STATES)[number];

export interface WalletOffer {
  readonly id: string;
  readonly tenantId: string;
  readonly credentialId: string;
  readonly personId: string;
  /** SHA-256 (hex) of the pre-authorized code and of the transaction code (null: none asked) */
  readonly codeHash: string;
  readonly txCodeHash: string | null;
  readonly configurations: readonly WalletConfiguration[];
  readonly createdBy: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly state: OfferState;
  readonly tokenAt: number | null;
  readonly issuedAt: number | null;
  /** the holder's key the copy was bound to (did:jwk or did:key) */
  readonly holder: string | null;
  readonly attempts: number;
}

/** What the public check page may know of a credential or a transcript (read as nobody). */
export interface PublicFacts {
  readonly kind: 'credential' | 'transcript';
  readonly id: string;
  readonly tenantId: string;
  readonly issuer: string;
  readonly title: string;
  readonly holderName: string;
  readonly issuedAt: number;
  readonly validFrom: number;
  readonly validUntil: number | null;
  readonly revokedAt: number | null;
  readonly revokeReason: RevokeReason | null;
  /** a revoked transcript: the transcript that replaces it (null: none named, or a credential) */
  readonly supersededBy: string | null;
  /** a credential's signed OpenBadgeCredential, checked again; a transcript's digest and signature */
  readonly vc: Readonly<Record<string, unknown>> | null;
  readonly transcript: { readonly digest: string; readonly kid: string; readonly value: string } | null;
  readonly pdfDigest: string | null;
}

/** What an offer redeemed at the credential endpoint gives: the credential to copy for the holder. */
export interface RedeemedOffer {
  readonly offerId: string;
  readonly tenantId: string;
  readonly credentialId: string;
  readonly vc: Readonly<Record<string, unknown>>;
  readonly configurations: readonly WalletConfiguration[];
}

/** Why an operation of C1-CRED is refused (input.constraint with params.rule; words: `inst.cred.problem.<rule>`). */
export const CRED_RULES = [
  'no_signing_key',
  'micro_unknown',
  'micro_retired',
  'criteria_empty',
  'outcome_unknown',
  'course_unknown',
  'programme_unknown',
  'grade_not_in_scale',
  'roadmap_subjects',
  'criteria_not_met',
  'already_awarded',
  'not_a_learner',
  'award_decided',
  'already_revoked',
  'revoked',
  'expired',
  'credential_unknown',
  'file_unreadable',
  'achievement_needed',
  'grades_unreadable',
] as const;
export type CredRefusal = (typeof CRED_RULES)[number];

/** The public addresses (noema-api), outside the operation registry: wallets, verifiers and the status list. */
export const CRED_PREFIX = '/cred/v1';
export const CRED_PATHS = Object.freeze({
  /** the issuer: …/issuers/<tenantId> (its profile and keys), /jwks, /token, /nonce, /credential, /offers/<offerId> */
  issuers: `${CRED_PREFIX}/issuers`,
  /** a status list: …/status/<tenantId>/<list> */
  status: `${CRED_PREFIX}/status`,
});
export const WELL_KNOWN = Object.freeze({
  issuer: '/.well-known/openid-credential-issuer',
  authorizationServer: '/.well-known/oauth-authorization-server',
});

/** The JSON-LD contexts an OpenBadgeCredential names (VC 2.0, OB 3.0.3) */
export const VC_CONTEXT = 'https://www.w3.org/ns/credentials/v2';
export const OB_CONTEXT = 'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json';
export const OB_SCHEMA = 'https://purl.imsglobal.org/spec/ob/v3p0/schema/json/ob_v3p0_achievementcredential_schema.json';
export const PRE_AUTHORIZED_GRANT = 'urn:ietf:params:oauth:grant-type:pre-authorized_code';
