/**
 * ScheduleStore in memory, as cloud/sql/institutions/046_schedule.sql: the generated row rules (policyOf), the foreign
 * keys a syllabus and a release lean on (the Roadmap attached to the class, the syllabus), the exclusion constraints (a
 * teacher and a class are never in two active meetings at once) and the trigger that gives a cancelled meeting's room
 * back (its reservation is cancelled with it, whoever reserved it). Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts } from '../../contracts/authz.ts';
import type { ClassRoadmap, ClassSpace } from '../../contracts/classroom.ts';
import type { Reservation } from '../../contracts/school.ts';
import type { ContentRelease, Meeting, Syllabus, Timetable } from '../../contracts/schedule.ts';
import type { MeetingQuery, ScheduleStore } from '../../ports/schedule.ts';

export interface ScheduleTables {
  spaces: Map<string, ClassSpace>;
  classRoadmaps: ClassRoadmap[];
  reservations: Map<string, Reservation>;
  /** key: tenant \u0000 class \u0000 roadmap */
  syllabi: Map<string, Syllabus>;
  releases: ContentRelease[];
  /** key: tenant \u0000 class */
  timetables: Map<string, Timetable>;
  meetings: Map<string, Meeting>;
}

export const emptyScheduleTables = () => ({
  syllabi: new Map<string, Syllabus>(),
  releases: [] as ContentRelease[],
  timetables: new Map<string, Timetable>(),
  meetings: new Map<string, Meeting>(),
});

/** A copy of the schedule's tables (a unit of work's rollback point). */
export const copyScheduleTables = (t: ReturnType<typeof emptyScheduleTables>) => ({
  syllabi: new Map(t.syllabi),
  releases: [...t.releases],
  timetables: new Map(t.timetables),
  meetings: new Map(t.meetings),
});

const k = (...parts: string[]): string => parts.join('\u0000');
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const overlaps = (m: Meeting, from: number, to: number): boolean => m.startsAt < to && m.endsAt > from;

