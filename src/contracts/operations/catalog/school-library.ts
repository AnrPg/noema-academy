/**
 * The institution's library and course copies (plan S1-LIB, docs/adr/078), on the server (noema-api): library items (a
 * lesson plan, an assignment, a Roadmap, a whole course as a course template) shared in a unit of the school and below
 * it (library.*, context C6), their content versions with the approval workflow — a teacher sends a version, someone
 * who may approve in the unit (library.approve) approves it or returns it with a note, an approved one is published —
 * and copying a course into a class for a new term of the calendar (plan.*, context C5): dates move to the new term,
 * nothing about learners ever copies. The tenant's switch `library` (docs/adr/016) governs them all: off, they are
 * refused with the reason switched_off and the data stays.
 */
import { command, query } from '../define.ts';
import { arr, bool, int, obj, oneOf, open, str } from '../schemas.ts';
import type { OperationDescriptor } from '../descriptor.ts';
import { CLASS_ID_PATTERN } from '../../classroom.ts';
import { LESSON_PLAN_ID_PATTERN } from '../../planning.ts';
import { DAY_PATTERN, PERIOD_ID_PATTERN, UNIT_ID_PATTERN } from '../../school.ts';
import {
  COPY_PARTS,
  COURSE_COPY_ID_PATTERN,
  DUE_ADJUSTMENTS,
  LIBRARY_ITEM_ID_PATTERN,
  LIBRARY_KINDS,
  LIBRARY_LIMITS as L,
  NEVER_COPIED,
  VERSION_STATUSES,
} from '../../school-library.ts';
import { MISCONCEPTION_PATTERN } from '../../exam-diagnosis.ts';

