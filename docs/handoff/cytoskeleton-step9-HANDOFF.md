# Step 9 handoff (written 2026-12-27 on ANR's pause request)
Step: signalling_i_receptors_g_proteins_se · subject cur-0tzg5n-signalling-i-receptors-g-proteins-se-1diq · Roadmap c0tzg5nb8 · level l1 · en + el only, NO bridges. Brief: PLAN.md and WRITER_BRIEF.md in this folder.
## Bundle
step9-folder.tgz here = /tmp/w work folder (work/<id> with subject.json, sources.json, map/, chapters/, media/, coverage/) + per-chapter build scripts (ch0N_build, ch02) + known.json. Unpack into /tmp/w, get the toolkit (curl -sSL -o npb.zip https://noema-academy.com/downloads/noema-pack-builder.zip; unzip; ln -s noema-pack-builder scripts_root). Copies of chapters/maps/pictures also in chapters/ and map/ here.
## Done
- 3 reading jobs closed (ledger complete); English extracts in extract/.
- Maps ch01-ch09 (map check passes; run.json says map "stale" only because ch04 cites and ch07 EF term were edited: re-run `pipeline.py check W start_subject` then `... map`, then `pipeline.py done W pictures`).
- Chapters ch01-ch09 written with 3-6 pictures each (sizes ch01 105 ex, ch02 179, ch03 143, ch04 155, ch05 183, ch06 208, ch07 222, ch08 216, ch09 208 exercises). Each passes noema_core chapter.check except the allowed-for-now classes: distractor.tags (no whyTags yet), review.done, visual.blind, fit.types sim.
- features.math true; authoring.known (123 earlier-step concepts), languages {translations:[el], bridges:[]}, levels l1 set in subject.json.
## Remaining (in order)
1. Whole-pack `pipeline.py check W write` (known issue: ch04-e125 match sides not distinct; make_pack.py WARN lines for all chapters; fix every warning).
2. Activities: educational minigames/sims (html-app@1 with game, engines from the library), >=1 per chapter where playing teaches; pack needs >=8 engine kinds, none >35%; fit.types sim exercises per chapter (activity-builder agents; activity_lint/test must pass).
3. Media (media-scout; kind "youtube") + one explained animation per chapter.
4. Hand-assigned whyTags for every wrong option (taxonomy src/contracts/errors/taxonomy.json; EN then identical copy in el). Not keyword heuristics (ANR rejected that).
5. Blind solve of ALL exercises incl. picture exercises (review/chNN.json blind.solved == exercise count; independent agent) and review; fix leak.* bots (key longest/shortest/first, twin q, bank distractors).
6. Ontology + glossary (research online, refs; noema_glossary_lookup first; kit cards for all ids, glossary_drills.py --write; acronym cards kind acronym).
7. Greek translation of every chapter, subject.i18n.el (name + description), glossary el; rebalance el options for leak bots; re-run checks classify..translate after.
8. make_pack.py with ZERO WARN lines (EN and translations/el); upload via noema_start_upload (PUT pack json AND tr.el.json), noema_finish_upload twice (check, then save), reading jobs already closed; then noema_save_roadmap_translation for the step (title, summary, goals, domains, chapter titles/goals/coverage).
## Notes
- noema-academy MCP connector dropped its sign-in mid-session (needs re-authorising in claude.ai connectors) — needed for steps 6 (partly: glossary lookup), upload and Roadmap texts.
- Subagent cap 3 at once; use noema-academy:* agents. Writers' checker quirks: Q0 reads titles/hooks as text; 'protein kinase A', 'N. A', 'kJ/mol' in exercises, bare 'MAPK' (ch08 uses long name) flagged.
- Pitfalls found in sources: ECB prints Gs for pertussis (it is Gi); rods' Ca2+ falls in light adaptation; ECB cGMP legend wrongly says adenylyl cyclase; ch09 has 53 uncited own-material points (cite src "claude") - reviewer to check them first.
- Memory note appended in /channel_private/cytoskeleton-roadmap.md.
