/**
 * LessonStore over cloud/sql/institutions/047_lessons.sql (plan S1-CLS, docs/adr/081), in the tenancy transaction:
 * row-level security names the person (rules inClass, oversees = inst.person_oversees_class), the triggers keep the rules
 * of groups, live sessions and attendance and move a session's version on, and the unique indexes keep one standing link,
 * one open session a class, a join code once. A trigger's refusal comes out as input.constraint with its rule
 * (./errors.ts NAMED_RULES). Changes of a group or a lesson are compare-and-swaps on the revision. Statements are
 * parameterised; lists travel as text[].
 */
import type {
  AbsenceExcuse,
  AttendanceLesson,
  AttendanceRecord,
  ClassGroup,
  ExcuseKind,
  GroupReason,
  LiveAnswer,
  LiveParticipant,
  LiveQuestion,
  LiveQuestionKind,
  LiveQuestionState,
  LiveSession,
  VideoLink,
  VideoProvider,
} from '../../contracts/lessons.ts';
import type { LessonStore } from '../../ports/lessons.ts';
import type { SqlClient } from '../../ports/sql.ts';

type Num = number | string;
const num = (v: Num | null): number | null => (v === null ? null : Number(v));

interface GroupRow {
  id: string;
  tenant_id: string;
  class_id: string;
  number: Num;
  name: string | null;
  members: string[];
  origin: ClassGroup['origin'];
  reason: GroupReason | null;
  status: ClassGroup['status'];
  formed_by: string;
  formed_at: Num;
  updated_by: string;
  updated_at: Num;
  dissolved_at: Num | null;
  revision: Num;
}
const GROUP =
  'id, tenant_id, class_id, number, name, members, origin, reason, status, formed_by, formed_at, updated_by, updated_at, dissolved_at, revision';
const groupOf = (r: GroupRow): ClassGroup =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    number: Number(r.number),
    name: r.name,
    members: Object.freeze([...r.members]),
    origin: r.origin,
    reason: r.reason,
    status: r.status,
    formedBy: r.formed_by,
    formedAt: Number(r.formed_at),
    updatedBy: r.updated_by,
    updatedAt: Number(r.updated_at),
    dissolvedAt: num(r.dissolved_at),
    revision: Number(r.revision),
  });

interface LinkRow {
  id: string;
  tenant_id: string;
  class_id: string;
  url: string;
  provider: VideoProvider;
  title: string | null;
  starts_at: Num | null;
  ends_at: Num | null;
  status: VideoLink['status'];
  added_by: string;
  added_at: Num;
  removed_at: Num | null;
}
const LINK = 'id, tenant_id, class_id, url, provider, title, starts_at, ends_at, status, added_by, added_at, removed_at';
const linkOf = (r: LinkRow): VideoLink =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    url: r.url,
    provider: r.provider,
    title: r.title,
    startsAt: num(r.starts_at),
    endsAt: num(r.ends_at),
    status: r.status,
    addedBy: r.added_by,
    addedAt: Number(r.added_at),
    removedAt: num(r.removed_at),
  });

interface SessionRow {
  id: string;
  tenant_id: string;
  class_id: string;
  join_code: string;
  status: LiveSession['status'];
  video_link_id: string | null;
  started_by: string;
  started_at: Num;
  ended_at: Num | null;
  version: Num;
}
const SESSION = 'id, tenant_id, class_id, join_code, status, video_link_id, started_by, started_at, ended_at, version';
const sessionOf = (r: SessionRow): LiveSession =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    joinCode: r.join_code,
    status: r.status,
    videoLinkId: r.video_link_id,
    startedBy: r.started_by,
    startedAt: Number(r.started_at),
    endedAt: num(r.ended_at),
    version: Number(r.version),
  });

interface QuestionRow {
  id: string;
  tenant_id: string;
  class_id: string;
  session_id: string;
  number: Num;
  kind: LiveQuestionKind;
  prompt: string;
  options: string[];
  correct: string | null;
  tolerance: Num | null;
  state: LiveQuestionState;
  asked_by: string;
  asked_at: Num;
  closed_at: Num | null;
}
const QUESTION =
  'id, tenant_id, class_id, session_id, number, kind, prompt, options, correct, tolerance, state, asked_by, asked_at, closed_at';
