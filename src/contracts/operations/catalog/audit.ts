/**
 * The audit log (plan X1-AUD, docs/adr/023): context C21, on the server (noema-api). A tenant's managers read its log and
 * check that its hash chain holds.
 * Human oversight (docs/adr/024): a tenant's managers list the calls of agents that wait for a person and approve or
 * reject each (the screens of UI-2).
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { AUDIT_OUTCOMES } from '../../audit.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const HASH = str({ pattern: '^[0-9a-f]{64}$' });
const ITEM_ID = str({ pattern: '^ov_[A-Za-z0-9_-]{1,80}$' });
const item = obj(
  {
    id: ITEM_ID,
    kind: oneOf(['approve', 'review']),
    operation: str(),
    requestedBy: str(),
    createdAt: str(),
    resultRef: str(),
    input: {
      type: 'object',
      description: 'what its approver reads of the call while it waits (whom an agent’s message goes to, and its text)',
    },
    requesterDecides: bool({ description: 'the person the agent acted for may decide it too' }),
  },
  ['id', 'kind', 'operation', 'requestedBy', 'createdAt'],
);
const entry = obj(
  {
    seq: int({ minimum: 1 }),
    at: str(),
    actorId: str(),
    actorKind: oneOf(['person', 'agent', 'service']),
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
      'Check a tenant’s audit log end to end: every entry follows the one before, none is missing, and each hash matches its fields. Names the first entry where the chain breaks. Each anchor, signed by the worker with a key the database never sees, shows a chain rewritten inside the database too (problem anchor), and an entry whose anchor never came or came hours late shows anchors removed to hide one (problem unanchored). Only its owner or an admin. A long chain is checked in parts: while the answer has next, call again with afterSeq = next.',
    audiences: ['admin', 'teacher', 'service'],
    input: obj({ tenantId: TENANT_ID, afterSeq: int({ minimum: 1 }) }, ['tenantId']),
    output: obj(
      {
        ok: bool(),
        checked: int({ minimum: 0 }),
        head: HASH,
        next: int({ minimum: 1 }),
        broken: obj({ seq: int({ minimum: 1 }), problem: oneOf(['hash', 'link', 'gap', 'tenant', 'anchor', 'unanchored']) }, [
          'seq',
          'problem',
        ]),
        // the newest anchor of the chain, signed outside the database (S1-09): whether the chain still holds there
        anchor: obj({ seq: int({ minimum: 1 }), at: str(), ok: bool() }, ['seq', 'at', 'ok']),
      },
      ['ok', 'checked', 'head'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'Has anyone changed our log?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'audit.list_oversight',
    context: 'C21',
    summary:
      'The calls of agents that wait for a person in a tenant (human oversight, AI Act art. 14), oldest first: which operation, asked by whom (an id), and whether it waits to run (approve) or for its result to be seen (review). Its owner or an admin sees all; anyone else only their own. An agent’s message, announcement or scheduled announcement shows what its approver approves: whom it goes to, and its text (input), kept only until it is decided.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ items: arr(item) }, ['items']),
    errors: ['state.not_found'],
    examples: [{ title: 'What waits for me?', audience: 'admin', input: { tenantId: 'tn_abc123' } }],
    nextActions: ['audit.decide_oversight'],
    runs: 'server',
  }),
  command({
    name: 'audit.decide_oversight',
    context: 'C21',
    summary:
      'Approve or reject one waiting call of an agent (human oversight, AI Act art. 14): approved, the next identical call runs once; rejected, it never runs. Only a person who is the tenant’s owner or an admin; the decision is audited. The person an agent acted for may also decide that agent’s message, announcement or scheduled announcement (requesterDecides), having read it.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, itemId: ITEM_ID, decision: oneOf(['approved', 'rejected']) }, ['tenantId', 'itemId', 'decision']),
    output: obj({ itemId: ITEM_ID, decision: oneOf(['approved', 'rejected']) }, ['itemId', 'decision']),
    errors: ['state.not_found'],
    emits: ['OversightDecided'],
    examples: [{ title: 'Let it run', audience: 'admin', input: { tenantId: 'tn_abc123', itemId: 'ov_abc123', decision: 'approved' } }],
    runs: 'server',
  }),
];
