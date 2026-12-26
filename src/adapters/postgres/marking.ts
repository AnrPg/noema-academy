/**
 * MarkingStore over cloud/sql/institutions/053_marking.sql (plan S1-MARK, docs/adr/089), in the tenancy transaction:
 * row-level security names the person; a script leans on its sitting, a response on its script's code, a score on its
 * response (and 053's trigger checks the markers it names), an appeal on its script, a flag on its item's version. Changes
 * are compare-and-swaps on the revision; a score and an analysis are only ever inserted; a flag raised again keeps its
 * first raise (ON CONFLICT … DO UPDATE). Statements are parameterised; lists travel as text[], structured values as jsonb.
 */
import type {
  Allocation,
  Answer,
  Appeal,
  ItemAnalysis,
  ItemFlagRecord,
  ItemRubric,
  MarkerRule,
  MarkingSetup,
  Response,
  ResultItem,
  Score,
  Script,
  SecondMarking,
} from '../../contracts/marking.ts';
import type { ItemKind } from '../../contracts/exams.ts';
import type { AppealQuery, FlagQuery, MarkingStore } from '../../ports/marking.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));
const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);
const asJson = (v: unknown): string => JSON.stringify(v);

interface SetupRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  blind: boolean;
  allocation: Allocation;
  markers: string[];
  rules: unknown;
  rubrics: unknown;
  second: unknown;
  appeal_days: Num;
  status: MarkingSetup['status'];
  revealed_at: Num | null;
  revealed_by: string | null;
  revealed_early: boolean;
  revealed_reason: string;
  finalised_at: Num | null;
  finalised_by: string | null;
  released_at: Num | null;
  released_by: string | null;
  category: string | null;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const SETUP =
  'tenant_id, exam_id, class_id, unit_id, blind, allocation, markers, rules, rubrics, second, appeal_days, status, revealed_at, revealed_by, revealed_early, revealed_reason, finalised_at, finalised_by, released_at, released_by, category, updated_by, updated_at, revision';
const setupOf = (r: SetupRow): MarkingSetup =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    blind: r.blind,
    allocation: r.allocation,
    markers: Object.freeze([...r.markers]),
    rules: Object.freeze(json(r.rules) as MarkerRule[]),
    rubrics: Object.freeze(json(r.rubrics) as ItemRubric[]),
    second: r.second === null ? null : Object.freeze(json(r.second) as SecondMarking),
    appealDays: Number(r.appeal_days),
    status: r.status,
    revealedAt: num(r.revealed_at),
    revealedBy: r.revealed_by,
    revealedEarly: r.revealed_early,
    revealedReason: r.revealed_reason,
    finalisedAt: num(r.finalised_at),
    finalisedBy: r.finalised_by,
    releasedAt: num(r.released_at),
    releasedBy: r.released_by,
    category: r.category,
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ScriptRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  learner_id: string;
  code: string;
  variant_id: string | null;
  status: Script['status'];
  items: unknown;
  total: Num | null;
  max: Num | null;
  comparable: boolean;
  entries: string[];
  released_at: Num | null;
  appeal_until: Num | null;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const SCRIPT =
  'tenant_id, exam_id, class_id, unit_id, learner_id, code, variant_id, status, items, total, max, comparable, entries, released_at, appeal_until, updated_by, updated_at, revision';
const scriptOf = (r: ScriptRow): Script =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    learnerId: r.learner_id,
    code: r.code,
    variantId: r.variant_id,
    status: r.status,
    items: Object.freeze(json(r.items) as ResultItem[]),
    total: num(r.total),
    max: num(r.max),
    comparable: r.comparable,
    entries: Object.freeze([...r.entries]),
    releasedAt: num(r.released_at),
    appealUntil: num(r.appeal_until),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ResponseRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  code: string;
  position: Num;
  item_id: string;
  version: Num;
  kind: ItemKind;
  outcome_id: string;
  level: string;
  max: Num;
  item_values: unknown;
  option_order: unknown;
  answer: unknown;
  markers: string[];
  second: boolean;
  recorded_by: string;
  recorded_at: Num;
  revision: Num;
}
const RESPONSE =
  'tenant_id, exam_id, class_id, unit_id, code, position, item_id, version, kind, outcome_id, level, max, item_values, option_order, answer, markers, second, recorded_by, recorded_at, revision';
