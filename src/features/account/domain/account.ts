/**
 * The account pages' rules that need no outside world: how a subject is named for people, how a cloud snapshot and a
 * restore point are named in the language of now, the id of a profile restored "as new", and the size of a file in
 * the unit a person reads (src/features/account).
 */

/** A Roadmap step a subject was made for (the curriculum's lookup, read by the caller). */
export interface StepTitle {
  readonly title: string;
}

/** A subject's name for people: its title, else the Roadmap step it was made for, else its id made readable
    ("cur-bq29at-prerequisite-round-1-storage-tables-k8jn" → "Prerequisite round 1 storage tables"). */
export function subjectLabel(
  sid: string,
  list: readonly { readonly id: string; readonly title?: string }[],
  open: { readonly id: string; readonly title: string } | null,
  step: StepTitle | null,
): string {
  const m = list.find(s => s.id === sid);
  if (m?.title) return m.title;
  if (open && sid === open.id) return open.title;
  if (step?.title) return step.title;
  const w = sid
    .replace(/^cur-[a-z0-9]+-/, '')
    .replace(/-[a-z0-9]{4}$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : sid;
}

/** The app's own cloud snapshots are stored with fixed English names (src/features/cloud matches them too): their catalog key.
    Any other name (older snapshots taken in another language, self-tests): null, shown as stored. */
const SNAP_LABEL: Readonly<Record<string, string>> = {
  'Manual snapshot': 'engine.cl.snapManual', // i18n-ignore (a stored name)
  'Daily auto-snapshot': 'engine.cl.snapDaily', // i18n-ignore (a stored name)
};
export function snapshotLabelKey(label: string): string | null {
  return Object.prototype.hasOwnProperty.call(SNAP_LABEL, label) ? (SNAP_LABEL[label] ?? null) : null;
}

/** A restore point's name: its catalog key (with its parameters) when the catalog still has it, else the words it was saved with. */
export function restorePointName(
  p: { readonly label: string; readonly k: string | null; readonly p: Readonly<Record<string, unknown>> | null },
  has: (key: string) => boolean,
): { readonly key: string; readonly params: Readonly<Record<string, unknown>> } | { readonly text: string } {
  return p.k && has(p.k) ? { key: p.k, params: p.p ?? {} } : { text: p.label };
}

/** The id of a profile restored "as new" from its (translated) name: letters and digits joined by dashes, a short time stamp after. */
export function restoredProfileId(name: string, now: number): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'restored';
  return base + '-' + now.toString(36).slice(-4);
}

/** A size in the unit a person reads: MB with one decimal over a million bytes, KB (whole) over a thousand, else bytes. */
export function byteSize(n: number): { readonly unit: 'MB' | 'KB' | 'B'; readonly value: number } {
  if (n > 1e6) return { unit: 'MB', value: n / 1e6 };
  if (n > 1e3) return { unit: 'KB', value: Math.round(n / 1e3) };
  return { unit: 'B', value: n };
}
