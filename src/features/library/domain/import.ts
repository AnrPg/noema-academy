/**
 * A pack that becomes one of the account's subjects (imported from a file, shared with the learner, taken from 🌍 Explore,
 * made by Claude): what makes it a pack, and the card the account keeps of it (a:packmeta:<id>, synced).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok, type Result } from '../../../kernel/result.ts';
import { isPack, type Pack, type PackCounts, type Rest } from './model.ts';

/** A pack in today's format, or the formats of the app's earlier names (renamed in place). */
export function importable(p: unknown, oldFormats: readonly string[]): Result<Pack> {
  if (p && typeof p === 'object' && oldFormats.includes(String((p as Rest)['format']))) (p as { format: string }).format = 'noema-pack'; // a pack of the app's name before noema-academy
  if (!isPack(p) || p.format !== 'noema-pack')
    return err(new NoemaError('input.invalid', 'not a noema-pack', { params: { rule: 'pack.format' } }));
  return ok(p);
}

/** The synced card of an imported pack: its subject, counts, version, the languages of its content and where it came from. */
export function packCard(p: Pack, counts: PackCounts, extra: Rest): Rest {
  return {
    ...p.subject,
    counts,
    version: p.version ?? null,
    ...(p.translations ? { contentLocales: Object.keys(p.translations) } : {}),
    ...extra,
  };
}

/** A subject id the library has already: the pack gets its own (<id>-<who>). */
export const ownId = (id: string, taken: (id: string) => boolean, who: string): string => (taken(id) ? `${id}-${who}` : id);
