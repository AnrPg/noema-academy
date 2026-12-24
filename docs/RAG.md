# 📚 The index of study sources (RAG)

A learner attaches large books and notes to their own Claude (Desktop, claude.ai, Claude Code, Codex) and asks it, through the
noema-academy connector, to build a subject or a Roadmap, or to enrich the lessons they already have. Read straight into a
context window, a long source is read unevenly and parts are missed silently. noema-academy therefore keeps a **server-side index
of study sources**: each file is extracted once, chunked and embedded once, stored for good, and then read **completely** or
**searched**, with a **ledger** the server checks.

Decisions: [ADR 007](adr/007-source-index-rag.md) (the index), [ADR 008](adr/008-coverage-ledger.md) (jobs, ledger, the
20-page gate), [ADR 009](adr/009-shared-source-library.md) (the shared library). Schema: `cloud/supabase.sql` §20.

## 1. The picture

```
 agent's sandbox                       noema-academy connector (Netlify function)            Supabase
 ───────────────                       ──────────────────────────────────────            ────────
 BOOK.pdf ─ source_pages.py ─► pages.json ─ curl PUT ─────────────────────────────────► storage <uid>/rag/<sha>/pages.json
                                       noema_source_index ── parse + check (pages.ts)
                                        │  extraction report ──► agent TELLS THE LEARNER, then acknowledged: true
                                        │  chunk c2 (chunk.ts) ───────────────────────────► noema_rag_chunks (tsv in the source's language)
                                        │  embed (gemini-embedding-2, 768, batches of 50) ► noema_rag_chunks.embedding (pgvector)
                                       noema_source_job ─────────────────────────────────► noema_rag_jobs + noema_rag_job_items
                                       noema_source_read  (logs read_at) ◄───────────────── chunks in order
                                       noema_source_search (logs rank)   ◄── noema_rag_search: full text ⊕ cosine, fused by RRF
                                       noema_source_ledger (covered / out_of_scope | used / rejected, close → report)
                                       noema_finish_upload ── the 20-page gate (gate.ts)
```

## 2. Code map

| Where | What |
|---|---|
| `src/features/rag/domain/pages.ts` | `noema.source-pages/v1`: checks (sha256, page count, order), page equivalents, the extraction report, language → full-text configuration |
| `src/features/rag/domain/chunk.ts` | the chunker `c2` (Markdown and other headings in several languages, whole paragraphs up to ~1 800 characters and never cut below 3 000, ≤ 360 characters of sentence overlap, pages kept) and the contextual text that is embedded |
| `src/features/rag/domain/fuse.ts` | reciprocal rank fusion, cosine, normalisation (the reference for the SQL and the in-memory index) |
| `src/features/rag/domain/ledger.ts` | modes, dispositions, chunk ranges, what is still open, the closing report |
| `src/features/rag/domain/gate.ts` | the 20-page gate: which files, their pages, what is missing, targets that must be ids of the pack |
| `src/connector/services/rag.ts` | `RagStore`: the Supabase implementation (PostgREST + RPC as the learner) |
| `src/connector/services/embed.ts` | the Gemini embeddings adapter (retries on 429/5xx; the key never leaves it) |
| `src/connector/services/ragops.ts`, `raggate.ts` | the indexing steps, how chunks are shown, the gate in `completePack` |
| `src/connector/tools/source*.ts` | the six tools (§4) |
| `src/connector/testing/fake_rag.ts` | an in-memory `RagStore` and a hashing embedder for the tests (`tools/rag.test.ts`) |
| `src/features/rag/ui/page.ts`, `application/library.ts`, `src/ports/source-index.ts`, `src/adapters/supabase/source-index.ts` | the app's 📚 Indexed sources page |
| `skill/noema-pack-builder/scripts/source_pages.py` | the extraction script (also `downloads/source_pages.py` on the site, and in the `noema-sources` skill) |
| `skill/noema-sources/SKILL.md` | the skill that tells agents how and when to use all of it |
| `legal/policy.html`, `legal/terms.html` | `/policy`, `/terms` |
| `tools/plugins.py` | the Claude and Codex plugin packages |

## 3. Extraction (in the sandbox)

