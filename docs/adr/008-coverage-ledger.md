# ADR 008 · Reading jobs and the coverage ledger: what the agent read, and what it did with it, checked by the server

* **Status:** accepted (2026-12-15).
* **See:** ADR 007 (the index), docs/RAG.md §4–§6, `src/features/rag/domain/ledger.ts`, `src/features/rag/domain/gate.ts`.

## Context

An index alone does not stop an agent from skipping half a book. The learner wants three different uses, and each has a
different meaning of "done":

* **whole** — a subject (or a Roadmap step) from the whole source: every part must be either taught or set aside with a reason;
* **range** — the same for a part of a source (pages 120–240, chapters 3–5);
* **enrich** — "find what helps my current lessons": not every chunk matters, but every relevant excerpt that was found
  must be either used (and where) or rejected (and why), and the learner should hear about relevant excerpts nobody used.

Instructions in a skill can be ignored. A rule that the server checks cannot.

## Decision

1. **A reading job** (`noema_source_job`) states the use: mode `whole` | `range` | `enrich`, the sources (and ranges),
   the goal, and optionally the subject it is for. It is stored in `noema_rag_jobs` with one row per chunk in scope in
   `noema_rag_job_items` (for `enrich`, rows appear as searches find them).
2. **The server logs reading.** `noema_source_read` (chunks in order, ≤ 15 per call) and `noema_source_search` stamp
   `read_at` on every chunk they return within a job. A search hit also records its rank and fused score: in `enrich`
   it becomes a **candidate**. The agent cannot mark a chunk as read without having received its text.
3. **The ledger** (`noema_source_ledger`) gives every chunk a disposition:
   * `covered` — taught; `target` names where (a chapter, section or exercise id of the pack, or a lesson);
   * `out_of_scope` — deliberately left out; `reason` (≥ 12 characters) says why (preface, index, exercises without
     solutions, a topic outside the goal …);
   * `used` / `rejected` — the same two for `enrich` (used in a lesson / not used, with a reason).
   A disposition for a chunk the job never returned is refused.
4. **Closing a job is checked.** `noema_source_ledger` with `close: true` refuses while anything is open:
   `whole`/`range`: every chunk in scope read and dispositioned; `enrich`: every candidate dispositioned. On closing it
   writes the **report**: counts, what was left out and why, and for `enrich` the relevant excerpts that were not used
   (candidates in the top ranks that were rejected), with their pages — which the agent shows the learner.
5. **The gate (20 pages).** `noema_finish_upload` and `noema_save_pack` refuse a pack whose new source files add up to
   more than **20 pages** (the sum of all sources; a non-paged file counts one page per 3 000 characters of its text, or
   one per 60 KB when its text is unknown) unless every such file is indexed (its SHA-256 is in `noema_rag_sources`,
   status `ready`) and a **closed** job for this subject covers it. `covered` targets must exist in the pack. Files that
   were in the learner's account before the gate existed (2026-12-15) are not re-checked; an unchanged file (the same
   SHA-256) keeps its first `added` date when the pack is saved again, so its exemption lasts.
   * **The newest closed job of each source counts**, and only its targets are checked. A closed ledger never changes:
     to correct one (a mistyped target), the agent closes a new job for the same subject and source, which replaces it.
   * **A job is of one text.** Every source has a `revision`, raised by the server whenever the source goes back to
     step 1 (`reindex`). A job records the revision of each source when it starts; a job of an older revision no longer
     counts for the gate, and reading, searching or recording in it is refused — a better extraction may have changed
     the chunks and their numbers.
   * A `whole` / `range` job's ledger is its scope: reading or searching outside its pages stamps nothing new.
     `ranges` are accepted only in mode `range`.
6. **Below the threshold** the tools are optional; an agent may still use them.

## Consequences

* "I read the whole book" becomes a checkable statement: the server knows which chunks were returned, and the ledger
  says what happened to each.
* An agent can still write `out_of_scope` with a lazy reason. The report shows the learner every such reason, grouped,
  with pages: a person sees it at once. A size check warns when more than 40 % of a `whole` job is out of scope.
* Calls grow: a 600-page book is ~90 calls of `noema_source_read`. That is the honest cost of reading a book; the agent
  may read in larger batches (≤ 15 chunks, ~27 000 characters) and write the ledger in ranges (`"0-14"`).
* The gate blocks a save; it never deletes or changes anything.

## Alternatives

* **Instructions only (the skill says "read everything").** The status quo; the learner's question was exactly that it
  is not enough.
* **The server writes the lesson from the index.** It would need a model on the server and the learner's API credit;
  the learner's own Claude does the writing with their plan.
* **Check coverage by text similarity between the pack and the chunks.** Fragile across languages and paraphrase, and
  it cannot tell "left out on purpose" from "missed". Kept as a later warning (docs/RAG.md §9).
