/**
 * Invitations and enrolment (plan E1-INV, docs/adr/018), context C3, on the server (noema-api). Inviting, accepting and
 * revoking are a person's own acts, so they are not served to agents over MCP; looking an invitation up is.
 */
import { command, query } from '../define.ts';
import { bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { INVITABLE_ROLES, INVITE_CODE_PATTERN, MAX_INVITE_DAYS, MAX_INVITE_USES } from '../../enrolment.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const INVITATION_ID = str({ pattern: '^iv_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const CODE = str({ pattern: INVITE_CODE_PATTERN });
/** as typed: spaces, dashes and lower case are forgiven */
const TYPED_CODE = str({ minLength: 8, maxLength: 16, pattern: '^[A-Za-z0-9 -]+$' });
const role = oneOf([...INVITABLE_ROLES]);
const state = oneOf(['active', 'used_up', 'expired', 'revoked']);

const invitation = obj(
  {
    id: INVITATION_ID,
    tenantId: TENANT_ID,
    code: CODE,
    path: str(),
    role,
    classId: CLASS_ID,
    maxUses: int({ minimum: 1 }),
    uses: int({ minimum: 0 }),
    state,
    expiresAt: WHEN,
    createdBy: str(),
    createdAt: WHEN,
  },
  ['id', 'tenantId', 'code', 'path', 'role', 'maxUses', 'uses', 'state', 'createdBy', 'createdAt'],
);

export const ENROLMENT_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'enrol.create_invitation',
    context: 'C3',
    summary: `Invite people into the tenant with one role (and a class, when given): a link, an 8-character code and a QR code the app draws from the link. A manager invites to any role but owner and admin, a teacher invites learners. At most ${String(MAX_INVITE_USES)} uses and ${String(MAX_INVITE_DAYS)} days.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        role,
        classId: CLASS_ID,
        maxUses: int({ minimum: 1, maximum: MAX_INVITE_USES }),
        days: int({ minimum: 1, maximum: MAX_INVITE_DAYS }),
      },
      ['tenantId', 'role'],
    ),
    output: invitation,
    errors: ['state.not_found'],
    emits: ['InvitationCreated'],
    nextActions: ['enrol.revoke_invitation'],
    examples: [
      {
        title: 'Invite a class of learners',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', role: 'learner', maxUses: 25, days: 14 },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'enrol.get_invitation',
    context: 'C3',
    summary:
      'An invitation: by its code, what it leads to (the tenant’s name and kind, the role, whether it can still be used), for anyone signed in; by its id, the whole invitation, for the one who made it or a manager.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ code: TYPED_CODE, tenantId: TENANT_ID, invitationId: INVITATION_ID }),
    output: obj(
      {
        tenantId: TENANT_ID,
        tenantName: str(),
        tenantKind: oneOf(['tutor', 'centre', 'school', 'university']),
        role,
        classId: CLASS_ID,
        state,
        expiresAt: WHEN,
        invitation,
      },
      ['tenantId', 'role', 'state'],
    ),
    errors: ['state.not_found', 'input.invalid', 'rate.limited'],
    examples: [{ title: 'Where does this code lead?', audience: 'learner', input: { code: 'K7MX-3QPA' } }],
    runs: 'server',
    mcp: true,
    // the code lets anyone in: it never goes into a URL (phase-2 review S1-21)
    sensitiveInput: true,
  }),
  command({
    name: 'enrol.accept_invitation',
    context: 'C3',
    summary:
      'Join with an invitation’s code: the membership (when there is none) and the enrolment, in one go. The same invitation accepted again enrols once. A learner under the age of consent says so, and a guardian is asked next. displayName is the name the person is shown by in the tenant (their own; iam.set_display_name changes it).',
    audiences: ['learner', 'teacher', 'guardian'],
    input: obj({ code: TYPED_CODE, underAge: bool(), displayName: str({ minLength: 1, maxLength: 80, pattern: '\\S' }) }, ['code']),
    output: obj(
      {
        tenantId: TENANT_ID,
        invitationId: INVITATION_ID,
        enrolmentId: str(),
        role,
        joined: bool(),
        already: bool(),
        guardianNeeded: bool(),
      },
      ['tenantId', 'invitationId', 'enrolmentId', 'role', 'joined', 'already', 'guardianNeeded'],
    ),
    errors: ['state.not_found', 'input.constraint', 'rate.limited'],
    emits: ['InvitationAccepted'],
    idempotent: true,
    nextActions: ['iam.request_guardian_consent', 'iam.record_consent'],
    examples: [{ title: 'Join a class', audience: 'learner', input: { code: 'K7MX3QPA' } }],
    runs: 'server',
  }),
  command({
    name: 'enrol.revoke_invitation',
    context: 'C3',
    summary: 'Stop an invitation: nobody joins with it any more (who joined stays). Its maker or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, invitationId: INVITATION_ID }, ['tenantId', 'invitationId']),
    output: obj({ id: INVITATION_ID, state }, ['id', 'state']),
    errors: ['state.not_found'],
    emits: ['InvitationRevoked'],
    idempotent: true,
    examples: [{ title: 'Close the link', audience: 'teacher', input: { tenantId: 'tn_abc123', invitationId: 'iv_abc123' } }],
    runs: 'server',
  }),
];
