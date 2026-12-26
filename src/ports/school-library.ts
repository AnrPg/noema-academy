/**
 * SchoolLibraryStore (plan S1-LIB, docs/adr/083): a tenant's library items, their content versions and the course copies
 * made into its classes. It runs inside a tenancy unit of work (src/ports/tenancy.ts), as the person named there;
 * row-level security (TABLE_POLICIES in src/contracts/authz.ts) and the triggers of
 * cloud/sql/institutions/044_school_library.sql decide: the staff (owner, admin, teacher, staff) read the items and their
 * published versions; a draft or a returned version only its maker and those who may approve in its unit
 * (inst.person_may_in_unit, action library.approve); a version moves draft → submitted → approved | returned, approved →
 * published, published → superseded, never by its own maker past "submitted" (four eyes), and its content never changes
 * once sent. Memory: src/adapters/memory/school-library.ts; Postgres: src/adapters/postgres/school-library.ts.
 * Contract: src/ports/contract/school-library.contract.ts.
 */
import type { CourseCopy, LibraryItem, LibraryKind, LibraryVersion, VersionStatus } from '../contracts/school-library.ts';

export interface ItemQuery {
  /** only the items shared in these units (with null: also those of the whole institution); absent: every unit */
  readonly unitIds?: readonly (string | null)[];
  readonly kind?: LibraryKind;
  readonly subject?: string;
  /** only the items whose title or summary holds this text (any case) */
  readonly q?: string;
  /** only those with a published version (a search); false: also those without */
  readonly published: boolean;
  /** archived items too */
  readonly archived: boolean;
  /** only the items this person made */
  readonly createdBy?: string;
  /** only the items after this one in the order (newest change first, then id) */
  readonly after?: { readonly updatedAt: number; readonly id: string };
  readonly limit: number;
}

export interface SchoolLibraryStore {
  /** Keep a new item (revision 1) with its first version (a draft). */
  createItem(item: LibraryItem, first: LibraryVersion): Promise<void>;
  /** An item of the tenant the person may read, or null. */
  item(tenantId: string, id: string): Promise<LibraryItem | null>;
  /** The items the person may read, newest change first. */
  items(tenantId: string, q: ItemQuery): Promise<readonly LibraryItem[]>;
  /** Save a changed item (title, summary, status, published version) if its revision is still `expected`; false otherwise. */
  saveItem(item: LibraryItem, expected: number): Promise<boolean>;
  /** Keep a new version of an item (a draft, numbered one past the item's last). */
  addVersion(v: LibraryVersion): Promise<void>;
  /** One version of an item as the person may read it, or null. */
  version(tenantId: string, itemId: string, version: number): Promise<LibraryVersion | null>;
  /** The versions of an item the person may read, the newest first. */
  versions(tenantId: string, itemId: string): Promise<readonly LibraryVersion[]>;
  /**
   * The item's highest version number (0: none) and the status of its version on its way (null: none), whoever made
   * them: so that a new version is numbered right and never opened beside another person's draft.
   */
  versionState(tenantId: string, itemId: string): Promise<{ readonly last: number; readonly open: VersionStatus | null }>;
  /**
   * Save a version's change (its content while a draft, its status and the decision's columns) if it still has the
   * status `expected`; false when it moved on or the person may not change it. The database refuses a transition the
   * workflow does not have and a decision by the version's own maker.
   */
  saveVersion(v: LibraryVersion, expected: VersionStatus): Promise<boolean>;
  /** The versions with one of these statuses the person may read (a reviewer's queue), the oldest sent first. */
  versionsWith(tenantId: string, statuses: readonly VersionStatus[], limit: number): Promise<readonly LibraryVersion[]>;
  /** Keep a course copy; false when this source was already copied into this class for this term. */
  addCopy(c: CourseCopy): Promise<boolean>;
  /** The course copies into a class the person may read, the newest first. */
  copies(tenantId: string, toClassId: string): Promise<readonly CourseCopy[]>;
}
