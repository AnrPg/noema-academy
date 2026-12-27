/**
 * Single sign-on and children's sign-in (plan S1-SSO, docs/adr/079).
 *
 *  · SsoStore: a tenant's SSO connections and their e-mail domains, the SCIM tokens of a connection, the children's
 *    sign-in cards and the classes' sign-in pages. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the
 *    person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and the functions of
 *    cloud/sql/institutions/045_sso_roster.sql decide: a tenant's managers keep its connections and tokens; a class's
 *    teachers and the managers keep its cards. Three questions come from callers who are nobody yet, and are answered by
 *    the database's own functions (security definer): which connection an e-mail's domain goes to (routeDomain), which
 *    SCIM token a bearer is (scimToken), and a child's sign-in (signInPage, childSignIn: the check, the lock and the
 *    class's pause in one statement). Memory: src/adapters/memory/sso.ts; Postgres: src/adapters/postgres/sso.ts.
 *    Contract: src/ports/contract/sso.contract.ts.
 *  · AuthAdmin: Supabase Auth's (GoTrue's) admin API, with the service key, which only noema-api holds: accounts for people
 *    a roster or SCIM brings, a session for a child who signed in with a card, and the SAML providers. GoTrue:
 *    src/adapters/supabase/auth-admin.ts; tests: src/adapters/memory/auth-admin.ts.
 *  · SecretBox: seals a secret a tenant gives (an OIDC client secret, a roster source's key) with the server's key
 *    (NOEMA_SECRETS_KEY), so the database never holds it in the clear. src/adapters/crypto/secret-box.ts.
 */
import type { ChildCredential, ChildSignInOutcome, ClassSignIn, ScimToken, SsoConnection, SsoKind } from '../contracts/sso.ts';

export interface DomainRoute {
  readonly tenantId: string;
  readonly connectionId: string;
  readonly kind: SsoKind;
  /** GoTrue's SAML provider id (kind saml) */
  readonly providerId: string | null;
}

/** A child's card on a class's page: a reference (not the person's id), the name and whether it is locked now. */
export interface PageCard {
  readonly card: string;
  readonly cardName: string;
  readonly locked: boolean;
}

export interface SignInPage {
  readonly tenantId: string;
  readonly classId: string;
  readonly classTitle: string;
  readonly pausedUntil: number | null;
  readonly cards: readonly PageCard[];
}

export type ChildSignInAttempt = (
  | { readonly code: string; readonly card: string; readonly pictures: readonly number[] }
  | { readonly code: string; readonly qrSecret: string }
) & {
  /** a hash of the address the try comes from (clientKey): its own wrong tries are counted (phase-4 review S1-19) */
  readonly client: string;
};

export interface SsoStore {
  /* ── connections ─────────────────────────────────────────────────────────────────────────────────────────────── */
  connections(tenantId: string): Promise<readonly SsoConnection[]>;
  connection(tenantId: string, id: string): Promise<SsoConnection | null>;
  /**
   * Keep a new connection (expected 0) or a changed one at revision `expected`; false: moved on or not allowed. Throws
   * input.constraint rule domain_taken when a verified domain is another tenant's already.
   */
  saveConnection(c: SsoConnection, expected: number): Promise<boolean>;
  /** The active connection a verified domain routes to (anyone may ask; null: none). */
  routeDomain(domain: string): Promise<DomainRoute | null>;

  /* ── SCIM tokens ─────────────────────────────────────────────────────────────────────────────────────────────── */
  addScimToken(t: ScimToken): Promise<void>;
  /** The connection's tokens, newest first (revoked ones too). */
  scimTokens(tenantId: string, connectionId: string): Promise<readonly ScimToken[]>;
  /** Revoke every live token of a connection; how many. */
  revokeScimTokens(tenantId: string, connectionId: string, at: number): Promise<number>;
  /** The live token with this hash, of an active connection, marked used at `at` (anyone may ask; null: none). */
  scimToken(hash: string, at: number): Promise<ScimToken | null>;

  /* ── children's sign-in ──────────────────────────────────────────────────────────────────────────────────────── */
  classSignIn(tenantId: string, classId: string): Promise<ClassSignIn | null>;
  /** Keep a class's page; false when the class has one already (or a code is taken: try another). */
  createClassSignIn(c: ClassSignIn): Promise<boolean>;
  /** A class's cards (active ones), by card name. */
  childCredentials(tenantId: string, classId: string): Promise<readonly ChildCredential[]>;
  /** Keep a child's card in a class (a new one, or a reset one with version + 1); refused unless allowed. */
  saveChildCredential(c: ChildCredential): Promise<void>;
  /** A class's page by its code (anyone may ask; null: no such code). */
  signInPage(code: string, now: number): Promise<SignInPage | null>;
  /** A child signs in with a picture code or a QR card: checked, counted and locked in one step (anyone may ask). */
  childSignIn(a: ChildSignInAttempt, now: number): Promise<ChildSignInOutcome>;
  /**
   * A teacher of the class or a manager lets the children in again (phase-4 review S1-19): the card's wrong codes and
   * lock and every client's count on it are cleared, and the class's page resumes for every client. False: no such
   * active card; refused unless allowed.
   */
  unlockChildCredential(tenantId: string, classId: string, personId: string, now: number): Promise<boolean>;
}

/** A session of Supabase Auth, as its token endpoint gives it. */
export interface AuthSessionTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** epoch ms */
  readonly expiresAt: number;
}

/** The account of an address, and what tells whose it is (phase-5 review S1-13). */
export interface AccountFound {
  readonly personId: string;
  /** made now */
  readonly created: boolean;
  /** what made it (the origin given when it was made), null: made otherwise (a sign-up, an invitation, an SSO sign-in) */
  readonly origin: string | null;
  /** how it signs in: its identities' providers (`email` for an address and password or a magic link, `google`, `azure`, `sso:<provider id>` …) */
  readonly providers: readonly string[];
}

export interface AuthAdmin {
  /**
   * The account of an e-mail address: found, or made with the address confirmed (no mail is sent). The same address
   * gives the same account every time; Supabase links a Google or Microsoft sign-in with that verified address to it.
   */
  ensureAccount(a: {
    readonly email: string;
    readonly name: string;
    /** what made it, kept with an account made now (app_metadata.noema_origin), e.g. `lti:<tenant>` (phase-5 review S1-13) */
    readonly origin?: string;
  }): Promise<AccountFound>;
  /** A session for an account (a child who signed in with a card): a one-time link made and redeemed at once. */
  session(personId: string): Promise<AuthSessionTokens>;
  /** The sign-in providers the server has switched on (GoTrue's settings: google, azure, sso, oidc …). */
  providers(): Promise<readonly string[]>;
  /** Register or update a SAML provider for these domains; its id. */
  registerSaml(p: {
    readonly providerId: string | null;
    readonly metadataUrl: string | null;
    readonly metadataXml: string | null;
    readonly domains: readonly string[];
  }): Promise<string>;
}

export interface SecretBox {
  seal(secret: string): Promise<string>;
  /** null: not sealed with this server's key */
  open(sealed: string): Promise<string | null>;
}

/**
 * A sign-in provider's metadata document (a SAML one as text, an OpenID one as JSON) by its https address, through the
 * server's pinned fetch (public addresses only, a size cap): null when it does not answer, answers no 200, or is too long.
 */
export interface MetadataReader {
  read(url: string): Promise<string | null>;
}
