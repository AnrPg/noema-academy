/**
 * Single sign-on for a school's accounts and children's sign-in without a password (plan S1-SSO, docs/adr/079), shared
 * by the operations' schemas (catalog/sso.ts), the SsoStore port and its adapters, and the identity feature.
 *
 *  · An SSO connection of a tenant: Google, Microsoft (Entra ID), SAML 2.0 or OpenID Connect. Supabase Auth (GoTrue)
 *    signs the person in; the app keeps which e-mail domains go to which connection, checks the provider's metadata
 *    (iam.test_sso), registers a SAML provider with GoTrue's admin API, and provisions people through SCIM 2.0 or a
 *    roster source. A domain routes sign-ins only once the tenant proved it owns it (a DNS TXT record, as ADR 076's own
 *    domain), and never a public mail domain.
 *  · A SCIM token of a connection: shown once, kept as its SHA-256; a SCIM call acts as the manager who made it.
 *  · Children's sign-in: per class a sign-in code (the class's page, a poster on the wall), per child a picture code (a
 *    few of PICTURES in order) and a QR card (a 128-bit secret). Both are rotated by iam.reset_child_credential; a wrong
 *    picture code locks that child's card for a while (CHILD_LIMITS), and many wrong tries pause the class's page.
 */
import { sha256Hex } from '../kernel/bytes.ts';
import { INVITE_ALPHABET } from './enrolment.ts';

export const SSO_KINDS = ['google', 'microsoft', 'saml', 'oidc'] as const;
export type SsoKind = (typeof SSO_KINDS)[number];
/** the GoTrue provider of each kind (google and azure are GoTrue's external providers; saml its SSO; oidc a custom one) */
export const GOTRUE_PROVIDER: Readonly<Record<SsoKind, string>> = Object.freeze({
  google: 'google',
  microsoft: 'azure',
  saml: 'sso',
  oidc: 'oidc',
});

export const SSO_CONNECTION_ID_PATTERN = '^sso_[A-Za-z0-9_-]{6,64}$';
export const SCIM_TOKEN_ID_PATTERN = '^scim_[A-Za-z0-9_-]{6,64}$';
/** an e-mail domain (lower case, at least one dot, no trailing dot) */
export const EMAIL_DOMAIN_PATTERN = '^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$';
/** a class's sign-in code: the invitation's alphabet (no look-alike characters), 8 characters */
export const CLASS_CODE_PATTERN = `^[${INVITE_ALPHABET}]{8}$`;

/** the roles a person made by SSO or SCIM gets when nothing else says (never owner or admin: those a manager gives) */
export const SSO_ROLES = ['learner', 'teacher', 'staff'] as const;
export type SsoRole = (typeof SSO_ROLES)[number];

/** Public mail domains: nobody's school; never routed to a connection. */
export const PUBLIC_MAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'gmx.de',
  'gmx.net',
  'web.de',
  'yandex.ru',
  'mail.ru',
  'orange.fr',
  'free.fr',
]);

export const SSO_LIMITS = Object.freeze({
  maxConnections: 10,
  maxDomains: 20,
  maxName: 120,
  maxUrl: 2000,
  /** a SAML metadata document pasted in */
  maxMetadataBytes: 200_000,
  maxClientId: 200,
  maxClientSecret: 500,
  /** live SCIM tokens per connection */
  maxScimTokens: 2,
  /** a signing certificate that ends within this many days is a warning of iam.test_sso */
  certificateWarnDays: 30,
});

/** A connection's provider-specific settings (never a secret in the clear: an OIDC client secret is sealed). */
export type SsoSettings =
  | { readonly kind: 'google'; readonly hostedDomain: string | null }
  | { readonly kind: 'microsoft'; readonly tenant: string | null }
  | {
      readonly kind: 'saml';
      readonly metadataUrl: string | null;
      readonly metadataXml: string | null;
      /** GoTrue's id of the SAML provider once registered */
      readonly providerId: string | null;
    }
  | { readonly kind: 'oidc'; readonly issuer: string; readonly clientId: string; readonly secretSealed: string | null };

export interface SsoDomain {
  readonly domain: string;
  /** the TXT record's token (ADR 076's own domain works the same way) */
  readonly token: string;
  readonly verifiedAt: number | null;
}

