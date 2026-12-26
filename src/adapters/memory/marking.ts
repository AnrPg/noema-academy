/**
 * MarkingStore in memory, as cloud/sql/institutions/053_marking.sql: the generated row rules (policyOf), the keys (a
 * script leans on its sitting, a response on its script's code, a score on its response, an appeal on its script, a flag
 * on its item's version), a code used once per exam, a score never changed and naming its response's markers as they
 * stand (053's trigger), a flag whose review stays when an analysis raises it again. Its tables live in the memory
 * tenancy's (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { Sitting } from '../../contracts/exams.ts';
import type { Appeal, ItemAnalysis, ItemFlagRecord, MarkingSetup, Response, Score, Script } from '../../contracts/marking.ts';
import type { AppealQuery, FlagQuery, MarkingStore } from '../../ports/marking.ts';

export interface MarkingTables {
  /** key: tenant \u0000 exam */
  examMarking: Map<string, MarkingSetup>;
  /** key: tenant \u0000 exam \u0000 learner */
  examScripts: Map<string, Script>;
  /** key: tenant \u0000 exam \u0000 code \u0000 position */
  examResponses: Map<string, Response>;
  examScores: Map<string, Score>;
  examAppeals: Map<string, Appeal>;
  /** key: tenant \u0000 exam \u0000 run */
  examAnalyses: Map<string, ItemAnalysis>;
  /** key: tenant \u0000 item \u0000 version \u0000 exam \u0000 flag */
  examFlags: Map<string, ItemFlagRecord>;
}

export const emptyMarkingTables = (): MarkingTables => ({
  examMarking: new Map(),
  examScripts: new Map(),
  examResponses: new Map(),
  examScores: new Map(),
  examAppeals: new Map(),
  examAnalyses: new Map(),
  examFlags: new Map(),
});

/** A copy of the marking tables (a unit of work's rollback point). */
export const copyMarkingTables = (t: MarkingTables): MarkingTables => ({
  examMarking: new Map(t.examMarking),
  examScripts: new Map(t.examScripts),
  examResponses: new Map(t.examResponses),
  examScores: new Map(t.examScores),
  examAppeals: new Map(t.examAppeals),
  examAnalyses: new Map(t.examAnalyses),
  examFlags: new Map(t.examFlags),
});

const k = (...parts: (string | number)[]): string => parts.map(String).join('\u0000');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const freeze = <T extends object>(x: T): T => Object.freeze(structuredClone(x));
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The tables of the exams it leans on (051): an exam, its sittings, its items' versions. */
interface Leans {
  exams: Map<string, { readonly tenantId: string }>;
  examSittings: Map<string, Sitting>;
  examItemVersions: Map<string, unknown>;
}