const questionOf = (r: QuestionRow): LiveQuestion =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    sessionId: r.session_id,
    number: Number(r.number),
    kind: r.kind,
    prompt: r.prompt,
    options: Object.freeze([...r.options]),
    correct: r.correct,
    tolerance: num(r.tolerance),
    state: r.state,
    askedBy: r.asked_by,
    askedAt: Number(r.asked_at),
    closedAt: num(r.closed_at),
  });

interface DeviceRow {
  session_id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  joined_at: Num;
}
const deviceOf = (r: DeviceRow): LiveParticipant =>
  Object.freeze({
    sessionId: r.session_id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    joinedAt: Number(r.joined_at),
  });

interface AnswerRow {
  question_id: string;
  session_id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  answer: string;
  answered_at: Num;
}
const answerOf = (r: AnswerRow): LiveAnswer =>
  Object.freeze({
    questionId: r.question_id,
    sessionId: r.session_id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    answer: r.answer,
    answeredAt: Number(r.answered_at),
  });

interface LessonRow {
  id: string;
  tenant_id: string;
  class_id: string;
  starts_at: Num;
  title: string | null;
  late_after_minutes: Num;
  check_in_until: Num | null;
  qr_secret: string;
  opened_by: string;
  opened_at: Num;
  revision: Num;
}
const LESSON = 'id, tenant_id, class_id, starts_at, title, late_after_minutes, check_in_until, qr_secret, opened_by, opened_at, revision';
const lessonOf = (r: LessonRow): AttendanceLesson =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    startsAt: Number(r.starts_at),
    title: r.title,
    lateAfterMinutes: Number(r.late_after_minutes),
    checkInUntil: num(r.check_in_until),
    qrSecret: r.qr_secret,
    openedBy: r.opened_by,
    openedAt: Number(r.opened_at),
    revision: Number(r.revision),
  });

interface RecordRow {
  lesson_id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  lesson_at: Num;
  mark: AttendanceRecord['mark'];
  minutes_late: Num | null;
  note: string | null;
  source: AttendanceRecord['source'];
  marked_by: string;
  marked_at: Num;
}
const RECORD = 'lesson_id, tenant_id, class_id, learner_id, lesson_at, mark, minutes_late, note, source, marked_by, marked_at';
const recordOf = (r: RecordRow): AttendanceRecord =>
  Object.freeze({
    lessonId: r.lesson_id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    lessonAt: Number(r.lesson_at),
    mark: r.mark,
    minutesLate: num(r.minutes_late),
    note: r.note,
    source: r.source,
    markedBy: r.marked_by,
    markedAt: Number(r.marked_at),
  });

interface ExcuseRow {
  id: string;
  tenant_id: string;
  class_id: string;
  learner_id: string;
  from_at: Num;
  to_at: Num;
  kind: ExcuseKind;
  note: string | null;
  given_by: string;
  given_at: Num;
}
const EXCUSE = 'id, tenant_id, class_id, learner_id, from_at, to_at, kind, note, given_by, given_at';
const excuseOf = (r: ExcuseRow): AbsenceExcuse =>
  Object.freeze({
    id: r.id,
    tenantId: r.tenant_id,
    classId: r.class_id,
    learnerId: r.learner_id,
    from: Number(r.from_at),
    to: Number(r.to_at),
    kind: r.kind,
    note: r.note,
    givenBy: r.given_by,
    givenAt: Number(r.given_at),
  });

