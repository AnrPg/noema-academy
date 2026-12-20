# Handoff for P1 only (short): "P1. Nucleotide chemistry / nucleic acids" of "DNA Replication (advanced)"

Read `HANDOFF.md` ("START HERE" and sections 0 and 3) first for access, rules, the glossary builder and where files are. This file
covers only P1. Subject id: `cur-dquo24-p1-nucleotide-chemistry-nucleic-acid-1c6v`. P1 has **not** been re-uploaded to the app in this
round (only P2 was). The owner asked to skip P1 on 2026-12-18; resume it only when asked.

## Files (all in this repo, `docs/handoff/dna-replication-wip/bundle/`)
- `p1-work-20261220.tgz`: the P1 work folder, current (nothing changed since `work-folders.tgz`). Restore: `mkdir -p /tmp/w && tar xzf p1-work-20261220.tgz -C /tmp/w`.
- `p1-work.tgz` (older, as first uploaded), `helper-scripts.tgz`, `p2-original-download.json` (P2), `R12-book-sources-report.md`.
- `p1-current-warnings.txt`: the live warning list from today's build.
- Book excerpts for P1: `book-excerpts.tgz.enc` (encrypted; passphrase from the owner) → `books/p1/ch01–ch10.md`, `books/index.json`.

## State today (built on a scratch copy with placeholder book files)
- Content: 10 chapters, existing reveals/leak rewrites done earlier; 14 `activities/` already exist (minigames incl. `games_v1.json` patch), `review/ch01–10.json` exist.
- Remaining warnings: **31** (`p1-current-warnings.txt`): leak.unique ×9, leak.sentences ×6, leak.terms ×5, leak.longest ×3, trivial.longest ×2 (ch06-e020, e029), leak.hedge ×2, leak.textbook, leak.stem, leak.shortest, leak.near ×1 each, plus the m1 source warning. (It was ~130 before.) Fix by editing the exercise options in place (same ids).
- Missing: **animations** (all 10 chapters, `pack.animations`), **`map.mediaSearch`** (all chapters; skill noema-media-scout), **glossary** (`glossary.json` absent; 198 coverage gaps, 89 are acronyms), **ontology.json**. The glossary/ontology/minigame rules are currently *paused* on the server, but will return.
- Form classifier +20 pp (high) and bots Textbook/Verbose/Numeric/Balanced/Combined in "watch", Always Error Bot +11.3: re-run `audit.py` to see them after the warnings are fixed.
- m1 source: `sources/20261007-0-Teach DNA Biology-ChatGPT.md` is not in the folder (the server keeps the old copy). The owner has the original; ask for it or leave the warning explained.
- Reuse P2: copy the animation/media/reveal script patterns (`anim_p2.py`, `media_p2.py`, `reveals.py` in `glossary-builder-and-scripts.tgz`), and P2 glossary cards for shared terms (ATP, ADP, DNA, RNA, NH₃, H₂O, pKa, vdW, UV, NMR ... in `gl/p2_*.py`). Ids must be new per pack; card ids may repeat across packs.

## Does the RAG need redoing for P1? **No re-indexing, no re-chunking, no new embeddings.**
- The three books are already indexed **shared** (Lehninger `872e9010-d431-4932-bff4-539b5bc6abc1`, Essential Cell Biology Greek `2a8d2d75-03be-4f99-a573-ae7da7ad6989`, Thompson `2f9fcd20-8a14-4d17-b11b-7d74489ceae4`).
- The P1 enrich job `bf469a25-76f3-40ca-b42c-a1649ee36c4d` is closed (57 used, 5 rejected) and P1 excerpts already exist (`books/p1/ch01–10.md`); `noema_finish_upload` accepts those sources for this subject id. Every "used" target section id (`chNN-sNN`) must still exist in the pack you upload.
- What is **not** done: turning the excerpts into pack content. Do this: for each chapter read `books/p1/chNN.md`, write `patches/books_v2.json` (`appendBlocks`, `appendExercises`, `appendFlashcards`, fresh id ranges, Q0 respected, terms declared in `map.concepts`/`map.known`), attach the excerpts as sources, and optionally add the 5 rejected/"tangent" ones (P1 ch04: Lehninger chunks 627, 2786, 1432, 1449) as "explore further" asides (the owner likes breadth-first side topics).
- Citation caution: P1's existing source entries (`leh`, `ecb`, `tt` in `sources.json`) cite printed pages from the OLD private index (e.g. "σ. 242–247"). The new index's "pages" are ~3000-character page-equivalents, not printed pages. Keep old and new citations clearly separate (new ones as new source entries or cited by chunk), do not rewrite the old ones.
- Only if the excerpts need regeneration (e.g. the P1 chapters or section ids change): `noema_sources_indexed` (confirm the three sha256s), open a new `noema_source_job` mode `enrich` with `subject_id` = the P1 id and the chapters' goals, `noema_source_search`/`noema_source_read` per section, then `noema_source_ledger` (used/rejected for every chunk) and close it. That costs credits; avoid unless needed. Also never index books as private.

## Order for P1 (cheapest first)
1. Fix the 31 warnings in place. 2. Glossary from P2's cards plus new P1 cards, then ontology. 3. Animations and mediaSearch (patterns from P2). 4. Book patches. 5. Form classifier, blind solve, `make_pack` + `audit` at 0/0. 6. Ask the owner, then upload (`noema_start_upload` → curl → `noema_finish_upload`, called twice).

## Build note: the three book `.rag.md` files are not in the folder (on purpose)
`sources.json` lists `leh`, `ecb`, `tt` as `sources/*.rag.md`; the real extracts were never part of the handoff (big, copyrighted, and the
original files were not kept). Without them `make_pack.py` stops with 3 errors. Use `bundle/p1-scratch-with-placeholder-sources.tgz`:
the same P1 folder plus 12-byte placeholder files with the right names, which is enough to build and check locally. **Never upload a build
made with placeholders as if the files were real**: the server already holds the learner's copies of these sources ("kept from the previous
version"), and the new index covers the books. Keep using the real work folder for edits and sync them into the scratch copy
(`/tmp/work/sync.sh` pattern); do not copy scratch back over the real folder. If the real `.rag.md` files are ever needed, re-extract
from the owner's book files with the toolkit's `source_pages.py`, or ask the owner.
