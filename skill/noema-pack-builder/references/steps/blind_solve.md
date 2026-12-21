# noema-pack-builder — blind_solve, review

## 4b. Solve blind, then review (mandatory — `review/chNN.json`)
1. Answer every exercise of the chapter **without looking at its key**; list each disagreement in `blind.mismatches`
   and fix the key or rewrite the exercise until it is unambiguous (`fixed: true`).
   **Solve from the blind view**: `python3 scripts/blind_view.py work/<id> chNN` writes `build/blind/chNN.json`, every
   exercise rebuilt from what the learner sees (no answer, explanation, why, fb, ok, to, scores, best, reason, outcome,
   model, rubric, keywords, solution or fix; the lists whose order is the key shuffled) with an `"answer"` shape to fill for
   every type (debate: the strongest objection of each side; tree: the option you take at each node; img_drag / img_select:
   the label of each numbered place). Fill the answers there without opening `chapters/`, then
   `python3 scripts/blind_view.py check work/<id> chNN` lists the mismatches, the answers to judge yourself and the
   `blind` record for `review/chNN.json`. A sub-agent that solves blind gets `build/blind/` and `build/visual/` only.
   **Picture exercises are solved from the picture as the learner sees it** (Q5d, `visual.blind`):
   `node scripts/visual_render.js work/<id> build/visual chNN` draws each one (its question, the masks numbered, the
   label chips) with nothing of the key. Look at every PNG and answer each numbered place **from what is visible only**,
   then open the key and record `"visual": [{"id": "chNN-eNNN", "decided": true, "unique": true, "matches": true,
   "note": "…"}]` in `review/chNN.json`: `decided` false when the picture did not tell you (the place of a box that means
   nothing, a flow you could not see), `unique` false when a second answer fitted as well, `matches` false when yours
   differs from the key. Rewrite each such exercise, give it a new picture or a variant, or replace it (the quotas stay),
   then `"fixed": true`.
2. Review ≥ 15 learnables (all of them if fewer) in `rubric`: are their exercises self-contained, deep enough, with real
   distractors and teaching explanations? Rewrite what is not. If you can start a sub-agent, let one that has not read
   the sources do it.
3. **No answer leaks** (docs/ANSWER_LEAKS.md, CONTENT_SPEC Q8b): fix every `[leak.*]` issue of the checks, then run
   `python3 scripts/audit.py work/<id>` and rewrite the questions each flagged bot (⚠) wins — give the wrong options the
   same length, care and terms as the key — until no bot is flagged. Read the audit's suspects first with an options-only
   pass (can you pick the key without the question?), then the leak rubric; record it in `leaks` of `review/chNN.json`.
   This is mandatory: `make_pack.py` runs the upload's own check, bots included (`[leak.bots]`), and writes no package while
   a leak error stands — and the upload would refuse it the same way. Fix lines marked `UPLOAD WILL REFUSE` before uploading.
