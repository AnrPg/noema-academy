/**
 * Submissions' rules (plan A1-ASG, part 2, docs/adr/036): which clock counts for a hand-in, what a part may be, and
 * whether results name the learner's own items. Pure: the caller passes every time.
 */
import {
  DEVICE_TIME_WINDOW_MS,
  MAX_PART_BYTES,
  OFFLINE_AFTER_MS,
  PART_TYPES,
  type PartKind,
  type TimeSource,
} from '../../../contracts/submissions.ts';

export interface CountedTime {
  /** the time that is held against the due time */
  readonly at: number;
  readonly source: TimeSource;
  /** sent without a connection: the hand-in arrived well after the device's time */
  readonly offline: boolean;
}

/**
 * The device's time counts when it is believable: not after the arrival, at most 72 hours before it, and not before
 * the assignment was published. Otherwise the arrival counts. Both are kept; the teacher sees which one counted.
 * `publishedAt` is the earliest believable time: the caller also holds it to the newest part handed in, which was
 * sent online at a known time (so the 72 hours cannot backdate work still in progress).
 */
export function countedTime(deviceAt: number | null, receivedAt: number, publishedAt: number | null): CountedTime {
  if (deviceAt === null) return { at: receivedAt, source: 'server', offline: false };
  const believable =
    deviceAt <= receivedAt && receivedAt - deviceAt <= DEVICE_TIME_WINDOW_MS && (publishedAt === null || deviceAt >= publishedAt);
  if (!believable) return { at: receivedAt, source: 'server', offline: false };
  return { at: deviceAt, source: 'device', offline: receivedAt - deviceAt > OFFLINE_AFTER_MS };
}

/** Why a part cannot be sent (null: it can): a type its kind does not take, a size over 250 MB or none. */
export function partProblem(kind: PartKind, mime: string, size: number): 'part_type' | 'part_size' | null {
  if (!PART_TYPES[kind].includes(mime.toLowerCase())) return 'part_type';
  if (!Number.isInteger(size) || size < 1 || size > MAX_PART_BYTES) return 'part_size';
  return null;
}

/** What arrived matches what was announced: a file of at most the size declared, of the same type. */
export function uploadMatches(declared: { size: number; mime: string }, stored: { size: number; mime: string } | null): boolean {
  if (!stored) return false;
  return stored.size > 0 && stored.size <= declared.size && stored.mime.toLowerCase() === declared.mime.toLowerCase();
}

/** Results may name only the learner's own items (when the assignment names any) and each one once. */
export function resultsProblem(items: readonly string[], results: readonly { item: string }[]): 'unknown_item' | 'duplicate_item' | null {
  const seen = new Set<string>();
  for (const r of results) {
    if (seen.has(r.item)) return 'duplicate_item';
    seen.add(r.item);
    if (items.length && !items.includes(r.item)) return 'unknown_item';
  }
  return null;
}
