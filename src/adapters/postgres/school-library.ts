/**
 * SchoolLibraryStore over cloud/sql/institutions/044_school_library.sql (plan S1-LIB, docs/adr/078), in the tenancy
 * transaction: row-level security names the person (rule unitMay with library.approve = inst.person_may_in_unit), the
 * triggers keep the workflow of a version (a draft one past the item's last, content fixed once sent, four eyes) and
 * publishing (the former version superseded, the item's published version moved). A trigger's refusal comes out as
 * input.constraint with its rule (./errors.ts NAMED_RULES). Changes are compare-and-swaps. Statements are parameterised.
 */
import type {
  CopyMade,
  CopySource,
  CourseCopy,
  LibraryContent,
  LibraryItem,
  LibraryKind,
  LibraryVersion,
  VersionStatus,
} from '../../contracts/school-library.ts';
import { copySourceKey } from '../../contracts/school-library.ts';
import type { SchoolLibraryStore } from '../../ports/school-library.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));
/** a jsonb column as the driver gives it: parsed, or its text */
const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);

interface ItemRow {
  id: string;
  tenant_id: string;
  unit_id: string | null;
  kind: LibraryKind;
  title: string;
  summary: string | null;
  subject: string | null;
  status: 'active' | 'archived';
  published_version: Num | null;
  created_by: string;
  created_at: Num;
  updated_at: Num;
  revision: Num;
}
const ITEM =
  'id, tenant_id, unit_id, kind, title, summary, subject, status, published_version, created_by, created_at, updated_at, revision';
const itemOf = (r: ItemRow): LibraryItem =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    kind: r.kind,
    title: r.title,
    summary: r.summary,
    subject: r.subject,
    status: r.status,
    publishedVersion: num(r.published_version),
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface VersionRow {
  tenant_id: string;
  item_id: string;
  unit_id: string | null;
  version: Num;
  content: unknown;
  note: string | null;
  status: VersionStatus;
  made_by: string;
  made_at: Num;
  submitted_at: Num | null;
  decided_by: string | null;
  decided_at: Num | null;
  decision_note: string | null;
  published_by: string | null;
  published_at: Num | null;
}
const VERSION =
  'tenant_id, item_id, unit_id, version, content, note, status, made_by, made_at, submitted_at, decided_by, decided_at, decision_note, published_by, published_at';
const versionOf = (r: VersionRow): LibraryVersion =>
  Object.freeze({
    tenantId: r.tenant_id,
    itemId: r.item_id,
    unitId: r.unit_id,
    version: Number(r.version),
    content: json(r.content) as LibraryContent,
    note: r.note,
    status: r.status,
    madeBy: r.made_by,
    madeAt: Number(r.made_at),
    submittedAt: num(r.submitted_at),
    decidedBy: r.decided_by,
    decidedAt: num(r.decided_at),
    decisionNote: r.decision_note,
    publishedBy: r.published_by,
    publishedAt: num(r.published_at),
  });

interface CopyRow {
  id: string;
  tenant_id: string;
  source: unknown;
  to_class_id: string;
  to_term_id: string;
  made: unknown;
  copied_by: string;
  copied_at: Num;
}
const copyOf = (r: CopyRow): CourseCopy =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    source: json(r.source) as CopySource,
    toClassId: r.to_class_id,
    toTermId: r.to_term_id,
    made: json(r.made) as CopyMade,
    copiedBy: r.copied_by,
    copiedAt: Number(r.copied_at),
  });

