/**
 * The audit log (plan X1-AUD, docs/adr/023): context C21, on the server (noema-api). A tenant's managers read its log and
 * check that its hash chain holds.
 */
import { query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { AUDIT_OUTCOMES } from '../../audit.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const HASH = str({ pattern: '^[0-9a-f]{64}$' });
const entry = obj(
  {
    seq: int({ minimum: 1 }),
    at: str(),
    actorId: str(),
    actorKind: oneOf(['person', 'service']),
    action: str(),
    target: str(),
    outcome: oneOf([...AUDIT_OUTCOMES]),
    reasons: arr(str()),
    correlationId: str(),
    prevHash: HASH,
    hash: HASH,
  },
  ['seq', 'at', 'actorId', 'actorKind', 'action', 'outcome', 'reasons', 'prevHash', 'hash'],
);

export const AUDIT_OPERATIONS: readonly OperationDescriptor[] = [
  query({
    name: 'audit.search',
    context: 'C21',
    summary:
      'Entries of a tenant’s audit log, oldest first: who did what, to which id, with what outcome and why (ids and reason codes, never names). Only its owner or an admin.',
    audiences: ['admin', 'teacher', 'service'],
    input: obj(
      {
        tenantId: TENANT_ID,
        actorId: str({ minLength: 1 }),
        action: str({ minLength: 1 }),
        outcome: oneOf([...AUDIT_OUTCOMES]),
        afterSeq: int({ minimum: 0 }),
        limit: int({ minimum: 1, maximum: 500 }),
      },
      ['tenantId'],
    ),
    output: obj({ entries: arr(entry), next: int({ minimum: 1 }) }, ['entries']),
    errors: ['state.not_found'],
    examples: [{ title: 'What was refused today?', audience: 'admin', input: { tenantId: 'tn_abc123', outcome: 'denied' } }],
    nextActions: ['audit.verify_chain'],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'audit.verify_chain',
    context: 'C21',
    summary:
      'Check a tenant’s audit log end to end: every entry follows the one before, none is missing, and each hash matches its fields. Names the first entry where the chain breaks. Only its owner or an admin.',
    audiences: ['admin', 'teacher', 'service'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj(
      {
        ok: bool(),
        checked: int({ minimum: 0 }),
        head: HASH,
        broken: obj({ seq: int({ minimum: 1 }), problem: oneOf(['hash', 'link', 'gap', 'tenant']) }, ['seq', 'problem']),
      },
      ['ok', 'checked', 'head'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Has anyone changed our log?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
];
