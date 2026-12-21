/* The index of study sources as the connector sees it (cloud/supabase.sql §20, ADR 007–009): one interface, RagStore, for the
   tools — the Supabase implementation here (PostgREST + the RPC functions, as the learner: row-level security decides what
   is visible), an in-memory one for the tests (testing/fake_rag.ts). Vendor shapes stay in this file. */
import type { Disposition, JobItem, JobMode } from '../../features/rag/domain/index.ts';
import { SupabaseError, type Supabase } from './supabase.ts';

export type SourceStatus = 'awaiting_text' | 'awaiting_ack' | 'indexing' | 'ready' | 'failed';
export interface RagSource {
  id: string;
  sha256: string;
  owner: string;
  owner_name: string | null;
  visibility: 'shared' | 'private';
  title: string;
  authors: string | null;
  language: string;
  lang: string;
  filename: string | null;
  mime: string | null;
  bytes: number | null;
  pages: number | null;
  chars: number | null;
  license: string;
  extraction: Record<string, unknown>;
  status: SourceStatus;
  chunker: string | null;
  chunks: number;
  embedded: number;
  embed_model: string | null;
  embed_dims: number | null;
  error: string | null;
  /** +1 each time its text is replaced (reindex); a reading job is of one revision */
  revision: number;
  created_at: string;
  updated_at: string;
}
export type NewRagSource = Pick<RagSource, 'sha256' | 'title' | 'language' | 'lang' | 'visibility' | 'license'> &
  Partial<Pick<RagSource, 'authors' | 'filename' | 'mime' | 'bytes' | 'pages'>>;
export type RagSourcePatch = Partial<
  Pick<
    RagSource,
    | 'visibility'
    | 'title'
    | 'authors'
    | 'license'
    | 'pages'
    | 'chars'
    | 'extraction'
    | 'status'
    | 'chunker'
    | 'chunks'
    | 'embedded'
    | 'embed_model'
    | 'embed_dims'
    | 'error'
  >
>;
export interface RagChunk {
  source_id: string;
  ord: number;
  page_from: number;
  page_to: number;
  heading: string;
  content: string;
  tokens: number;
}
export interface SearchHit extends RagChunk {
  score: number;
  lexical_rank: number | null;
  semantic_rank: number | null;
}
export interface RagJob {
  id: string;
  mode: JobMode;
  goal: string;
  subject_id: string | null;
  /** revision: of the source when the job started — a job of an older revision no longer counts */
  sources: { id: string; from_page?: number | null; to_page?: number | null; revision?: number }[];
  status: 'open' | 'closed';
  report: string | null;
  created_at: string;
  closed_at: string | null;
}
export interface SeenItem {
  source_id: string;
  ord: number;
  page_from: number;
  page_to: number;
  rank: number | null;
  score: number | null;
}

export interface RagStore {
  /** the source with this file — my own first, else the shared one — or null */
  bySha(sha256: string): Promise<RagSource | null>;
  /** the sources of these files (ready or not), keyed by sha256 */
  byShas(sha256s: readonly string[]): Promise<Map<string, RagSource>>;
  get(id: string): Promise<RagSource | null>;
  /** what I can see: shared + mine, newest first; q: in the title, authors or file name; limit ≤ 200 (ready: every ready one) */
  list(o: { q?: string; mine?: boolean; limit?: number; ready?: boolean }): Promise<RagSource[]>;
  create(row: NewRagSource): Promise<RagSource>;
  update(id: string, patch: RagSourcePatch): Promise<void>;
  remove(id: string): Promise<void>;
  clearChunks(sourceId: string): Promise<void>;
  insertChunks(rows: readonly (RagChunk & { lang: string })[]): Promise<void>;
  /** chunks of a source still without an embedding, in order */
  unembedded(sourceId: string, limit: number): Promise<RagChunk[]>;
  setEmbeddings(rows: readonly (RagChunk & { lang: string; embedding: readonly number[] })[]): Promise<void>;
  countEmbedded(sourceId: string): Promise<number>;
  /** chunks [from, from + count) */
  read(sourceId: string, from: number, count: number): Promise<RagChunk[]>;
  /** every chunk of a source without its text (ord, pages, heading), in order: its outline and page arithmetic */
  headings(sourceId: string): Promise<Omit<RagChunk, 'content' | 'tokens'>[]>;
  /** the first chunk that reaches a page */
  ordAtPage(sourceId: string, page: number): Promise<number | null>;
  search(o: {
    q: string;
    embedding: readonly number[] | null;
    model: string | null;
    sources: readonly string[];
    limit: number;
  }): Promise<SearchHit[]>;
  createJob(j: { mode: JobMode; goal: string; subject_id: string | null; sources: RagJob['sources'] }): Promise<RagJob>;
  getJob(id: string): Promise<RagJob | null>;
  /** whole / range: one item per chunk in scope → how many were added */
  scopeJob(jobId: string, sourceId: string, fromPage: number | null, toPage: number | null): Promise<number>;
  seen(jobId: string, items: readonly SeenItem[]): Promise<void>;
  items(jobId: string): Promise<JobItem[]>;
  /** dispositions for chunks that were returned to the agent → the ords that took it */
  decide(
    jobId: string,
    sourceId: string,
    ords: readonly number[],
    d: { status: Disposition; target: string | null; reason: string | null },
  ): Promise<number[]>;
  closeJob(jobId: string, report: string): Promise<void>;
  /** the closed jobs for a subject, newest first, with their items */
  closedJobs(subjectId: string): Promise<{ job: RagJob; items: JobItem[] }[]>;
}