export function pgSchoolLibraryStore(tx: SqlClient): SchoolLibraryStore {
  const insertVersion = async (v: LibraryVersion): Promise<void> => {
    await tx.query(
      `insert into inst.library_versions (tenant_id, item_id, version, content, note, status, made_by, made_at)
       values ($1, $2, $3, ($4::text)::jsonb, $5, 'draft', $6, $7)`,
      [v.tenantId, v.itemId, v.version, JSON.stringify(v.content), v.note, v.madeBy, v.madeAt],
    );
  };
  return {
    async createItem(item, first) {
      await tx.query(
        `insert into inst.library_items (id, tenant_id, unit_id, kind, title, summary, subject, status, created_by, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10)`,
        [
          item.id,
          item.tenantId,
          item.unitId,
          item.kind,
          item.title,
          item.summary,
          item.subject,
          item.createdBy,
          item.createdAt,
          item.updatedAt,
        ],
      );
      await insertVersion(first);
    },
    async item(tenantId, id) {
      const rows = await tx.query<ItemRow>(`select ${ITEM} from inst.library_items where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? itemOf(rows[0]) : null;
    },
    async items(tenantId, q) {
      const units = q.unitIds ? q.unitIds.filter((u): u is string => u !== null) : null;
      const rows = await tx.query<ItemRow>(
        `select ${ITEM} from inst.library_items
          where tenant_id = $1
            and ($2::boolean is null or unit_id = any($3::text[]) or ($2 and unit_id is null))
            and ($4::text is null or kind = $4) and ($5::text is null or subject = $5)
            and ($6::text is null or strpos(lower(title), lower($6)) > 0 or strpos(lower(coalesce(summary, '')), lower($6)) > 0)
            and (not $7 or published_version is not null) and ($8 or status = 'active')
            and ($9::text is null or created_by = $9)
            and ($10::bigint is null or updated_at < $10 or (updated_at = $10 and id > $11))
          order by updated_at desc, id limit $12`,
        [
          tenantId,
          q.unitIds ? q.unitIds.includes(null) : null,
          units ?? [],
          q.kind ?? null,
          q.subject ?? null,
          q.q ?? null,
          q.published,
          q.archived,
          q.createdBy ?? null,
          q.after?.updatedAt ?? null,
          q.after?.id ?? '',
          q.limit,
        ],
      );
      return rows.map(itemOf);
    },
    async saveItem(item, expected) {
      const rows = await tx.query<{ id: string }>(
        // its kind and unit are written as given: the trigger refuses a change of either (044's library_item_guard)
        `update inst.library_items set title = $3, summary = $4, subject = $5, status = $6, updated_at = $7, revision = $8,
                kind = $10, unit_id = $11
          where tenant_id = $1 and id = $2 and revision = $9 returning id`,
        [
          item.tenantId,
          item.id,
          item.title,
          item.summary,
          item.subject,
          item.status,
          item.updatedAt,
          item.revision,
          expected,
          item.kind,
          item.unitId,
        ],
      );
      return rows.length === 1;
    },
    addVersion: insertVersion,
    async version(tenantId, itemId, version) {
      const rows = await tx.query<VersionRow>(
        `select ${VERSION} from inst.library_versions where tenant_id = $1 and item_id = $2 and version = $3`,
        [tenantId, itemId, version],
      );
      return rows[0] ? versionOf(rows[0]) : null;
    },
    async versions(tenantId, itemId) {
      const rows = await tx.query<VersionRow>(
        `select ${VERSION} from inst.library_versions where tenant_id = $1 and item_id = $2 order by version desc`,
        [tenantId, itemId],
      );
      return rows.map(versionOf);
    },
    async versionState(tenantId, itemId) {
      // the item's state function counts every version, also those the person may not read (security definer)
      const rows = await tx.query<{ last: Num | null; open: VersionStatus | null }>(
        'select s.last, s.open from inst.library_item_state($1, $2) s',
        [tenantId, itemId],
      );
      return { last: Number(rows[0]?.last ?? 0), open: rows[0]?.open ?? null };
    },
    async saveVersion(v, expected) {
      const rows = await tx.query<{ version: Num }>(
        `update inst.library_versions
            set content = ($4::text)::jsonb, note = $5, status = $6, submitted_at = $7, decided_by = $8, decided_at = $9,
                decision_note = $10, published_by = $11, published_at = $12
          where tenant_id = $1 and item_id = $2 and version = $3 and status = $13 returning version`,
        [
          v.tenantId,
          v.itemId,
          v.version,
          JSON.stringify(v.content),
          v.note,
          v.status,
          v.submittedAt,
          v.decidedBy,
          v.decidedAt,
          v.decisionNote,
          v.publishedBy,
          v.publishedAt,
          expected,
        ],
      );
      return rows.length === 1;
    },
    async versionsWith(tenantId, statuses, limit) {
      const rows = await tx.query<VersionRow>(
        `select ${VERSION} from inst.library_versions where tenant_id = $1 and status = any($2::text[])
          order by coalesce(submitted_at, made_at), item_id limit $3`,
        [tenantId, statuses, limit],
      );
      return rows.map(versionOf);
    },
    async addCopy(c) {
      const rows = await tx.query<{ id: string }>(
        `insert into inst.course_copies (id, tenant_id, source, source_key, to_class_id, to_term_id, made, copied_by, copied_at)
         values ($1, $2, ($3::text)::jsonb, $4, $5, $6, ($7::text)::jsonb, $8, $9)
         on conflict (tenant_id, source_key, to_class_id, to_term_id) do nothing returning id`,
        [
          c.id,
          c.tenantId,
          JSON.stringify(c.source),
          copySourceKey(c.source),
          c.toClassId,
          c.toTermId,
          JSON.stringify(c.made),
          c.copiedBy,
          c.copiedAt,
        ],
      );
      return rows.length === 1;
    },
    async copies(tenantId, toClassId) {
      const rows = await tx.query<CopyRow>(
        `select id, tenant_id, source, to_class_id, to_term_id, made, copied_by, copied_at from inst.course_copies
          where tenant_id = $1 and to_class_id = $2 order by copied_at desc, id`,
        [tenantId, toClassId],
      );
      return rows.map(copyOf);
    },
  };
}
