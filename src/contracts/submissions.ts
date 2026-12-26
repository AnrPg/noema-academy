/**
 * Submissions (plan A1-ASG, part 2, docs/adr/036), context C7: a learner's answer to an assignment, shared by the
 * operations' schemas, the SubmissionStore and FileStore ports and their adapters, and the assignments feature.
 *
 *  · One submission per learner and assignment. It is started (online), gets parts (a file, a photo, a recording, sent
 *    straight to the file store with a signed, resumable upload), and is handed in once: handing it in again with the
 *    same key from the device answers as the first time.
 *  · Work done without a connection is handed in from the device's outbox when it is back, with the time the device
 *    read when the learner pressed "hand in". That time counts when it is believable (not after the arrival, at most 72
 *    hours before it, not before the assignment was published); otherwise the arrival counts. Both stay on record.
 *  · Answers to a pack's exercises are scored on the device (the learning log keeps them); the submission carries only
 *    each item's result.
 */

import { DAY_MS, type Assignment, type AssignmentVariant, type Extension } from './assignments.ts';

export const SUBMISSION_ID_PATTERN = '^sb_[A-Za-z0-9_-]{6,64}$';
export const PART_ID_PATTERN = '^sp_[A-Za-z0-9_-]{6,64}$';
/** the device's own key for a hand-in, so a retried one arrives once */
export const CLIENT_KEY_PATTERN = '^[A-Za-z0-9_-]{8,64}$';
export const MAX_PART_BYTES = 250 * 1024 * 1024;
export const MAX_PARTS = 20;
export const MAX_TEXT = 50_000;
/**
 * The most bytes a body of assign.submit may have (docs/adr/029, phase-3 review R4-01): its largest valid input, every
 * character escaped as \uXXXX (6 bytes), is the text (6 × 50 000) and 200 results ({"item": 200 characters,
 * "correct": false}) and 20 part ids, about 0.6 MiB; 2 MiB leaves more than three times that. Files never pass
 * through it: assign.upload_part sends them straight to the file store.
 */
export const SUBMIT_BODY_BYTES = 2 * 1024 * 1024;
export const MAX_PART_NAME = 200;
/** the device's time counts when the hand-in arrives within this long after it */
export const DEVICE_TIME_WINDOW_MS = 72 * 3_600_000;
/** a hand-in that arrives more than this long after the device's time was sent without a connection */
export const OFFLINE_AFTER_MS = 2 * 60_000;
/** how long a signed upload stays open */
export const UPLOAD_TTL_MS = 2 * 3_600_000;
/** the bucket of the file store that keeps the parts (private: only signed links reach it) */
export const SUBMISSIONS_BUCKET = 'submissions';

export const PART_KINDS = ['file', 'photo', 'audio'] as const;
export type PartKind = (typeof PART_KINDS)[number];
/** What each kind of part may be. */
export const PART_TYPES: Readonly<Record<PartKind, readonly string[]>> = Object.freeze({
  photo: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav'],
  file: [
    'application/pdf',
    'text/plain',
    'text/markdown',
    'application/zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.oasis.opendocument.text',
    'application/vnd.oasis.opendocument.presentation',
    'application/vnd.oasis.opendocument.spreadsheet',
    'image/jpeg',
    'image/png',
    'video/mp4',
    'video/webm',
    'video/quicktime',
  ],
});

/**
 * A photo, a recording or a video: what the consent purpose `media` covers. Decided by the kind OR the type, so a
 * picture sent as a `file` needs the consent too (R2-S2-01); the server, the screens and the gates share this rule.
 */
export const isMediaPart = (kind: string, mime: string): boolean =>
  kind === 'photo' || kind === 'audio' || /^(image|audio|video)\//i.test(mime);

export type SubmissionStatus = 'started' | 'submitted';
/** which clock decided whether it was on time */
export type TimeSource = 'device' | 'server';

/** An item's result, scored on the device (a pack's exercise or a bank's item). */
export interface ItemResult {
  readonly item: string;
  readonly correct: boolean;
}

export interface Submission {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly learnerId: string;
  readonly status: SubmissionStatus;
  readonly startedAt: number;
  /** the hand-in: the device's key, the text, the items' results */
  readonly clientKey: string | null;
  readonly text: string;
  readonly results: readonly ItemResult[];
  /** when the server received it */
  readonly receivedAt: number | null;
  /** the device's time at the hand-in, as sent (null: none sent) */
  readonly deviceAt: number | null;
  /** the time that counts for the due time, and which clock gave it */
  readonly submittedAt: number | null;
  readonly timeSource: TimeSource | null;
  readonly offline: boolean;
  readonly late: boolean;
  /** what the grade loses for lateness, in percent */
  readonly penalty: number;
  /** 1, and one more each time a teacher asks for the work again (the earlier ones are kept as SubmissionVersion) */
  readonly version: number;
  /**
   * The due time of an asked-again version (version 2 on), set by the teacher who asked; null: the assignment's own
   * for version 1, none for a later version (never late)
   */
  readonly dueAt: number | null;
  /**
   * Group work (docs/adr/039): the group whose work it is, and its members (the learner who started it among them);
   * null for a learner's own work
   */
  readonly groupId: string | null;
  readonly members: readonly string[] | null;
}

