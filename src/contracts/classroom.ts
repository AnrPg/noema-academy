/**
 * Class spaces (plan C4-SPACE, docs/adr/010, 018), shared by the operations' schemas, the ClassroomStore port and its
 * adapters, and the classroom feature.
 *
 *  · A class space belongs to one tenant (and, when the tenant has units, to one unit). Its teachers are the person who
 *    made it, the people who joined it through an invitation as teachers, and its maker's co-teachers (relation
 *    co_teacher); its members are those teachers and everyone enrolled in it (src/contracts/enrolment.ts). A manager
 *    of the tenant sees and runs every class.
 *  · Its stream: posts by its teachers (text, attachments, pinned or not), newest first, read in pages.
 *  · Its material: Roadmaps attached to it (shared Roadmaps, by id); each member's app adds them to their library.
 *  · Its vault folder is named after it (classVaultFolder): the app keeps the class's files there.
 */

/** A class's id. */
export const CLASS_ID_PATTERN = '^cl_[A-Za-z0-9_-]{6,64}$';
/** A shared Roadmap's id, as public.noema_curricula_shared names it. */
export const ROADMAP_ID_PATTERN = '^c[a-z0-9]{2,30}$';
export const MAX_CLASS_TITLE = 200;
export const MAX_POST_LENGTH = 10_000;
export const MAX_POST_ATTACHMENTS = 10;
export const MAX_STREAM_PAGE = 50;

export interface ClassSpace {
  readonly id: string;
  readonly tenantId: string;
  readonly title: string;
  /**
   * its own unit in the school's tree (inst.org_units, the unit of kind class that names it: docs/adr/080, 086), read from
   * the tree; null when the tenant has one level or the class has no place in the tree yet. A class is placed with
   * SchoolStore.createUnit, never through this field: ClassroomStore.createSpace takes it null.
   */
  readonly unitId: string | null;
  readonly createdBy: string;
  readonly createdAt: number;
}

/** What a post points at: a study pack, a shared Roadmap, a file in the class's vault folder, or a web page. */
export interface PostAttachment {
  readonly kind: 'pack' | 'roadmap' | 'vault' | 'link';
  readonly ref: string;
  readonly title: string;
}

export interface ClassPost {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly authorId: string;
  readonly body: string;
  readonly attachments: readonly PostAttachment[];
  readonly pinned: boolean;
  readonly createdAt: number;
  /** its place in the stream: grows with every post (the stream's cursor) */
  readonly seq: number;
}

export interface ClassRoadmap {
  readonly tenantId: string;
  readonly classId: string;
  readonly roadmapId: string;
  readonly title: string;
  readonly attachedBy: string;
  readonly attachedAt: number;
}

/** The class's folder in the vault. */
export const classVaultFolder = (s: Pick<ClassSpace, 'tenantId' | 'id'>): string => `classes/${s.tenantId}/${s.id}`;
