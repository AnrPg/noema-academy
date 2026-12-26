/**
 * ScheduleStore over cloud/sql/institutions/046_schedule.sql (plan D1-SYL, docs/adr/080), in the tenancy transaction:
 * row-level security names the person, the foreign keys hold a syllabus to a Roadmap attached to the class and a
 * release to its syllabus, the exclusion constraints refuse a meeting that overlaps another of its teacher or class (DO
 * NOTHING: `addMeeting` answers false, nothing inserted), and the trigger meeting_change cancels a cancelled meeting's
 * reservation. Changes are compare-and-swaps on the revision. Statements are parameterised; lists travel as text[],
 * steps and slots as jsonb.
 */
import type { ContentRelease, Meeting, MeetingStatus, Syllabus, SyllabusStep, Timetable, TimetableSlot } from '../../contracts/schedule.ts';
import type { MeetingQuery, ScheduleStore } from '../../ports/schedule.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const json = (v: unknown): unknown => (typeof v === 'string' ? (JSON.parse(v) as unknown) : v);

interface SyllabusRow {
  tenant_id: string;
  class_id: string;
  roadmap_id: string;
  steps: unknown;
  updated_by: string;
  updated_at: Num;
  revision: Num;
}
const SYLLABUS = 'tenant_id, class_id, roadmap_id, steps, updated_by, updated_at, revision';
const syllabusOf = (r: SyllabusRow): Syllabus =>
  Object.freeze({
    tenantId: r.tenant_id,
    classId: r.class_id,
    roadmapId: r.roadmap_id,
    steps: Object.freeze(
      (json(r.steps) as SyllabusStep[]).map(s => Object.freeze({ stepId: s.stepId, title: s.title, on: s.on ?? null })),
    ),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    revision: Number(r.revision),
  });

interface ReleaseRow {
  tenant_id: string;
  class_id: string;
  roadmap_id: string;
  step_id: string;
  opens_on: unknown;
  opens_time: string;
  time_zone: string;
  opens_at: Num;
  scheduled_by: string;
  scheduled_at: Num;
}
const RELEASE = 'tenant_id, class_id, roadmap_id, step_id, opens_on, opens_time, time_zone, opens_at, scheduled_by, scheduled_at';
const releaseOf = (r: ReleaseRow): ContentRelease =>
  Object.freeze({
    tenantId: r.tenant_id,
    classId: r.class_id,
    roadmapId: r.roadmap_id,
    stepId: r.step_id === '' ? null : r.step_id,
    on: day(r.opens_on),
    at: r.opens_time,
    timeZone: r.time_zone,
    opensAt: Number(r.opens_at),
    scheduledBy: r.scheduled_by,
    scheduledAt: Number(r.scheduled_at),
  });

interface TimetableRow {
  tenant_id: string;
  class_id: string;
  time_zone: string;
  from_day: unknown;
  until_day: unknown;
  slots: unknown;
  set_by: string;
  set_at: Num;
  revision: Num;
}
const TIMETABLE = 'tenant_id, class_id, time_zone, from_day, until_day, slots, set_by, set_at, revision';
const timetableOf = (r: TimetableRow): Timetable =>
  Object.freeze({
    tenantId: r.tenant_id,
    classId: r.class_id,
    timeZone: r.time_zone,
    from: day(r.from_day),
    until: day(r.until_day),
    slots: Object.freeze(
      (json(r.slots) as TimetableSlot[]).map(s =>
        Object.freeze({
          id: s.id,
          weekday: s.weekday,
          starts: s.starts,
          ends: s.ends,
          teacherId: s.teacherId,
          resourceId: s.resourceId ?? null,
        }),
      ),
    ),
    setBy: r.set_by,
    setAt: Number(r.set_at),
    revision: Number(r.revision),
  });

interface MeetingRow {
  id: string;
  tenant_id: string;
  class_id: string;
  slot_id: string;
  day: unknown;
  starts_at: Num;
  ends_at: Num;
  teacher_id: string;
  resource_id: string | null;
  reservation_id: string | null;
  status: MeetingStatus;
  cancelled_by: string | null;
  cancelled_at: Num | null;
}
const MEETING =
  'id, tenant_id, class_id, slot_id, day, starts_at, ends_at, teacher_id, resource_id, reservation_id, status, cancelled_by, cancelled_at';
const meetingOf = (r: MeetingRow): Meeting =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    slotId: r.slot_id,
    day: day(r.day),
    startsAt: Number(r.starts_at),
    endsAt: Number(r.ends_at),
    teacherId: r.teacher_id,
    resourceId: r.resource_id,
    reservationId: r.reservation_id,
    status: r.status,
    cancelledBy: r.cancelled_by,
    cancelledAt: num(r.cancelled_at),
  });

