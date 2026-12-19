# noema-pack-builder — map

## 3c. Knowledge map — before writing each chapter (CONTENT_SPEC "Quality rules Q0–Q11")
For every chapter, before any theory or exercise, write `work/<id>/map/chNN.json` (format in CONTENT_SPEC):
0. **The concept ladder (Q0) first.** `concepts`: every concept the chapter introduces, in the order it will teach them,
   each with `terms` (every word, unit and symbol the learner will meet: `["current", "ampere"]`, `units: ["A"]`,
   `symbols: ["I"]`; a trailing `*` is a stem for inflected languages, `ρεύμα*`), `in` (the section that introduces
   it), `def` (its definition) and `needs` (the concepts it is built on — each must come earlier). `known`: every
   concept the chapter uses without introducing it, `from` an earlier chapter (`ch02`), an earlier Roadmap step
   (`@circuits_from_first_principles`, from `noema_roadmap_map`) or `everyday` — and nothing the learner has not met. A
   quantity comes before its unit, a unit before the battery label that uses it. The sections follow the ladder: one
   section per idea, ≤ 3 new concepts each.
1. `points`: **every** knowledge point and concept of the chapter's pages — exhaustive, never a selection — each with
   its `level` (foundation / core / advanced), `cite`, and categories (`cats`: pitfall, confusable, falsefriend, detail,
   sequence, multipart, nomenclature, acronym, formula, edge, recent, hard-understand, hard-remember — one pass per
   category; `with` for the other side of a confusable pair). A point an earlier step of the Roadmap already taught gets
   `taughtIn` and is not taught again.
2. `learnables`: what the learner must be able to do, each grouping points (`kp`), ordered foundation → advanced.
3. `fits` / `unfit`: every exercise type, focus tag and paradigm (`mode`) either fits the chapter or has a reason why not.
4. `sourceQuestions`: **every exercise / question / problem / worked example of the sources, none left out**, full
   text. `answerFrom: "source"` when the source solves it: take its result as correct (no second check) but rewrite the
   explanation in your own words, more detailed, insightful and explanatory. `answerFrom: "claude"` when it does not:
   solve it twice, independently, compare, and say how in `check`. **Never leave a source exercise out to meet a quota**
   (see "Quotas without dropping source exercises" below).
5. Plan the facades: each learnable becomes several exercises of different types (the same idea as mcq, tf, calc,
   cloze…). About 300 exercises per chapter is a mild target, never a cap.
   The critical-thinking types make the deeper facades: `flaw` (the wrong line of a worked solution + why), `case`
   (one situation, 2–4 parts), `predict` (commit, then `outcome`), `tree` (decision tree), `inquiry` (which test tells
   the most, `scores` 0–3) and `debate` (any side, then its strongest objection). Schemas: CONTENT_SPEC.md "Types".
