# ADR 007 · A server-side index of study sources (RAG): chunk once, hybrid search, Gemini embeddings

* **Status:** accepted (2026-12-15).
* **See:** docs/RAG.md (the whole design, the plan and how to use it), ADR 008 (the coverage ledger), ADR 009 (the shared
  library of sources), cloud/supabase.sql §20.

## Context

A learner attaches books, lecture notes and slides to their own Claude (Desktop, claude.ai, Codex) and asks it to build a
subject, a Roadmap or to enrich the lessons they already have, through the noema-academy connector. A model reads a long
source unevenly: the context window holds a few hundred pages at most, attention fades in the middle of a long context, and
an agent that "reads" a 600-page book in a sandbox in pieces has no proof, for itself or for the learner, that it read all
of it. Parts get missed, and nobody notices.

The learner asked for a retrieval approach that the agents must use when the material is large, that serves three uses
(the whole book, a range of it, only the excerpts that enrich existing lessons), and that is not rebuilt in every session.

## Decision

1. **The server indexes a source once, and keeps it.** A source is identified by the SHA-256 of its file. Its text is
   split into chunks by the server's own deterministic chunker (`src/features/rag/domain/chunk.ts`, version `c2`), embedded,
   and stored in Supabase (`noema_rag_sources`, `noema_rag_chunks`). Any later session, subject or Roadmap that uses the
   same file finds it ready: no chunking, no embedding, no "RAG environment" in the agent's sandbox.
2. **Text extraction stays where the file is.** The file is in the agent's sandbox (or the learner's browser), not on
   the server. The agent runs one script there (`scripts/source_pages.py`: `pdftotext`, then PyMuPDF, then pypdf; OCR
   with Tesseract when it is installed) and uploads `pages.json` (`noema.source-pages/v1`: the text of every page and
   what the page holds — characters, pictures, tables, a missing text layer). The server checks it (schema, SHA-256,
   page count) and does everything else. A Netlify function cannot run a full PDF/OCR stack within its time limit; the
   sandbox can, and the script is the same everywhere.
3. **The learner is told what is lost, before chunking.** The server reads the page flags and writes the extraction
   report: which pages have no text layer (scanned: OCR needed), where tables and figures are (their text is weaker or
   missing). Indexing does not start until the agent calls again with `acknowledged: true`, and the tool tells the agent
   to show the report to the learner first.
4. **Hybrid retrieval with reciprocal rank fusion (RRF).** Every query runs both
   * a lexical search: Postgres full text (`tsvector` in the source's language — Greek, English, Russian, German, French …
     — concatenated with the `simple` configuration, so exact codes, names and formulas match too), ranked with
     `ts_rank_cd`; and
   * a semantic search: cosine distance over 768-dimension Gemini embeddings (pgvector),

   and the two rankings are fused with RRF (`score = Σ 1 / (k + rank)`, k = 60) in one SQL function,
   `noema_rag_search`. RRF needs no score normalisation, and BM25-style lexical search catches what embeddings miss
   (exact terms, numbers, rare names) while embeddings catch paraphrase and other wording.
5. **Cheap contextual retrieval.** Each chunk is embedded and indexed with a short header — the book's title, the
   heading path and the pages — the low-cost form of Anthropic's "contextual retrieval" (which prepends an LLM-written
   context to each chunk). It costs nothing per chunk and still resolves "Chapter 5" chunks that do not say what they are
   about.
6. **Embeddings: `gemini-embedding-2`, 768 dimensions**, through the Gemini API with a key that only the server holds
   (`NOEMA_GEMINI_API_KEY`, a Netlify environment variable). Documents use the `title: … | text: …` prefix, queries
   `task: search result | query: …`, as the model's documentation asks. Vectors are normalised to unit length before
   they are stored. The model name and dimension are kept per source; a source embedded with another model is searched
   lexically only, until it is embedded again.
7. **Lexical only is a valid state.** Without the key (or when Gemini fails) a source is still indexed, with full text
   only, and every tool works. The gates of ADR 008 never depend on Gemini. When embedding fails half way (a quota, an
   outage, a bad key) the source becomes `ready` at once, with the chunks embedded so far; the next
   `noema_source_index` call for it goes on embedding the rest.
8. **Work in steps that fit one call.** A tool call may take at most ~20 s (Netlify answers within its synchronous
   limit). Indexing embeds in batches of 50 chunks until the budget is spent and answers "call again"; each call
   continues where the last one stopped (state in `noema_rag_sources`: `awaiting_text → awaiting_ack → indexing → ready`).
9. **Exact search, no ANN index yet.** Every search is scoped to the sources of one task (a few books, a few thousand
   chunks), so an exact scan is both faster than building an HNSW index and has perfect recall; a filtered HNSW search
   would lose results. An HNSW index is the next step when the shared library grows past ~100 000 chunks (docs/RAG.md §9).
10. **Chunking `c2`** (was `c1`). Structure first: headings (Markdown `#`–`######`, numbered, "Chapter", "Κεφάλαιο",
    all-capitals lines; not a figure's panel label such as "# (c) …") start a new chunk; whole paragraphs are packed up
    to ~1 800 characters (~450 tokens; never over 3 000). A paragraph that fits in 3 000 characters is never cut: the
    chunk before it closes early instead (a smaller whole chunk beats a broken paragraph); only a longer one is split at
    sentence ends. No heading is read inside a fenced code block (``` or ~~~), whose
    `# comment` lines stay text. Overlap: the last sentences of the chunk before (across its short paragraphs, or of a
    long one), up to 360 characters (~10–20 %), each with its page, inside the same section, dropped when it would push a whole paragraph over 3 000. `c1` did not read Markdown headings, so chunks of
    converted books ran across subsections, and it cut paragraphs of 1 800–3 000 characters. Each chunk keeps
    `page_from`, `page_to` and its heading path, so every citation can open the original page.

## Consequences

* A 600-page book is extracted once in a sandbox (~1 min), uploaded as ~2 MB of JSON and indexed in a few calls
  (~1 300 chunks, ~26 embedding batches). Every later use is instant.
* The connector holds its first secret, the Gemini key. It is read only by the composition root and passed to the
  embedding adapter; tools never see it, and no answer contains it.
* Extraction quality is the agent's script's quality; the server checks the shape and the page count, not the words.
  Scanned books need OCR in the sandbox, and the learner is told so before indexing.
* Search quality without the key is lexical only — weaker for paraphrase, and the tools say so in their answers.

## Alternatives

* **Read everything in context, no index.** Fails silently on long books (the problem above) and repeats the work in
  every session.
* **A RAG stack in the agent's sandbox (FAISS, Chroma, BM25 in Python).** Rebuilt in every session, invisible to the
  server, so nothing can be checked or reused; the learner asked exactly why this would be needed each time.
* **Server-side PDF extraction (pdf.js in the function).** Fits small PDFs, but not OCR, not EPUB/DOCX layouts, and not
  a 600-page book within the function's time limit. It remains an option for the app's own upload later (docs/RAG.md §9).
* **Embeddings only.** Misses exact terms and numbers; hybrid search with RRF is the measured best default (Anthropic:
  contextual embeddings + contextual BM25 cut failed retrievals by 49 %, reranking added more).
* **An LLM-written context per chunk (full contextual retrieval) and a reranker.** Better still, but a model call per
  chunk; kept as a later step (docs/RAG.md §9).