export function pgLessonStore(tx: SqlClient): LessonStore {
  const one = async <T>(sql: string, params: unknown[], of: (r: never) => T): Promise<T | null> => {
    const rows = await tx.query(sql, params);
    // each reader takes its own row type: a row of the query is passed to it as that type
    return rows[0] ? of(rows[0] as never) : null;
  };
  return {
    // ── groups ──
    async addGroups(groups) {
      for (const g of groups)
        await tx.query(
          `insert into inst.class_groups (${GROUP}) values ($1, $2, $3, $4, $5, $6::text[], $7, ($8::text)::jsonb, $9, $10, $11, $12, $13, $14, $15)`,
          [
            g.id,
            g.tenantId,
            g.classId,
            g.number,
            g.name,
            g.members,
            g.origin,
            g.reason === null ? null : JSON.stringify(g.reason),
            g.status,
            g.formedBy,
            g.formedAt,
            g.updatedBy,
            g.updatedAt,
            g.dissolvedAt,
            g.revision,
          ],
        );
    },
    group: id => one(`select ${GROUP} from inst.class_groups where id = $1`, [id], groupOf),
    async groups(classId, dissolved) {
      const rows = await tx.query<GroupRow>(
        `select ${GROUP} from inst.class_groups where class_id = $1 and ($2 or status = 'active') order by number, id`,
        [classId, dissolved],
      );
      return rows.map(groupOf);
    },
    async saveGroup(g, revision) {
      const rows = await tx.query(
        `update inst.class_groups set name = $3, members = $4::text[], status = $5, updated_by = $6, updated_at = $7,
                dissolved_at = $8, revision = $9, number = $10
          where id = $1 and revision = $2 returning id`,
        [g.id, revision, g.name, g.members, g.status, g.updatedBy, g.updatedAt, g.dissolvedAt, g.revision, g.number],
      );
      return rows.length > 0;
    },

    // ── video links ──
    async addVideoLink(v) {
      await tx.query(`insert into inst.class_video_links (${LINK}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`, [
        v.id,
        v.tenantId,
        v.classId,
        v.url,
        v.provider,
        v.title,
        v.startsAt,
        v.endsAt,
        v.status,
        v.addedBy,
        v.addedAt,
        v.removedAt,
      ]);
    },
    videoLink: id => one(`select ${LINK} from inst.class_video_links where id = $1`, [id], linkOf),
    async videoLinks(classId, removed) {
      const rows = await tx.query<LinkRow>(
        `select ${LINK} from inst.class_video_links where class_id = $1 and ($2 or status = 'active')
          order by starts_at nulls first, added_at, id`,
        [classId, removed],
      );
      return rows.map(linkOf);
    },
    async removeVideoLink(id, at) {
      const rows = await tx.query(
        `update inst.class_video_links set status = 'removed', removed_at = $2, removed_by = inst.current_person()
          where id = $1 and status = 'active' returning id`,
        [id, at],
      );
      return rows.length > 0;
    },

    // ── live lessons ──
    async startLive(s) {
      await tx.query(
        `insert into inst.live_sessions (id, tenant_id, class_id, join_code, status, video_link_id, started_by, started_at, version)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [s.id, s.tenantId, s.classId, s.joinCode, s.status, s.videoLinkId, s.startedBy, s.startedAt, s.version],
      );
    },
    live: id => one(`select ${SESSION} from inst.live_sessions where id = $1`, [id], sessionOf),
    openLive: classId => one(`select ${SESSION} from inst.live_sessions where class_id = $1 and status = 'open'`, [classId], sessionOf),
    liveByCode: (tenantId, code) =>
      one(
        `select ${SESSION} from inst.live_sessions where tenant_id = $1 and join_code = $2 and status = 'open'`,
        [tenantId, code],
        sessionOf,
      ),
    async endLive(id, at) {
      const rows = await tx.query(
        `update inst.live_sessions set status = 'ended', ended_at = $2, ended_by = inst.current_person()
          where id = $1 and status = 'open' returning id`,
        [id, at],
      );
      return rows.length > 0;
    },
    async addQuestion(q) {
      await tx.query(
        `insert into inst.live_questions (${QUESTION}) values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11, $12, $13, $14)`,
        [
          q.id,
          q.tenantId,
          q.classId,
          q.sessionId,
          q.number,
          q.kind,
          q.prompt,
          q.options,
          q.correct,
          q.tolerance,
          q.state,
          q.askedBy,
          q.askedAt,
          q.closedAt,
        ],
      );
    },
    question: id => one(`select ${QUESTION} from inst.live_questions where id = $1`, [id], questionOf),
    async questions(sessionId) {
      return (
        await tx.query<QuestionRow>(`select ${QUESTION} from inst.live_questions where session_id = $1 order by number`, [sessionId])
      ).map(questionOf);
    },
    async setQuestionState(id, state, at) {
      const from = state === 'closed' ? ['open'] : state === 'revealed' ? ['open', 'closed'] : [];
      const rows = await tx.query(
        `update inst.live_questions set state = $2, closed_at = coalesce(closed_at, $3) where id = $1 and state = any($4::text[]) returning id`,
        [id, state, at, from],
      );
      return rows.length > 0;
    },
    async join(p) {
      const rows = await tx.query(
        `insert into inst.live_participants (session_id, tenant_id, class_id, learner_id, joined_at) values ($1, $2, $3, $4, $5)
         on conflict (session_id, learner_id) do nothing returning learner_id`,
        [p.sessionId, p.tenantId, p.classId, p.learnerId, p.joinedAt],
      );
      return rows.length > 0;
    },
    async participants(sessionId) {
      return (
        await tx.query<DeviceRow>(
          'select session_id, tenant_id, class_id, learner_id, joined_at from inst.live_participants where session_id = $1 order by joined_at, learner_id',
          [sessionId],
        )
      ).map(deviceOf);
    },
    async answer(a) {
      await tx.query(
        `insert into inst.live_answers (question_id, session_id, tenant_id, class_id, learner_id, answer, answered_at)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (question_id, learner_id) do update set answer = excluded.answer, answered_at = excluded.answered_at`,
        [a.questionId, a.sessionId, a.tenantId, a.classId, a.learnerId, a.answer, a.answeredAt],
      );
    },
    async answers(sessionId) {
      return (
        await tx.query<AnswerRow>(
          `select question_id, session_id, tenant_id, class_id, learner_id, answer, answered_at from inst.live_answers
            where session_id = $1 order by answered_at, learner_id`,
          [sessionId],
        )
      ).map(answerOf);
    },
    async tally(questionId) {
      const rows = await tx.query<{ answer: string; n: Num }>('select answer, n from inst.live_tally($1)', [questionId]);
      return rows.map(r => ({ answer: r.answer, count: Number(r.n) }));
    },

    // ── attendance ──
    async openLesson(l) {
      await tx.query(`insert into inst.attendance_lessons (${LESSON}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [
        l.id,
        l.tenantId,
        l.classId,
        l.startsAt,
        l.title,
        l.lateAfterMinutes,
        l.checkInUntil,
        l.qrSecret,
        l.openedBy,
        l.openedAt,
        l.revision,
      ]);
    },
    lesson: id => one(`select ${LESSON} from inst.attendance_lessons where id = $1`, [id], lessonOf),
    lessonAt: (classId, startsAt) =>
      one(`select ${LESSON} from inst.attendance_lessons where class_id = $1 and starts_at = $2`, [classId, startsAt], lessonOf),
    async lessons(classId, from, to) {
      return (
        await tx.query<LessonRow>(
          `select ${LESSON} from inst.attendance_lessons where class_id = $1 and starts_at >= $2 and starts_at < $3 order by starts_at`,
          [classId, from, to],
        )
      ).map(lessonOf);
    },
    async saveLesson(l, revision) {
      const rows = await tx.query(
        `update inst.attendance_lessons set title = $3, late_after_minutes = $4, check_in_until = $5, revision = $6
          where id = $1 and revision = $2 returning id`,
        [l.id, revision, l.title, l.lateAfterMinutes, l.checkInUntil, l.revision],
      );
      return rows.length > 0;
    },
    async mark(r) {
      // lesson_at is the trigger's to copy from the lesson
      await tx.query(
        `insert into inst.attendance_records (lesson_id, tenant_id, class_id, learner_id, lesson_at, mark, minutes_late, note, source, marked_by, marked_at)
         values ($1, $2, $3, $4, 0, $5, $6, $7, $8, $9, $10)
         on conflict (lesson_id, learner_id) do update set mark = excluded.mark, minutes_late = excluded.minutes_late,
           note = excluded.note, source = excluded.source, marked_by = excluded.marked_by, marked_at = excluded.marked_at`,
        [r.lessonId, r.tenantId, r.classId, r.learnerId, r.mark, r.minutesLate, r.note, r.source, r.markedBy, r.markedAt],
      );
    },
    async records(classId, from, to, learnerId) {
      return (
        await tx.query<RecordRow>(
          `select ${RECORD} from inst.attendance_records
            where class_id = $1 and lesson_at >= $2 and lesson_at < $3 and ($4::text is null or learner_id = $4)
            order by lesson_at, learner_id`,
          [classId, from, to, learnerId],
        )
      ).map(recordOf);
    },
    async addExcuses(xs) {
      for (const x of xs)
        await tx.query(`insert into inst.absence_excuses (${EXCUSE}) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [
          x.id,
          x.tenantId,
          x.classId,
          x.learnerId,
          x.from,
          x.to,
          x.kind,
          x.note,
          x.givenBy,
          x.givenAt,
        ]);
    },
    async excuses(classId, from, to, learnerId) {
      return (
        await tx.query<ExcuseRow>(
          `select ${EXCUSE} from inst.absence_excuses
            where class_id = $1 and from_at < $3 and to_at > $2 and ($4::text is null or learner_id = $4)
            order by from_at, id`,
          [classId, from, to, learnerId],
        )
      ).map(excuseOf);
    },
  };
}