export function pgScheduleStore(tx: SqlClient): ScheduleStore {
  return {
    async syllabus(tenantId, classId, roadmapId) {
      const rows = await tx.query<SyllabusRow>(
        `select ${SYLLABUS} from inst.class_syllabi where tenant_id = $1 and class_id = $2 and roadmap_id = $3`,
        [tenantId, classId, roadmapId],
      );
      return rows[0] ? syllabusOf(rows[0]) : null;
    },
    async syllabi(tenantId, classId) {
      const rows = await tx.query<SyllabusRow>(
        `select ${SYLLABUS} from inst.class_syllabi where tenant_id = $1 and class_id = $2 order by roadmap_id`,
        [tenantId, classId],
      );
      return rows.map(syllabusOf);
    },
    async saveSyllabus(s, expected) {
      const steps = JSON.stringify(s.steps.map(x => ({ stepId: x.stepId, title: x.title, on: x.on })));
      const rows =
        expected === 0
          ? await tx.query<{ class_id: string }>(
              `insert into inst.class_syllabi (${SYLLABUS}) values ($1, $2, $3, ($4::text)::jsonb, $5, $6, 1)
               on conflict (tenant_id, class_id, roadmap_id) do nothing returning class_id`,
              [s.tenantId, s.classId, s.roadmapId, steps, s.updatedBy, s.updatedAt],
            )
          : await tx.query<{ class_id: string }>(
              `update inst.class_syllabi set steps = ($4::text)::jsonb, updated_by = $5, updated_at = $6, revision = $7 + 1
                where tenant_id = $1 and class_id = $2 and roadmap_id = $3 and revision = $7 returning class_id`,
              [s.tenantId, s.classId, s.roadmapId, steps, s.updatedBy, s.updatedAt, expected],
            );
      return rows.length === 1;
    },

    async releases(tenantId, classId) {
      const rows = await tx.query<ReleaseRow>(
        `select ${RELEASE} from inst.content_releases where tenant_id = $1 and class_id = $2 order by opens_at, roadmap_id, step_id`,
        [tenantId, classId],
      );
      return rows.map(releaseOf);
    },
    async saveRelease(r) {
      await tx.query(
        `insert into inst.content_releases (${RELEASE}) values ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10)
         on conflict (tenant_id, class_id, roadmap_id, step_id) do update
           set opens_on = excluded.opens_on, opens_time = excluded.opens_time, time_zone = excluded.time_zone,
               opens_at = excluded.opens_at, scheduled_by = excluded.scheduled_by, scheduled_at = excluded.scheduled_at`,
        [r.tenantId, r.classId, r.roadmapId, r.stepId ?? '', r.on, r.at, r.timeZone, r.opensAt, r.scheduledBy, r.scheduledAt],
      );
    },
    async dropRelease(tenantId, classId, roadmapId, stepId) {
      const rows = await tx.query<{ class_id: string }>(
        `delete from inst.content_releases where tenant_id = $1 and class_id = $2 and roadmap_id = $3 and step_id = $4 returning class_id`,
        [tenantId, classId, roadmapId, stepId ?? ''],
      );
      return rows.length === 1;
    },

    async timetable(tenantId, classId) {
      const rows = await tx.query<TimetableRow>(`select ${TIMETABLE} from inst.timetables where tenant_id = $1 and class_id = $2`, [
        tenantId,
        classId,
      ]);
      return rows[0] ? timetableOf(rows[0]) : null;
    },
    async saveTimetable(t, expected) {
      const slots = JSON.stringify(t.slots);
      const rows =
        expected === 0
          ? await tx.query<{ class_id: string }>(
              `insert into inst.timetables (${TIMETABLE}) values ($1, $2, $3, $4::date, $5::date, ($6::text)::jsonb, $7, $8, 1)
               on conflict (tenant_id, class_id) do nothing returning class_id`,
              [t.tenantId, t.classId, t.timeZone, t.from, t.until, slots, t.setBy, t.setAt],
            )
          : await tx.query<{ class_id: string }>(
              `update inst.timetables set time_zone = $3, from_day = $4::date, until_day = $5::date, slots = ($6::text)::jsonb, set_by = $7,
                      set_at = $8, revision = $9 + 1
                where tenant_id = $1 and class_id = $2 and revision = $9 returning class_id`,
              [t.tenantId, t.classId, t.timeZone, t.from, t.until, slots, t.setBy, t.setAt, expected],
            );
      return rows.length === 1;
    },
    async addMeeting(m) {
      // an overlap of the teacher's or the class's is "nothing inserted" (DO NOTHING takes exclusion constraints)
      const rows = await tx.query<{ id: string }>(
        `insert into inst.meetings (${MEETING}) values ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, 'active', null, null)
         on conflict do nothing returning id`,
        [m.id, m.tenantId, m.classId, m.slotId, m.day, m.startsAt, m.endsAt, m.teacherId, m.resourceId, m.reservationId],
      );
      return rows.length === 1;
    },
    async cancelMeetings(tenantId, classId, from, by, at) {
      const rows = await tx.query<MeetingRow>(
        `with was as (select ${MEETING} from inst.meetings
                       where tenant_id = $1 and class_id = $2 and status = 'active' and starts_at >= $3 for update)
         update inst.meetings m set status = 'cancelled', cancelled_by = $4, cancelled_at = $5
           from was where m.id = was.id
         returning ${MEETING.split(', ')
           .map(c => `was.${c}`)
           .join(', ')}`,
        [tenantId, classId, from, by, at],
      );
      return rows.map(meetingOf).sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id));
    },
    async meetings(tenantId, q: MeetingQuery, from, to) {
      const rows = await tx.query<MeetingRow>(
        `select ${MEETING} from inst.meetings
          where tenant_id = $1 and status = 'active' and starts_at < $3 and ends_at > $2
            and ($4::text[] is null or class_id = any($4::text[]))
            and ($5::text is null or teacher_id = $5)
            and ($6::text[] is null or resource_id = any($6::text[]))
          order by starts_at, id`,
        [tenantId, from, to, q.classIds ?? null, q.teacherId ?? null, q.resourceIds ?? null],
      );
      return rows.map(meetingOf);
    },
  };
}