const TENANT_ID = str({ pattern: '^tn_[A-Za-z0-9_-]{6,64}$' });
const UNIT_ID = str({ pattern: UNIT_ID_PATTERN });
const CLASS_ID = str({ pattern: CLASS_ID_PATTERN });
const ITEM_ID = str({ pattern: LIBRARY_ITEM_ID_PATTERN });
const TERM_ID = str({ pattern: PERIOD_ID_PATTERN });
const PLAN_ID = str({ pattern: LESSON_PLAN_ID_PATTERN });
const ASSIGNMENT_ID = str({ pattern: '^as_[A-Za-z0-9_-]{6,64}$' });
const ROADMAP_ID = str({ pattern: '^c[a-z0-9]{2,30}$' });
const SUBJECT = str({ pattern: '^[A-Za-z0-9_.:-]{1,120}$' });
const PERSON = str({ minLength: 1, maxLength: 200 });
const WHEN = str({ pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$' });
const DAY = str({ pattern: DAY_PATTERN });
const VERSION = int({ minimum: 1, maximum: L.maxVersions });
const REVISION = int({ minimum: 1 });
const COUNT = int({ minimum: 0 });
const text = (max: number) => str({ minLength: 1, maxLength: max, pattern: '\\S' });
const KIND = oneOf([...LIBRARY_KINDS]);
const STAFF = ['teacher', 'admin'] as const;
const READERS = ['teacher', 'admin', 'agent'] as const;

/** what a version is made from: always something the school already has */
const from = obj(
  {
    planId: PLAN_ID,
    assignmentId: ASSIGNMENT_ID,
    classId: CLASS_ID,
    roadmapId: ROADMAP_ID,
    termId: TERM_ID,
  },
  [],
  {
    description:
      'Exactly one source: planId (a lesson plan → lesson_plan), assignmentId (an assignment with its rubric → assignment), classId with roadmapId (a Roadmap the class follows → roadmap), or classId alone (the class’s whole course → course; termId: the term it ran in, by default the term of its first assignment’s due day).',
  },
);

const counts = obj({ plans: COUNT, assignments: COUNT, roadmaps: COUNT }, ['plans', 'assignments', 'roadmaps']);
const version = obj(
  {
    itemId: ITEM_ID,
    version: VERSION,
    status: oneOf([...VERSION_STATUSES]),
    note: str(),
    madeBy: PERSON,
    madeAt: WHEN,
    submittedAt: WHEN,
    decidedBy: PERSON,
    decidedAt: WHEN,
    decisionNote: str(),
    publishedBy: PERSON,
    publishedAt: WHEN,
    counts,
    content: open(
      'The content: {kind: lesson_plan, plan} | {kind: assignment, assignment} | {kind: roadmap, roadmap} | {kind: course, course: {termDays, plans, roadmaps, assignments}}',
    ),
  },
  ['itemId', 'version', 'status', 'madeBy', 'madeAt', 'counts'],
);
const item = obj(
  {
    id: ITEM_ID,
    tenantId: TENANT_ID,
    unitId: UNIT_ID,
    unitName: str(),
    kind: KIND,
    title: str(),
    summary: str(),
    subject: SUBJECT,
    status: oneOf(['active', 'archived']),
    publishedVersion: VERSION,
    inherited: bool(),
    createdBy: PERSON,
    createdAt: WHEN,
    updatedAt: WHEN,
    revision: REVISION,
    counts,
  },
  ['id', 'tenantId', 'kind', 'title', 'status', 'createdBy', 'createdAt', 'updatedAt', 'revision'],
);
const itemWithVersion = obj({ item, version }, ['item', 'version']);
const versionRef = { tenantId: TENANT_ID, itemId: ITEM_ID, version: VERSION };

const copyInput = obj(
  {
    tenantId: TENANT_ID,
    fromClassId: CLASS_ID,
    fromTermId: TERM_ID,
    itemId: ITEM_ID,
    version: VERSION,
    toClassId: CLASS_ID,
    toTermId: TERM_ID,
    parts: arr(oneOf([...COPY_PARTS]), { minItems: 1, maxItems: COPY_PARTS.length }),
  },
  ['tenantId', 'toClassId', 'toTermId'],
  {
    description:
      'The source is a class (fromClassId; fromTermId: the term it ran in, by default the term of its first assignment’s due day) or a published course template of the library (itemId, version: by default the published one). parts: only these parts of the course (its plans, its Roadmaps, its assignments with their rubrics); all of them when absent.',
  },
);
const movedDue = obj({ title: str(), from: DAY, to: DAY, dueAt: WHEN, adjusted: oneOf([...DUE_ADJUSTMENTS]) }, ['title', 'to', 'dueAt']);
const preview = obj(
  {
    toClassId: CLASS_ID,
    toTerm: obj({ id: TERM_ID, name: str(), startsOn: DAY, endsOn: DAY }, ['id', 'name', 'startsOn', 'endsOn']),
    fromTerm: obj({ id: TERM_ID, name: str(), startsOn: DAY, endsOn: DAY }, ['id', 'name', 'startsOn', 'endsOn']),
    timeZone: str(),
    plans: arr(obj({ title: str(), minutes: int() }, ['title'])),
    roadmaps: arr(obj({ roadmapId: ROADMAP_ID, title: str(), attached: bool() }, ['roadmapId', 'title'])),
    assignments: arr(movedDue),
    rubrics: COUNT,
    never: arr(oneOf([...NEVER_COPIED])),
    learners: int({ minimum: 0, maximum: 0 }),
    copiedBefore: bool(),
  },
  ['toClassId', 'toTerm', 'timeZone', 'plans', 'roadmaps', 'assignments', 'never', 'learners'],
);
const copied = obj(
  {
    copyId: str({ pattern: COURSE_COPY_ID_PATTERN }),
    toClassId: CLASS_ID,
    toTermId: TERM_ID,
    plans: arr(PLAN_ID),
    assignments: arr(ASSIGNMENT_ID),
    roadmaps: arr(ROADMAP_ID),
    rubrics: COUNT,
    moved: arr(movedDue),
    never: arr(oneOf([...NEVER_COPIED])),
    learners: int({ minimum: 0, maximum: 0 }),
  },
  ['copyId', 'toClassId', 'toTermId', 'plans', 'assignments', 'roadmaps', 'rubrics', 'moved', 'never', 'learners'],
);

const ex = (title: string, input: unknown, audience: 'teacher' | 'admin' = 'teacher') => [{ title, audience, input }];
const PERSON_DECIDES = { aiActHighRisk: false, humanOversight: 'none' } as const;

export const SCHOOL_LIBRARY_OPERATIONS: readonly OperationDescriptor[] = [
  command({
    name: 'library.create_item',
    context: 'C6',
    summary:
      'Put something the school already has into its library, shared in a unit and every unit below it (no unit: the whole institution): a lesson plan, an assignment with its rubric, a Roadmap a class follows, or a class’s whole course as a course template (its plans, Roadmaps and assignments, each due time kept as a day of its term). Its first version is a draft of the caller’s; nothing of the learners is taken (who is in the class, their variants, extensions, groups, submissions, grades), nor a reteaching lesson, nor Claude’s draft not yet published by a person. A person’s act.',
    audiences: [...STAFF],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        title: text(L.maxTitle),
        summary: text(L.maxSummary),
        subject: SUBJECT,
        note: text(L.maxNote),
        from,
      },
      ['tenantId', 'title', 'from'],
    ),
    output: itemWithVersion,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryItemCreated'],
    nextActions: ['library.submit_for_approval', 'library.save_version'],
    examples: ex('Share a lesson plan with the science department', {
      tenantId: 'tn_abc123',
      unitId: 'ou_science1',
      title: 'Falling bodies',
      from: { planId: 'lp_abc123' },
    }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  command({
    name: 'library.save_version',
    context: 'C6',
    summary:
      'A new content of a library item, from a source of its kind (as library.create_item): the caller’s draft is replaced, or, when the item has no version on its way, a new draft version follows the last one. One version is on its way at a time (rule version_open); an archived item takes none. A person’s act.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, itemId: ITEM_ID, note: text(L.maxNote), from }, ['tenantId', 'itemId', 'from']),
    output: itemWithVersion,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryVersionSaved'],
    nextActions: ['library.submit_for_approval'],
    examples: ex('The improved plan', {
      tenantId: 'tn_abc123',
      itemId: 'li_abc123',
      note: 'A shorter warm-up',
      from: { planId: 'lp_def456' },
    }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  command({
    name: 'library.submit_for_approval',
    context: 'C6',
    summary:
      'Send one’s own draft version for approval. From then on its content never changes; whoever may approve in the item’s unit (a manager, or a role given there or above that allows library.approve) finds it in library.list_reviews.',
    audiences: [...STAFF],
    input: obj(versionRef, ['tenantId', 'itemId', 'version']),
    output: itemWithVersion,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryItemSubmitted'],
    nextActions: ['library.approve', 'library.reject'],
    examples: ex('Send version 1', { tenantId: 'tn_abc123', itemId: 'li_abc123', version: 1 }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  command({
    name: 'library.approve',
    context: 'C6',
    summary:
      'Approve a version sent for approval, as someone who may approve in the item’s unit (the unit action library.approve, held there or in a unit above it; a manager everywhere) and never one’s own (four eyes). An optional note goes with it. A person’s decision: an agent may not approve.',
    audiences: [...STAFF],
    input: obj({ ...versionRef, note: text(L.maxNote) }, ['tenantId', 'itemId', 'version']),
    output: itemWithVersion,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryItemApproved'],
    nextActions: ['library.publish'],
    examples: ex('Approve', { tenantId: 'tn_abc123', itemId: 'li_abc123', version: 1 }, 'admin'),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  command({
    name: 'library.reject',
    context: 'C6',
    summary:
      'Return a version sent for approval to its maker with a note that says why, as someone who may approve in the item’s unit and never on one’s own version. A returned version stays as it was; its maker saves a new version.',
    audiences: [...STAFF],
    input: obj({ ...versionRef, note: text(L.maxNote) }, ['tenantId', 'itemId', 'version', 'note']),
    output: itemWithVersion,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryItemRejected'],
    nextActions: ['library.save_version'],
    examples: ex(
      'Return with a note',
      { tenantId: 'tn_abc123', itemId: 'li_abc123', version: 1, note: 'Add the outcomes of unit 3.' },
      'admin',
    ),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  command({
    name: 'library.publish',
    context: 'C6',
    summary:
      'Publish an approved version, by its maker or someone who may approve in the item’s unit: it becomes the item’s content that every class of the unit and below finds, and the version published before is superseded.',
    audiences: [...STAFF],
    input: obj(versionRef, ['tenantId', 'itemId', 'version']),
    output: itemWithVersion,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryItemPublished'],
    nextActions: ['library.use_item', 'plan.copy_course_to_term'],
    examples: ex('Publish version 1', { tenantId: 'tn_abc123', itemId: 'li_abc123', version: 1 }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  command({
    name: 'library.archive_item',
    context: 'C6',
    summary:
      'Take an item out of the library, by its maker or someone who may approve in its unit, at the revision read. It leaves the searches and takes no new version; its versions stay readable, and what was already made from it stays in its classes.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, itemId: ITEM_ID, revision: REVISION }, ['tenantId', 'itemId', 'revision']),
    output: item,
    errors: ['state.not_found', 'input.constraint', 'state.stale_revision'],
    emits: ['LibraryItemArchived'],
    expectedRevision: true,
    examples: ex('Archive', { tenantId: 'tn_abc123', itemId: 'li_abc123', revision: 2 }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  query({
    name: 'library.search',
    context: 'C6',
    // 1.1.0: misconception (phase-4 review round 2 S3-R2-06: "See suggested activities" in School-wide learning)
    version: '1.1.0',
    summary:
      'The library’s published items the caller may use, newest change first, a page at a time: with a unit (or a class), those shared there and in every unit above it and the whole institution’s (inherited: shared above); with words, those whose title or summary holds them; by kind and subject. mine: the caller’s own items, published or not. For the institution’s staff; learners and guardians never see the library. With misconception (a code the exams’ diagnosis maps tag wrong options with): the published lesson plans that teach the outcomes of the items so tagged, in the exams whose map the caller may read, one page, no cursor.',
    audiences: [...READERS],
    input: obj(
      {
        tenantId: TENANT_ID,
        unitId: UNIT_ID,
        classId: CLASS_ID,
        q: text(L.maxQuery),
        kind: KIND,
        subject: SUBJECT,
        mine: bool(),
        archived: bool(),
        misconception: str({ pattern: MISCONCEPTION_PATTERN }),
        cursor: str({ minLength: 1, maxLength: 300 }),
        limit: int({ minimum: 1, maximum: L.maxSearch }),
      },
      ['tenantId'],
    ),
    output: obj({ items: arr(item), next: str() }, ['items']),
    errors: ['state.not_found', 'input.constraint'],
    pagination: 'cursor',
    nextActions: ['library.get_item', 'library.use_item', 'plan.preview_copy'],
    examples: [
      {
        title: 'Science plans for a class',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', classId: 'cl_abc123', kind: 'lesson_plan' },
      },
    ],
    mcp: true,
    runs: 'server',
  }),
  query({
    name: 'library.get_item',
    context: 'C6',
    summary:
      'A library item with the versions the caller may read: the published and superseded ones for the staff; a draft or returned one for its maker and those who may approve in the item’s unit, who also see those sent and approved; with its unit’s path.',
    audiences: [...READERS],
    input: obj({ tenantId: TENANT_ID, itemId: ITEM_ID }, ['tenantId', 'itemId']),
    output: obj(
      {
        item,
        versions: arr(version),
        path: arr(obj({ id: UNIT_ID, name: str() }, ['id', 'name'])),
        mayApprove: bool(),
      },
      ['item', 'versions', 'path', 'mayApprove'],
    ),
    errors: ['state.not_found'],
    examples: [{ title: 'An item', audience: 'teacher', input: { tenantId: 'tn_abc123', itemId: 'li_abc123' } }],
    mcp: true,
    runs: 'server',
  }),
  query({
    name: 'library.list_reviews',
    context: 'C6',
    summary:
      'The versions waiting for the caller: those sent for approval in units where they may approve (never their own), the oldest first, and the approved ones not yet published.',
    audiences: [...STAFF],
    input: obj({ tenantId: TENANT_ID, limit: int({ minimum: 1, maximum: L.maxSearch }) }, ['tenantId']),
    output: obj({ reviews: arr(obj({ item, version }, ['item', 'version'])) }, ['reviews']),
    errors: ['state.not_found'],
    examples: ex('My queue', { tenantId: 'tn_abc123' }, 'admin'),
    runs: 'server',
  }),
  command({
    name: 'library.use_item',
    context: 'C6',
    summary:
      'Use a published library item in a class the caller teaches (a manager: any): a lesson plan becomes a draft plan of the class, an assignment a draft assignment due at dueAt (with its rubric), a Roadmap is attached to the class. A course is copied with plan.copy_course_to_term (rule use_copy). Nothing is published to learners by this.',
    audiences: [...STAFF],
    input: obj({ ...versionRef, classId: CLASS_ID, dueAt: WHEN }, ['tenantId', 'itemId', 'classId']),
    output: obj(
      {
        itemId: ITEM_ID,
        version: VERSION,
        classId: CLASS_ID,
        planId: PLAN_ID,
        assignmentId: ASSIGNMENT_ID,
        roadmapId: ROADMAP_ID,
        attached: bool(),
      },
      ['itemId', 'version', 'classId'],
    ),
    errors: ['state.not_found', 'input.constraint'],
    emits: ['LibraryItemUsed'],
    nextActions: ['plan.update_lesson_plan', 'assign.publish'],
    examples: ex('Use a plan in my class', { tenantId: 'tn_abc123', itemId: 'li_abc123', classId: 'cl_abc123' }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
  query({
    name: 'plan.preview_copy',
    context: 'C5',
    summary:
      'What copying a course into a class for a term would make, before anything is made: the plans (as drafts), the Roadmaps (and whether the class follows one already), the assignments (as drafts) with each due day moved to the same day of the new term — the next school day when that one is not, the term’s last school day when past its end — and the rubrics. It names what never copies: everything about learners (learners: always 0).',
    audiences: [...READERS],
    input: copyInput,
    output: preview,
    errors: ['state.not_found', 'input.constraint'],
    nextActions: ['plan.copy_course_to_term'],
    examples: [
      {
        title: 'Physics A of last spring into next autumn',
        audience: 'teacher',
        input: { tenantId: 'tn_abc123', fromClassId: 'cl_abc123', toClassId: 'cl_def456', toTermId: 'cp_autumn27' },
      },
    ],
    mcp: true,
    runs: 'server',
  }),
  command({
    name: 'plan.copy_course_to_term',
    context: 'C5',
    summary:
      'Copy a course (a class the caller teaches, or a published course template of the library) into a class the caller teaches for a term of its calendar, as plan.preview_copy shows: plans and assignments as drafts, Roadmaps attached, due times moved to the new term, rubrics with their assignments. Nothing about learners ever copies. One copy per source, class and term (rule already_copied). A person’s act; nothing reaches learners until they publish.',
    audiences: [...STAFF],
    input: copyInput,
    output: copied,
    errors: ['state.not_found', 'input.constraint'],
    emits: ['CourseCopied'],
    nextActions: ['plan.list_lesson_plans', 'assign.list_for_class'],
    examples: ex('Copy into next autumn', {
      tenantId: 'tn_abc123',
      fromClassId: 'cl_abc123',
      toClassId: 'cl_def456',
      toTermId: 'cp_autumn27',
    }),
    risk: PERSON_DECIDES,
    runs: 'server',
  }),
];
