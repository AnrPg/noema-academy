# HANDOFF — P0a/P0b helix + bonding chemistry unit and image enrichment (2026-12-27)

Thread: "Add helix and bonding chemistry unit" (project dna replication). Roadmap: cdquo24il "DNA Replication (advanced)".

## Request (ANR)
Add a unit teaching all DNA helix forms (A, B, C, Da, Db, Z, H) and the biochemistry of covalent bonds, hybridization, π/aromatic rings, resonance, stereochemistry and naming (α/β/γ/ω, R/S, D/L, syn/anti, cis/trans, ring stereochemistry), bond types (anhydride, diester…), Hoogsteen, wobble, Watson–Crick. MOST IMPORTANT: enrich the first 4 nodes (P1, P2, R1, R2) with many online images; purines/pyrimidines first as chemical diagrams; everything chemical and all DNA forms visual. Later ANR said: research online first and use indexed books; and uploaded 5 more books to index (Berg/Stryer Biochemistry, Harper's, Textbook of Medical Biochemistry, Basic Medical Biochemistry – A Clinical Approach, Vasudevan) to use in enrichment AFTER indexing (noema-sources skill). NOT yet done.

## Done on the server (Roadmap, already live)
* noema_extend_roadmap added part "Foundations 0": steps @p0a_covalent_bonding_aromaticity_res and @p0b_biochemical_bond_types_base_pair (Greek, no translations).
* Chapter plans (10 + 10 chapters) accepted. Links added: P0b -> P1 and P0b -> P2 (P0a -> P0b is in the extend call).
* Subject ids (use exactly): P0a cur-dquo24-p0a-covalent-bonding-aromaticity-res-ckft, P0b cur-dquo24-p0b-biochemical-bond-types-base-pair-1eai. Both steps are claimed (curriculum_task) for 4 h from 00:50 UTC; use `force` to retake.
* NOTHING uploaded. The noema-academy connector disconnected (sign-in) during this session; reconnect it before upload.

## Work in /mnt/project-files/p0-unit/ (persistent)
* AGENT_BRIEF.md, ENRICH_IMAGES_BRIEF.md, plan-p0a.md, plan-p0b.md — the briefs used.
* bundle/work-*.tgz: working copies (without build/); bundle/kits-up.tgz: every agent's kit (up/<short>/, rebuild scripts) + tools/; bundle/*.noema.zip: built packs of P1, P2, R2 (enriched). Extract into a NEW empty dir; toolkit: https://noema-academy.com/downloads/noema-pack-builder.zip (scripts/ expected at /home/user/w/noema-pack-builder). Rebuild with `up/<short>/build.sh|build.py` per the agent notes below. RDKit is pip-installed (`pip install rdkit`).

## Status per piece
### Image enrichment (existing packs; originals in the account untouched)
* P1 (work-p1): 27 new figures (25 RDKit drawn incl. purine/pyrimidine diagrams first, 2 web), 130 picture exercises, 83 pictures. make_pack builds; only 21 pack.glossary errors (new terms: σ/π δεσμός, ανομερές, D/L, R/S, CIP, endo/exo, A/C/D/H-DNA, ανυδρίτης, μονο/διεστέρας, πρωτονίωση, wobble, Hoogsteen) -> add glossary cards (glossary_shared.py / glossary kit) then upload. Blind solve by the author only (not independent).
* P2 (work-p2): 31 new pictures (28 drawn, 3 web), 114 exercises, blind 114/114 (author). 10 pack.glossary complaints (cip, hybrid, tautomer, synanti, wobble + acronyms CIP, HO, HS, HN, CH). C-, D-, H-DNA, β-sheet pictures missing.
* R1 (work-r1): 26 pictures (17 drawn, 9 web), 78 exercises; review/chNN.json blind records NOT written (auto mode blocked a bulk write); errs.py shows review.done per chapter. integrate.py has the review block (may need re-adding); do the blind solves honestly, then make_pack.
* R2 (work-r2): 27 pictures (23 drawn, 4 Commons), 99 exercises; make_pack no ERROR; zip built. Four web `url`s in sources.json recalled from memory: re-verify. R2 last upload (earlier enrichment) never got finish confirmation; finish_upload/audit time out (60 s) on packs this size but saved.
* Gaps for all: few web images because Commons returns 429 and most sites 403 (noema_image_search connector was disconnected during the run — retry it when reconnected, plus find_images.py); no good C/D/H-DNA, polymerase/PDB, CMG, telomerase, topo II pictures.

### New packs
* P0a (work-p0a1 = ch01–05, work-p0a2 = ch06 only): ch01–05 built: 6/5/5/5/6 sections, 97–178 exercises each, 23 pictures (18 drawn, 5 web), games+activities (logic, prob, ode, geom, graph, formula), 5 animations. Missing: leak-bot rebalancing (7 leak.bots errors), review/ch01–05.json (independent blind solve), real mediaSearch, activity_preview. ch06 (resonance/tautomers) built by p0a2: 133 exercises, 2 activities, 2 animations; its review is author-only, wrong options padded with filler by `balance()` — re-read. ch07–ch10 NOT STARTED (stereochemistry R/S D/L; cis/trans E/Z syn/anti; sugar rings α/β, C2′/C3′-endo; naming conventions). Two web images fetched for ch08/ch09 (w-chi-anti-syn, w-anomers) in work-p0a2/media, no regions yet.
* P0b (work-p0b1 = ch01–04 built, ch05 partial; work-p0b2 = ch06 only): ch01–04 pass make_pack except review.done/visual.blind; ch05: pictures + animation done, sections 1–3 written, needs sections 4–5, ~55 exercises, sim exercises, cards, activities (ch05-duplex-melter, ch05-pair-geometry, calibrate with activity_test; avoid "ζεύγος Hoogsteen" wording before ch06). ch06 (wobble/reverse/Hoogsteen): 7 sections, 105 exercises, 8 RDKit pictures; no activity/animation/blind review. ch07–ch10 NOT written; ready pictures in up/p0b2: RDKit c7-triads, c7-ccplus, c7-sheared; web in up/p0b2/web/ (web-abz-scarr, web-nonb-mdpi, web-triplex, web-g4-topo, web-rloop; web-grooves needs lowResOk; discard web-groove-fg). Verified facts in the p0b1/p0b2 reports: Hoogsteen ≈80°/8.6 Å, WC 51.5°/10.85 Å, 12 Leontis–Westhof families, grooves 22/12 Å, G4 cation in channel (no K+>Na+ order claim), i-motif pH ~4.2–5.2.
* Merge both halves per pack by chapter prefix into one pack (never whole-folder), keep Q0 order, then glossary/ontology (lead), make_pack, upload, noema_finish_upload.

## Tool findings
make_pack.py is the real gate (audit.py/errs.py give false visual.layout and "not in pack.multimedia"); sim-spec tasks set consts only, grade mode "checks"; Q0 concept.order is lexical (single-letter terms like π, σ fire); EuropePMC REST for abstracts (PubMed blocked); PDBe images https://www.ebi.ac.uk/pdbe/static/entry/{id}_deposited_chain_front_image-800x800.png with a browser UA; Commons Special:FilePath?width=1600 works but 429s.

## How to resume
1. Reconnect noema-academy connector. 2. Index the 5 uploaded books (noema-sources skill) and use their RAG for enrichment of P0a/P0b and P1/P2/R1/R2. 3. Finish P0a ch07–10, P0b ch05–10 (briefs + kits above), reviews, merge, glossary+ontology, make_pack, upload. 4. Finish R1 reviews; add glossary cards for P1/P2 new terms; upload enriched P1, P2, R1, R2 (same subject ids; additive; ids kept). 5. Mark roadmap steps ready via upload (noema_finish_upload).