export type SsoCheckStatus = 'ok' | 'warning' | 'failed';
/** One check of iam.test_sso; `code` names it (its words in i18n/inst-sso, inst.sso.check.<code>). */
export interface SsoCheck {
  readonly code: string;
  readonly status: SsoCheckStatus;
  readonly params?: Readonly<Record<string, string>>;
}
export interface SsoTest {
  readonly at: number;
  readonly ok: boolean;
  readonly checks: readonly SsoCheck[];
}

export interface SsoConnection {
  readonly id: string;
  readonly tenantId: string;
  readonly kind: SsoKind;
  readonly name: string;
  readonly status: 'active' | 'disabled';
  readonly domains: readonly SsoDomain[];
  readonly settings: SsoSettings;
  /** the role of a person the connection or its SCIM makes, when nothing else says */
  readonly defaultRole: SsoRole;
  readonly lastTest: SsoTest | null;
  readonly createdAt: number;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

export interface ScimToken {
  readonly id: string;
  readonly tenantId: string;
  readonly connectionId: string;
  /** SHA-256 (hex) of the token; the token itself is shown once */
  readonly hash: string;
  /** the first characters, to tell tokens apart */
  readonly prefix: string;
  /** the manager a SCIM call acts as */
  readonly createdBy: string;
  readonly createdAt: number;
  readonly lastUsedAt: number | null;
  readonly revokedAt: number | null;
}

/* ── children's sign-in ──────────────────────────────────────────────────────────────────────────────────────────── */

/** The pictures of a picture code, by index (their names in i18n/inst-sso, inst.sso.picture.<name>; the app draws them). */
export const PICTURES = [
  'apple',
  'ball',
  'bird',
  'boat',
  'car',
  'cat',
  'dog',
  'fish',
  'flower',
  'hat',
  'house',
  'kite',
  'moon',
  'star',
  'sun',
  'tree',
] as const;
export type Picture = (typeof PICTURES)[number];

export const CHILD_LIMITS = Object.freeze({
  /** how many pictures a code has: 4 of 16 by default (65 536 codes) */
  minPictures: 3,
  maxPictures: 6,
  defaultPictures: 4,
  /** different clients that got a card's code wrong within classWindowMs before it locks for everyone (S1-R2-03) */
  cardClients: 3,
  /** different clients among the classFailures wrong tries of the window before the page pauses for everyone (S1-R2-03) */
  pageClients: 5,
  /** the first lock; each further lock in a row doubles it, up to maxLockMs */
  lockMs: 15 * 60_000,
  maxLockMs: 24 * 3600_000,
  /** wrong tries on a class's page within classWindowMs before the page pauses for classPauseMs */
  classFailures: 30,
  classWindowMs: 10 * 60_000,
  classPauseMs: 10 * 60_000,
  /**
   * One client's own budget within classWindowMs (phase-4 review S1-19; the client: the address its tries come from):
   * wrong codes on one card, and wrong tries on a class's page. Past it that client alone waits classPauseMs and its tries
   * stop counting; a card's lock (cardClients) and the class's pause (pageClients) need several different clients, so one
   * client never reaches them (S1-R2-03).
   */
  clientCardFailures: 4,
  clientFailures: 29,
  /** the children one call issues cards to */
  maxChildren: 60,
  maxCardName: 40,
});

export const CHILD_CREDENTIAL_KINDS = ['picture', 'qr'] as const;
export type ChildCredentialKind = (typeof CHILD_CREDENTIAL_KINDS)[number];

/** A child's sign-in card in one class: the picture code and the QR secret, kept for the class's teachers to print. */
export interface ChildCredential {
  readonly tenantId: string;
  readonly classId: string;
  readonly personId: string;
  /** the name on the card and on the class's page (a first name and an initial) */
  readonly cardName: string;
  /** the picture code: indexes into PICTURES, in order */
  readonly pictures: readonly number[];
  /** the QR card's secret (base64url, 22 characters: 128 bits) */
  readonly qrSecret: string;
  /** grows by one on every reset (a printed card of an older version no longer signs in) */
  readonly version: number;
  readonly status: 'active' | 'revoked';
  readonly issuedBy: string;
  readonly issuedAt: number;
  /** the card's locks in a row since its last sign-in or a teacher's unlock (each lock lasts twice the one before;
   *  phase-4 review S1-R2-03) */
  readonly failures: number;
  readonly lockedUntil: number | null;
  readonly lastSignInAt: number | null;
}

/** A class's sign-in page: its code and how many wrong tries it saw lately. */
export interface ClassSignIn {
  readonly tenantId: string;
  readonly classId: string;
  readonly code: string;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly failures: number;
  readonly windowStart: number;
  readonly pausedUntil: number | null;
}

export type ChildSignInOutcome =
  | { readonly status: 'ok'; readonly tenantId: string; readonly classId: string; readonly personId: string }
  | { readonly status: 'wrong'; readonly lockedUntil: number | null }
  | { readonly status: 'locked'; readonly lockedUntil: number }
  | { readonly status: 'paused'; readonly pausedUntil: number }
  | { readonly status: 'not_found' };

/** A card locks for everyone (cardClients different clients got it wrong in the window): its locks in a row, and until
 *  when (15 minutes, twice as long with each lock in a row, at most a day; phase-4 review S1-R2-03). */
export function cardLock(locks: number, now: number): { failures: number; lockedUntil: number } {
  const ms = Math.min(CHILD_LIMITS.maxLockMs, CHILD_LIMITS.lockMs * 2 ** Math.min(locks, 20));
  return { failures: locks + 1, lockedUntil: now + ms };
}

/** A wrong try on a class's page: the window's count, and until when the page pauses (null: it does not) — only after
 *  classFailures tries from at least pageClients different clients (`clients`: those with tries in the window, S1-R2-03). */
export function afterClassFailure(c: Pick<ClassSignIn, 'failures' | 'windowStart'>, clients: number, now: number) {
  const fresh = now - c.windowStart >= CHILD_LIMITS.classWindowMs;
  const failures = (fresh ? 0 : c.failures) + 1;
  return {
    failures,
    windowStart: fresh ? now : c.windowStart,
    pausedUntil:
      !fresh && failures >= CHILD_LIMITS.classFailures && clients >= CHILD_LIMITS.pageClients ? now + CHILD_LIMITS.classPauseMs : null,
  };
}

/** A wrong try of one client (CHILD_LIMITS clientCardFailures, clientFailures): its window's count, and until when it waits. */
export function afterClientFailure(
  c: { readonly failures: number; readonly windowStart: number } | undefined,
  budget: number,
  now: number,
): { failures: number; windowStart: number; pausedUntil: number | null } {
  const fresh = !c || now - c.windowStart >= CHILD_LIMITS.classWindowMs;
  const failures = (fresh ? 0 : c.failures) + 1;
  return { failures, windowStart: fresh ? now : c.windowStart, pausedUntil: failures >= budget ? now + CHILD_LIMITS.classPauseMs : null };
}

/** The refusals by a rule of SSO or children's sign-in (error params.rule; words: i18n/inst-sso, inst.sso.problem.<rule>). */
export const SSO_RULES = [
  'domain_public',
  'domain_invalid',
  'domain_taken',
  'too_many_connections',
  'too_many_domains',
  'kind_changed',
  'metadata_missing',
  'secret_unsealable',
  'scim_needs_active',
  'scim_tokens_full',
  'not_in_class',
  'card_name',
  'too_many_cards',
  'locked',
  'paused',
  'wrong_code',
  'erasing',
] as const;
export type SsoRule = (typeof SSO_RULES)[number];

/** A card's reference on its class's page (not the person's id): the first 16 hex digits of SHA-256("<person>:<version>"). */
export const cardRef = (personId: string, version: number): string => sha256Hex(`${personId}:${String(version)}`).slice(0, 16);
/** The key a child's sign-in counts one client's wrong tries by: a hash of its address, never the address (S1-19). */
export const signInClientKey = (address: string): string => sha256Hex(`child-sign-in:${address}`).slice(0, 32);

/** Where a QR card leads: the app's children's sign-in with the class's code and the card's secret. */
export const childSignInPath = (code: string, qrSecret: string): string =>
  `/#/kids?c=${encodeURIComponent(code)}&t=${encodeURIComponent(qrSecret)}`;
