/**
 * Live lessons and video links (plan S1-CLS, docs/adr/081), pure. Pattern: State machine (a question: open → closed →
 * revealed; a session: open → ended).
 *
 *  · A question: one option of several (2–8), a number (with a tolerance) or a short text; the right answer is the
 *    teacher's to give or not, never for a text.
 *  · An answer is kept in one canonical form (an option's index, a number in plain decimal, trimmed words), so the
 *    counts group the same answers together.
 *  · The board: what every device reads of the shared state, by who asks — the teacher (and whoever runs or oversees the
 *    class) sees every answer and who gave it; a learner sees the question, their own answer, and the counts and the
 *    right answer once the teacher reveals them. Its `version` is the session's: a device that has it asks again.
 *  · A video link: an https address of an outside meeting app; the app only links to it (it hosts, records and streams
 *    nothing). Its provider is read from the host.
 */
import {
  LESSON_LIMITS as L,
  type LessonRule,
  type LiveAnswer,
  type LiveParticipant,
  type LiveQuestion,
  type LiveQuestionKind,
  type LiveQuestionState,
  type LiveSession,
  type VideoProvider,
} from '../../../contracts/lessons.ts';
import type { LiveTally } from '../../../ports/lessons.ts';

export interface QuestionInput {
  readonly kind: LiveQuestionKind;
  readonly prompt: string;
  readonly options?: readonly string[];
  /** choice: the right option's index; number: the right number */
  readonly correct?: number;
  readonly tolerance?: number;
}

/** Why a question cannot be asked (null: it can). */
export function questionProblem(q: QuestionInput): LessonRule | null {
  const options = (q.options ?? []).map(o => o.trim());
  if (q.kind === 'choice') {
    if (options.length < L.minOptions || options.length > L.maxOptions || options.some(o => !o) || new Set(options).size !== options.length)
      return 'question_options';
    if (q.correct !== undefined && (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= options.length))
      return 'question_correct';
    if (q.tolerance !== undefined) return 'question_correct';
    return null;
  }
  if (options.length) return 'question_options';
  if (q.kind === 'text') return q.correct !== undefined || q.tolerance !== undefined ? 'question_correct' : null;
  if (q.correct !== undefined && !Number.isFinite(q.correct)) return 'question_correct';
  if (q.tolerance !== undefined && (q.correct === undefined || !(q.tolerance >= 0))) return 'question_correct';
  return null;
}

/** A number as kept: plain decimal, no exponent, no trailing zeros (12.50 → 12.5, -0 → 0). */
export const numberText = (n: number): string => {
  const s = String(Object.is(n, -0) ? 0 : n);
  return /e/i.test(s) ? n.toFixed(6).replace(/\.?0+$/, '') : s;
};

/** An answer in its canonical form, or null when it does not fit the question. */
export function canonicalAnswer(q: Pick<LiveQuestion, 'kind' | 'options'>, raw: string): string | null {
  const t = raw.trim();
  if (q.kind === 'choice') return /^\d+$/.test(t) && Number(t) < q.options.length ? String(Number(t)) : null;
  if (q.kind === 'number') {
    const n = Number(t.replace(',', '.'));
    return t && /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t) && Number.isFinite(n) ? numberText(n) : null;
  }
  const w = t.replace(/\s+/g, ' ');
  return w && w.length <= L.maxTextAnswer ? w : null;
}

/** Whether an answer is right (null: the question has no right answer). */
export function isRight(q: Pick<LiveQuestion, 'kind' | 'correct' | 'tolerance'>, answer: string): boolean | null {
  if (q.correct === null) return null;
  if (q.kind === 'number') return Math.abs(Number(answer) - Number(q.correct)) <= (q.tolerance ?? 0) + 1e-9;
  return answer === q.correct;
}

/** The moves a question may make: open → closed → revealed (and open → revealed at once). */
export const mayMove = (from: LiveQuestionState, to: LiveQuestionState): boolean =>
  (from === 'open' && (to === 'closed' || to === 'revealed')) || (from === 'closed' && to === 'revealed');

/** A join code of six digits from random bytes (the first digit never 0, so it reads as six). */
export function joinCode(bytes: Uint8Array): string {
  let n = 0;
  for (const b of bytes.slice(0, 4)) n = (n * 256 + b) >>> 0;
  return String(100_000 + (n % 900_000));
}

/** Who reads the board: whoever runs or oversees the class sees every answer; a learner their own. */
export type BoardReader = { readonly kind: 'staff' } | { readonly kind: 'learner'; readonly id: string };

export interface BoardInput {
  readonly session: LiveSession;
  readonly questions: readonly LiveQuestion[];
  readonly participants: readonly LiveParticipant[];
  /** the answers the reader may read (all for staff, their own for a learner) */
  readonly answers: readonly LiveAnswer[];
  /** the counts of the current question, when the reader may see them */
  readonly tally: readonly LiveTally[] | null;
  readonly reader: BoardReader;
  readonly iso: (t: number) => string;
  /** the class's learners (staff: who has not joined yet) */
  readonly learners: readonly string[];
}

