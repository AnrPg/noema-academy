/**
 * ExamStore over cloud/sql/institutions/051_exams.sql (plan S1-ASM, docs/adr/085), in the tenancy transaction: row-level
 * security names the person; an item's versions, an exam's plan, variants, sittings and marks lean on it by foreign keys;
 * a sitting lets its variant go when the variants are drawn again (on delete set null); a mark is replaced only by one
 * given later on a device (ON CONFLICT … WHERE). Changes are compare-and-swaps on the revision (an item's on its
 * version). Statements are parameterised; lists travel as text[], structured values as jsonb.
 */
import type {
  Blueprint,
  CriterionMark,
  Delivery,
  Exam,
  ExamItem,
  ExamItemVersion,
  ExamPlan,
  ItemContent,
  Sitting,
  Variant,
  VariantItem,
} from '../../contracts/exams.ts';
import type { RubricCriterion } from '../../contracts/feedback.ts';
import type { Construct } from '../../contracts/enrolment.ts';
import type { ExamQuery, ExamStore } from '../../ports/exams.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));
const day = (v: unknown): string | null =>
  v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' ? v.slice(0, 10) : null;
const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);
const asJson = (v: unknown): string => JSON.stringify(v);

interface ItemRow {
  id: string;
  tenant_id: string;
  unit_id: string | null;
  shared_with: string[];
  family: string | null;
  status: ExamItem['status'];
  version: Num;
  created_by: string;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
}
const ITEM = 'id, tenant_id, unit_id, shared_with, family, status, version, created_by, created_at, updated_by, updated_at';
const itemOf = (r: ItemRow): ExamItem =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    unitId: r.unit_id,
    sharedWith: Object.freeze([...r.shared_with].sort()),
    family: r.family,
    status: r.status,
    version: Number(r.version),
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
  });

interface VersionRow {
  tenant_id: string;
  item_id: string;
  version: Num;
  content: unknown;
  made_by: string;
  made_at: Num;
}
const VERSION = 'tenant_id, item_id, version, content, made_by, made_at';
const versionOf = (r: VersionRow): ExamItemVersion =>
  Object.freeze({
    tenantId: r.tenant_id,
    itemId: r.item_id,
    version: Number(r.version),
    content: Object.freeze(json(r.content) as ItemContent),
    madeBy: r.made_by,
    madeAt: Number(r.made_at),
  });

interface ExamRow {
  id: string;
  tenant_id: string;
  term_id: string;
  class_id: string | null;
  unit_id: string | null;
  title: string;
  kind: Exam['kind'];
  measures: string[];
  minutes: Num;
  day: unknown;
  starts: string | null;
  starts_at: Num | null;
  time_zone: string | null;
  rooms: string[];
  reservations: string[];
  status: Exam['status'];
  created_by: string;
  created_at: Num;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const EXAM =
  'id, tenant_id, term_id, class_id, unit_id, title, kind, measures, minutes, day, starts, starts_at, time_zone, rooms, reservations, status, created_by, created_at, updated_by, updated_at, revision';
const examOf = (r: ExamRow): Exam =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    termId: r.term_id,
    classId: r.class_id,
    unitId: r.unit_id,
    title: r.title,
    kind: r.kind,
    measures: Object.freeze([...r.measures] as Construct[]),
    minutes: Number(r.minutes),
    day: day(r.day),
    starts: r.starts,
    startsAt: num(r.starts_at),
    timeZone: r.time_zone,
    rooms: Object.freeze([...r.rooms]),
    reservations: Object.freeze([...r.reservations]),
    status: r.status,
    createdBy: r.created_by,
    createdAt: Number(r.created_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface PlanRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  blueprint: unknown;
  delivery: unknown;
  rubric: unknown;
  seed: string;
  generation: Num;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const PLAN = 'tenant_id, exam_id, class_id, unit_id, blueprint, delivery, rubric, seed, generation, updated_by, updated_at, revision';
const planOf = (r: PlanRow): ExamPlan =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    blueprint: r.blueprint === null ? null : (json(r.blueprint) as Blueprint),
    delivery: json(r.delivery) as Delivery,
    rubric: json(r.rubric) as RubricCriterion[],
    seed: r.seed,
    generation: Number(r.generation),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface VariantRow {
  id: string;
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  generation: Num;
  number: Num;
  seed: string;
  items: unknown;
  difficulty: Num;
  points: Num;
  generated_by: string;
  generated_at: Num;
}
const VARIANT =
  'id, tenant_id, exam_id, class_id, unit_id, generation, number, seed, items, difficulty, points, generated_by, generated_at';
const variantOf = (r: VariantRow): Variant =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    generation: Number(r.generation),
    number: Number(r.number),
    seed: r.seed,
    items: Object.freeze(json(r.items) as VariantItem[]),
    difficulty: Number(r.difficulty),
    points: Number(r.points),
    generatedBy: r.generated_by,
    generatedAt: Number(r.generated_at),
  });

