# noema-pack-builder — blind_solve, review

## 4b. Solve blind, then review (mandatory — `review/chNN.json`)
1. Answer every exercise of the chapter **without looking at its key**; list each disagreement in `blind.mismatches`
   and fix the key or rewrite the exercise until it is unambiguous (`fixed: true`).
2. Review ≥ 15 learnables (all of them if fewer) in `rubric`: are their exercises self-contained, deep enough, with real
   distractors and teaching explanations? Rewrite what is not. If you can start a sub-agent, let one that has not read
   the sources do it.
3. **No answer leaks** (docs/ANSWER_LEAKS.md, CONTENT_SPEC Q8b): fix every `[leak.*]` issue of the checks, then run
   `python3 scripts/audit.py work/<id>` and rewrite the questions each flagged bot (⚠) wins — give the wrong options the
   same length, care and terms as the key — until no bot is flagged. Read the audit's suspects first with an options-only
   pass (can you pick the key without the question?), then the leak rubric; record it in `leaks` of `review/chNN.json`.
   This is mandatory: `make_pack.py` runs the upload's own check, bots included (`[leak.bots]`), and writes no package while
   a leak error stands — and the upload would refuse it the same way. Fix lines marked `UPLOAD WILL REFUSE` before uploading.