export function scheduleFor(db: { t: ScheduleTables }, f: RowFacts): ScheduleStore {
  const P = {
    syl: policyOf('class_syllabi'),
    rel: policyOf('content_releases'),
    tt: policyOf('timetables'),
    mt: policyOf('meetings'),
  };
  const sylRow = (s: Syllabus) => ({ tenant_id: s.tenantId, class_id: s.classId, updated_by: s.updatedBy });
  const relRow = (r: Pick<ContentRelease, 'tenantId' | 'classId'> & { scheduledBy?: string }) => ({
    tenant_id: r.tenantId,
    class_id: r.classId,
    scheduled_by: r.scheduledBy ?? null,
  });
  const ttRow = (t: Timetable) => ({ tenant_id: t.tenantId, class_id: t.classId, set_by: t.setBy });
  const mtRow = (m: Meeting) => ({ tenant_id: m.tenantId, class_id: m.classId, status: m.status, cancelled_by: m.cancelledBy });
  const ok = (rule: Parameters<typeof rowAllowed>[0], row: Record<string, unknown>): boolean => rowAllowed(rule, row, f);
  const classOf = (tenantId: string, classId: string): boolean => db.t.spaces.get(classId)?.tenantId === tenantId;

  return {
    syllabus(tenantId, classId, roadmapId) {
      const s = db.t.syllabi.get(k(tenantId, classId, roadmapId));
      return Promise.resolve(s && ok(P.syl.select, sylRow(s)) ? s : null);
    },
    syllabi(tenantId, classId) {
      return Promise.resolve(
        [...db.t.syllabi.values()]
          .filter(s => s.tenantId === tenantId && s.classId === classId && ok(P.syl.select, sylRow(s)))
          .sort((a, b) => a.roadmapId.localeCompare(b.roadmapId)),
      );
    },
    saveSyllabus(s, expected) {
      const key = k(s.tenantId, s.classId, s.roadmapId);
      const was = db.t.syllabi.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!ok(P.syl.insert, sylRow(s))) return refused('this syllabus');
        if (!classOf(s.tenantId, s.classId) || !db.t.classRoadmaps.some(r => r.classId === s.classId && r.roadmapId === s.roadmapId))
          return Promise.reject(new Error('the Roadmap is not attached to the class'));
      } else {
        if (!was || was.revision !== expected || !P.syl.update || !ok(P.syl.update, sylRow(was))) return Promise.resolve(false);
        if (!ok(P.syl.updateCheck ?? P.syl.update, sylRow(s))) return refused('this syllabus');
      }
      db.t.syllabi.set(
        key,
        Object.freeze({ ...s, steps: Object.freeze(s.steps.map(x => Object.freeze({ ...x }))), revision: expected + 1 }),
      );
      return Promise.resolve(true);
    },

    releases(tenantId, classId) {
      return Promise.resolve(
        db.t.releases
          .filter(r => r.tenantId === tenantId && r.classId === classId && ok(P.rel.select, relRow(r)))
          .sort(
            (a, b) => a.opensAt - b.opensAt || a.roadmapId.localeCompare(b.roadmapId) || (a.stepId ?? '').localeCompare(b.stepId ?? ''),
          ),
      );
    },
    saveRelease(r) {
      if (!db.t.syllabi.has(k(r.tenantId, r.classId, r.roadmapId))) return Promise.reject(new Error('no such syllabus'));
      const at = db.t.releases.findIndex(
        x => x.tenantId === r.tenantId && x.classId === r.classId && x.roadmapId === r.roadmapId && x.stepId === r.stepId,
      );
      const was = at >= 0 ? db.t.releases[at] : undefined;
      if (was) {
        if (!P.rel.update || !ok(P.rel.update, relRow(was)) || !ok(P.rel.updateCheck ?? P.rel.update, relRow(r)))
          return refused('this release');
        db.t.releases[at] = Object.freeze({ ...r });
      } else {
        if (!ok(P.rel.insert, relRow(r))) return refused('this release');
        db.t.releases.push(Object.freeze({ ...r }));
      }
      return Promise.resolve();
    },
    dropRelease(tenantId, classId, roadmapId, stepId) {
      const at = db.t.releases.findIndex(
        x => x.tenantId === tenantId && x.classId === classId && x.roadmapId === roadmapId && x.stepId === stepId,
      );
      const was = at >= 0 ? db.t.releases[at] : undefined;
      if (!was || !P.rel.delete || !ok(P.rel.delete, relRow(was))) return Promise.resolve(false);
      db.t.releases.splice(at, 1);
      return Promise.resolve(true);
    },

    timetable(tenantId, classId) {
      const t = db.t.timetables.get(k(tenantId, classId));
      return Promise.resolve(t && ok(P.tt.select, ttRow(t)) ? t : null);
    },
    saveTimetable(t, expected) {
      const key = k(t.tenantId, t.classId);
      const was = db.t.timetables.get(key);
      if (expected === 0) {
        if (was) return Promise.resolve(false);
        if (!ok(P.tt.insert, ttRow(t))) return refused('this timetable');
        if (!classOf(t.tenantId, t.classId)) return Promise.reject(new Error('no such class'));
      } else {
        if (!was || was.revision !== expected || !P.tt.update || !ok(P.tt.update, ttRow(was))) return Promise.resolve(false);
        if (!ok(P.tt.updateCheck ?? P.tt.update, ttRow(t))) return refused('this timetable');
      }
      db.t.timetables.set(
        key,
        Object.freeze({ ...t, slots: Object.freeze(t.slots.map(s => Object.freeze({ ...s }))), revision: expected + 1 }),
      );
      return Promise.resolve(true);
    },
    addMeeting(m) {
      if (!ok(P.mt.insert, mtRow(m))) return refused('this meeting');
      if (!classOf(m.tenantId, m.classId)) return Promise.reject(new Error('no such class'));
      const clash = [...db.t.meetings.values()].some(
        x =>
          x.tenantId === m.tenantId &&
          x.status === 'active' &&
          (x.teacherId === m.teacherId || x.classId === m.classId) &&
          overlaps(x, m.startsAt, m.endsAt),
      );
      if (clash) return Promise.resolve(false);
      db.t.meetings.set(m.id, Object.freeze({ ...m }));
      return Promise.resolve(true);
    },
    cancelMeetings(tenantId, classId, from, by, at) {
      const out: Meeting[] = [];
      for (const m of db.t.meetings.values()) {
        if (m.tenantId !== tenantId || m.classId !== classId || m.status !== 'active' || m.startsAt < from) continue;
        if (!P.mt.update || !ok(P.mt.update, mtRow(m))) continue;
        const next: Meeting = Object.freeze({ ...m, status: 'cancelled', cancelledBy: by, cancelledAt: at });
        if (!ok(P.mt.updateCheck ?? P.mt.update, mtRow(next))) return refused('cancelling this meeting');
        db.t.meetings.set(m.id, next);
        // the trigger meeting_change: the room is given back
        const r = m.reservationId ? db.t.reservations.get(m.reservationId) : undefined;
        if (r && r.status === 'active')
          db.t.reservations.set(r.id, Object.freeze({ ...r, status: 'cancelled', cancelledBy: by, cancelledAt: at }));
        out.push(m);
      }
      return Promise.resolve(out.sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id)));
    },
    meetings(tenantId, q: MeetingQuery, from, to) {
      const classes = q.classIds ? new Set(q.classIds) : null;
      const rooms = q.resourceIds ? new Set(q.resourceIds) : null;
      return Promise.resolve(
        [...db.t.meetings.values()]
          .filter(
            m =>
              m.tenantId === tenantId &&
              m.status === 'active' &&
              overlaps(m, from, to) &&
              (!classes || classes.has(m.classId)) &&
              (q.teacherId === undefined || m.teacherId === q.teacherId) &&
              (!rooms || (m.resourceId !== null && rooms.has(m.resourceId))) &&
              ok(P.mt.select, mtRow(m)),
          )
          .sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id)),
      );
    },
  };
}
