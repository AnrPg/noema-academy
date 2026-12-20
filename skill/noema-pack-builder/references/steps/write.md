# noema-pack-builder — write

## 4. Write the chapters
> **Q0 before everything** (above): each section introduces only its rung of the ladder, after what it needs, says its one
> idea in `focus`, and teaches it in depth (≥ 400 words in short blocks, the term in **bold** where it is defined or in a
> `terms` block, a `reveal`). Each exercise and card sits in a section and uses only what that section and the earlier
> ones taught — check the question, every option, the explanation and the answer unit. A summary table shows only
> quantities already taught. Read each section back as a learner who knows only the earlier sections.

> **ADHD-friendly first — it shapes everything you write** (CONTENT_SPEC.md rule 0): 1–3 short sentences per paragraph,
> one idea per block, a concrete example or analogy for every abstract idea, lists and tables over prose, a `reveal`
> "think first" before the key point, a `hook` per section, short question stems, no block over ~60 words.

**Every chapter, checked by `make_pack.py` (the rules in `references/CONTENT_SPEC.md` and `references/PIPELINES.md` §4): every
exercise type and focus tag that fits the chapter ≥ 3 times** (its map's `fits`; every other value has a reason in
`unfit`; `spotbug write` need code, `calc` math, the picture types a picture), every paradigm that fits ≥ 2 times,
**difficulty ≈ 20 / 25 / 55 %, recall ≤ 25 %, apply or higher ≥ 40 %**, every learnable ≥ 2 exercises in ≥ 2 types.
Sizes are only a guide, never a target. Plan the exercises as a grid (learnables × types) before writing them.

**Honest difficulty and exam traps (CONTENT_SPEC Q4–Q4c, 2026-12-18) — the mix stays, every label is earned.**
- Difficulty is the reasoning **beyond the lesson text**, not the format: 1 = the answer stands in the lesson almost word
  for word; 2 = one step beyond it; 3 = two or more steps or transfer to an unseen situation, named in
  `"beyond": ["step 1", "step 2"]`. Reach the 20 / 25 / 55 % mix by writing exercises that really are harder, never by
  raising a label.
- A `predict`, `case` or `scenario` whose answer is a sentence of the lesson is difficulty 1. Before you rate an exercise,
  find the sentence of the lesson that answers it: if there is one, it is 1 (`exercise.restates` checks it by word stems).
- `exam` (shown as "🎓 exam trap") only for a distractor built on a **documented misconception** the lesson does not
  already answer word for word, with `"trap": {"option": i, "misconception": "…", "evidence": "…"}`. A warning the lesson
  itself gives is a `pitfall`. The ≥ 3 `exam` exercises of a chapter are each such a trap: research the field's documented
  misconceptions (studies, examiners' reports, textbooks' common-error lists) to find them.

**A cloze whose blanks may come in any order says so.** When several blanks of a `cloze` are right in any order (the parts
of a sum, the members of a list: `nucleotide = [[sugar]] + [[base]] + [[phosphate]]`), list them in
`"anyOrder": [[0, 1, 2]]` — 0-based blank indices in the order of the text, ≥ 2 a group, as many groups as the text needs,
no blank in two. Without it the learner who writes them in another order is marked wrong. Read every cloze back and ask:
could these blanks be swapped and still be right? `make_pack.py` checks the groups (CONTENT_SPEC.md "Types").

**Quotas without dropping source exercises.** Every source exercise stays in, so when they tip the mix (too much recall,
too easy, too few types, focus tags or paradigms), meet the quotas with two tricks:
1. **Add your own exercises on top** of the source ones, in the types, focus, difficulty and kinds of thinking that are
   short, until every quota holds.
2. **Lightly adjust some source exercises**: ask one as another type, focus or difficulty (an mcq asked as `calc` or
   `cloze`, a recall question asked as an apply or `case` exercise, an easy one taken one step further).

Guards: never drop a source exercise; an adjusted one keeps its substance (the same situation, data, code and idea) and
its answer, changes only a little (framing, type, one step more), and keeps its `cite.sq`; every `sourceQuestions` entry
keeps ≥ 1 exercise that is recognisably that exercise. Prefer adding over adjusting when a change would be more than small.