const questionView = (q: LiveQuestion, staff: boolean, iso: (t: number) => string): Record<string, unknown> => ({
  id: q.id,
  number: q.number,
  kind: q.kind,
  prompt: q.prompt,
  ...(q.kind === 'choice' ? { options: q.options } : {}),
  state: q.state,
  // the right answer: the teacher always; every device once revealed
  ...(q.correct !== null && (staff || q.state === 'revealed') ? { correct: q.correct } : {}),
  ...(q.tolerance !== null && (staff || q.state === 'revealed') ? { tolerance: q.tolerance } : {}),
  askedAt: iso(q.askedAt),
  ...(q.closedAt !== null ? { closedAt: iso(q.closedAt) } : {}),
});

/** The shared state as one reader sees it. */
export function board(b: BoardInput): Record<string, unknown> {
  const staff = b.reader.kind === 'staff';
  const current = [...b.questions].sort((x, y) => y.number - x.number)[0] ?? null;
  const ofCurrent = current ? b.answers.filter(a => a.questionId === current.id) : [];
  const joined = new Set(b.participants.map(p => p.learnerId));
  const me = b.reader.kind === 'learner' ? b.reader.id : null;
  const mine = me !== null && current ? ofCurrent.find(a => a.learnerId === me) : undefined;
  return {
    sessionId: b.session.id,
    classId: b.session.classId,
    status: b.session.status,
    version: b.session.version,
    ...(staff || b.session.status === 'open' ? { joinCode: b.session.joinCode } : {}),
    ...(b.session.videoLinkId !== null ? { videoLinkId: b.session.videoLinkId } : {}),
    startedAt: b.iso(b.session.startedAt),
    ...(b.session.endedAt !== null ? { endedAt: b.iso(b.session.endedAt) } : {}),
    devices: joined.size,
    ...(me !== null ? { joined: joined.has(me) } : {}),
    questions: b.questions.length,
    ...(current ? { question: questionView(current, staff, b.iso) } : {}),
    ...(current ? { answered: staff ? ofCurrent.length : b.tally ? b.tally.reduce((s, t) => s + t.count, 0) : undefined } : {}),
    ...(b.tally && current
      ? {
          counts: b.tally.map(t => ({
            ...(current.kind !== 'text' ? { answer: t.answer } : {}),
            count: t.count,
            ...(current.kind !== 'text' && current.correct !== null && (staff || current.state === 'revealed')
              ? { right: isRight(current, t.answer) === true }
              : {}),
          })),
        }
      : {}),
    ...(mine
      ? {
          myAnswer: {
            answer: mine.answer,
            answeredAt: b.iso(mine.answeredAt),
            ...(current && current.state === 'revealed' && current.correct !== null
              ? { right: isRight(current, mine.answer) === true }
              : {}),
          },
        }
      : {}),
    ...(staff && current
      ? {
          answers: ofCurrent
            .sort((x, y) => x.answeredAt - y.answeredAt || x.learnerId.localeCompare(y.learnerId))
            .map(a => ({
              learnerId: a.learnerId,
              answer: a.answer,
              answeredAt: b.iso(a.answeredAt),
              ...(current.correct !== null ? { right: isRight(current, a.answer) === true } : {}),
            })),
          waiting: [...joined].filter(l => !ofCurrent.some(a => a.learnerId === l)).sort(),
          notJoined: b.learners.filter(l => !joined.has(l)).sort(),
        }
      : {}),
  };
}

// ── video links ─────────────────────────────────────────────────────────────────────────────────────────────────────
const HOSTS: readonly [RegExp, VideoProvider][] = [
  [/(^|\.)zoom\.(us|com)$/, 'zoom'],
  [/^meet\.google\.com$/, 'meet'],
  [/(^|\.)teams\.(microsoft|live)\.com$/, 'teams'],
  [/(^|\.)webex\.com$/, 'webex'],
  [/(^|\.)jit\.si$/, 'jitsi'],
  [/(^|\.)bigbluebutton\.org$|(^|\.)bbb\./, 'bigbluebutton'],
  [/(^|\.)whereby\.com$/, 'whereby'],
];

/** The address as kept, and its provider; null when it is not an https address of a host (no user, no password). */
export function videoAddress(raw: string): { url: string; provider: VideoProvider } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.') || u.port) return null;
  const url = u.toString();
  if (url.length > L.maxUrl || /\s/.test(url)) return null;
  const host = u.hostname.toLowerCase();
  return { url, provider: HOSTS.find(([re]) => re.test(host))?.[1] ?? 'other' };
}

/** Why a dated meeting's span is wrong (null: none given, or a good one). */
export function meetingProblem(startsAt: number | null, endsAt: number | null): LessonRule | null {
  if (startsAt === null && endsAt === null) return null;
  if (startsAt === null || endsAt === null || endsAt <= startsAt || endsAt - startsAt > L.maxMeetingMs) return 'video_span';
  return null;
}
