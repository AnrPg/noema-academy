/**
 * Class spaces (plan C4-SPACE, docs/adr/018), context C4, on the server (noema-api). Making a class, posting and
 * attaching are a teacher's own acts, so they are not served to agents over MCP; reading a class and its stream is.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import {
  CLASS_ID_PATTERN,
  MAX_CLASS_TITLE,
  MAX_POST_ATTACHMENTS,
  MAX_POST_LENGTH,
  MAX_STREAM_PAGE,
  ROADMAP_ID_PATTERN,
} from '../../classroom.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ROADMAP_ID = str({ pattern: ROADMAP_ID_PATTERN });
const UNIT_ID = str({ pattern: '^[A-Za-z0-9_-]{1,64}$' });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const TITLE = str({ minLength: 1, maxLength: MAX_CLASS_TITLE });
const CURSOR = str({ pattern: '^[0-9]{1,18}$' });

const space = obj(
  {
    id: CLASS_ID,
    tenantId: TENANT_ID,
    title: TITLE,
    unitId: UNIT_ID,
    createdBy: str(),
    createdAt: WHEN,
    vaultFolder: str(),
    teacher: bool(),
  },
  ['id', 'tenantId', 'title', 'createdBy', 'createdAt', 'vaultFolder', 'teacher'],
);
const attachment = obj({ kind: oneOf(['pack', 'roadmap', 'vault', 'link']), ref: str({ minLength: 1, maxLength: 2000 }), title: TITLE }, [
  'kind',
  'ref',
  'title',
]);
const post = obj(
  {
    id: str(),
    classId: CLASS_ID,
    authorId: str(),
    body: str({ minLength: 1, maxLength: MAX_POST_LENGTH }),
    attachments: arr(attachment, { maxItems: MAX_POST_ATTACHMENTS }),
    pinned: bool(),
    createdAt: WHEN,
  },
  ['id', 'classId', 'authorId', 'body', 'attachments', 'pinned', 'createdAt'],
);
const roadmap = obj({ roadmapId: ROADMAP_ID, title: TITLE, attachedBy: str(), attachedAt: WHEN }, [
  'roadmapId',
  'title',
  'attachedBy',
  'attachedAt',
]);
const member = obj({ personId: str(), role: oneOf(['teacher', 'staff', 'learner', 'guardian']), since: WHEN }, [
  'personId',
  'role',
  'since',
]);

export const CLASSROOM_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'class.create_space',
    context: 'C4',
    summary:
      'Make a class space in the tenant: a stream, its material (Roadmaps) and a vault folder. Its maker is its first teacher; people join it through an invitation that names it (enrol.create_invitation). A manager or a teacher of the tenant. In a school with units, unitId places it in the tree: its own unit (of kind class) goes under that unit, as org.create_unit would put it there (the switch school on, a role there or above that allows managing units).',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, title: TITLE, unitId: UNIT_ID }, ['tenantId', 'title']),
    output: space,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['ClassSpaceCreated', 'OrgUnitCreated'],
    nextActions: ['enrol.create_invitation', 'class.post', 'class.attach_roadmap'],
    examples: [{ title: 'A class for Year 2', audience: 'teacher', input: { tenantId: 'tn_abc123', title: 'Physics, Year 2' } }],
    runs: 'server',
  }),
  query({
    name: 'class.list_spaces',
    context: 'C4',
    summary:
      'The classes of a tenant the caller belongs to: a learner’s, a guardian’s or a teacher’s own; every class for a manager. Newest first.',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID }, ['tenantId']),
    output: obj({ spaces: arr(space) }, ['spaces']),
    errors: ['state.not_found'],
    examples: [{ title: 'My classes', audience: 'learner', input: { tenantId: 'tn_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  query({
    name: 'class.get_space',
    context: 'C4',
    summary:
      'A class: its title, its vault folder, the Roadmaps attached to it (each member’s app adds them to their library) and its members (the caller alone, unless a teacher of it or a manager).',
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID }, ['tenantId', 'classId']),
    output: obj({ space, roadmaps: arr(roadmap), members: arr(member) }, ['space', 'roadmaps', 'members']),
    errors: ['state.not_found'],
    examples: [{ title: 'Open a class', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'class.post',
    context: 'C4',
    summary: `Post in a class’s stream: text (at most ${String(MAX_POST_LENGTH)} characters), up to ${String(MAX_POST_ATTACHMENTS)} attachments (a pack, a Roadmap, a file of the class’s vault folder, a web page), pinned or not. A teacher of the class or a manager.`,
    audiences: ['admin', 'teacher'],
    input: obj(
      {
        tenantId: TENANT_ID,
        classId: CLASS_ID,
        body: str({ minLength: 1, maxLength: MAX_POST_LENGTH }),
        attachments: arr(attachment, { maxItems: MAX_POST_ATTACHMENTS }),
        pinned: bool(),
      },
      ['tenantId', 'classId', 'body'],
    ),
    output: post,
    errors: ['state.not_found'],
    emits: ['ClassPostCreated'],
    nextActions: ['class.get_stream'],
    examples: [
      {
        title: 'Announce the next topic',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', body: 'Next week: Newton’s laws. Read chapter 3 first.', pinned: true },
      },
    ],
    runs: 'server',
  }),
  query({
    name: 'class.get_stream',
    context: 'C4',
    summary: `A class’s stream, newest first, at most ${String(MAX_STREAM_PAGE)} posts a page (next: the cursor of the next page), with its pinned posts on the first page. Its members and the tenant’s managers.`,
    audiences: ['admin', 'teacher', 'learner', 'guardian', 'agent'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, cursor: CURSOR, limit: int({ minimum: 1, maximum: MAX_STREAM_PAGE }) }, [
      'tenantId',
      'classId',
    ]),
    output: obj({ pinned: arr(post), posts: arr(post), next: CURSOR }, ['posts']),
    errors: ['state.not_found'],
    examples: [{ title: 'What is new in my class', audience: 'learner', input: { tenantId: 'tn_abc123', classId: 'cl_abc123' } }],
    runs: 'server',
    mcp: true,
  }),
  command({
    name: 'class.attach_roadmap',
    context: 'C4',
    summary:
      'Attach a shared Roadmap to a class as its material: each member’s app adds it to their library. Attaching it again changes nothing. A teacher of the class or a manager.',
    audiences: ['admin', 'teacher'],
    input: obj({ tenantId: TENANT_ID, classId: CLASS_ID, roadmapId: ROADMAP_ID, title: TITLE }, [
      'tenantId',
      'classId',
      'roadmapId',
      'title',
    ]),
    output: obj({ classId: CLASS_ID, roadmap, already: bool() }, ['classId', 'roadmap', 'already']),
    errors: ['state.not_found'],
    emits: ['ClassRoadmapAttached'],
    idempotent: true,
    examples: [
      {
        title: 'The term’s Roadmap',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', roadmapId: 'cphys2', title: 'Mechanics' },
      },
    ],
    runs: 'server',
  }),
];
