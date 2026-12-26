/**
 * LessonStore in memory, as cloud/sql/institutions/047_lessons.sql: the generated row rules (policyOf, with `oversees`
 * answered as inst.person_oversees_class does), the triggers (a learner in one active group of a class; a link only
 * removed; a session only ends and closes its open question; one open question a session; a question only moves on; at
 * most MAX_LIVE_DEVICES devices; an answer to the open question of a joined session; a mark of a learner of the class,
 * a learner's own check-in only over an absence and while it is open; an excuse for a learner of the class), the unique
 * indexes (one standing link, one open session a class, a join code once among the tenant's open sessions, one lesson a
 * class and start) and the version every change of a live session moves on. Its tables live in the memory tenancy's
 * (src/adapters/memory/tenancy.ts), so a unit of work's rollback undoes them.
 */
import { policyOf, rowAllowed, type RowFacts, type RowRule, type TablePolicy } from '../../contracts/authz.ts';
import type { Enrolment } from '../../contracts/enrolment.ts';
import {
  MAX_LIVE_DEVICES,
  type AbsenceExcuse,
  type AttendanceLesson,
  type AttendanceRecord,
  type ClassGroup,
  type LessonRule,
  type LiveAnswer,
  type LiveParticipant,
  type LiveQuestion,
  type LiveSession,
  type VideoLink,
} from '../../contracts/lessons.ts';
import { NoemaError } from '../../kernel/errors.ts';
import type { LessonStore, LiveTally } from '../../ports/lessons.ts';

export interface LessonTables {
  enrolments: Enrolment[];
  classGroups: Map<string, ClassGroup>;
  videoLinks: Map<string, VideoLink>;
  liveSessions: Map<string, LiveSession>;
  liveQuestions: Map<string, LiveQuestion>;
  liveParticipants: LiveParticipant[];
  liveAnswers: LiveAnswer[];
  attendanceLessons: Map<string, AttendanceLesson>;
  attendanceRecords: AttendanceRecord[];
  absenceExcuses: AbsenceExcuse[];
}

export const emptyLessonTables = () => ({
  classGroups: new Map<string, ClassGroup>(),
  videoLinks: new Map<string, VideoLink>(),
  liveSessions: new Map<string, LiveSession>(),
  liveQuestions: new Map<string, LiveQuestion>(),
  liveParticipants: [] as LiveParticipant[],
  liveAnswers: [] as LiveAnswer[],
  attendanceLessons: new Map<string, AttendanceLesson>(),
  attendanceRecords: [] as AttendanceRecord[],
  absenceExcuses: [] as AbsenceExcuse[],
});

/** A copy of the tables (a unit of work's rollback point). */
export const copyLessonTables = (t: ReturnType<typeof emptyLessonTables>) => ({
  classGroups: new Map(t.classGroups),
  videoLinks: new Map(t.videoLinks),
  liveSessions: new Map(t.liveSessions),
  liveQuestions: new Map(t.liveQuestions),
  liveParticipants: [...t.liveParticipants],
  liveAnswers: [...t.liveAnswers],
  attendanceLessons: new Map(t.attendanceLessons),
  attendanceRecords: [...t.attendanceRecords],
  absenceExcuses: [...t.absenceExcuses],
});

const rule = (r: LessonRule | 'unique'): NoemaError =>
  new NoemaError('input.constraint', 'a rule of the data refuses this change', { params: { rule: r } });
const refused = (what: string): Promise<never> => Promise.reject(new Error(`row-level security refuses ${what}`));
const fail = (r: LessonRule | 'unique'): Promise<never> => Promise.reject(rule(r));
/** a table's update rule (none: no row may change) */
const U = (p: TablePolicy): RowRule => p.update ?? { any: [] };