/** The index is not installed on this Supabase project (cloud/supabase.sql §20 not run yet). */
export const notInstalled = (e: unknown): boolean =>
  e instanceof SupabaseError &&
  (e.status === 404 || /PGRST20[25]|42P01|does not exist|Could not find the (table|function)/i.test(e.message));

const enc = encodeURIComponent;
const SOURCE_COLS =
  'id,sha256,owner,owner_name,visibility,title,authors,language,lang,filename,mime,bytes,pages,chars,license,extraction,status,chunker,chunks,embedded,embed_model,embed_dims,error,revision,created_at,updated_at';
const CHUNK_COLS = 'source_id,ord,page_from,page_to,heading,content,tokens';
const JOB_COLS = 'id,mode,goal,subject_id,sources,status,report,created_at,closed_at';
const ITEM_COLS = 'source_id,ord,page_from,page_to,read_at,rank,status,target,reason';
const rep = { Prefer: 'return=representation' };
const vec = (v: readonly number[]): string => `[${v.map(x => (Math.round(x * 1e7) / 1e7).toString()).join(',')}]`;
interface ItemRow {
  source_id: string;
  ord: number;
  page_from: number;
  page_to: number;
  read_at: string | null;
  rank: number | null;
  status: Disposition | null;
  target: string | null;
  reason: string | null;
}
const item = (r: ItemRow): JobItem => ({
  sourceId: r.source_id,
  ord: r.ord,
  pageFrom: r.page_from,
  pageTo: r.page_to,
  readAt: r.read_at,
  rank: r.rank,
  status: r.status,
  target: r.target,
  reason: r.reason,
});

