/**
 * The 📚 Indexed sources page's use cases (docs/RAG.md §7, ADR 009): the list (filtered by words and by owner, the ready
 * ones first), share or keep private, remove. One service over the source-index port; nothing here touches the network.
 */
import { err, ok, type AsyncResult } from '../../../kernel/result.ts';
import { NoemaError } from '../../../kernel/errors.ts';
import type { IndexedSourceRow, SourceIndexServer } from '../../../ports/source-index.ts';

export interface LibraryFilter {
  readonly q?: string;
  readonly mine?: boolean;
}
export interface LibraryService {
  /** null: nobody is signed in to a cloud account (the page says so) */
  uid(): string | null;
  list(): AsyncResult<IndexedSourceRow[]>;
  setVisibility(id: string, visibility: 'shared' | 'private'): AsyncResult<void>;
  remove(id: string): AsyncResult<void>;
}

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

/** The rows to show: every word of q in the title, authors or language; only mine when asked; ready first, then newest. */
export function filterSources(rows: readonly IndexedSourceRow[], f: LibraryFilter, uid: string | null): IndexedSourceRow[] {
  const words = fold(f.q ?? '')
    .split(/\s+/)
    .filter(Boolean);
  return rows
    .filter(r => !f.mine || r.owner === uid)
    .filter(r => {
      const hay = fold(`${r.title} ${r.authors ?? ''} ${r.language ?? ''} ${r.license ?? ''}`);
      return words.every(w => hay.includes(w));
    })
    .sort((a, b) => Number(b.status === 'ready') - Number(a.status === 'ready') || (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
}

export function libraryService(server: SourceIndexServer | null): LibraryService {
  const none = (): AsyncResult<never> => Promise.resolve(err(new NoemaError('auth.not_signed_in', 'the index of sources needs a cloud account')));
  if (!server) return { uid: () => null, list: none, setVisibility: none, remove: none };
  return {
    uid: () => server.uid(),
    list: async () => (server.uid() ? server.list() : none()),
    setVisibility: (id, v) => server.setVisibility(id, v),
    async remove(id) {
      const r = await server.remove(id);
      return r.ok ? ok(undefined) : r;
    },
  };
}