`python3 source_pages.py FILE --out pages.json [--ocr] [--lang ell+eng]` — PDF: `pdftotext -layout` → PyMuPDF → pypdf; pictures
per page (PyMuPDF, else the page's XObjects through pypdf), tables (PyMuPDF `find_tables`, else column layout); `--ocr` reads
pages without a text layer with Tesseract. EPUB, DOCX, PPTX (one page per slide), HTML, TXT and Markdown are cut into pages
of ~3 000 characters. Running headers and footers repeated on many pages are dropped. It prints the sha256 and the risks.

The server checks the file (`parsePages`): the format, the sha256 the source was started with, the page count, every page
once and in order, ≤ 5 000 pages and ≤ 20 million characters. It never trusts the agent's summary: the **extraction report**
is computed on the server from the page flags — pages without text (scanned), OCR pages, tables, figures — and stored with the
source (`extraction`), so the app's page shows it too.

## 4. The tools

| Tool | Does |
|---|---|
| `noema_sources_indexed` | the library: shared + mine, title, authors, language, pages, chunks, status, hybrid or lexical |
| `noema_source_index` | one source, by sha256, in steps: upload command → report (tell the learner) → `acknowledged: true` → chunks + embeddings ("call again" until ✅); also `visibility`, `reindex`, `delete` |
| `noema_source_job` | a reading job: `whole` · `range` (`ranges`) · `enrich` (`goal`), `subject_id` |
| `noema_source_read` | chunks in order (≤ 15), by `from` or `page`; with `job_id` logged as read |
| `noema_source_search` | hybrid search (≤ 20 hits, whole chunks, pages, which list ranked them); with `job_id` logged, and candidates in `enrich` |
| `noema_source_ledger` | dispositions with targets / reasons (only for chunks received); what is open; `close: true` → the report |
| `noema_corpus` | a corpus of indexed sources → one Roadmap with proven coverage (docs/CORPUS_ROADMAP.md): `create`, `scope`, `outline` (headings with page and chunk ranges, from the stored chunks), `digest_save` / `digest_get`, `synthesis_save`, `coverage`, `probe`, `waive`, `report`, `approve`, `add_sources`, `status` |

**Survey jobs (a corpus).** `noema_source_job` with `corpus_id` (no `subject_id`, mode `whole` or `range`) is the reading job of the survey: its ledger's `covered` targets are the digest's outline parts, not pack ids, and it belongs to no subject, so the 20-page gate of uploads never counts it. The corpus's read gate counts a source as read only when such a job, at the corpus's current revision, received every chunk and every chunk has a disposition. The scope question comes first: while the corpus has none, the job is refused with the question.

## 5. The gate (20 pages)

`noema_finish_upload` and `noema_save_pack` (both through `completePack`) refuse a pack whose **new** source files (not in the
learner's account before 2026-12-15) add up to more than **20 pages** unless each is indexed and `ready`, a **closed** job for
the subject covers it, and every `covered` target of its whole/range jobs names an id of the pack. Below 20 pages nothing
changes. When §20 of the SQL is not installed on the project, the gate stays off (the tools say how to install it).

## 6. Search

`noema_rag_search(q, q_embedding, q_model, source_ids, match_count)`: lexical — `tsv @@ websearch_to_tsquery(lang) ||
websearch_to_tsquery('simple')`, ranked by `ts_rank_cd` (headings weigh more); semantic — cosine distance to the query vector,
only over sources embedded with the same model; both lists (4 × the hits wanted) fused by RRF, k = 60. Searches are scoped to a
task's sources, so the scan is exact (no ANN index yet; §9). The query is embedded as `task: search result | query: …`, or as
`task: question answering | query: …` when it ends with a question mark (`?`, `？`, `؟`, the Greek `;`), the chunks as
`title: <book> | text: <heading> — (pp. a–b) <text>` (`title: none` without a title). Both query tasks are retrieval tasks over
the same document form, so switching between them needs no re-embedding. On 429/5xx the adapter waits as long as Google's
`retryDelay` (or `Retry-After`, in seconds or as a date) asks, up to 8 s, else 2 s then 5 s, and never past the
indexing call's 18 s budget; a longer wait pauses the call and the next call continues.
The Batch API (half price) is not used: indexing is interactive, and a whole book costs cents at the standard price.

## 7. The shared library, the page, the policy

Indexed sources are shared with every signed-in account by default (the owner's decision, ADR 009); the owner can keep one
private or remove it — on **📚 Indexed sources** (`#/indexed-sources`, Discover › Indexed sources) or through the tool. Only the
index is shared, never the original file. `/policy` and `/terms` say so.

## 8. Setting it up (once)

1. **Database:** run `cloud/supabase.sql` in the Supabase SQL editor (it is idempotent; §20 adds the `vector` extension, four
   tables, three functions). The check at its end lists 36 `noema_` tables.
2. **Embeddings:** in Netlify, *Site configuration › Environment variables*, add **`NOEMA_GEMINI_API_KEY`** (a Gemini API key
   from Google AI Studio), scope *Functions*, then redeploy. Optional: `NOEMA_EMBED_MODEL` (default `gemini-embedding-2`).
   Without the key everything works with full-text search only; `reindex: true` adds the embeddings later.
3. **Agents:** install the plugin (§10) or the `noema-sources` skill; the connector's instructions already point there.

## 9. Next steps (not done)

* An HNSW index (with pgvector's iterative scans) when the shared library passes ~100 000 chunks.
* A reranker over the top 50 fused hits, and LLM-written chunk context (full contextual retrieval).
* Indexing from the app itself (pdf.js in the browser → `pages.json` → the same tool over `/mcp`).
* A warning when a `whole` job's covered chunks share no terms with the chapters they name.

## 10. Plugin packages

`python3 tools/build.py plugins` → `dist/plugins/noema-academy-claude-plugin.zip` (`.claude-plugin/plugin.json`, `.mcp.json`, three
skills) and `dist/plugins/noema-academy-codex-plugin.zip` (portable `plugin.json` + `mcp.json`, the `.codex-plugin/plugin.json`
fallback, a local `.agents/plugins/marketplace.json`). The site build puts both in `downloads/`. Each has a README with the
install steps.

## Research behind the choices

* Hybrid search (lexical + embeddings) with reciprocal rank fusion, and contextual chunk text: Anthropic, *Introducing
  Contextual Retrieval* (2024) — contextual embeddings + contextual BM25 cut failed top-20 retrievals by 49 %, reranking by 67 %.
* Chunk size ~400–512 tokens with modest overlap as the default; structure-aware splitting; overlap often adds little:
  *A Systematic Analysis of Chunking Strategies for Reliable Question Answering* (arXiv 2601.14123, 2026) and practitioner guides.
* RRF with k = 60, no score normalisation: Cormack et al. (2009); the Postgres pattern with `websearch_to_tsquery` + pgvector.
* Gemini embeddings: `gemini-embedding-2` (8 192 input tokens, 128–3 072 dimensions, task given as a text prefix), Google AI docs.
