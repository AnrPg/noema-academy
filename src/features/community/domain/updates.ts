/**
 * 🔔 A new version of a subject taken from 🌍 Explore waits for the learner: ⬆️ Update or Keep mine (docs/SHARING.md).
 */

/** The synced card of a subject taken from Explore (a:packmeta:<id>). */
export interface PublicCard {
  readonly id: string;
  readonly title?: string;
  readonly version?: string | null;
  readonly publicFrom?: string;
  readonly publicOwner?: string;
  readonly publicId?: string;
  readonly publicAt?: string | null;
  /** the version (or time) the learner chose to keep theirs over */
  readonly publicSkip?: string;
}
/** A public subject's row in the cloud. */
export interface PublicRow {
  readonly owner: string;
  readonly subject_id: string;
  readonly owner_name?: string | null;
  readonly updated_at: string;
  readonly meta?: { readonly version?: string | null } | null;
}
/** A waiting update, as the bell lists it. */
export interface SubjectUpdate {
  readonly id: string;
  readonly kind: 'subjupdate';
  readonly subject: string;
  readonly title: string | undefined;
  readonly from_name: string;
  readonly owner: string;
  readonly publicId: string;
  /** what "Keep mine" remembers */
  readonly mark: string;
  readonly at: string;
  /** how many Roadmap steps the subject teaches (they are planned again) */
  readonly steps: number;
  readonly [key: string]: unknown;
}

/** A stored card read as a PublicCard: the fields of the right type, the others left out (null: no card, or no id). */
export function publicCardOf(m: Readonly<Record<string, unknown>> | null): PublicCard | null {
  if (!m || typeof m['id'] !== 'string') return null;
  const str = (k: string): { [key: string]: string } => (typeof m[k] === 'string' ? { [k]: m[k] } : {});
  const orNull = (k: string): { [key: string]: string | null } => {
    const v = m[k];
    return typeof v === 'string' || v === null ? { [k]: v } : {};
  };
  const card: PublicCard = {
    id: m['id'],
    ...str('title'),
    ...str('publicFrom'),
    ...str('publicOwner'),
    ...str('publicId'),
    ...str('publicSkip'),
    ...orNull('version'),
    ...orNull('publicAt'),
  };
  return card;
}

/** The cards of subjects taken from Explore, by the ids their rows have. */
export const publicCards = (cards: readonly (PublicCard | null)[]): PublicCard[] =>
  cards.filter((m): m is PublicCard => !!m?.id && !!m.publicFrom);
export const rowIds = (cards: readonly PublicCard[]): string[] => [...new Set(cards.map(m => m.publicId ?? m.id))];

/** The updates that wait: a row whose version (or, without versions, time) is newer than the card's and not kept over. */
export function subjectUpdates(
  cards: readonly PublicCard[],
  rows: readonly PublicRow[],
  stepsOf: (subject: string) => number,
): SubjectUpdate[] {
  const out: SubjectUpdate[] = [];
  for (const m of cards) {
    const r = rows.find(x => x.owner === m.publicFrom && x.subject_id === (m.publicId ?? m.id));
    if (!r) continue;
    const v = r.meta?.version ?? null,
      mark = v ?? r.updated_at;
    const newer = v ? v !== (m.version ?? null) : !!(m.publicAt && r.updated_at > m.publicAt);
    if (!newer || m.publicSkip === mark) continue;
    out.push({
      id: 'subup:' + m.id,
      kind: 'subjupdate',
      subject: m.id,
      title: m.title,
      from_name: r.owner_name || m.publicOwner || '',
      owner: r.owner,
      publicId: r.subject_id,
      mark,
      at: r.updated_at,
      steps: stepsOf(m.id),
    });
  }
  return out;
}