export function lessonsFor(db: { t: LessonTables }, f: RowFacts): LessonStore {
  const P = {
    group: policyOf('class_groups'),
    link: policyOf('class_video_links'),
    session: policyOf('live_sessions'),
    question: policyOf('live_questions'),
    device: policyOf('live_participants'),
    answer: policyOf('live_answers'),
    lesson: policyOf('attendance_lessons'),
    record: policyOf('attendance_records'),
    excuse: policyOf('absence_excuses'),
  };
  const groupRow = (g: ClassGroup) => ({
    tenant_id: g.tenantId,
    class_id: g.classId,
    members: g.members,
    formed_by: g.formedBy,
    updated_by: g.updatedBy,
  });
  const linkRow = (v: VideoLink, removedBy: string | null = null) => ({
    tenant_id: v.tenantId,
    class_id: v.classId,
    added_by: v.addedBy,
    status: v.status,
    removed_by: removedBy,
  });
  const sessionRow = (s: LiveSession, endedBy: string | null = null) => ({
    tenant_id: s.tenantId,
    class_id: s.classId,
    started_by: s.startedBy,
    status: s.status,
    ended_by: endedBy,
  });
  const questionRow = (q: LiveQuestion) => ({ tenant_id: q.tenantId, class_id: q.classId, asked_by: q.askedBy });
  const deviceRow = (p: LiveParticipant) => ({ tenant_id: p.tenantId, class_id: p.classId, learner_id: p.learnerId });
  const answerRow = (a: LiveAnswer) => ({ tenant_id: a.tenantId, class_id: a.classId, learner_id: a.learnerId });
  const lessonRow = (l: AttendanceLesson) => ({ tenant_id: l.tenantId, class_id: l.classId, opened_by: l.openedBy });
  const recordRow = (r: Pick<AttendanceRecord, 'tenantId' | 'classId' | 'learnerId' | 'markedBy' | 'source'>) => ({
    tenant_id: r.tenantId,
    class_id: r.classId,
    learner_id: r.learnerId,
    marked_by: r.markedBy,
    source: r.source,
  });
  const excuseRow = (x: AbsenceExcuse) => ({
    tenant_id: x.tenantId,
    class_id: x.classId,
    learner_id: x.learnerId,
    given_by: x.givenBy,
  });
  const bump = (sessionId: string): void => {
    const s = db.t.liveSessions.get(sessionId);
    if (s) db.t.liveSessions.set(sessionId, Object.freeze({ ...s, version: s.version + 1 }));
  };
  const isLearner = (tenantId: string, classId: string, person: string): boolean =>
    db.t.enrolments.some(e => e.tenantId === tenantId && e.classId === classId && e.personId === person && e.role === 'learner');
  /** a learner in one active group of a class, once */
  const overlaps = (g: ClassGroup, others: readonly ClassGroup[]): boolean =>
    g.status === 'active' &&
    (new Set(g.members).size !== g.members.length ||
      others.some(o => o.id !== g.id && o.classId === g.classId && o.status === 'active' && o.members.some(m => g.members.includes(m))));
  const may = (r: Parameters<typeof rowAllowed>[0], row: Parameters<typeof rowAllowed>[1]): boolean => rowAllowed(r, row, f);

  return {
    // ── groups ──
    addGroups(groups) {
      for (const g of groups) if (!may(P.group.insert, groupRow(g))) return refused('this group');
      const all = [...db.t.classGroups.values()];
      for (const g of groups) {
        if (db.t.classGroups.has(g.id)) return fail('unique');
        if (overlaps(g, all)) return fail('group_overlap');
        all.push(g);
      }
      for (const g of groups) db.t.classGroups.set(g.id, Object.freeze({ ...g }));
      return Promise.resolve();
    },
    group(id) {
      const g = db.t.classGroups.get(id);
      return Promise.resolve(g && may(P.group.select, groupRow(g)) ? g : null);
    },
    groups(classId, dissolved) {
      return Promise.resolve(
        [...db.t.classGroups.values()]
          .filter(g => g.classId === classId && (dissolved || g.status === 'active') && may(P.group.select, groupRow(g)))
          .sort((a, b) => a.number - b.number || (a.id < b.id ? -1 : 1)),
      );
    },
    saveGroup(g, revision) {
      const was = db.t.classGroups.get(g.id);
      if (!was || !may(P.group.select, groupRow(was)) || !may(U(P.group), groupRow(was))) return Promise.resolve(false);
      if (!may(P.group.updateCheck ?? U(P.group), groupRow(g))) return refused('this change of a group');
      if (was.revision !== revision) return Promise.resolve(false);
      if (was.status === 'dissolved') return fail('group_dissolved');
      if (overlaps(g, [...db.t.classGroups.values()])) return fail('group_overlap');
      db.t.classGroups.set(g.id, Object.freeze({ ...g }));
      return Promise.resolve(true);
    },

    // ── video links ──
    addVideoLink(v) {
      if (!may(P.link.insert, linkRow(v))) return refused('this link');
      if (db.t.videoLinks.has(v.id)) return fail('unique');
      if (
        v.startsAt === null &&
        [...db.t.videoLinks.values()].some(x => x.classId === v.classId && x.startsAt === null && x.status === 'active')
      )
        return fail('unique');
      db.t.videoLinks.set(v.id, Object.freeze({ ...v }));
      return Promise.resolve();
    },
    videoLink(id) {
      const v = db.t.videoLinks.get(id);
      return Promise.resolve(v && may(P.link.select, linkRow(v)) ? v : null);
    },
    videoLinks(classId, removed) {
      return Promise.resolve(
        [...db.t.videoLinks.values()]
          .filter(v => v.classId === classId && (removed || v.status === 'active') && may(P.link.select, linkRow(v)))
          .sort(
            (a, b) =>
              (a.startsAt === null ? -1 : 0) - (b.startsAt === null ? -1 : 0) ||
              (a.startsAt ?? 0) - (b.startsAt ?? 0) ||
              a.addedAt - b.addedAt ||
              (a.id < b.id ? -1 : 1),
          ),
      );
    },
    removeVideoLink(id, at) {
      const v = db.t.videoLinks.get(id);
      if (!v || v.status !== 'active' || !may(P.link.select, linkRow(v)) || !may(U(P.link), linkRow(v))) return Promise.resolve(false);
      const next: VideoLink = { ...v, status: 'removed', removedAt: at };
      if (!may(P.link.updateCheck ?? U(P.link), linkRow(next, f.person))) return refused('this removal');
      db.t.videoLinks.set(id, Object.freeze(next));
      return Promise.resolve(true);
    },

    // ── live lessons ──
    startLive(s) {
      if (!may(P.session.insert, sessionRow(s))) return refused('this live session');
      const open = [...db.t.liveSessions.values()].filter(x => x.status === 'open');
      if (db.t.liveSessions.has(s.id)) return fail('unique');
      if (open.some(x => x.classId === s.classId)) return fail('unique');
      if (open.some(x => x.tenantId === s.tenantId && x.joinCode === s.joinCode)) return fail('unique');
      db.t.liveSessions.set(s.id, Object.freeze({ ...s }));
      return Promise.resolve();
    },
    live(id) {
      const s = db.t.liveSessions.get(id);
      return Promise.resolve(s && may(P.session.select, sessionRow(s)) ? s : null);
    },
    openLive(classId) {
      const s = [...db.t.liveSessions.values()].find(x => x.classId === classId && x.status === 'open');
      return Promise.resolve(s && may(P.session.select, sessionRow(s)) ? s : null);
    },
    liveByCode(tenantId, code) {
      const s = [...db.t.liveSessions.values()].find(x => x.tenantId === tenantId && x.joinCode === code && x.status === 'open');
      return Promise.resolve(s && may(P.session.select, sessionRow(s)) ? s : null);
    },
    endLive(id, at) {
      const s = db.t.liveSessions.get(id);
      if (!s || !may(P.session.select, sessionRow(s)) || !may(U(P.session), sessionRow(s))) return Promise.resolve(false);
      if (s.status !== 'open') return Promise.resolve(false);
      if (!may(P.session.updateCheck ?? U(P.session), sessionRow(s, f.person))) return refused('this end');
      db.t.liveSessions.set(id, Object.freeze({ ...s, status: 'ended', endedAt: at, version: s.version + 1 }));
      for (const q of db.t.liveQuestions.values())
        if (q.sessionId === id && q.state === 'open') {
          db.t.liveQuestions.set(q.id, Object.freeze({ ...q, state: 'closed', closedAt: at }));
          bump(id);
        }
      return Promise.resolve(true);
    },
    addQuestion(q) {
      if (!may(P.question.insert, questionRow(q))) return refused('this question');
      const s = db.t.liveSessions.get(q.sessionId);
      if (!s || s.status !== 'open') return fail('live_ended');
      if (s.classId !== q.classId || s.tenantId !== q.tenantId) return refused('a question of another class');
      if (db.t.liveQuestions.has(q.id)) return fail('unique');
      const asked = [...db.t.liveQuestions.values()].filter(x => x.sessionId === q.sessionId);
      if (asked.some(x => x.state === 'open')) return fail('question_closed');
      if (asked.some(x => x.number === q.number)) return fail('unique');
      db.t.liveQuestions.set(q.id, Object.freeze({ ...q }));
      bump(q.sessionId);
      return Promise.resolve();
    },
    question(id) {
      const q = db.t.liveQuestions.get(id);
      return Promise.resolve(q && may(P.question.select, questionRow(q)) ? q : null);
    },
    questions(sessionId) {
      return Promise.resolve(
        [...db.t.liveQuestions.values()]
          .filter(q => q.sessionId === sessionId && may(P.question.select, questionRow(q)))
          .sort((a, b) => a.number - b.number),
      );
    },
    setQuestionState(id, state, at) {
      const q = db.t.liveQuestions.get(id);
      if (!q || !may(P.question.select, questionRow(q)) || !may(U(P.question), questionRow(q))) return Promise.resolve(false);
      const order = { open: 0, closed: 1, revealed: 2 } as const;
      if (order[state] <= order[q.state]) return Promise.resolve(false);
      db.t.liveQuestions.set(id, Object.freeze({ ...q, state, closedAt: q.closedAt ?? at }));
      bump(q.sessionId);
      return Promise.resolve(true);
    },
    join(p) {
      if (!may(P.device.insert, deviceRow(p))) return refused('this device');
      const s = db.t.liveSessions.get(p.sessionId);
      if (db.t.liveParticipants.some(x => x.sessionId === p.sessionId && x.learnerId === p.learnerId)) return Promise.resolve(false);
      if (!s || s.status !== 'open') return fail('live_ended');
      if (s.classId !== p.classId || s.tenantId !== p.tenantId) return refused('a session of another class');
      if (db.t.liveParticipants.filter(x => x.sessionId === p.sessionId).length >= MAX_LIVE_DEVICES) return fail('live_full');
      db.t.liveParticipants.push(Object.freeze({ ...p }));
      bump(p.sessionId);
      return Promise.resolve(true);
    },
    participants(sessionId) {
      return Promise.resolve(
        db.t.liveParticipants
          .filter(p => p.sessionId === sessionId && may(P.device.select, deviceRow(p)))
          .sort((a, b) => a.joinedAt - b.joinedAt || (a.learnerId < b.learnerId ? -1 : 1)),
      );
    },
    answer(a) {
      const i = db.t.liveAnswers.findIndex(x => x.questionId === a.questionId && x.learnerId === a.learnerId);
      if (i < 0 ? !may(P.answer.insert, answerRow(a)) : !may(P.answer.updateCheck ?? U(P.answer), answerRow(a)))
        return refused('this answer');
      const q = db.t.liveQuestions.get(a.questionId);
      if (!q || q.state !== 'open') return fail('question_closed');
      if (q.sessionId !== a.sessionId || q.classId !== a.classId || q.tenantId !== a.tenantId)
        return refused('an answer to another question');
      if (!db.t.liveParticipants.some(p => p.sessionId === a.sessionId && p.learnerId === a.learnerId)) return fail('live_not_joined');
      if (i < 0) db.t.liveAnswers.push(Object.freeze({ ...a }));
      else db.t.liveAnswers[i] = Object.freeze({ ...a });
      bump(a.sessionId);
      return Promise.resolve();
    },
    answers(sessionId) {
      return Promise.resolve(
        db.t.liveAnswers
          .filter(a => a.sessionId === sessionId && may(P.answer.select, answerRow(a)))
          .sort((a, b) => a.answeredAt - b.answeredAt || (a.learnerId < b.learnerId ? -1 : 1)),
      );
    },
    tally(questionId) {
      const q = db.t.liveQuestions.get(questionId);
      if (!q) return Promise.resolve([]);
      const runs = f.inClass(q.tenantId, q.classId, true) || f.holds(q.tenantId, ['owner', 'admin']) || f.oversees(q.tenantId, q.classId);
      if (!runs && !(q.state === 'revealed' && f.inClass(q.tenantId, q.classId, false))) return Promise.resolve([]);
      const all = db.t.liveAnswers.filter(a => a.questionId === questionId);
      if (q.kind === 'text') return Promise.resolve([{ answer: '', count: all.length }]);
      const counts = new Map<string, number>();
      for (const a of all) counts.set(a.answer, (counts.get(a.answer) ?? 0) + 1);
      const out: LiveTally[] = [...counts].map(([answer, count]) => ({ answer, count })).sort((a, b) => (a.answer < b.answer ? -1 : 1));
      return Promise.resolve(out);
    },

    // ── attendance ──
    openLesson(l) {
      if (!may(P.lesson.insert, lessonRow(l))) return refused('this lesson');
      if (db.t.attendanceLessons.has(l.id)) return fail('unique');
      if ([...db.t.attendanceLessons.values()].some(x => x.classId === l.classId && x.startsAt === l.startsAt)) return fail('unique');
      db.t.attendanceLessons.set(l.id, Object.freeze({ ...l }));
      return Promise.resolve();
    },
    lesson(id) {
      const l = db.t.attendanceLessons.get(id);
      return Promise.resolve(l && may(P.lesson.select, lessonRow(l)) ? l : null);
    },
    lessonAt(classId, startsAt) {
      const l = [...db.t.attendanceLessons.values()].find(x => x.classId === classId && x.startsAt === startsAt);
      return Promise.resolve(l && may(P.lesson.select, lessonRow(l)) ? l : null);
    },
    lessons(classId, from, to) {
      return Promise.resolve(
        [...db.t.attendanceLessons.values()]
          .filter(l => l.classId === classId && l.startsAt >= from && l.startsAt < to && may(P.lesson.select, lessonRow(l)))
          .sort((a, b) => a.startsAt - b.startsAt),
      );
    },
    saveLesson(l, revision) {
      const was = db.t.attendanceLessons.get(l.id);
      if (!was || !may(P.lesson.select, lessonRow(was)) || !may(U(P.lesson), lessonRow(was))) return Promise.resolve(false);
      if (was.revision !== revision) return Promise.resolve(false);
      db.t.attendanceLessons.set(l.id, Object.freeze({ ...l, classId: was.classId, tenantId: was.tenantId }));
      return Promise.resolve(true);
    },
    mark(r) {
      const i = db.t.attendanceRecords.findIndex(x => x.lessonId === r.lessonId && x.learnerId === r.learnerId);
      const was = i < 0 ? null : (db.t.attendanceRecords[i] ?? null);
      if (was && !may(U(P.record), recordRow(was))) return refused('this mark');
      if (!may(was ? (P.record.updateCheck ?? U(P.record)) : P.record.insert, recordRow(r))) return refused('this mark');
      const l = db.t.attendanceLessons.get(r.lessonId);
      if (!l || l.classId !== r.classId || l.tenantId !== r.tenantId) return refused('a mark of another lesson');
      if (!isLearner(r.tenantId, r.classId, r.learnerId)) return fail('mark_learner');
      if (r.source === 'qr') {
        if (r.learnerId !== f.person || r.mark === 'absent') return refused('a check-in for another');
        if (was && was.mark !== 'absent') return fail('check_in_closed');
        if (l.checkInUntil === null || r.markedAt > l.checkInUntil) return fail('check_in_closed');
      }
      const out: AttendanceRecord = Object.freeze({ ...r, lessonAt: l.startsAt });
      if (i < 0) db.t.attendanceRecords.push(out);
      else db.t.attendanceRecords[i] = out;
      return Promise.resolve();
    },
    records(classId, from, to, learnerId) {
      return Promise.resolve(
        db.t.attendanceRecords
          .filter(
            r =>
              r.classId === classId &&
              r.lessonAt >= from &&
              r.lessonAt < to &&
              (learnerId === null || r.learnerId === learnerId) &&
              may(P.record.select, recordRow(r)),
          )
          .sort((a, b) => a.lessonAt - b.lessonAt || (a.learnerId < b.learnerId ? -1 : 1)),
      );
    },
    addExcuses(xs) {
      for (const x of xs) {
        if (!may(P.excuse.insert, excuseRow(x))) return refused('this excuse');
        if (!isLearner(x.tenantId, x.classId, x.learnerId)) return fail('excuse_learner');
        if (db.t.absenceExcuses.some(y => y.id === x.id)) return fail('unique');
      }
      for (const x of xs) db.t.absenceExcuses.push(Object.freeze({ ...x }));
      return Promise.resolve();
    },
    excuses(classId, from, to, learnerId) {
      return Promise.resolve(
        db.t.absenceExcuses
          .filter(
            x =>
              x.classId === classId &&
              x.from < to &&
              x.to > from &&
              (learnerId === null || x.learnerId === learnerId) &&
              may(P.excuse.select, excuseRow(x)),
          )
          .sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : 1)),
      );
    },
  };
}