/** A hand-in as it was before a teacher asked for the work again. */
export interface SubmissionVersion {
  readonly submissionId: string;
  readonly version: number;
  readonly clientKey: string | null;
  readonly text: string;
  readonly results: readonly ItemResult[];
  readonly receivedAt: number | null;
  readonly deviceAt: number | null;
  readonly submittedAt: number | null;
  readonly timeSource: TimeSource | null;
  readonly offline: boolean;
  readonly late: boolean;
  readonly penalty: number;
  readonly dueAt: number | null;
  /** who asked for it again, when, and why (a word to the learner) */
  readonly reopenedBy: string;
  readonly reopenedAt: number;
  readonly reason: string;
  /** the due time given to the next version (null: none) */
  readonly nextDueAt: number | null;
}

/** How often a piece of work may be asked for again. */
export const MAX_VERSIONS = 20;
export const MAX_REASON = 2_000;

export interface SubmissionPart {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly submissionId: string;
  readonly learnerId: string;
  readonly kind: PartKind;
  readonly name: string;
  readonly mime: string;
  /** the size the device declared; the upload may not be larger */
  readonly size: number;
  /** where it is in the file store's bucket */
  readonly path: string;
  readonly status: 'pending' | 'uploaded';
  readonly createdAt: number;
  readonly uploadedAt: number | null;
  /** the submission's version it was sent with */
  readonly version: number;
}

/**
 * The place of a part in the bucket: tenant / an opaque key / part (S2-01). It names neither the learner nor the
 * file: a signed link to it, which a peer reviewer of anonymous work receives, tells nothing of the author. The file's
 * own name stays in the row only.
 */
export const partPath = (p: Pick<SubmissionPart, 'tenantId' | 'id'>, opaque: string): string =>
  `${p.tenantId}/${opaque.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'x'}/${p.id}`;

/** A path of the first layout (tenant / assignment / learner / part / name), sent before S2-01: it names its author. */
export const namesAuthor = (path: string): boolean => path.split('/').length > 3;

/** A part's name shown to an anonymous peer reviewer: "file-1.jpg" (its position, and the original's extension). */
export const neutralName = (p: Pick<SubmissionPart, 'name'>, index: number): string => {
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(p.name)?.[1];
  return `file-${String(index + 1)}${ext ? `.${ext.toLowerCase()}` : ''}`;
};

/**
 * What the database holds a hand-in to (014/016's inst.submission_handin_check, S2-22), as a bound on the API's own
 * work: the counted time is believable, and past the latest due time any of the work's authors has it is late and loses
 * at least the policy's share; a closed assignment takes nothing late. Null: it holds. Shared by the memory adapter.
 */
export function handInProblem(
  s: Pick<
    Submission,
    'status' | 'version' | 'dueAt' | 'learnerId' | 'members' | 'receivedAt' | 'submittedAt' | 'timeSource' | 'late' | 'penalty'
  >,
  a: Pick<Assignment, 'dueAt' | 'latePolicy'>,
  extensions: readonly Pick<Extension, 'learnerId' | 'dueAt'>[],
  variants: readonly Pick<AssignmentVariant, 'learnerId' | 'extraDays'>[],
): 'time' | 'closed' | 'lateness' | null {
  if (s.status !== 'submitted' || s.receivedAt === null || s.submittedAt === null) return null;
  const at = s.submittedAt;
  if (
    at > s.receivedAt ||
    (s.timeSource === 'server' && at !== s.receivedAt) ||
    (s.timeSource === 'device' && s.receivedAt - at > DEVICE_TIME_WINDOW_MS)
  )
    return 'time';
  const dueOf = (learner: string): number => {
    const x = extensions.find(e => e.learnerId === learner)?.dueAt ?? null;
    if (s.version > 1) return s.dueAt === null ? Infinity : Math.max(s.dueAt, x ?? -Infinity);
    if (x !== null) return x;
    return a.dueAt + (variants.find(v => v.learnerId === learner)?.extraDays ?? 0) * DAY_MS;
  };
  const due = Math.max(...(s.members ?? [s.learnerId]).map(dueOf));
  if (at <= due) return null;
  const p = a.latePolicy;
  if (p.kind === 'closed') return 'closed';
  const days = Math.ceil((at - due) / DAY_MS);
  const least = p.kind === 'penalty' ? Math.min(p.max, p.perDay * days, 100) : 0;
  return s.late && s.penalty >= least ? null : 'lateness';
}
