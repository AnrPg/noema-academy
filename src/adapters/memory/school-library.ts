/**
 * SchoolLibraryStore in memory, as cloud/sql/institutions/044_school_library.sql: the generated row rules (policyOf, with
 * unitMay answered by the tenancy's `mayInUnit` as inst.person_may_in_unit does), the version trigger (a draft one past
 * the item's last while the item is active, one open version per item, content fixed once sent, the workflow's steps,
 * four eyes), the publishing trigger (the former published version superseded, the item's published version moved) and
 * the unique index of course copies. Its tables live in the memory tenancy's (src/adapters/memory/tenancy.ts), so a unit
 * of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import {
  OPEN_VERSION_STATUSES,
  copySourceKey,
  type CourseCopy,
  type LibraryItem,
  type LibraryRule,
  type LibraryVersion,
} from '../../contracts/school-library.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { SchoolLibraryStore } from '../../ports/school-library.ts';

export interface LibraryTables {
  libraryItems: Map<string, LibraryItem>;
  libraryVersions: LibraryVersion[];
  courseCopies: CourseCopy[];
}

export const emptyLibraryTables = (): LibraryTables => ({ libraryItems: new Map(), libraryVersions: [], courseCopies: [] });
/** A copy of the library's tables (a unit of work's rollback point). */
export const copyLibraryTables = (t: LibraryTables): LibraryTables => ({
  libraryItems: new Map(t.libraryItems),
  libraryVersions: [...t.libraryVersions],
  courseCopies: [...t.courseCopies],
});

const rule = (r: LibraryRule): NoemaError =>
  new NoemaError('input.constraint', 'a rule of the data refuses this change', { params: { rule: r } });
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));

