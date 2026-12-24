---
name: noema-sources
description: Use the noema-academy index of study sources (RAG) — list the books and notes already indexed, index a new source once on the server, then read it completely or search it with a server-checked coverage ledger. Use whenever the learner attaches or names study material (PDFs, books, notes, slides) for noema-academy lessons, subjects, Roadmaps or lesson updates — MANDATORY when the attached sources together have more than 20 pages — or asks which sources noema-academy already has.
---

# noema-sources — the index of study sources

A long source read straight into your context gets read unevenly: parts are skipped and nobody notices. noema-academy keeps a
**server-side index** of study sources instead: each file is extracted once in your sandbox, then chunked, embedded and stored
by the server, and stays there for every later session, subject and Roadmap — and, by default, for every account (a shared
library). You then read it **chunk by chunk** or **search** it, and the server logs what you received; a **ledger** says what
you did with every chunk, and `noema_finish_upload` refuses a pack whose new sources pass 20 pages without a closed ledger.

The tools are the noema-academy connector's (`noema_sources_indexed`, `noema_source_index`, `noema_source_job`,
`noema_source_read`, `noema_source_search`, `noema_source_ledger`). The extraction script is `scripts/source_pages.py`
(also at https://noema-academy.com/downloads/source_pages.py). Design: docs/RAG.md, docs/adr/007–009 in the repository.

**The sources are not the limit of what is taught.** The glossary cards, the acronym appendix and the ontology map of a pack
(and the tutor's map of the domain) are researched online for every term, independently of the sources and the lesson, so
each card teaches its idea in full (`refs` lists where it was read; noema-pack-builder step 4c, docs/GLOSSARY.md). Read the
sources completely for the lessons; look the terms up beyond them.

## When

* **Always first:** `noema_sources_indexed` when the learner attaches or names a source, or asks what the app already knows.
  Compare the file's sha256: an indexed file needs no extraction or indexing at all.
* **Mandatory** when the sources of one task add up to **more than 20 pages** (a PDF's pages; any other file one page per
  3 000 characters — `source_pages.py` prints the count). Below that, optional.

## 1. Agree on the use (one short question only if it is not clear)

| The learner wants… | mode | done means |
|---|---|---|
| a subject / Roadmap step from the whole book | `whole` | every chunk read, then **covered** (target: the chapter / section / exercise id) or **out_of_scope** (reason) |
| only some chapters or pages | `range` (+ `ranges`) | the same, for those pages |
| "find what helps my current lessons" | `enrich` (+ `goal`) | every relevant excerpt found is **used** (target: the lesson / section) or **rejected** (reason); unused relevant ones are reported |

Say which mode you chose and why, in one line, and go on.

## 2. Index each source (once)

```bash
python3 scripts/source_pages.py "/path/BOOK.pdf" --out pages.json     # prints sha256, pages and what may be lost
```

1. `noema_source_index` with `sha256`, `title`, `filename`, `pages`, `language` (+ `authors`, `license` if known;
   `visibility: "private"` only if the learner wants it kept to their account). If it is already indexed: done.
2. Run the upload `curl` it returns, call it again → the **extraction report**.
3. **Before going on, tell the learner plainly** which pages are scanned (no text layer — OCR needed), where tables and
   figures may lose content, and what you will do (run `--ocr` first if Tesseract is available, or go on and look at those
   pages in the original). Never skip this.
4. Call again with `acknowledged: true`; repeat while it says "call again" until ✅ ready.

## 3. Read or search, with a job

`noema_source_job` (`mode`, `sources`, `subject_id` when the result is a pack, `goal`) → a job id and the plan.

* **whole / range:** `noema_source_read` with `job_id`, `from`, `count ≤ 15`, in order, to the end. Work as you read: after
  each chapter of the book, write its chunks in the ledger.
* **enrich:** list the concepts, examples and gaps of the lessons first; `noema_source_search` with `job_id` for each, in
  several phrasings (the learner's words, the book's terms, a definition, the other language). Read around a good hit with
  `noema_source_read` (`from` = its chunk − 1).

## 4. The ledger, then close

`noema_source_ledger` with `entries`: `{source, chunks: "0-14,17", status, target | reason}`. Targets name real ids of the
pack (`ch03`, `ch03/s2`, `ch03-e4`) — the upload checks them. Reasons say why ("preface and acknowledgements", "exercises
without solutions, covered by ch05's own", "topic outside the goal: routing is the next course"). Then `close: true` →
the **report**: show it to the learner (what was left out and why; for `enrich`, the relevant excerpts not used).

## 5. Save

Build and save the pack as usual (noema-pack-builder). `noema_finish_upload` checks: every new source past the 20-page
threshold is indexed and covered by a closed job of this `subject_id`, and every covered target exists in the pack.

## Rules

* Cite pages from the chunks (`[#12 · pp. 40–41 · 3.2 Flow control]`): they are the book's pages.
* Never mark a chunk covered that the pack does not teach; never mark out of scope what the goal needs.
* More than 40 % out of scope in a `whole` job is flagged in the report — expect the learner to ask.
* Indexed sources are shared with every account unless kept private (the app's 📚 Indexed sources page, /policy, /terms).
