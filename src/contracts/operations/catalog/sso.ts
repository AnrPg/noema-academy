/**
 * Single sign-on and children's sign-in without a password (plan S1-SSO, docs/adr/079), on the server (noema-api),
 * context C1: a tenant's SSO connections (Google, Microsoft, SAML 2.0, OpenID Connect) with the e-mail domains it proved
 * it owns and their SCIM tokens (iam.configure_sso, get_sso_status, test_sso), which connection an address signs in with
 * (iam.find_sso, before anyone is signed in), and the children's cards of a class — a picture code and a QR card each,
 * printable, rotatable — with the class's sign-in page and the sign-in itself (iam.issue_child_credentials,
 * print_login_cards, reset_child_credential, child_sign_in_page, child_sign_in). The tenant's switch `sso` governs them:
 * off, they are refused with the reason switched_off and the data stays.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import {
  CHILD_CREDENTIAL_KINDS,
  CHILD_LIMITS as C,
  CLASS_CODE_PATTERN,
  PICTURES,
  SSO_CONNECTION_ID_PATTERN,
  SSO_KINDS,
  SSO_LIMITS as L,
  SSO_ROLES,
} from '../../sso.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CONNECTION_ID = str({ pattern: SSO_CONNECTION_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const CLASS_CODE = str({ pattern: CLASS_CODE_PATTERN });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const HTTPS = str({ maxLength: L.maxUrl, pattern: '^https://\\S+$' });
const text = (max: number): ReturnType<typeof str> => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const picture = oneOf([...PICTURES]);
const CARD = str({ pattern: '^[0-9a-f]{16}$' });
const STAFF = ['admin', 'teacher'] as const;

const check = obj(
  {
    code: str(),
    status: oneOf(['ok', 'warning', 'failed']),
    params: obj({}, [], { additionalProperties: str() }),
  },
  ['code', 'status'],
);
const domain = obj(
  {
    domain: str(),
    verified: bool(),
    record: obj({ type: oneOf(['TXT']), name: str(), value: str() }, ['type', 'name', 'value']),
    verifiedAt: WHEN,
  },
  ['domain', 'verified', 'record'],
);
const connection = obj(
  {
    id: CONNECTION_ID,
    tenantId: TENANT_ID,
    kind: oneOf([...SSO_KINDS]),
    name: str(),
    status: oneOf(['active', 'disabled']),
    domains: arr(domain),
    defaultRole: oneOf([...SSO_ROLES]),
    provider: str(),
    providerId: str(),
    providerOn: bool(),
    saml: obj({ metadataUrl: str(), metadataGiven: bool() }),
    oidc: obj({ issuer: str(), clientId: str(), secretKept: bool() }, ['issuer', 'clientId', 'secretKept']),
    hostedDomain: str(),
    directoryTenant: str(),
    lastTest: obj({ at: WHEN, ok: bool(), checks: arr(check) }, ['at', 'ok', 'checks']),
    scim: obj(
      {
        url: str(),
        tokens: arr(obj({ prefix: str(), createdAt: WHEN, lastUsedAt: WHEN, revokedAt: WHEN }, ['prefix', 'createdAt'])),
        token: str(),
      },
      ['url', 'tokens'],
    ),
    updatedAt: WHEN,
    revision: int({ minimum: 1 }),
  },
  ['id', 'tenantId', 'kind', 'name', 'status', 'domains', 'defaultRole', 'provider', 'providerOn', 'scim', 'revision'],
);
const card = obj(
  {
    personId: PERSON,
    cardName: str(),
    pictures: arr(picture),
    qrPath: str(),
    version: int({ minimum: 1 }),
    locked: bool(),
    lockedUntil: WHEN,
    lastSignInAt: WHEN,
  },
  ['personId', 'cardName', 'version'],
);

export const SSO_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'iam.configure_sso',
    context: 'C1',
    summary:
      'Add or change a single sign-on connection of a school: Google, Microsoft (Entra ID), SAML 2.0 (its metadata URL or document) or OpenID Connect (issuer, client id, a client secret kept sealed). It names the e-mail domains the school owns (each proved by a DNS TXT record, checked by iam.test_sso; never a public mail service) and the role a person it brings gets. scim issue gives a SCIM 2.0 token once (shown only now) for provisioning from the identity provider; scim revoke ends them. An owner or admin; refused when the revision moved on.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        connectionId: CONNECTION_ID,
        revision: int({ minimum: 1 }),
        kind: oneOf([...SSO_KINDS]),
        name: text(L.maxName),
        status: oneOf(['active', 'disabled']),
        domains: arr(str({ minLength: 4, maxLength: 253 }), { maxItems: L.maxDomains }),
        defaultRole: oneOf([...SSO_ROLES]),
        saml: obj({ metadataUrl: HTTPS, metadataXml: str({ minLength: 1, maxLength: L.maxMetadataBytes }) }),
        oidc: obj(
          {
            issuer: HTTPS,
            clientId: text(L.maxClientId),
            clientSecret: str({ minLength: 1, maxLength: L.maxClientSecret }),
          },
          ['issuer', 'clientId'],
        ),
        google: obj({ hostedDomain: str({ minLength: 4, maxLength: 253 }) }),
        microsoft: obj({ directoryTenant: str({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9.-]+$' }) }),
        scim: oneOf(['issue', 'revoke']),
      },
      ['tenantId', 'kind', 'name'],
    ),
    output: connection,
    errors: ['state.not_found', 'state.stale_revision', 'input.constraint'],
    emits: ['SsoConfigured'],
    idempotent: false,
    expectedRevision: true,
    examples: [
      {
        title: 'Microsoft for the school’s domain',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', kind: 'microsoft', name: 'Microsoft 365', domains: ['lyceum.edu.gr'], defaultRole: 'learner' },
      },
      {
        title: 'A SAML provider with SCIM provisioning',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          kind: 'saml',
          name: 'Our SAML IdP',
          domains: ['lyceum.edu.gr'],
          saml: { metadataUrl: 'https://idp.lyceum.edu.gr/metadata.xml' },
          scim: 'issue',
        },
      },
    ],
    nextActions: ['iam.test_sso', 'iam.get_sso_status'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.get_sso_status',
    context: 'C1',
    summary:
      'A school’s sign-in: each SSO connection with its domains (verified or the DNS record still to add), whether the server has its provider switched on, its last test, and its SCIM address and tokens (their first characters only). An owner or admin.',
    audiences: ['admin', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ tenantId: TENANT_ID, connections: arr(connection), providersOn: arr(str()) }, ['tenantId', 'connections', 'providersOn']),
    errors: ['state.not_found'],
    examples: [{ title: 'How do our people sign in?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['iam.configure_sso', 'iam.test_sso'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.test_sso',
    context: 'C1',
    summary:
      'Test a connection before people rely on it: the server has its provider switched on; a SAML provider’s metadata answers with an entity id, an https sign-in address and a signing certificate that has not ended (a warning 30 days before); an OpenID provider’s discovery names the same issuer and https endpoints; each domain’s TXT record is there (a domain found is verified from now on). A SAML provider is registered with Supabase Auth when it passes. An owner or admin.',
    audiences: ['admin'],
    input: obj({ tenantId: TENANT_ID, connectionId: CONNECTION_ID }, ['tenantId', 'connectionId']),
    output: obj({ connectionId: CONNECTION_ID, ok: bool(), at: WHEN, checks: arr(check), connection }, [
      'connectionId',
      'ok',
      'at',
      'checks',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['SsoTested'],
    idempotent: false,
    examples: [{ title: 'Does our SAML sign-in work?', audience: 'admin', input: { tenantId: 'tn_abc123', connectionId: 'sso_abc123' } }],
    nextActions: ['iam.get_sso_status'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.find_sso',
    anonymous: true,
    context: 'C1',
    summary:
      'Which sign-in an e-mail address uses, before anyone is signed in: the provider of the school that verified its domain (google, azure, a SAML provider’s id, oidc), or none (a password or Google as before). It names no school.',
    audiences: ['public', 'learner', 'teacher', 'admin', 'guardian'],
    input: obj({ email: str({ minLength: 3, maxLength: 320, pattern: '^[^\\s@]+@[^\\s@]+$' }) }, ['email']),
    output: obj({ found: bool(), kind: oneOf([...SSO_KINDS]), provider: str(), providerId: str(), domain: str() }, ['found']),
    sensitiveInput: true,
    examples: [{ title: 'A teacher of a school with Microsoft', audience: 'public', input: { email: 'm.papadopoulou@lyceum.edu.gr' } }],
    runs: 'server',
  }),
  command({
    name: 'iam.issue_child_credentials',
    context: 'C1',
    summary:
      'Give the learners of a class their sign-in cards: a picture code (a few pictures in order, 4 of 16 by default) and a QR card each, and the class its sign-in page (a code for its poster). Learners who have a card keep it; the name on a card is a first name and an initial (from the roster or the member’s name, or given). A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        personIds: arr(PERSON, { minItems: 1, maxItems: C.maxChildren }),
        pictures: int({ minimum: C.minPictures, maximum: C.maxPictures }),
        names: arr(obj({ personId: PERSON, cardName: text(C.maxCardName) }, ['personId', 'cardName']), { maxItems: C.maxChildren }),
      },
      ['tenantId', 'classId'],
    ),
    output: obj({ classId: CLASS_ID, code: CLASS_CODE, issued: arr(card), kept: int({ minimum: 0 }), signInPath: str() }, [
      'classId',
      'code',
      'issued',
      'kept',
      'signInPath',
    ]),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ChildCredentialsIssued'],
    idempotent: false,
    examples: [{ title: 'Cards for class 1A', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    nextActions: ['iam.print_login_cards'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.print_login_cards',
    context: 'C1',
    summary:
      'A class’s sign-in cards to print: per child the name, the pictures of the code in order and the QR card’s address (the app draws the QR), with the class’s code and page. Reading them is audited. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, personIds: arr(PERSON, { minItems: 1, maxItems: C.maxChildren }) }, [
      'tenantId',
      'classId',
    ]),
    output: obj({ classId: CLASS_ID, classTitle: str(), code: CLASS_CODE, signInPath: str(), cards: arr(card) }, [
      'classId',
      'classTitle',
      'code',
      'signInPath',
      'cards',
    ]),
    errors: ['state.not_found'],
    examples: [{ title: 'Print 1A’s cards', audience: 'teacher', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    nextActions: ['iam.reset_child_credential'],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'iam.reset_child_credential',
    context: 'C1',
    summary:
      'A lost card or a code someone saw: a new picture code, a new QR card, or both (the default). The old one no longer signs in, the card’s lock is lifted, and its version grows by one. Or `unlock`: the same codes, the card’s lock and every device’s count of wrong codes on it lifted, the version unchanged. Either way the class’s sign-in page resumes if it was paused. A teacher of the class or a manager.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, personId: PERSON, what: oneOf([...CHILD_CREDENTIAL_KINDS, 'both', 'unlock']) }, [
      'tenantId',
      'classId',
      'personId',
    ]),
    output: card,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ChildCredentialReset'],
    idempotent: false,
    examples: [
      {
        title: 'A lost QR card',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', personId: 'p-123', what: 'qr' },
      },
    ],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'iam.child_sign_in_page',
    anonymous: true,
    context: 'C1',
    summary:
      'A class’s sign-in page by its code, before anyone is signed in: the class’s name, the children’s cards (a reference and the name on the card, and whether it is locked now), the pictures to choose from, and whether the page is paused after many wrong tries.',
    audiences: ['public', 'learner'],
    input: obj({ code: CLASS_CODE }, ['code']),
    output: obj(
      {
        classTitle: str(),
        pausedUntil: WHEN,
        cards: arr(obj({ card: CARD, cardName: str(), locked: bool() }, ['card', 'cardName', 'locked'])),
        pictures: arr(picture),
      },
      ['classTitle', 'cards', 'pictures'],
    ),
    errors: ['state.not_found'],
    sensitiveInput: true,
    examples: [{ title: 'The poster on 1A’s wall', audience: 'public', input: { code: 'K7M4Q2XH' } }],
    nextActions: ['iam.child_sign_in'],
    runs: 'server',
  }),
  command({
    name: 'iam.child_sign_in',
    anonymous: true,
    context: 'C1',
    summary:
      'A child signs in without a password: on the class’s page with their card and picture code, or by showing their QR card. Five wrong codes in a row lock the card (15 minutes, doubling); thirty wrong tries in ten minutes pause the class’s page. The answer is a Supabase Auth session for the child.',
    audiences: ['public', 'learner'],
    input: obj(
      {
        code: CLASS_CODE,
        card: CARD,
        pictures: arr(picture, { minItems: C.minPictures, maxItems: C.maxPictures }),
        qr: str({ pattern: '^[A-Za-z0-9_-]{22}$' }),
      },
      ['code'],
    ),
    output: obj({ accessToken: str(), refreshToken: str(), expiresAt: WHEN, tenantId: TENANT_ID, classId: CLASS_ID }, [
      'accessToken',
      'refreshToken',
      'expiresAt',
      'tenantId',
      'classId',
    ]),
    errors: ['state.not_found', 'input.constraint', 'dependency.unavailable'],
    emits: ['ChildSignedIn'],
    idempotent: false,
    examples: [
      {
        title: 'Lena’s pictures',
        audience: 'public',
        input: { code: 'K7M4Q2XH', card: '0123456789abcdef', pictures: ['cat', 'sun', 'boat', 'tree'] },
      },
    ],
    runs: 'server',
  }),
];