export function markingFor(db: { t: MarkingTables & Leans }, f: RowFacts): MarkingStore {
  const P = {
    setup: policyOf('exam_marking'),
    script: policyOf('exam_scripts'),
    response: policyOf('exam_responses'),
    score: policyOf('exam_scores'),
    appeal: policyOf('exam_appeals'),
    analysis: policyOf('exam_item_analyses'),
    flag: policyOf('exam_item_flags'),
  };
  const ok = (rule: Parameters<typeof rowAllowed>[0] | undefined, row: Record<string, unknown>): boolean =>
    rule !== undefined && rowAllowed(rule, row, f);
  const place = (x: { tenantId: string; classId: string | null; unitId: string | null }) => ({
    tenant_id: x.tenantId,
    class_id: x.classId,
    unit_id: x.unitId,
  });
  const setupRow = (s: MarkingSetup) => ({ ...place(s), markers: s.markers, updated_by: s.updatedBy });
  const scriptRow = (s: Script) => ({ ...place(s), learner_id: s.learnerId, status: s.status, updated_by: s.updatedBy });
  const responseRow = (r: Response) => ({ ...place(r), markers: r.markers, recorded_by: r.recordedBy });
  const scoreRow = (s: Score) => ({ ...place(s), markers: s.markers, marked_by: s.markedBy });
  const appealRow = (a: Appeal) => ({
    ...place(a),
    learner_id: a.learnerId,
    filed_by: a.filedBy,
    reviewer_id: a.reviewerId,
    updated_by: a.updatedBy,
  });
  const analysisRow = (a: ItemAnalysis) => ({ ...place(a), computed_by: a.computedBy });
  const flagRow = (x: ItemFlagRecord) => ({ tenant_id: x.tenantId, raised_by: x.raisedBy });
  const examThere = (tenantId: string, examId: string): boolean => db.t.exams.get(examId)?.tenantId === tenantId;

  /** keep a row at a revision (0: new), as the adapters' compare-and-swap */
  const cas = <T extends { readonly revision: number }>(
    map: Map<string, T>,
    key: string,
    next: T,
    expected: number,
    rules: { select: unknown; insert: unknown; update?: unknown; updateCheck?: unknown },
    row: (x: T) => Record<string, unknown>,
    what: string,
    exists: () => string | null,
  ): Promise<boolean> => {
    const was = map.get(key);
    type Rule = Parameters<typeof rowAllowed>[0];
    if (expected === 0) {
      if (was) return Promise.resolve(false);
      const missing = exists();
      if (missing) return Promise.reject(new Error(missing));
      if (!ok(rules.insert as Rule, row(next))) return refused(what);
    } else {
      if (!was || was.revision !== expected || !ok(rules.select as Rule, row(was)) || !ok(rules.update as Rule, row(was)))
        return Promise.resolve(false);
      if (!ok((rules.updateCheck ?? rules.update) as Rule, row(next))) return refused(what);
    }
    map.set(key, freeze({ ...next, revision: expected + 1 }));
    return Promise.resolve(true);
  };

  return {
    saveSetup(s, expected) {
      return cas(db.t.examMarking, k(s.tenantId, s.examId), s, expected, P.setup, setupRow, 'this setup', () =>
        examThere(s.tenantId, s.examId) ? null : 'no such exam',
      );
    },
    setup(tenantId, examId) {
      const s = db.t.examMarking.get(k(tenantId, examId));
      return Promise.resolve(s && ok(P.setup.select, setupRow(s)) ? s : null);
    },

    saveScript(s, expected) {
      if (expected === 0)
        for (const x of db.t.examScripts.values())
          if (x.tenantId === s.tenantId && x.examId === s.examId && x.code === s.code) return Promise.resolve(false);
      return cas(db.t.examScripts, k(s.tenantId, s.examId, s.learnerId), s, expected, P.script, scriptRow, 'this script', () =>
        db.t.examSittings.has(k(s.tenantId, s.examId, s.learnerId)) ? null : 'no such sitting',
      );
    },
    scripts(tenantId, examId) {
      return Promise.resolve(
        [...db.t.examScripts.values()]
          .filter(s => s.tenantId === tenantId && s.examId === examId && ok(P.script.select, scriptRow(s)))
          .sort((a, b) => a.code.localeCompare(b.code)),
      );
    },
    script(tenantId, examId, learnerId) {
      const s = db.t.examScripts.get(k(tenantId, examId, learnerId));
      return Promise.resolve(s && ok(P.script.select, scriptRow(s)) ? s : null);
    },
    scriptsOf(tenantId, learnerId) {
      return Promise.resolve(
        [...db.t.examScripts.values()]
          .filter(s => s.tenantId === tenantId && s.learnerId === learnerId && ok(P.script.select, scriptRow(s)))
          .sort((a, b) => a.examId.localeCompare(b.examId)),
      );
    },

    saveResponse(r, expected) {
      return cas(
        db.t.examResponses,
        k(r.tenantId, r.examId, r.code, r.position),
        r,
        expected,
        P.response,
        responseRow,
        'this response',
        () =>
          [...db.t.examScripts.values()].some(s => s.tenantId === r.tenantId && s.examId === r.examId && s.code === r.code)
            ? null
            : 'no such script',
      );
    },
    responses(tenantId, examId, code) {
      return Promise.resolve(
        [...db.t.examResponses.values()]
          .filter(
            r =>
              r.tenantId === tenantId &&
              r.examId === examId &&
              (code === undefined || r.code === code) &&
              ok(P.response.select, responseRow(r)),
          )
          .sort((a, b) => a.code.localeCompare(b.code) || a.position - b.position),
      );
    },

    addScore(s) {
      if (db.t.examScores.has(s.id)) return Promise.reject(new Error('duplicate key: exam_scores'));
      const r = db.t.examResponses.get(k(s.tenantId, s.examId, s.code, s.position));
      if (!r) return Promise.reject(new Error('no such response'));
      if (s.replaces !== null && !db.t.examScores.has(s.replaces)) return Promise.reject(new Error('no such score'));
      if ((s.replaces !== null || s.round === 'moderation' || s.round === 'appeal') && !s.reason.trim())
        return Promise.reject(new Error('check: a score that replaces another says why'));
      if (!ok(P.score.insert, scoreRow(s))) return refused('this score');
      // 053's trigger: the markers named are the response's, as the person may read it
      if (!ok(P.response.select, responseRow(r)) || !sameList(r.markers, s.markers)) return refused('the markers of this score');
      db.t.examScores.set(s.id, freeze(s));
      return Promise.resolve();
    },
    scores(tenantId, examId, q = {}) {
      return Promise.resolve(
        [...db.t.examScores.values()]
          .filter(
            s =>
              s.tenantId === tenantId &&
              s.examId === examId &&
              (q.code === undefined || s.code === q.code) &&
              (q.position === undefined || s.position === q.position) &&
              ok(P.score.select, scoreRow(s)),
          )
          .sort((a, b) => a.markedAt - b.markedAt || a.id.localeCompare(b.id)),
      );
    },

    saveAppeal(a, expected) {
      return cas(db.t.examAppeals, a.id, a, expected, P.appeal, appealRow, 'this appeal', () =>
        db.t.examScripts.has(k(a.tenantId, a.examId, a.learnerId)) ? null : 'no such script',
      );
    },
    appeal(tenantId, id) {
      const a = db.t.examAppeals.get(id);
      return Promise.resolve(a && a.tenantId === tenantId && ok(P.appeal.select, appealRow(a)) ? a : null);
    },
    appeals(tenantId, q: AppealQuery) {
      return Promise.resolve(
        [...db.t.examAppeals.values()]
          .filter(
            a =>
              a.tenantId === tenantId &&
              (q.examId === undefined || a.examId === q.examId) &&
              (q.learnerId === undefined || a.learnerId === q.learnerId) &&
              (q.status === undefined || a.status === q.status) &&
              ok(P.appeal.select, appealRow(a)),
          )
          .sort((a, b) => b.filedAt - a.filedAt || a.id.localeCompare(b.id)),
      );
    },

    addAnalysis(a) {
      const key = k(a.tenantId, a.examId, a.run);
      if (db.t.examAnalyses.has(key)) return Promise.reject(new Error('duplicate key: exam_item_analyses'));
      if (!examThere(a.tenantId, a.examId)) return Promise.reject(new Error('no such exam'));
      if (!ok(P.analysis.insert, analysisRow(a))) return refused('this analysis');
      db.t.examAnalyses.set(key, freeze(a));
      return Promise.resolve();
    },
    latestAnalysis(tenantId, examId) {
      const runs = [...db.t.examAnalyses.values()]
        .filter(a => a.tenantId === tenantId && a.examId === examId && ok(P.analysis.select, analysisRow(a)))
        .sort((a, b) => b.run - a.run);
      return Promise.resolve(runs[0] ?? null);
    },
    saveFlag(x) {
      const key = k(x.tenantId, x.itemId, x.version, x.examId, x.flag);
      if (!db.t.examItemVersions.has(k(x.tenantId, x.itemId, x.version))) return Promise.reject(new Error('no such item version'));
      if (!examThere(x.tenantId, x.examId)) return Promise.reject(new Error('no such exam'));
      const was = db.t.examFlags.get(key);
      if (!was) {
        if (!ok(P.flag.insert, flagRow(x))) return refused('this flag');
        db.t.examFlags.set(key, freeze(x));
      } else {
        if (!ok(P.flag.select, flagRow(was)) || !ok(P.flag.update, flagRow(was)) || !ok(P.flag.update, flagRow(x)))
          return refused('changing this flag');
        // the first raise stays (raised_by, raised_at): the figure, the status and the review move on
        db.t.examFlags.set(key, freeze({ ...x, raisedBy: was.raisedBy, raisedAt: was.raisedAt }));
      }
      return Promise.resolve();
    },
    flags(tenantId, q: FlagQuery) {
      const items = q.itemIds ? new Set(q.itemIds) : null;
      return Promise.resolve(
        [...db.t.examFlags.values()]
          .filter(
            x =>
              x.tenantId === tenantId &&
              (!items || items.has(x.itemId)) &&
              (q.examId === undefined || x.examId === q.examId) &&
              (q.status === undefined || x.status === q.status) &&
              ok(P.flag.select, flagRow(x)),
          )
          .sort(
            (a, b) =>
              a.itemId.localeCompare(b.itemId) || a.version - b.version || a.examId.localeCompare(b.examId) || a.flag.localeCompare(b.flag),
          ),
      );
    },
  };
}

