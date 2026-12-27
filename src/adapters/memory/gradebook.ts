/**
 * GradebookStore in memory, as cloud/sql/institutions/022_gradebook.sql: the generated row rules (policyOf) and the
 * triggers (a correction replaces an entry of the same learner, class and category, once, with a reason; an entry dated
 * before the lock needs a reason; a lock never moves back). Entries are never changed. Its tables live in the memory
 * tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, RECORD_GRADE_READERS, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { GradeEntry, Gradebook, Scale } from '../../contracts/gradebook.ts';
import type { GradebookStore } from '../../ports/gradebook.ts';

export interface GradebookTables {
  /** key: tenant|class */
  gradebooks: Map<string, Gradebook>;
  gradeScales: Scale[];
  gradeEntries: GradeEntry[];
}

const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fails = (what: string): Promise<never> => Promise.reject(new Error(what));

export function gradebookFor(db: { t: GradebookTables }, f: RowFacts): GradebookStore {
  const pb = policyOf('gradebooks');
  const ps = policyOf('grade_scales');
  const pe = policyOf('grade_entries');
  const brow = (b: Gradebook) => ({ tenant_id: b.tenantId, class_id: b.classId, set_by: b.setBy });
  const srow = (s: Scale) => ({ tenant_id: s.tenantId, created_by: s.createdBy });
  const erow = (e: GradeEntry) => ({ tenant_id: e.tenantId, class_id: e.classId, learner_id: e.learnerId, recorded_by: e.recordedBy });
  return {
    setBook(b) {
      const key = `${b.tenantId}|${b.classId}`;
      const was = db.t.gradebooks.get(key);
      if (was) {
        if (!pb.update || !rowAllowed(pb.select, brow(was), f) || !rowAllowed(pb.update, brow(was), f)) return refused('this gradebook');
        if (!rowAllowed(pb.updateCheck ?? pb.update, brow(b), f)) return refused('this gradebook');
        if (was.lockedUntil !== null && (b.lockedUntil === null || b.lockedUntil < was.lockedUntil))
          return fails('a lock never moves back');
      } else if (!rowAllowed(pb.insert, brow(b), f)) return refused('this gradebook');
      db.t.gradebooks.set(key, b);
      return Promise.resolve();
    },
    book(tenantId, classId) {
      const b = db.t.gradebooks.get(`${tenantId}|${classId}`);
      return Promise.resolve(b && rowAllowed(pb.select, brow(b), f) ? b : null);
    },
    addScale(s) {
      if (!rowAllowed(ps.insert, srow(s), f)) return refused('this scale');
      if (db.t.gradeScales.some(x => x.id === s.id)) return fails(`scale ${s.id} exists`);
      db.t.gradeScales = [...db.t.gradeScales, s];
      return Promise.resolve();
    },
    scale(id) {
      const s = db.t.gradeScales.find(x => x.id === id);
      return Promise.resolve(s && rowAllowed(ps.select, srow(s), f) ? s : null);
    },
    scales(tenantId) {
      return Promise.resolve(
        db.t.gradeScales
          .filter(s => s.tenantId === tenantId && rowAllowed(ps.select, srow(s), f))
          .sort((a, b) => a.createdAt - b.createdAt),
      );
    },
    record(e) {
      if (!rowAllowed(pe.insert, erow(e), f)) return refused('this entry');
      if (db.t.gradeEntries.some(x => x.id === e.id)) return fails(`entry ${e.id} exists`);
      let old: GradeEntry | undefined;
      if (e.replaces !== null) {
        old = db.t.gradeEntries.find(x => x.id === e.replaces);
        if (
          !old ||
          old.classId !== e.classId ||
          old.learnerId !== e.learnerId ||
          old.category !== e.category ||
          old.tenantId !== e.tenantId
        )
          return fails('a correction replaces an entry of the same learner, class and category');
        if (!e.reason.trim()) return fails('a correction says why');
        if (db.t.gradeEntries.some(x => x.replaces === e.replaces)) return fails('an entry is replaced once');
      }
      const lock = db.t.gradebooks.get(`${e.tenantId}|${e.classId}`)?.lockedUntil ?? null;
      if (lock !== null && (e.takenAt < lock || (old !== undefined && old.takenAt < lock)) && !e.reason.trim())
        return fails('the period is locked: say why');
      db.t.gradeEntries = [...db.t.gradeEntries, e];
      return Promise.resolve();
    },
    entriesOf(tenantId, learnerId) {
      return Promise.resolve(
        db.t.gradeEntries
          .filter(e => e.tenantId === tenantId && e.learnerId === learnerId && rowAllowed(pe.select, erow(e), f))
          .sort(
            (a, b) =>
              (a.classId < b.classId ? -1 : a.classId > b.classId ? 1 : 0) ||
              a.takenAt - b.takenAt ||
              a.recordedAt - b.recordedAt ||
              (a.id < b.id ? -1 : 1),
          ),
      );
    },
    recordEntries(tenantId, learnerId, classIds) {
      const wanted = new Set(classIds);
      return Promise.resolve(
        db.t.gradeEntries
          .filter(
            e =>
              e.tenantId === tenantId && e.learnerId === learnerId && wanted.has(e.classId) && rowAllowed(RECORD_GRADE_READERS, erow(e), f),
          )
          .sort(
            (a, b) =>
              (a.classId < b.classId ? -1 : a.classId > b.classId ? 1 : 0) ||
              a.takenAt - b.takenAt ||
              a.recordedAt - b.recordedAt ||
              (a.id < b.id ? -1 : 1),
          ),
      );
    },
    entries(classId, learnerId) {
      return Promise.resolve(
        db.t.gradeEntries
          .filter(e => e.classId === classId && (learnerId === null || e.learnerId === learnerId) && rowAllowed(pe.select, erow(e), f))
          .sort((a, b) => a.takenAt - b.takenAt || a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1)),
      );
    },
  };
}