export function schoolLibraryFor(db: { t: LibraryTables }, f: RowFacts): SchoolLibraryStore {
  const P = { item: policyOf('library_items'), version: policyOf('library_versions'), copy: policyOf('course_copies') };
  const itemRow = (i: LibraryItem) => ({ tenant_id: i.tenantId, unit_id: i.unitId, created_by: i.createdBy });
  const versionRow = (v: LibraryVersion) => ({ tenant_id: v.tenantId, unit_id: v.unitId, made_by: v.madeBy, status: v.status });
  const copyRow = (c: CourseCopy) => ({ tenant_id: c.tenantId, to_class_id: c.toClassId, copied_by: c.copiedBy });
  const seeItem = (i: LibraryItem | undefined): i is LibraryItem => !!i && rowAllowed(P.item.select, itemRow(i), f);
  const seeVersion = (v: LibraryVersion | undefined): v is LibraryVersion => !!v && rowAllowed(P.version.select, versionRow(v), f);
  const last = (itemId: string): number => Math.max(0, ...db.t.libraryVersions.filter(v => v.itemId === itemId).map(v => v.version));
  const at = (itemId: string, version: number): number => db.t.libraryVersions.findIndex(v => v.itemId === itemId && v.version === version);

  /** the version trigger's insert: a draft, one past the item's last, in the item's unit, the item active */
  const made = (v: LibraryVersion): LibraryVersion => {
    const item = db.t.libraryItems.get(v.itemId);
    if (!item || item.tenantId !== v.tenantId) throw new NoemaError('input.constraint', 'no such item', { params: { rule: 'reference' } });
    if (item.status !== 'active') throw rule('item_archived');
    if (v.version !== last(v.itemId) + 1) throw rule('version_open');
    if (db.t.libraryVersions.some(x => x.itemId === v.itemId && OPEN_VERSION_STATUSES.includes(x.status)))
      throw new NoemaError('input.constraint', 'it exists already', { params: { rule: 'unique' } });
    return Object.freeze({
      ...v,
      unitId: item.unitId,
      status: 'draft',
      submittedAt: null,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      publishedBy: null,
      publishedAt: null,
    });
  };
  /** the version trigger's update: the workflow's steps (null: allowed; a rule: refused) */
  const step = (was: LibraryVersion, v: LibraryVersion): LibraryRule | 'fixed' | null => {
    if (v.madeBy !== was.madeBy || v.madeAt !== was.madeAt || v.unitId !== was.unitId) return 'fixed';
    const changed = JSON.stringify(v.content) !== JSON.stringify(was.content) || v.note !== was.note;
    if (was.status !== 'draft' && changed) return 'not_draft';
    if (v.status === was.status) return was.status === 'draft' && f.person === was.madeBy ? null : 'not_maker';
    if (was.status === 'draft' && v.status === 'submitted') return f.person === was.madeBy ? null : 'not_maker';
    if (was.status === 'submitted' && (v.status === 'approved' || v.status === 'returned')) {
      if (f.person === null || f.person === was.madeBy || v.decidedBy !== f.person) return 'own_submission';
      return v.status === 'returned' && v.decisionNote === null ? 'note_required' : null;
    }
    if (was.status === 'approved' && v.status === 'published')
      return v.publishedBy === f.person && v.decidedBy === was.decidedBy ? null : 'fixed';
    return v.status === 'approved' || v.status === 'returned' ? 'not_submitted' : v.status === 'published' ? 'not_approved' : 'not_draft';
  };

  return {
    createItem(item, first) {
      if (!rowAllowed(P.item.insert, itemRow(item), f)) return refused('this library item');
      if (db.t.libraryItems.has(item.id)) return Promise.reject(new Error('duplicate library item id'));
      db.t.libraryItems.set(item.id, Object.freeze({ ...item, status: 'active', publishedVersion: null, revision: 1 }));
      const v = made({ ...first, unitId: item.unitId });
      if (!rowAllowed(P.version.insert, versionRow(v), f)) return refused('this version');
      db.t.libraryVersions.push(v);
      return Promise.resolve();
    },
    item(tenantId, id) {
      const i = db.t.libraryItems.get(id);
      return Promise.resolve(i?.tenantId === tenantId && seeItem(i) ? i : null);
    },
    items(tenantId, q) {
      const text = q.q?.toLowerCase();
      const out = [...db.t.libraryItems.values()]
        .filter(
          i =>
            i.tenantId === tenantId &&
            seeItem(i) &&
            (!q.unitIds || q.unitIds.includes(i.unitId)) &&
            (!q.kind || i.kind === q.kind) &&
            (!q.subject || i.subject === q.subject) &&
            (!text || i.title.toLowerCase().includes(text) || (i.summary ?? '').toLowerCase().includes(text)) &&
            (!q.published || i.publishedVersion !== null) &&
            (q.archived || i.status === 'active') &&
            (!q.createdBy || i.createdBy === q.createdBy) &&
            (!q.after || i.updatedAt < q.after.updatedAt || (i.updatedAt === q.after.updatedAt && i.id > q.after.id)),
        )
        .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
      return Promise.resolve(out.slice(0, q.limit));
    },
    saveItem(item, expected) {
      const was = db.t.libraryItems.get(item.id);
      if (!was || was.tenantId !== item.tenantId || was.revision !== expected) return Promise.resolve(false);
      if (!P.item.update || !rowAllowed(P.item.update, itemRow(was), f)) return Promise.resolve(false);
      if (was.status === 'archived') return Promise.reject(rule('item_archived'));
      if (
        item.kind !== was.kind ||
        item.unitId !== was.unitId ||
        item.createdBy !== was.createdBy ||
        item.createdAt !== was.createdAt ||
        item.publishedVersion !== was.publishedVersion ||
        item.revision !== was.revision + 1
      )
        return Promise.reject(new NoemaError('input.constraint', 'an item keeps its kind, unit and maker', { params: { rule: 'check' } }));
      db.t.libraryItems.set(item.id, Object.freeze({ ...item }));
      return Promise.resolve(true);
    },
    addVersion(v) {
      const kept = made(v);
      if (!rowAllowed(P.version.insert, versionRow(kept), f)) return refused('this version');
      db.t.libraryVersions.push(kept);
      return Promise.resolve();
    },
    version(tenantId, itemId, version) {
      const v = db.t.libraryVersions[at(itemId, version)];
      return Promise.resolve(v?.tenantId === tenantId && seeVersion(v) ? v : null);
    },
    versions(tenantId, itemId) {
      return Promise.resolve(
        db.t.libraryVersions
          .filter(v => v.tenantId === tenantId && v.itemId === itemId && seeVersion(v))
          .sort((a, b) => b.version - a.version),
      );
    },
    versionState(tenantId, itemId) {
      const i = db.t.libraryItems.get(itemId);
      if (i?.tenantId !== tenantId || !f.holds(tenantId)) return Promise.resolve({ last: 0, open: null });
      const open = db.t.libraryVersions.find(v => v.itemId === itemId && OPEN_VERSION_STATUSES.includes(v.status));
      return Promise.resolve({ last: last(itemId), open: open?.status ?? null });
    },
    saveVersion(v, expected) {
      const k = at(v.itemId, v.version);
      const was = db.t.libraryVersions[k];
      if (!was || was.tenantId !== v.tenantId || was.status !== expected) return Promise.resolve(false);
      if (!seeVersion(was) || !P.version.update || !rowAllowed(P.version.update, versionRow(was), f)) return Promise.resolve(false);
      const no = step(was, v);
      if (no === 'fixed')
        return Promise.reject(new NoemaError('input.constraint', 'a version keeps its maker and decision', { params: { rule: 'check' } }));
      if (no) return Promise.reject(rule(no));
      db.t.libraryVersions[k] = Object.freeze({ ...v });
      if (v.status === 'published') {
        // the publishing trigger: the former published version is superseded, the item's published version moves
        db.t.libraryVersions = db.t.libraryVersions.map(x =>
          x.itemId === v.itemId && x.version !== v.version && x.status === 'published' ? Object.freeze({ ...x, status: 'superseded' }) : x,
        );
        const item = db.t.libraryItems.get(v.itemId);
        if (item)
          db.t.libraryItems.set(
            item.id,
            Object.freeze({
              ...item,
              publishedVersion: v.version,
              updatedAt: v.publishedAt ?? item.updatedAt,
              revision: item.revision + 1,
            }),
          );
      }
      return Promise.resolve(true);
    },
    versionsWith(tenantId, statuses, limit) {
      return Promise.resolve(
        db.t.libraryVersions
          .filter(v => v.tenantId === tenantId && statuses.includes(v.status) && seeVersion(v))
          .sort((a, b) => (a.submittedAt ?? a.madeAt) - (b.submittedAt ?? b.madeAt) || a.itemId.localeCompare(b.itemId))
          .slice(0, limit),
      );
    },
    addCopy(c) {
      if (!rowAllowed(P.copy.insert, copyRow(c), f)) return refused('this course copy');
      const key = copySourceKey(c.source);
      if (
        db.t.courseCopies.some(
          x => x.tenantId === c.tenantId && copySourceKey(x.source) === key && x.toClassId === c.toClassId && x.toTermId === c.toTermId,
        )
      )
        return Promise.resolve(false);
      db.t.courseCopies.push(Object.freeze({ ...c }));
      return Promise.resolve(true);
    },
    copies(tenantId, toClassId) {
      return Promise.resolve(
        db.t.courseCopies
          .filter(c => c.tenantId === tenantId && c.toClassId === toClassId && rowAllowed(P.copy.select, copyRow(c), f))
          .sort((a, b) => b.copiedAt - a.copiedAt),
      );
    },
  };
}