/**
 * Erasure of a person in a tenant, as 006_retention.sql: the learner's scripts go, with their responses and scores
 * (cascade) and the appeals about them; what the person did for others (setups, scripts, responses, scores, appeals,
 * analyses, flags) stays, anonymised, and they leave every list of markers.
 */
export function eraseMarking(
  t: MarkingTables,
  tenant: string,
  who: string,
  anon: string,
): { erased: Record<string, number>; anonymised: Record<string, number> } {
  const erased = { exam_appeals: 0, exam_scores: 0, exam_responses: 0, exam_scripts: 0 };
  const codes = new Set<string>();
  for (const [key, a] of [...t.examAppeals])
    if (a.tenantId === tenant && a.learnerId === who) {
      t.examAppeals.delete(key);
      erased.exam_appeals++;
    }
  for (const [key, s] of [...t.examScripts])
    if (s.tenantId === tenant && s.learnerId === who) {
      codes.add(k(s.examId, s.code));
      t.examScripts.delete(key);
      erased.exam_scripts++;
    }
  for (const [key, s] of [...t.examScores])
    if (s.tenantId === tenant && codes.has(k(s.examId, s.code))) {
      t.examScores.delete(key);
      erased.exam_scores++;
    }
  for (const [key, r] of [...t.examResponses])
    if (r.tenantId === tenant && codes.has(k(r.examId, r.code))) {
      t.examResponses.delete(key);
      erased.exam_responses++;
    }
  const a: Record<string, number> = {};
  const tick = (key: string): void => {
    a[key] = (a[key] ?? 0) + 1;
  };
  const swap = <T extends { readonly tenantId: string }>(
    map: Map<string, T>,
    fields: readonly (keyof T & string)[],
    prefix: string,
  ): void => {
    for (const [key, x] of map) {
      if (x.tenantId !== tenant) continue;
      let next = x;
      for (const fld of fields) {
        const v = x[fld] as unknown;
        if (v === who) {
          tick(`${prefix}_${fld.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}`);
          next = { ...next, [fld]: anon };
        } else if (Array.isArray(v) && (v as unknown[]).includes(who)) {
          tick(`${prefix}_${fld.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}`);
          next = { ...next, [fld]: (v as string[]).map(p => (p === who ? anon : p)) };
        }
      }
      if (next !== x) map.set(key, Object.freeze(next));
    }
  };
  swap(t.examMarking, ['markers', 'updatedBy', 'revealedBy', 'finalisedBy', 'releasedBy'], 'exam_marking');
  for (const [key, s] of t.examMarking)
    if (s.tenantId === tenant && s.rules.some(r => r.markers.includes(who)))
      t.examMarking.set(
        key,
        Object.freeze({ ...s, rules: s.rules.map(r => ({ ...r, markers: r.markers.map(p => (p === who ? anon : p)) })) }),
      );
  swap(t.examScripts, ['updatedBy'], 'exam_scripts');
  swap(t.examResponses, ['markers', 'recordedBy'], 'exam_responses');
  swap(t.examScores, ['markers', 'markedBy'], 'exam_scores');
  swap(t.examAppeals, ['filedBy', 'reviewerId', 'decidedBy', 'updatedBy'], 'exam_appeals');
  swap(t.examAnalyses, ['computedBy'], 'exam_item_analyses');
  swap(t.examFlags, ['raisedBy', 'reviewedBy'], 'exam_item_flags');
  return { erased, anonymised: a };
}

/** A person's export parts of the marking, as 028's inst.export_parts: their scripts (results), responses, scores, appeals. */
export function exportMarking(
  t: MarkingTables,
  tenant: string,
  s: string,
): {
  exam_scripts: Record<string, unknown>[];
  exam_responses: Record<string, unknown>[];
  exam_scores: Record<string, unknown>[];
  exam_appeals: Record<string, unknown>[];
} {
  const mine = [...t.examScripts.values()].filter(x => x.tenantId === tenant && x.learnerId === s);
  const codes = new Set(mine.map(x => k(x.examId, x.code)));
  return {
    exam_scripts: mine.map(x => ({ ...x })),
    exam_responses: [...t.examResponses.values()].filter(x => x.tenantId === tenant && codes.has(k(x.examId, x.code))).map(x => ({ ...x })),
    exam_scores: [...t.examScores.values()].filter(x => x.tenantId === tenant && codes.has(k(x.examId, x.code))).map(x => ({ ...x })),
    exam_appeals: [...t.examAppeals.values()].filter(x => x.tenantId === tenant && x.learnerId === s).map(x => ({ ...x })),
  };
}