const responseOf = (r: ResponseRow): Response =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    code: r.code,
    position: Number(r.position),
    itemId: r.item_id,
    version: Number(r.version),
    kind: r.kind,
    outcomeId: r.outcome_id,
    level: r.level,
    max: Number(r.max),
    values: Object.freeze(json(r.item_values) as Record<string, number>),
    order: Object.freeze(json(r.option_order) as number[]),
    answer: r.answer === null ? null : Object.freeze(json(r.answer) as Answer),
    markers: Object.freeze([...r.markers]),
    second: r.second,
    recordedBy: r.recorded_by,
    recordedAt: Number(r.recorded_at),
    revision: Number(r.revision),
  });

interface ScoreRow {
  id: string;
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  code: string;
  position: Num;
  round: Score['round'];
  points: Num;
  levels: unknown;
  note: string;
  replaces: string | null;
  reason: string;
  markers: string[];
  marked_by: string;
  marked_at: Num;
}
const SCORE =
  'id, tenant_id, exam_id, class_id, unit_id, code, position, round, points, levels, note, replaces, reason, markers, marked_by, marked_at';
const scoreOf = (r: ScoreRow): Score =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    code: r.code,
    position: Number(r.position),
    round: r.round,
    points: Number(r.points),
    levels: r.levels === null ? null : Object.freeze(json(r.levels) as Record<string, string>),
    note: r.note,
    replaces: r.replaces,
    reason: r.reason,
    markers: Object.freeze([...r.markers]),
    markedBy: r.marked_by,
    markedAt: Number(r.marked_at),
  });

interface AppealRow {
  id: string;
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  learner_id: string;
  position: Num;
  reason: string;
  filed_by: string;
  filed_at: Num;
  status: Appeal['status'];
  reviewer_id: string | null;
  same_marker: boolean;
  before: Num;
  after: Num | null;
  score_id: string | null;
  decision: string;
  decided_by: string | null;
  decided_at: Num | null;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const APPEAL =
  'id, tenant_id, exam_id, class_id, unit_id, learner_id, position, reason, filed_by, filed_at, status, reviewer_id, same_marker, before, after, score_id, decision, decided_by, decided_at, updated_by, updated_at, revision';
const appealOf = (r: AppealRow): Appeal =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    learnerId: r.learner_id,
    position: Number(r.position),
    reason: r.reason,
    filedBy: r.filed_by,
    filedAt: Number(r.filed_at),
    status: r.status,
    reviewerId: r.reviewer_id,
    sameMarker: r.same_marker,
    before: Number(r.before),
    after: num(r.after),
    scoreId: r.score_id,
    decision: r.decision,
    decidedBy: r.decided_by,
    decidedAt: num(r.decided_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface AnalysisRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  run: Num;
  scripts: Num;
  suppressed: boolean;
  items: unknown;
  variants: unknown;
  computed_by: string;
  computed_at: Num;
}
const ANALYSIS = 'tenant_id, exam_id, class_id, unit_id, run, scripts, suppressed, items, variants, computed_by, computed_at';
const analysisOf = (r: AnalysisRow): ItemAnalysis =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    run: Number(r.run),
    scripts: Number(r.scripts),
    suppressed: r.suppressed,
    items: Object.freeze(json(r.items) as ItemAnalysis['items']),
    variants: Object.freeze(json(r.variants) as ItemAnalysis['variants']),
    computedBy: r.computed_by,
    computedAt: Number(r.computed_at),
  });