export function supabaseRag(sb: Supabase, uid: string): RagStore {
  const rows = async <T>(path: string): Promise<T[]> => (await sb.request<T[] | null>(path)) ?? [];
  /** every row of a read, 1 000 at a time */
  async function all<T>(path: string): Promise<T[]> {
    const out: T[] = [];
    for (let off = 0; ; off += 1000) {
      const page = await rows<T>(`${path}&limit=1000&offset=${String(off)}`);
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }
  const pick = (list: RagSource[]): RagSource | null =>
    list.find(s => s.owner === uid) ?? list.find(s => s.visibility === 'shared') ?? null;
  const store: RagStore = {
    async bySha(sha) {
      return pick(await rows<RagSource>(`/rest/v1/noema_rag_sources?select=${SOURCE_COLS}&sha256=eq.${enc(sha)}`));
    },
    async byShas(shas) {
      const out = new Map<string, RagSource>();
      if (!shas.length) return out;
      const list = await rows<RagSource>(`/rest/v1/noema_rag_sources?select=${SOURCE_COLS}&sha256=in.(${shas.map(enc).join(',')})`);
      for (const sha of new Set(list.map(s => s.sha256))) {
        const s = pick(list.filter(x => x.sha256 === sha));
        if (s) out.set(sha, s);
      }
      return out;
    },
    async get(id) {
      return (await rows<RagSource>(`/rest/v1/noema_rag_sources?select=${SOURCE_COLS}&id=eq.${enc(id)}`))[0] ?? null;
    },
    async list(o) {
      const q = (o.q ?? '').replace(/[*,()"\\]/g, ' ').trim();
      const filter = q ? `&or=(title.ilike.*${enc(q)}*,authors.ilike.*${enc(q)}*,filename.ilike.*${enc(q)}*)` : '';
      if (o.ready)
        return all<RagSource>(
          `/rest/v1/noema_rag_sources?select=${SOURCE_COLS}&status=eq.ready${o.mine ? `&owner=eq.${enc(uid)}` : ''}${filter}&order=updated_at.desc,id`,
        );
      return rows<RagSource>(
        `/rest/v1/noema_rag_sources?select=${SOURCE_COLS}${o.mine ? `&owner=eq.${enc(uid)}` : ''}${filter}&order=updated_at.desc&limit=${String(Math.min(o.limit ?? 50, 200))}`,
      );
    },
    async create(row) {
      const r = await sb.request<RagSource[]>('/rest/v1/noema_rag_sources', { method: 'POST', body: [row], headers: rep });
      const s = r[0];
      if (!s) throw new Error('the source was not created');
      return s;
    },
    async update(id, patch) {
      await sb.request(`/rest/v1/noema_rag_sources?id=eq.${enc(id)}`, { method: 'PATCH', body: patch });
    },
    async remove(id) {
      await sb.request(`/rest/v1/noema_rag_sources?id=eq.${enc(id)}`, { method: 'DELETE' });
    },
    async clearChunks(id) {
      await sb.request(`/rest/v1/noema_rag_chunks?source_id=eq.${enc(id)}`, { method: 'DELETE' });
    },
    async insertChunks(list) {
      for (let i = 0; i < list.length; i += 500)
        await sb.request('/rest/v1/noema_rag_chunks?on_conflict=source_id,ord', {
          method: 'POST',
          body: list.slice(i, i + 500),
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        });
    },
    unembedded: (id, limit) =>
      rows<RagChunk>(
        `/rest/v1/noema_rag_chunks?select=${CHUNK_COLS}&source_id=eq.${enc(id)}&embedding=is.null&order=ord&limit=${String(limit)}`,
      ),
    async setEmbeddings(list) {
      if (!list.length) return;
      await sb.request('/rest/v1/noema_rag_chunks?on_conflict=source_id,ord', {
        method: 'POST',
        body: list.map(c => ({ ...c, embedding: vec(c.embedding) })),
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      });
    },
    async countEmbedded(id) {
      const r = await sb.raw(`/rest/v1/noema_rag_chunks?select=ord&source_id=eq.${enc(id)}&embedding=not.is.null&limit=1`, {
        headers: { Prefer: 'count=exact' },
      });
      const m = /\/(\d+)$/.exec(r.headers.get('content-range') ?? '');
      return m ? Number(m[1]) : 0;
    },
    read: (id, from, count) =>
      rows<RagChunk>(
        `/rest/v1/noema_rag_chunks?select=${CHUNK_COLS}&source_id=eq.${enc(id)}&ord=gte.${String(from)}&order=ord&limit=${String(count)}`,
      ),
    headings: id =>
      all<Omit<RagChunk, 'content' | 'tokens'>>(
        `/rest/v1/noema_rag_chunks?select=source_id,ord,page_from,page_to,heading&source_id=eq.${enc(id)}&order=ord`,
      ),
    async ordAtPage(id, page) {
      const r = await rows<{ ord: number }>(
        `/rest/v1/noema_rag_chunks?select=ord&source_id=eq.${enc(id)}&page_to=gte.${String(page)}&order=ord&limit=1`,
      );
      return r[0]?.ord ?? null;
    },
    async search(o) {
      return (
        (await sb.request<SearchHit[] | null>('/rest/v1/rpc/noema_rag_search', {
          method: 'POST',
          body: {
            q: o.q,
            q_embedding: o.embedding ? vec(o.embedding) : null,
            q_model: o.model,
            source_ids: o.sources,
            match_count: o.limit,
          },
        })) ?? []
      ).map(h => ({ ...h, tokens: h.tokens || Math.ceil(h.content.length / 4) }));
    },
    async createJob(j) {
      const r = await sb.request<RagJob[]>('/rest/v1/noema_rag_jobs', { method: 'POST', body: [j], headers: rep });
      const job = r[0];
      if (!job) throw new Error('the job was not created');
      return job;
    },
    async getJob(id) {
      return (await rows<RagJob>(`/rest/v1/noema_rag_jobs?select=${JOB_COLS}&id=eq.${enc(id)}`))[0] ?? null;
    },
    async scopeJob(job, src, lo, hi) {
      return (
        (await sb.request<number | null>('/rest/v1/rpc/noema_rag_job_scope', {
          method: 'POST',
          body: { job, src, page_lo: lo, page_hi: hi },
        })) ?? 0
      );
    },
    async seen(job, list) {
      if (list.length) await sb.request('/rest/v1/rpc/noema_rag_job_seen', { method: 'POST', body: { job, items: list } });
    },
    async items(job) {
      return (await all<ItemRow>(`/rest/v1/noema_rag_job_items?select=${ITEM_COLS}&job_id=eq.${enc(job)}&order=source_id,ord`)).map(item);
    },
    async decide(job, src, ords, d) {
      const out: number[] = [];
      for (let i = 0; i < ords.length; i += 300) {
        const part = ords.slice(i, i + 300);
        const r = await sb.request<{ ord: number }[] | null>(
          `/rest/v1/noema_rag_job_items?job_id=eq.${enc(job)}&source_id=eq.${enc(src)}&ord=in.(${part.join(',')})&read_at=not.is.null&select=ord`,
          { method: 'PATCH', body: d, headers: rep },
        );
        out.push(...(r ?? []).map(x => x.ord));
      }
      return out;
    },
    async closeJob(job, report) {
      await sb.request(`/rest/v1/noema_rag_jobs?id=eq.${enc(job)}`, {
        method: 'PATCH',
        body: { status: 'closed', report: report.slice(0, 20000), closed_at: new Date().toISOString() },
      });
    },
    async closedJobs(subject) {
      const jobs = await rows<RagJob>(
        `/rest/v1/noema_rag_jobs?select=${JOB_COLS}&subject_id=eq.${enc(subject)}&status=eq.closed&order=closed_at.desc&limit=50`,
      );
      return Promise.all(jobs.map(async job => ({ job, items: await store.items(job.id) })));
    },
  };
  return store;
}
