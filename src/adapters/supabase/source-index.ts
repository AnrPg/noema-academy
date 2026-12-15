/* The index of sources in Supabase (cloud/supabase.sql §20) for the 📚 Indexed sources page: PostgREST as the signed-in
   person, row-level security decides (shared or mine to read, mine to change). */
import { INDEXED_SOURCE_COLUMNS, type IndexedSourceRow, type SourceIndexServer } from '../../ports/source-index.ts';
import type { Rest } from './rest.ts';

const enc = encodeURIComponent;

export function supabaseSourceIndex(r: Rest): SourceIndexServer {
  return {
    uid: () => r.uid(),
    list: () => r.rows<IndexedSourceRow>(`/rest/v1/noema_rag_sources?select=${INDEXED_SOURCE_COLUMNS}&order=updated_at.desc&limit=500`),
    setVisibility: (id, visibility) => r.write(`/rest/v1/noema_rag_sources?id=eq.${enc(id)}`, 'PATCH', { visibility }),
    remove: id => r.write(`/rest/v1/noema_rag_sources?id=eq.${enc(id)}`, 'DELETE'),
  };
}
