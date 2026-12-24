/**
 * Consent and the DPA (plan I1-CONS, docs/adr/023): a learner's consents per purpose and text version (context C1), and
 * the tenant's data processing agreement (context C21), on the server (noema-api). Giving, withdrawing and signing are a
 * person's own acts, so they are not served to agents over MCP; reading is.
 */
import { command, query } from '../define.ts';
import { arr, bool, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CONSENT_PURPOSES, DAY_PATTERN, TEXT_VERSION_PATTERN } from '../../consent.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const PERSON = str({ minLength: 1, maxLength: 128 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const purpose = oneOf([...CONSENT_PURPOSES]);
const VERSION = str({ pattern: TEXT_VERSION_PATTERN });
const DAY = str({ pattern: DAY_PATTERN });
const CONSENT_ID = str({ pattern: '^cs_[A-Za-z0-9_-]{6,64}$' });

const consent = obj(
  {
    id: CONSENT_ID,
    purpose,
    textVersion: VERSION,
    basis: oneOf(['self', 'guardian']),
    givenBy: PERSON,
    status: oneOf(['given', 'withdrawn']),
    givenAt: WHEN,
    withdrawnAt: WHEN,
  },
  ['id', 'purpose', 'textVersion', 'basis', 'givenBy', 'status', 'givenAt'],
);
const dpa = obj(
  {
    signed: bool(),
    currentVersion: VERSION,
    textVersion: VERSION,
    signedBy: PERSON,
    signerName: str(),
    signerRole: str(),
    signedAt: WHEN,
    textSha256: str({ pattern: '^[0-9a-f]{64}$' }),
  },
  ['signed', 'currentVersion'],
);

export const CONSENT_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'iam.request_guardian_consent',
    context: 'C1',
    summary:
      'Mark a learner as under the age of consent (until a day, when given) and ask one of their guardians to consent for them. A manager of the tenant, or the learner themselves.',
    audiences: ['admin', 'teacher', 'learner'],
    input: obj(
      {
        tenantId: TENANT_ID,
        learnerId: PERSON,
        guardianId: PERSON,
        purposes: arr(purpose, { minItems: 1, maxItems: CONSENT_PURPOSES.length }),
        adultOn: DAY,
      },
      ['tenantId', 'learnerId', 'guardianId', 'purposes'],
    ),
    output: obj(
      {
        requestId: str({ pattern: '^gq_[A-Za-z0-9_-]{6,64}$' }),
        learnerId: PERSON,
        guardianId: PERSON,
        purposes: arr(purpose),
        adultOn: DAY,
      },
      ['requestId', 'learnerId', 'guardianId', 'purposes'],
    ),
    errors: ['state.not_found'],
    emits: ['GuardianConsentRequested'],
    examples: [
      {
        title: 'Ask a parent',
        audience: 'admin',
        input: {
          tenantId: 'tn_abc123',
          learnerId: 'p_learner',
          guardianId: 'p_parent',
          purposes: ['learning_data'],
          adultOn: '2029-09-01',
        },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'iam.record_consent',
    context: 'C1',
    summary:
      'Give consent for one purpose, to one version of its text: the learner for themselves, or a guardian for a learner under the age of consent.',
    audiences: ['learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, learnerId: PERSON, purpose, textVersion: VERSION }, [
      'tenantId',
      'learnerId',
      'purpose',
      'textVersion',
    ]),
    output: consent,
    errors: ['state.not_found'],
    emits: ['ConsentRecorded'],
    examples: [
      {
        title: 'Consent to learning data',
        audience: 'learner',
        input: { tenantId: 'tn_abc123', learnerId: 'p_learner', purpose: 'learning_data', textVersion: 'learning_data@2026-12-23' },
      },
    ],
    runs: 'server',
  }),
  command({
    name: 'iam.withdraw_consent',
    context: 'C1',
    summary:
      'Withdraw consent for one purpose: from the next event on, nothing is processed for it. The learner or a guardian of theirs, at any time.',
    audiences: ['learner', 'guardian'],
    input: obj({ tenantId: TENANT_ID, learnerId: PERSON, purpose }, ['tenantId', 'learnerId', 'purpose']),
    output: obj({ purpose, withdrawn: arr(CONSENT_ID) }, ['purpose', 'withdrawn']),
    errors: ['state.not_found'],
    emits: ['ConsentWithdrawn'],
    idempotent: true,
    examples: [
      { title: 'Stop AI features', audience: 'guardian', input: { tenantId: 'tn_abc123', learnerId: 'p_learner', purpose: 'ai_features' } },
    ],
    runs: 'server',
  }),
  query({
    name: 'iam.get_consents',
    context: 'C1',
    summary:
      'A learner’s consents: the one in force for each purpose, the history, whether they are under the age of consent and the requests to guardians. The learner, a guardian of theirs, or a manager of the tenant.',
    audiences: ['learner', 'guardian', 'admin', 'agent'],
    input: obj({ tenantId: TENANT_ID, learnerId: PERSON }, ['tenantId', 'learnerId']),
    output: obj(
      {
        learnerId: PERSON,
        underAge: bool(),
        adultOn: DAY,
        inForce: arr(consent),
        history: arr(consent),
        requests: arr(
          obj({ id: str(), guardianId: PERSON, purposes: arr(purpose), requestedAt: WHEN }, [
            'id',
            'guardianId',
            'purposes',
            'requestedAt',
          ]),
        ),
      },
      ['learnerId', 'underAge', 'inForce', 'history', 'requests'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'What did I agree to?', audience: 'learner', input: { tenantId: 'tn_abc123', learnerId: 'p_learner' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'audit.sign_dpa',
    context: 'C21',
    summary:
      'Sign the data processing agreement in force for the tenant (GDPR art. 28), with the signer’s name and role. Only the tenant’s owner; only the version in force (`currentVersion` of audit.get_dpa), once. No learner is admitted before it is signed.',
    audiences: ['admin'],
    input: obj(
      {
        tenantId: TENANT_ID,
        textVersion: VERSION,
        signerName: str({ minLength: 1, maxLength: 200, pattern: '\\S' }),
        signerRole: str({ minLength: 1, maxLength: 200, pattern: '\\S' }),
      },
      ['tenantId', 'textVersion', 'signerName', 'signerRole'],
    ),
    output: dpa,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['DpaSigned'],
    examples: [
      {
        title: 'Sign the DPA',
        audience: 'admin',
        input: { tenantId: 'tn_abc123', textVersion: 'dpa@2026-12-23', signerName: 'Maria P.', signerRole: 'Director' },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'audit.get_dpa',
    context: 'C21',
    summary:
      'Whether the tenant signed the data processing agreement in force (`signed`, `currentVersion`), and the newest version it signed, by whom and when. Any member of the tenant; the signer’s name and id only for its managers.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: dpa,
    errors: ['state.not_found'],
    examples: [{ title: 'Is the DPA signed?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
];