interface SittingRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  learner_id: string;
  variant_id: string | null;
  minutes: Num;
  room_id: string | null;
  accommodations_sealed: string | null;
  accommodated: boolean;
  comparable: boolean;
  pending: boolean;
  oral_check: boolean;
  status: Sitting['status'];
  oral_started_at: Num | null;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const SITTING =
  'tenant_id, exam_id, class_id, unit_id, learner_id, variant_id, minutes, room_id, accommodations_sealed, accommodated, comparable, pending, oral_check, status, oral_started_at, updated_by, updated_at, revision';
const sittingOf = (r: SittingRow): Sitting =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    learnerId: r.learner_id,
    variantId: r.variant_id,
    minutes: Number(r.minutes),
    roomId: r.room_id,
    accommodationsSealed: r.accommodations_sealed,
    accommodated: r.accommodated,
    comparable: r.comparable,
    pending: r.pending,
    oralCheck: r.oral_check,
    status: r.status,
    oralStartedAt: num(r.oral_started_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface MarkRow {
  tenant_id: string;
  exam_id: string;
  class_id: string | null;
  unit_id: string | null;
  learner_id: string;
  sheet: CriterionMark['sheet'];
  criterion: string;
  level: string;
  points: Num;
  note: string;
  marked_by: string;
  marked_at: Num;
  recorded_at: Num;
}
const MARK = 'tenant_id, exam_id, class_id, unit_id, learner_id, sheet, criterion, level, points, note, marked_by, marked_at, recorded_at';
const markOf = (r: MarkRow): CriterionMark =>
  Object.freeze({
    tenantId: r.tenant_id,
    examId: r.exam_id,
    classId: r.class_id,
    unitId: r.unit_id,
    learnerId: r.learner_id,
    sheet: r.sheet,
    criterion: r.criterion,
    level: r.level,
    points: Number(r.points),
    note: r.note,
    markedBy: r.marked_by,
    markedAt: Number(r.marked_at),
    recordedAt: Number(r.recorded_at),
  });

export function pgExamStore(tx: SqlClient): ExamStore {
  const insertVersion = (v: ExamItemVersion) =>
    tx.query(`insert into inst.exam_item_versions (${VERSION}) values ($1, $2, $3, ($4::text)::jsonb, $5, $6)`, [
      v.tenantId,
      v.itemId,
      v.version,
      asJson(v.content),
      v.madeBy,
      v.madeAt,
    ]);
  return {
    async addItem(i, first) {
      await tx.query(`insert into inst.exam_items (${ITEM}) values ($1, $2, $3, $4::text[], $5, $6, $7, $8, $9, $10, $11)`, [
        i.id,
        i.tenantId,
        i.unitId,
        [...i.sharedWith],
        i.family,
        i.status,
        i.version,
        i.createdBy,
        i.createdAt,
        i.updatedBy,
        i.updatedAt,
      ]);
      await insertVersion(first);
    },
    async saveItem(i, expected, next) {
      if (next && (next.version !== expected + 1 || i.version !== next.version || next.itemId !== i.id))
        throw new Error('a version follows the current one');
      if (!next && i.version !== expected) throw new Error('the version changes only with a new one');
      const rows = await tx.query<{ id: string }>(
        `update inst.exam_items set shared_with = $3::text[], family = $4, status = $5, version = $6, updated_by = $7, updated_at = $8
          where tenant_id = $1 and id = $2 and version = $9 returning id`,
        [i.tenantId, i.id, [...i.sharedWith], i.family, i.status, i.version, i.updatedBy, i.updatedAt, expected],
      );
      if (rows.length !== 1) return false;
      if (next) await insertVersion(next);
      return true;
    },
    async item(tenantId, id) {
      const rows = await tx.query<ItemRow>(`select ${ITEM} from inst.exam_items where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? itemOf(rows[0]) : null;
    },
    async itemVersions(tenantId, refs) {
      if (!refs.length) return [];
      const rows = await tx.query<VersionRow>(
        `select ${VERSION} from inst.exam_item_versions v
          where v.tenant_id = $1 and (v.item_id, v.version) in (select * from unnest($2::text[], $3::int[]))`,
        [tenantId, refs.map(r => r.itemId), refs.map(r => r.version)],
      );
      const got = new Map(rows.map(r => [`${r.item_id}|${String(r.version)}`, versionOf(r)]));
      return refs.flatMap(r => {
        const v = got.get(`${r.itemId}|${String(r.version)}`);
        return v ? [v] : [];
      });
    },
    async bank(tenantId, q) {
      const named = q.units.filter((u): u is string => u !== null);
      const rows = await tx.query<ItemRow & { content: unknown; v_made_by: string; v_made_at: Num }>(
        `select ${ITEM.split(', ')
          .map(c => `i.${c}`)
          .join(', ')}, v.content
           from inst.exam_items i
           join inst.exam_item_versions v on v.tenant_id = i.tenant_id and v.item_id = i.id and v.version = i.version
          where i.tenant_id = $1 and ($4 or i.status = 'active')
            and (i.unit_id = any($2::text[]) or ($3 and i.unit_id is null) or i.shared_with && $2::text[])
          order by i.id`,
        [tenantId, named, q.units.includes(null), q.retired === true],
      );
      return rows.map(r => Object.freeze({ item: itemOf(r), content: Object.freeze(json(r.content) as ItemContent) }));
    },

    async createExam(e, p) {
      await tx.query(
        `insert into inst.exams (${EXAM}) values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10::date, $11, $12, $13, $14::text[], $15::text[], $16, $17, $18, $19, $20, 1)`,
        [
          e.id,
          e.tenantId,
          e.termId,
          e.classId,
          e.unitId,
          e.title,
          e.kind,
          [...e.measures],
          e.minutes,
          e.day,
          e.starts,
          e.startsAt,
          e.timeZone,
          [...e.rooms],
          [...e.reservations],
          e.status,
          e.createdBy,
          e.createdAt,
          e.updatedBy,
          e.updatedAt,
        ],
      );
      await tx.query(
        `insert into inst.exam_plans (${PLAN}) values ($1, $2, $3, $4, ($5::text)::jsonb, ($6::text)::jsonb, ($7::text)::jsonb, $8, $9, $10, $11, 1)`,
        [
          p.tenantId,
          p.examId,
          p.classId,
          p.unitId,
          p.blueprint === null ? null : asJson(p.blueprint),
          asJson(p.delivery),
          asJson(p.rubric),
          p.seed,
          p.generation,
          p.updatedBy,
          p.updatedAt,
        ],
      );
    },
    async exam(tenantId, id) {
      const rows = await tx.query<ExamRow>(`select ${EXAM} from inst.exams where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? examOf(rows[0]) : null;
    },
    async exams(tenantId, q: ExamQuery) {
      const rows = await tx.query<ExamRow>(
        `select ${EXAM} from inst.exams
          where tenant_id = $1
            and ($2::text is null or term_id = $2)
            and ($3::text[] is null or class_id = any($3::text[]))
            and ($4::text[] is null or unit_id = any($4::text[]))
            and ($5::text is null or kind = $5)
            and ($6::bigint is null or starts_at >= $6)
            and ($7::bigint is null or starts_at < $7)
          order by starts_at nulls last, id`,
        [tenantId, q.termId ?? null, q.classIds ?? null, q.unitIds ?? null, q.kind ?? null, q.from ?? null, q.to ?? null],
      );
      return rows.map(examOf);
    },
    async saveExam(e, expected) {
      const rows = await tx.query<{ id: string }>(
        `update inst.exams set title = $3, kind = $4, measures = $5::text[], minutes = $6, day = $7::date, starts = $8, starts_at = $9,
                time_zone = $10, rooms = $11::text[], reservations = $12::text[], status = $13, updated_by = $14, updated_at = $15,
                revision = $16 + 1
          where tenant_id = $1 and id = $2 and revision = $16 returning id`,
        [
          e.tenantId,
          e.id,
          e.title,
          e.kind,
          [...e.measures],
          e.minutes,
          e.day,
          e.starts,
          e.startsAt,
          e.timeZone,
          [...e.rooms],
          [...e.reservations],
          e.status,
          e.updatedBy,
          e.updatedAt,
          expected,
        ],
      );
      return rows.length === 1;
    },
    async plan(tenantId, examId) {
      const rows = await tx.query<PlanRow>(`select ${PLAN} from inst.exam_plans where tenant_id = $1 and exam_id = $2`, [tenantId, examId]);
      return rows[0] ? planOf(rows[0]) : null;
    },
    async savePlan(p, expected) {
      const rows = await tx.query<{ exam_id: string }>(
        `update inst.exam_plans set blueprint = ($3::text)::jsonb, delivery = ($4::text)::jsonb, rubric = ($5::text)::jsonb, seed = $6,
                generation = $7, updated_by = $8, updated_at = $9, revision = $10 + 1
          where tenant_id = $1 and exam_id = $2 and revision = $10 returning exam_id`,
        [
          p.tenantId,
          p.examId,
          p.blueprint === null ? null : asJson(p.blueprint),
          asJson(p.delivery),
          asJson(p.rubric),
          p.seed,
          p.generation,
          p.updatedBy,
          p.updatedAt,
          expected,
        ],
      );
      return rows.length === 1;
    },

    async replaceVariants(tenantId, examId, variants) {
      await tx.query('delete from inst.exam_variants where tenant_id = $1 and exam_id = $2', [tenantId, examId]);
      for (const v of variants)
        await tx.query(
          `insert into inst.exam_variants (${VARIANT}) values ($1, $2, $3, $4, $5, $6, $7, $8, ($9::text)::jsonb, $10, $11, $12, $13)`,
          [
            v.id,
            v.tenantId,
            v.examId,
            v.classId,
            v.unitId,
            v.generation,
            v.number,
            v.seed,
            asJson(v.items),
            v.difficulty,
            v.points,
            v.generatedBy,
            v.generatedAt,
          ],
        );
    },
    async variants(tenantId, examId) {
      const rows = await tx.query<VariantRow>(
        `select ${VARIANT} from inst.exam_variants where tenant_id = $1 and exam_id = $2 order by number`,
        [tenantId, examId],
      );
      return rows.map(variantOf);
    },
    async variant(tenantId, id) {
      const rows = await tx.query<VariantRow>(`select ${VARIANT} from inst.exam_variants where tenant_id = $1 and id = $2`, [tenantId, id]);
      return rows[0] ? variantOf(rows[0]) : null;
    },

    async saveSitting(s, expected) {
      const values = [
        s.tenantId,
        s.examId,
        s.classId,
        s.unitId,
        s.learnerId,
        s.variantId,
        s.minutes,
        s.roomId,
        s.accommodationsSealed,
        s.accommodated,
        s.comparable,
        s.pending,
        s.oralCheck,
        s.status,
        s.oralStartedAt,
        s.updatedBy,
        s.updatedAt,
      ];
      const rows =
        expected === 0
          ? await tx.query<{ learner_id: string }>(
              `insert into inst.exam_sittings (${SITTING}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 1)
               on conflict (tenant_id, exam_id, learner_id) do nothing returning learner_id`,
              values,
            )
          : await tx.query<{ learner_id: string }>(
              `update inst.exam_sittings set class_id = $3, unit_id = $4, variant_id = $6, minutes = $7, room_id = $8, accommodations_sealed = $9,
                      accommodated = $10, comparable = $11, pending = $12, oral_check = $13, status = $14, oral_started_at = $15,
                      updated_by = $16, updated_at = $17, revision = $18 + 1
                where tenant_id = $1 and exam_id = $2 and learner_id = $5 and revision = $18 returning learner_id`,
              [...values, expected],
            );
      return rows.length === 1;
    },
    async sitting(tenantId, examId, learnerId) {
      const rows = await tx.query<SittingRow>(
        `select ${SITTING} from inst.exam_sittings where tenant_id = $1 and exam_id = $2 and learner_id = $3`,
        [tenantId, examId, learnerId],
      );
      return rows[0] ? sittingOf(rows[0]) : null;
    },
    async sittings(tenantId, examId) {
      const rows = await tx.query<SittingRow>(
        `select ${SITTING} from inst.exam_sittings where tenant_id = $1 and exam_id = $2 order by learner_id`,
        [tenantId, examId],
      );
      return rows.map(sittingOf);
    },
    async sittingsOf(tenantId, learnerId) {
      const rows = await tx.query<SittingRow>(
        `select ${SITTING} from inst.exam_sittings where tenant_id = $1 and learner_id = $2 order by exam_id`,
        [tenantId, learnerId],
      );
      return rows.map(sittingOf);
    },

    async saveMark(m) {
      const rows = await tx.query<{ criterion: string }>(
        `insert into inst.exam_marks (${MARK}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         on conflict (tenant_id, exam_id, learner_id, sheet, criterion) do update
           set level = excluded.level, points = excluded.points, note = excluded.note, marked_by = excluded.marked_by,
               marked_at = excluded.marked_at, recorded_at = excluded.recorded_at, class_id = excluded.class_id, unit_id = excluded.unit_id
           where inst.exam_marks.marked_at <= excluded.marked_at
         returning criterion`,
        [
          m.tenantId,
          m.examId,
          m.classId,
          m.unitId,
          m.learnerId,
          m.sheet,
          m.criterion,
          m.level,
          m.points,
          m.note,
          m.markedBy,
          m.markedAt,
          m.recordedAt,
        ],
      );
      return rows.length === 1;
    },
    async marks(tenantId, examId, q = {}) {
      const rows = await tx.query<MarkRow>(
        `select ${MARK} from inst.exam_marks
          where tenant_id = $1 and exam_id = $2 and ($3::text is null or learner_id = $3) and ($4::text is null or sheet = $4)
          order by learner_id, sheet, criterion`,
        [tenantId, examId, q.learnerId ?? null, q.sheet ?? null],
      );
      return rows.map(markOf);
    },
  };
}
