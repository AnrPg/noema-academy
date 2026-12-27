# Handoff 2 (2026-12-27 21:30 UTC) — state after "pause after P1 upload" (ANR)

Scope given by ANR: enrich existing steps P0a … R3 of "DNA Replication (advanced)" (cdquo24il) from the six biochemistry books, ADDITIVE only, new lessons/units allowed. Paused after P1; "P2+ later".

## Uploaded (live in the account)
* P0a, P0b (new packs, 10 chapters each, enrich jobs closed).
* P1 (cur-dquo24-p1-nucleotide-chemistry-nucleic-acid-1c6v): 10 chapters, 72 sections, 1609 exercises, 98 pictures, 214 glossary cards; 10 new book sections (ch01-s07 … ch10-s07/s09), +159 exercises, enrich job 82596a80 closed.
* P2 (cur-dquo24-p2-protein-enzyme-mechanics-dna-phys-1q2n): glossary-gap version (187→213 cards) only; the book enrichment is NOT uploaded.

## Written but NOT uploaded (work saved in /mnt/project-files/p0-unit/bundle2/)
* p2-enriched-NOT-uploaded.tgz: work-p2a (ch01–07, +96 ex, 7 new sections) and work-p2b (ch08–14, +126 ex, 7 new sections). Each is a copy of the uploaded P2 with its own chapters changed. To finish: merge with /home/user/w/merge.py (OUT BASE OVERLAY:chNN,…; see enrich-kits.tgz), remove `file/fileName/mime` from the sources `vas`,`bmb`,`tmb`,`har` entries (server-indexed books), fix make_pack errors: ch01 concept.order "Pᵢ"/"pI" vs ch09 `atp-hydro` term "Pi" (case-insensitive match), ch09 "τοπολογικά κλειστή" (lk-locked, exists in pristine copy too), then write glossary cards for the new terms (proposals: up/p2a/new_glossary.json, up/p2b/new_glossary.json; use a glossary-writer agent as done for P1, scripts in enrich-kits.tgz /tmp/gl), run make_pack to 0 errors, then upload (start_upload → curl PUT → finish_upload twice if the first returns ⏳). Enrich job e7e6af30-b849-4681-855e-4a8bf53cc3f3 is OPEN (192 chunks decided; close with noema_source_ledger close:true before finish_upload).
* r1-r2-enriched-NOT-uploaded.tgz: work-r1 (needs honest blind-solve review records; auto mode blocks bulk attestations), work-r2 (four web urls in sources.json were recalled from memory: re-verify). Enrich jobs created, nothing read yet: R1 80500563-f81a-47d8-898c-a2180ef9730b, R2 d9dffdf4-5730-4c79-a871-03b38f787c44. R3: no work yet (download its pack with noema_get_pack_url, create an enrich job).
* ENRICH_BOOKS_BRIEF.md (this folder) is the brief used for the P1/P2 agents.

## Lessons / pitfalls
* make_pack.py is the gate; glossary cards must not share a concept id or a word (glossary.merge); a broader ontology class may have ≤ 12 children; set subject.json "field" (Q7094) or no cards enter the app glossary.
* Two agents covering one chapter topic collide in concept.order (P1 minor bases): give each agent distinct topics or remove the duplicate concept from the later map.
* Honest caveats: all blind solves of new exercises were done by the authoring agent (not independent); new picture exercises in P1 have ~25 server warnings (masked-cue regions not found in the question variants ch01-e810/e813, ch02-e811/e814, ch03-e811/e812/e815/e816, ch04-e811/e812/e815/e816, ch05-e811/e812/e814/e815): worth a fix pass; "dg-q" plot axes need title/unit; 4 leak warnings on new exercises.
* Server finish_upload may return ⏳ (check passed, 29 s): call it again.
