/**
 * Source-index port: what the 📚 Indexed sources page needs from the cloud (docs/RAG.md §7, cloud/supabase.sql §20): the
 * indexed sources this account sees (shared + its own), and for its own: share / keep private, remove. The database
 * decides who reads and changes what. Adapter: src/adapters/supabase/source-index.ts.
 */
import type { AsyncResult } from '../kernel/result.ts';

export const INDEXED_SOURCE_COLUMNS =
  'id,sha256,owner,owner_name,visibility,title,authors,language,pages,chunks,embedded,embed_model,status,license,extraction,created_at,updated_at';

export interface IndexedSourceRow {
  readonly id: string;
  readonly sha256: string;
  readonly owner: string;
  readonly owner_name?: string | null;
  readonly visibility: 'shared' | 'private';
  readonly title: string;
  readonly authors?: string | null;
  readonly language?: string | null;
  readonly pages?: number | null;
  readonly chunks?: number | null;
  readonly embedded?: number | null;
  readonly embed_model?: string | null;
  readonly status: string;
  readonly license?: string | null;
  /** the extraction report (src/features/rag/domain/pages.ts ExtractionReport) */
  readonly extraction?: { readonly risks?: readonly string[]; readonly scanned?: readonly number[] } | null;
  readonly created_at?: string;
  readonly updated_at?: string;
}

export interface SourceIndexServer {
  /** the signed-in person (null: nobody) */
  uid(): string | null;
  /** the sources this account sees, newest first (≤ 500) */
  list(): AsyncResult<IndexedSourceRow[]>;
  setVisibility(id: string, visibility: 'shared' | 'private'): AsyncResult<void>;
  remove(id: string): AsyncResult<void>;
}