interface FlagRow {
  tenant_id: string;
  item_id: string;
  version: Num;
  exam_id: string;
  flag: ItemFlagRecord['flag'];
  value: Num;
  status: ItemFlagRecord['status'];
  note: string;
  raised_by: string;
  raised_at: Num;
  reviewed_by: string | null;
  reviewed_at: Num | null;
}
const FLAG = 'tenant_id, item_id, version, exam_id, flag, value, status, note, raised_by, raised_at, reviewed_by, reviewed_at';
const flagOf = (r: FlagRow): ItemFlagRecord =>
  Object.freeze({
    tenantId: r.tenant_id,
    itemId: r.item_id,
    version: Number(r.version),
    examId: r.exam_id,
    flag: r.flag,
    value: Number(r.value),
    status: r.status,
    note: r.note,
    raisedBy: r.raised_by,
    raisedAt: Number(r.raised_at),
    reviewedBy: r.reviewed_by,
    reviewedAt: num(r.reviewed_at),
  });

export function pgMarkingStore(tx: SqlClient): MarkingStore {
  return {
    async saveSetup(s, expected) {
      const values = [
        s.tenantId,
        s.examId,
        s.classId,
        s.unitId,
        s.blind,
        s.allocation,
        [...s.markers],
        asJson(s.rules),
        asJson(s.rubrics),
        s.second === null ? null : asJson(s.second),
        s.appealDays,
        s.status,
        s.revealedAt,
        s.revealedBy,
        s.revealedEarly,
        s.revealedReason,
        s.finalisedAt,
        s.finalisedBy,
        s.releasedAt,
        s.releasedBy,
        s.category,
        s.updatedBy,
        s.updatedAt,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ exam_id: string }>(
              `insert into inst.exam_marking (${SETUP}) values ($1, $2, $3, $4, $5, $6, $7::text[], ($8::text)::jsonb, ($9::text)::jsonb,
                 ($10::text)::jsonb, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, 1)
               on conflict (tenant_id, exam_id) do nothing returning exam_id`,
              values,
            )
          : await tx.query<{ exam_id: string }>(
              `update inst.exam_marking set class_id = $3, unit_id = $4, blind = $5, allocation = $6, markers = $7::text[],
                      rules = ($8::text)::jsonb, rubrics = ($9::text)::jsonb, second = ($10::text)::jsonb, appeal_days = $11, status = $12,
                      revealed_at = $13, revealed_by = $14, revealed_early = $15, revealed_reason = $16, finalised_at = $17,
                      finalised_by = $18, released_at = $19, released_by = $20, category = $21, updated_by = $22, updated_at = $23,
                      revision = $24 + 1
                where tenant_id = $1 and exam_id = $2 and revision = $24 returning exam_id`,
              [...values, expected],
            );
      return rows.length === 1;
    },
    async setup(tenantId, examId) {
      const rows = await tx.query<SetupRow>(`select ${SETUP} from inst.exam_marking where tenant_id = $1 and exam_id = $2`, [
        tenantId,
        examId,
      ]);
      return rows[0] ? setupOf(rows[0]) : null;
    },

    async saveScript(s, expected) {
      const values = [
        s.tenantId,
        s.examId,
        s.classId,
        s.unitId,
        s.learnerId,
        s.code,
        s.variantId,
        s.status,
        asJson(s.items),
        s.total,
        s.max,
        s.comparable,
        [...s.entries],
        s.releasedAt,
        s.appealUntil,
        s.updatedBy,
        s.updatedAt,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ code: string }>(
              `insert into inst.exam_scripts (${SCRIPT}) values ($1, $2, $3, $4, $5, $6, $7, $8, ($9::text)::jsonb, $10, $11, $12, $13::text[], $14, $15,
                 $16, $17, 1)
               on conflict do nothing returning code`,
              values,
            )
          : await tx.query<{ code: string }>(
              `update inst.exam_scripts set class_id = $3, unit_id = $4, code = $6, variant_id = $7, status = $8, items = ($9::text)::jsonb,
                      total = $10, max = $11, comparable = $12, entries = $13::text[], released_at = $14, appeal_until = $15, updated_by = $16,
                      updated_at = $17, revision = $18 + 1
                where tenant_id = $1 and exam_id = $2 and learner_id = $5 and revision = $18 returning code`,
              [...values, expected],
            );
      return rows.length === 1;
    },
    async scripts(tenantId, examId) {
      const rows = await tx.query<ScriptRow>(
        `select ${SCRIPT} from inst.exam_scripts where tenant_id = $1 and exam_id = $2 order by code`,
        [tenantId, examId],
      );
      return rows.map(scriptOf);
    },
    async script(tenantId, examId, learnerId) {
      const rows = await tx.query<ScriptRow>(
        `select ${SCRIPT} from inst.exam_scripts where tenant_id = $1 and exam_id = $2 and learner_id = $3`,
        [tenantId, examId, learnerId],
      );
      return rows[0] ? scriptOf(rows[0]) : null;
    },
    async scriptsOf(tenantId, learnerId) {
      const rows = await tx.query<ScriptRow>(
        `select ${SCRIPT} from inst.exam_scripts where tenant_id = $1 and learner_id = $2 order by exam_id`,
        [tenantId, learnerId],
      );
      return rows.map(scriptOf);
    },

    async saveResponse(r, expected) {
      const values = [
        r.tenantId,
        r.examId,
        r.classId,
        r.unitId,
        r.code,
        r.position,
        r.itemId,
        r.version,
        r.kind,
        r.outcomeId,
        r.level,
        r.max,
        asJson(r.values),
        asJson(r.order),
        r.answer === null ? null : asJson(r.answer),
        [...r.markers],
        r.second,
        r.recordedBy,
        r.recordedAt,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ code: string }>(
              `insert into inst.exam_responses (${RESPONSE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, ($13::text)::jsonb,
                 ($14::text)::jsonb, ($15::text)::jsonb, $16::text[], $17, $18, $19, 1)
               on conflict (tenant_id, exam_id, code, position) do nothing returning code`,
              values,
            )
          : await tx.query<{ code: string }>(
              `update inst.exam_responses set class_id = $3, unit_id = $4, item_id = $7, version = $8, kind = $9, outcome_id = $10, level = $11,
                      max = $12, item_values = ($13::text)::jsonb, option_order = ($14::text)::jsonb, answer = ($15::text)::jsonb,
                      markers = $16::text[], second = $17, recorded_by = $18, recorded_at = $19, revision = $20 + 1
                where tenant_id = $1 and exam_id = $2 and code = $5 and position = $6 and revision = $20 returning code`,
              [...values, expected],
            );
      return rows.length === 1;
    },
    async responses(tenantId, examId, code) {
      const rows = await tx.query<ResponseRow>(
        `select ${RESPONSE} from inst.exam_responses
          where tenant_id = $1 and exam_id = $2 and ($3::text is null or code = $3) order by code, position`,
        [tenantId, examId, code ?? null],
      );
      return rows.map(responseOf);
    },

    async addScore(s) {
      await tx.query(
        `insert into inst.exam_scores (${SCORE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, ($10::text)::jsonb, $11, $12, $13, $14::text[], $15, $16)`,
        [
          s.id,
          s.tenantId,
          s.examId,
          s.classId,
          s.unitId,
          s.code,
          s.position,
          s.round,
          s.points,
          s.levels === null ? null : asJson(s.levels),
          s.note,
          s.replaces,
          s.reason,
          [...s.markers],
          s.markedBy,
          s.markedAt,
        ],
      );
    },
    async scores(tenantId, examId, q = {}) {
      const rows = await tx.query<ScoreRow>(
        `select ${SCORE} from inst.exam_scores
          where tenant_id = $1 and exam_id = $2 and ($3::text is null or code = $3) and ($4::int is null or position = $4)
          order by marked_at, id`,
        [tenantId, examId, q.code ?? null, q.position ?? null],
      );
      return rows.map(scoreOf);
    },

    async saveAppeal(a, expected) {
      const values = [
        a.id,
        a.tenantId,
        a.examId,
        a.classId,
        a.unitId,
        a.learnerId,
        a.position,
        a.reason,
        a.filedBy,
        a.filedAt,
        a.status,
        a.reviewerId,
        a.sameMarker,
        a.before,
        a.after,
        a.scoreId,
        a.decision,
        a.decidedBy,
        a.decidedAt,
        a.updatedBy,
        a.updatedAt,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ id: string }>(
              `insert into inst.exam_appeals (${APPEAL}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18,
                 $19, $20, $21, 1)
               on conflict (id) do nothing returning id`,
              values,
            )
          : await tx.query<{ id: string }>(
              `update inst.exam_appeals set status = $3, reviewer_id = $4, same_marker = $5, before = $6, after = $7, score_id = $8,
                      decision = $9, decided_by = $10, decided_at = $11, updated_by = $12, updated_at = $13, revision = $14 + 1
                where tenant_id = $2 and id = $1 and revision = $14 returning id`,
              [a.id, a.tenantId, ...values.slice(10), expected],
            );
      return rows.length === 1;
    },
    async appeal(tenantId, id) {
      const rows = await tx.query<AppealRow>(`select ${APPEAL} from inst.exam_appeals where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? appealOf(rows[0]) : null;
    },
    async appeals(tenantId, q: AppealQuery) {
      const rows = await tx.query<AppealRow>(
        `select ${APPEAL} from inst.exam_appeals
          where tenant_id = $1 and ($2::text is null or exam_id = $2) and ($3::text is null or learner_id = $3)
            and ($4::text is null or status = $4)
          order by filed_at desc, id`,
        [tenantId, q.examId ?? null, q.learnerId ?? null, q.status ?? null],
      );
      return rows.map(appealOf);
    },

    async addAnalysis(a) {
      await tx.query(
        `insert into inst.exam_item_analyses (${ANALYSIS}) values ($1, $2, $3, $4, $5, $6, $7, ($8::text)::jsonb, ($9::text)::jsonb, $10, $11)`,
        [
          a.tenantId,
          a.examId,
          a.classId,
          a.unitId,
          a.run,
          a.scripts,
          a.suppressed,
          asJson(a.items),
          asJson(a.variants),
          a.computedBy,
          a.computedAt,
        ],
      );
    },
    async latestAnalysis(tenantId, examId) {
      const rows = await tx.query<AnalysisRow>(
        `select ${ANALYSIS} from inst.exam_item_analyses where tenant_id = $1 and exam_id = $2 order by run desc limit 1`,
        [tenantId, examId],
      );
      return rows[0] ? analysisOf(rows[0]) : null;
    },
    async saveFlag(x) {
      await tx.query(
        `insert into inst.exam_item_flags (${FLAG}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         on conflict (tenant_id, item_id, version, exam_id, flag) do update
           set value = excluded.value, status = excluded.status, note = excluded.note, reviewed_by = excluded.reviewed_by,
               reviewed_at = excluded.reviewed_at`,
        [x.tenantId, x.itemId, x.version, x.examId, x.flag, x.value, x.status, x.note, x.raisedBy, x.raisedAt, x.reviewedBy, x.reviewedAt],
      );
    },
    async flags(tenantId, q: FlagQuery) {
      const rows = await tx.query<FlagRow>(
        `select ${FLAG} from inst.exam_item_flags
          where tenant_id = $1 and ($2::text[] is null or item_id = any($2::text[])) and ($3::text is null or exam_id = $3)
            and ($4::text is null or status = $4)
          order by item_id, version, exam_id, flag`,
        [tenantId, q.itemIds ? [...q.itemIds] : null, q.examId ?? null, q.status ?? null],
      );
      return rows.map(flagOf);
    },
  };
}