`work/<id>/chapters/chNN.json`, one per chapter, exactly as `CONTENT_SPEC.md` says: theory blocks
(short, concrete, one idea each), comparisons side by side, **all three kinds of table** (`kind`:
`compare` = a comparative matrix, `summary` = a table that categorises or sums up the concepts, `breakdown` = related
concepts broken down across columns of different parameters; CONTENT_SPEC.md Q2b), `ask` blocks and `debug` playbooks for
everything diagnostic, pitfalls, 20–50 flashcards, ≥ 5 exercises per section (every type several
times, ≥ 30 % tagged pitfall/debug/exam — every `exam` a real trap), explanations that teach why the right answer is right and
why the tempting one is wrong. Write chapters with Python scripts (json.dump) rather than by hand.
Keep a coverage checklist (`coverage/chNN.md`) and close every gap.
**Q1–Q8 apply to every line you write**: nothing points at a source (no "Q2", pages, "the source", source order) —
write the question or example out in full, lineage goes in `cite`; every exercise has `lr`, `think`, and where it fits a
`mode`; difficulty ≈ 20 / 25 / 55 %, each earned (`beyond` at 3), real exam traps (`trap`), recall ≤ 25 %, apply or higher ≥ 40 %, every fitting paradigm in ≥ 2 exercises;
every learnable and every categorised point ≥ 2 exercises of ≥ 2 types; `explain` ≥ 2 sentences and `why` on every mcq option.

**Exercises test the idea, not the lesson's example** (CONTENT_SPEC Q5b). Never ask about the specifics of a theory
example (its numbers, rows, outcome) as something to learn by heart, and never point at it ("the example above", "in the
lesson's example"). Every exercise is also shown on its own later (reviews, drills, the Mistakes gym), so when it uses an
example it **writes the example out in full** (data, code, table) and then asks a question that needs thinking about it.
Only an example that is an interesting case in itself (a famous incident, a classic counterexample) may be tested as
such. ✗ the bad case in Q5b: "Athens total_sales = ?" after a `groupBy("city")` cell, with neither code nor table in the
exercise, a trivial look-up that cannot be answered alone. ✓ the rows and the code in `q`, then "which city comes first,
and why can it change between runs?" (a tie at 200).

**Explain every picture** (Q7b): right after each `figure` and `diagram`, a `p` / `list` / `callout` says in detail what
it shows (parts, axes, symbols, arrows, colours), how to read it and what it teaches. A caption is never enough.

**`img_sequence` seldom on graph diagrams** (Q5c): a flowchart, pipeline, DAG or cycle already shows the order with its
arrows, so tapping its parts in order copies them. Use it where the order is not drawn (a photo, a map); on an arrow
diagram only rarely, when tracing teaches something (arrows hidden, a path to choose), with the reason in
`map.sequenceWhy[<media id>]`; otherwise ask about the diagram (what breaks without a step, which step a symptom points
to) and give `img_sequence` a reason in `unfit`.

**The picture decides the answer** (Q5d, VISUAL.md §5 rule 9): what stays visible once the mask is on shows what is asked
and leaves ONE answer, found from the picture and what was taught. ✗ the real case: six amino-acid category boxes in a
grid placed to fit, each covered whole, the learner dragging the category names onto them: nothing decides where a name
goes. ✓ the titles stay and the members are placed; the side chains are drawn and named; the amino acids sit on a charge
axis; a Venn diagram for the overlaps. For every answer write its cue: `"cues": {"<region>": {"see": "what visible thing
leads here and to no other", "at": ["<visible region>"]}}`; run the swap test in your head (swap two answers: does
anything visible object?). Graphs: both axes with title and unit, curves told apart not only by colour, the feature asked
in view, a reading with its tolerance. The explanation names the cue. The quotas of pictures stay: when a picture cannot
carry them, draw a new picture for one point of the map or a variant of it (`svgkit.derive(media_dir, src, new_id, why)`,
the original unchanged), never a weak exercise.
