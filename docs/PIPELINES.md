# Content pipelines — every way content is made, step by step, each step checked

Every piece of content (a Roadmap, a subject pack, a translation, a bridge, a language course) is made by one **flow**: an
ordered list of **steps**, and each step has a **check** that says whether it is done. The flows and steps are data, read
the same way by Claude (the skill), the connector and the tests:

| File | What |
| --- | --- |
| `tools/pipelines/steps.json` | every step: title, what to do, `needs`, what it `produces`, its `check`, its `doc`, its `gate` |
| `tools/pipelines/<id>.json` | one flow (`noema.pipeline/v1`): its steps in order and when it applies |
| `tools/pipeline.py` | detect the flow, record a run (`run.json`), say the next step, run a step's check |
| `src/features/content/domain/rules.ts` → `QUALITY` | the quality rules the `map`, `write`, `blind_solve`, `review` and `checks` steps enforce (§4) |
| `src/features/content/domain/quality.ts` | the quality checker: one source for the app (`NoemaCore.content`), the connector and — through `build/noema-tools.cjs` (`tools/noema_core.py`) — the skill and the build; `tests/pack_rules.js` holds it to its golden issues |
| MCP `noema_pipeline` | the same flows and steps through the connector (detect / steps / flows), for Claude without the skill |

The skill ships `scripts/pipeline.py`, `scripts/pipelines/*.json` and this file as `references/PIPELINES.md`.

## 1. How Claude uses it

```sh
python3 scripts/pipeline.py detect --sources 2              # → 4  Sources → one subject
python3 scripts/start_subject.py work demo "Demo" --lang en
python3 scripts/pipeline.py start 4 work/demo               # writes work/demo/run.json
python3 scripts/pipeline.py next work/demo                  # the next step: what to do, the doc, how it is checked
python3 scripts/pipeline.py check work/demo map             # runs the check; on success records the hash of every
                                                            # entity it saw (status then names only what changed)
python3 scripts/pipeline.py done work/demo upload --note "noema_finish_upload ok"   # a connector call or a judgement
python3 scripts/pipeline.py status work/demo                # every step: todo / done / stale / failed / planned / deferred
python3 scripts/pipeline.py defer work/demo upload --note "curl: 403 from the storage"   # the network blocks the upload: it waits
python3 scripts/pipeline.py pending work                    # every subject whose upload waits, with its files: retry them together
```

- A step is refused while a step it `needs` is not done.
- **Resumable, entity by entity.** A check records the hash of every entity it saw: each section, exercise, playbook, flashcard,
  pitfall, map point and concept (by id), each translation of them, subject.json. A step is `stale` only when something it
  depends on (its own files and those of the steps before it) changed since it passed, and `status` / `next` name exactly what:
  `changed since: chapters/ch03: ch03-e004 — redo only these`. Everything else stays done; the map stays done when only a
  chapter changed.
- **Only the changed parts are redone, and they must be.** `translate` passes again only once every translation of each
  changed section or exercise is updated (in every language it needs); `review` only once `review/chNN.json` covers the
  changed exercises (solved blind again). A change that does not touch them (a tag, a typo in a comment): `--same ID,ID`.
  A failed check keeps what the step saw when it last passed, so what is still to redo is never lost.
- **Repairing a refused or uploaded pack (§1c).** **A blocked upload never stops the flow** (§1b).
- `status` exits 1 while a strict step is open (a deferred upload too). `review` gates are a judgement recorded with `done --note`; `planned`
  steps are listed and not required.

## 1b. Fallback: when the upload fails, the flow goes on

Normally the pack is uploaded as soon as it is built (`noema_finish_upload`, then its translations and bridges). In the
edge case where the network blocks the upload (the sandbox cannot reach the storage: `curl` refused, 403, a timeout),
Claude does **not** stop — the upload is never a prerequisite, and translations and bridges never need the pack uploaded
first: `pipeline.py defer <dir> upload --note "why"` records it as waiting (`deferred`, ⏸), `next` moves on, and in a
Roadmap Claude goes on to the next step (`noema_curriculum_task`). The waiting step stays reserved for this run: the
`noema_start_upload` call made before the blocked `curl` marks its claim *waiting* (72 h instead of 4 h, renewed by every
new `noema_start_upload`), so no other run builds it again while this one goes on (docs/CURRICULUM.md). At the end of the run, `pipeline.py pending work`
lists every subject still waiting, with the files ready to send (pack, translation files, bridge files: one per pair),
and they are retried together; each that goes up is recorded with `pipeline.py done <dir> upload --note "…"`. If the
network still blocks them, the learner gets each `<id>.noema.zip` (📥 Import subject pack) and the bridge files, with a
note of what is waiting. Only a step marked `deferrable` in `steps.json` may wait — today only `upload`.

## 1c. Repairing a pack without redoing it

Every check that refuses a pack (make_pack.py, the pipeline, the upload: noema_finish_upload / noema_save_pack) says where and
how: the chapter, the section, block or exercise and its field, the words found, the rule and the fix
(`ch01-e009 (ch01-s01): uses “current” (introduced in ch01-s02; pairs: “ampere”) …`). The upload's refusal groups them by
chapter and names the only files to edit.

1. The work folder is still there: edit only the named entities in `chapters/chNN.json`, `map/chNN.json` (concepts, known),
   `translations/<locale>/chNN.json`. It is gone (another session), or the pack is already saved: get it back with
   `noema_get_pack_url` → curl → `python3 scripts/unpack.py PACK.json work --repair` (chapters, `map/`, `review/`,
   `translations/` as files; no chapter is a base, so every rule holds again). `--repair` gives every flashcard without a
   valid id a stable `chNN-fNNN` by its place (the app moves its progress to it) and lists the fields today's schema requires
   that are missing; `--languages '<json>'` writes the Roadmap's languages, which `noema_get_pack_url` names, into subject.json.
   **One validator:** `audit.py` / `noema_quality_audit` run the same chapter check as `make_pack.py` and `pipeline.py check …
   write`, so whatever those refuse is already a rule error of the audit.
2. `pipeline.py status` / `next`: only the steps touched by the fix are stale, each with the entities that changed; the rest
   passes at once when checked (a repaired folder: `pipeline.py start 4 DIR`, then each check).
3. `make_pack.py`, then the upload with the same subject id.

**The deep audit** — `python3 scripts/audit.py work/<id>` (or a `PACK.json`), the connector's `noema_quality_audit` (same
code, `src/features/content/domain/audit.ts`): every rule at **today's** strictness, whatever the pack's `authoring.rules`,
`by` or `builtAt` say (an older pack is measured against the newest requirements), plus a learning report per chapter, five
measures scored 0–100, each with its numbers and what to add: **depth** (teaching words per section and per new concept,
think-first blocks, focus), **gradual** (the concept ladder and its Q0 issues), **retention** (exercises per learnable in more
than one type, flashcards, pitfalls, self-explanation), **interactivity** (activities, simulations, picture exercises — and the
engines of the library that fit the chapter, or `noema_request_engine`; every pack — every Roadmap node — must use a heterogeneous
mix of engines, each the best fit for its idea after reading the full list: ≥ 5 kinds (the floor; aim for 8 or more), none over 35 % of the uses, ≥ 4 kinds
in effect; rule `pack.engines`, Q9 of CONTENT_SPEC.md — and a minigame driven by those engines in every chapter (or `map.noGame` says why), with
many other activities: ≥ 2 per chapter and one per 3 sections; rule `pack.games`, Q10; and the glossary with its acronym
appendix and the ontology map, rule `pack.glossary`, Q11), **variety** (exercise types, kinds of thinking,
paradigms, focus tags, block kinds). Then the judgement questions only a reader can answer (correctness, from zero, one idea
per page, why before how, examples, misconceptions, pictures that teach, exercises that need thinking, retention, engagement),
answered in `review/chNN.json`. Verdict `high` = no rule error and ≥ 85 (exit 0). It saves nothing.

`noema_check_pack` (connector, optional) runs the upload's checks on demand on an uploaded file or inline JSON and lists every
issue by chapter, saving nothing. Nothing depends on it: make_pack.py, the pipeline's gates and the upload run every rule
whether it was called or not. It lists the first 40 issues by default and counts the rest by rule (`limit` for more).

## 2. Flows

| Id | Flow | When | Steps |
| --- | --- | --- | --- |
| 1 | Sources → Roadmap → every step | a pile of material, several topics building on each other | classify → shape → dag → audit → expand → plan → start_subject → map → pictures → activities → write → media → blind_solve → review → glossary → translate → bridges → checks → upload → next |
| 1b | Goal → Roadmap | a goal and no sources | classify → shape → dag → audit → expand → plan → next |
| 2 | A Roadmap step → its subject | `noema_curriculum_task` hands over one step | classify → start_subject → map → pictures → activities → write → media → blind_solve → review → glossary → translate → bridges → checks → upload → next |
| 3 | Plan the chapters, fill the queue | the Roadmap exists | classify → plan → next |
| 4 | Sources → one subject | the material fits one subject | classify → start_subject → map → pictures → activities → write → media → blind_solve → review → glossary → translate → bridges → checks → upload |
| 5 | Add to an existing subject | new material (`unpack.py`, `patches/`) | classify → map → pictures → activities → write → media → blind_solve → review → glossary → translate → bridges → checks → upload |
| 6 | Language help 文A | a bridge for a pack | classify → bridges |
| 7 | Translate a pack | a pack into another language | classify → translate → bridges → checks → upload |
| 9 | Grow a Roadmap: a new part | new material for a Roadmap that exists (`--grow`; the app's ⋮ → *Add a part with Claude*) | classify → read_map → grow → plan → start_subject → map → pictures → activities → write → media → blind_solve → review → glossary → translate → bridges → checks → upload → next |
| 8 | Import a map or a subject | a Roadmap file or a pack the learner made | classify → import |
| 10 | A corpus → one Roadmap with proven coverage | many indexed sources, one Roadmap that teaches them (`--corpus`; `noema_corpus`, docs/CORPUS_ROADMAP.md) | classify → corpus_inventory → corpus_scope → survey → synthesize → corpus_dag → coverage → corpus_report |
| L1 | Γ1 · A task of a language course | `noema_lang_task` | classify → L.brief → L.task → L.order → L.words → L.grammar → L.notes → L.sentences → L.exercises → L.green |
| L2 | Γ2 · A new language in a course | "add Persian to my course" | classify → L.brief → L.phenomena → L.params → L.order → L.words → L.grounding → L.grammar → L.notes → L.sentences → L.exercises → L.package → L.facades → L.green |

`detect` takes the facts: `--sources N --topics N` (more than one topic → 1, else 4), `--goal` (1b), `--step` (2),
`--queue` (3), `--extend` (5), `--bridge` (6), `--translate` (7), `--import` (8), `--lang-task` (L1), `--new-language`
(L2). The language flows only run the language tools as they are; their rules are `docs/LANGUAGE_RULES.md`.

**A lesson improved from a chat with the tutor** (a request `lu…`, docs/LESSON_UPDATES.md) is not a flow of its own:
`noema_lesson_update_task` hands over the chat, the chapter and the format, and `noema_lesson_update_submit` runs the
`checks` step's rules on the lesson after the update (nothing new may fail, every translation and bridge kept whole); the
learner approves it in the app.

**H5P packages among the sources** (`.h5p` quizzes from H5P.org, Moodle, Lumi) change no flow: they are sources like a PDF
(one `sources.json` entry each, the file packaged). In the `write` step `python3 scripts/h5p_import.py FILE.h5p --out
<subject> --chapter chNN --src <source id>` turns their questions into the pack's own exercise types; what it writes counts as
exercises of the sources (`sourceQuestions`, Q3) and passes every check of §4 like the rest (`docs/INTERACTIVE_AUTHORING.md`
"Importing H5P quizzes").

**Flow 10 (a corpus of indexed sources → one Roadmap).** Its checks are the server's: `noema_pipeline` action `next` with
`corpus_id` names the first step whose check fails and refuses a later one. The learner's scope comes first, from their own
words; the survey runs one Sonnet worker per group of sources (role `corpus-surveyor`), the rest is Opus; the coverage step
loops at most 3 rounds; the map is never prepared before the learner approves it (docs/CORPUS_ROADMAP.md).

## 3. Steps and their checks

| Step | Check |
| --- | --- |
| shape, dag, audit, expand, plan | the connector accepts it (`noema_create_roadmap`, `noema_curriculum_submit`) |
| read_map, grow | `noema_roadmap_map` was read; `noema_extend_roadmap` accepts the new part (every `"@id"` on the map, every new file used, no cycle, joined to the map — docs/FROM_SOURCES.md §6) |
| start_subject | `subject.json` with `authoring.rules` ≥ 2 and the `map/`, `review/` folders |
| map | every `map/chNN.json` passes the map rules (`map.*`, known values in `fits` / `unfit`) |
| pictures | judgement: every picture kept teaches what the text cannot (docs/VISUAL.md §5) |
| write | `validate.py` on the chapters |
| media | `media_scout.py audit`: every chapter has an animation explained right after it and a complete `map.mediaSearch`; every media block and `attach` names an item of `media/multimedia.json` (skill noema-media-scout, docs/MULTIMEDIA.md §4–§5) |
| blind_solve | `review/chNN.json` `blind`: every exercise solved without the key, every mismatch fixed |
| review | `review/chNN.json` `rubric` on ≥ 15 learnables (or all) |
| ontology | glossary.json lists every term, acronym and symbol the lessons use, one entry per idea (`[glossary.present\|coverage\|merge\|acronyms]`), and ontology.json places each in one connected map of the field (`[ontology.*]`); the cards' words come in the next step (Opus) |
| glossary | glossary.json and ontology.json: a card for every term, acronym and symbol the lessons use, one card per idea (no plain DNA sequences), every acronym expanded part by part, ≥ 6 drills a card built by `glossary_drills.py` from the card's kit (mostly choices, typed answers ≤ 3 words, no answer leaks), every card placed in one connected map of the field (rule `pack.glossary`, CONTENT_SPEC Q11, docs/GLOSSARY.md) |
| translate | every chapter has its translation into each of en, el, ru, de, fr that is not the pack's language, its glossary cards (`translations/<locale>/glossary.json`), and the subject's name in it (`subject.json` "i18n", §4b) |
| bridges | `bridge.py require`: every pair — from the pack's language and from each translation into each of en, el, ru, ar, de, fr other than the language read — with enough coverage (§4b) |
| checks | `make_pack.py` builds the pack with every quality rule (§4) and checks every translation against its chapter |
| upload | `noema_finish_upload` / `noema_save_pack` accepts it (the same checks again, then the source files and the translations), then `noema_save_bridge` per bridge; blocked by the network → `defer`, retried at the end (§1b) |
| L.* | the language tools: `validate_lang.py`, `lang_phenomena.py`, `lang_refcheck.py --offline`, `lang_facade.py lint / parity`, `lang_strict_report.js`, `lang_course.py package`, `tests/lang_rules.py` |

## 3b. Model handoff stops — the right model for each step

Every step in `steps.json` names the model it needs (`tier`) and the role that does it (`role`, top-level `roles`):
**Opus** where the step is judgement — classifying the request, the plan, the knowledge map (the concept ladder), the
blind solve and the review, the term list and the ontology; **Sonnet** where it is writing to a plan — the chapters,
pictures, activities, media, the glossary cards, the translations and bridges. Steps that are only tools (`checks`,
`upload`, `start_subject`…) belong to the segment they sit in. Consecutive steps of one model form a **segment**;
`pipeline.py segments work/<id>` (or a flow number) lists them, e.g. flow 4: Opus [classify … map] → Sonnet [pictures …
media] → Opus [blind_solve, review, ontology] → Sonnet [glossary … upload]: three switches a pack.

`pipeline.py start FLOW DIR --handoff MODE --model M` picks how the switch happens:

| Mode | Where | What happens at the end of a segment |
| --- | --- | --- |
| `stops` | Claude Desktop, claude.ai (a chat cannot pin its model) | `next` prints **STOP — model handoff**. Claude runs `pipeline.py handoff work/<id>` (zips the folder into `work/<id>.handoff.zip`, prints the arguments), calls `noema_pipeline` action `handoff` with them, runs the `curl` it returns (the snapshot goes to the learner's private storage), shows the learner the stop text — which model to pick and a ready-to-paste prompt — and stops. |
| `subagents` | Claude Code with the plugin | no stop: `next` names the subagent (`noema-academy:<role>`), whose `model:` the plugin pins (`agents/<role>.md`, written by `tools/plugins.py`). |
| `off` | one model throughout, tests | no stop, no role. A `run.json` from before this mode existed counts as `off`. |

Picking another model in an existing claude.ai chat opens a **new chat**, so nothing of the old one carries over: the
run's state lives on the server (`<uid>/runs/<run>.json` and `<run>.zip` in the learner's private storage — no new
table, nothing to migrate) and the work folder in the snapshot. In the new chat the learner pastes the prompt; Claude
calls `noema_pipeline` action `resume` with `run_id` and the model it is. The connector **refuses** the segment while
the model does not match (it repeats the stop text); otherwise it returns the signed download, the unzip command,
`pipeline.py resume work/<id> --segment N --model M` and the segment's steps. The next stop works the same way, back to
the other model, until `upload` is done and the run is marked finished. `noema_pipeline` action `runs` lists the
learner's runs; finished runs are removed after 14 days and untouched ones after 30.

**Robust stops.** `pipeline.py handoff` prints everything `noema_pipeline` needs: the segment to go to next (an earlier one
when a fix re-opened it), the zip's path (`archive`), how many parts it has (`parts`: a snapshot over 45 MiB is split, since
the private bucket takes ≤ 50 MiB an object) and the folder to unzip in (`unzip_in`). A language run's snapshot also carries
the shared workspace beside its course (`_phenomena/`, `_typology/`), so `work/lang/<course>` comes back whole. A failed
upload or a lost answer: `handoff` again with the same `run_id` and segment gives fresh links for the same stop, recorded
once. `resume` hands nothing out until every part is in storage. When every step is done, `next` says to call action
`finish` (with `run_id` and run.json): the run closes, its snapshot is removed. Outside the repository a check that only
the repository has (`L.green`'s `tests/lang_rules.py`) gives way to its `fallback` (the strict validator).

A change that re-opens a step of an earlier segment (a fix found in the review) shows as a STOP back to that segment's
model only when the model differs; going back within one model needs no stop.

**The user is always told.** Every stop for a model, and `start` or `resume` on the wrong model, prints a block
**TELL THE USER NOW** with the words to give the user: that they must change the model, the suggested model (name and id,
e.g. Claude Sonnet 5.5, `claude-sonnet-5-5`) and how; the agent gives it as its whole reply and ends its turn. The
connector's stop text says the same. In Claude Code (its shell sets `CLAUDECODE=1`) a `stops` run asks the user to type
`/model <id>` in the same session, since the work folder stays where it is: no snapshot, no new chat; when the user writes
back, `pipeline.py resume work/<id> --segment N --model "<the model you are>"`, then `next`.

## 4. The quality rules (per chapter)

On for every pack with `subject.authoring.rules` ≥ 2 (`start_subject.py` writes 3; the Q0 checks are errors from 3 on,
warnings at 2). **Errors** when `authoring.by` is
`claude` or `gemini`, warnings for `learner` or `import` packs; older packs without `rules` are not checked (TD-11). The
connector refuses a pack built since 2026-10-22 without `rules` ≥ 2, so leaving the field out does not skip the checks.

**Q0 first — the gradual introduction** (`tools/CONTENT_SPEC.md` Q0, `src/features/content/domain/gradual.ts`): nothing
is used before it is taught, every section teaches one idea, in depth. The map's `concepts` (every concept the chapter
introduces: `terms`, `in` = its section, `def`, `needs`) and `known` (every concept it uses without introducing it,
`from` = `chNN`, `@<step id>` or `everyday`) are the ladder; the checker reads the whole text against it, so a concept used
too early is found even when nobody meant to use it (a word, a unit after a number such as mAh, an acronym). The `map`
step of the flow already refuses a map without them.

The chapter's **knowledge map** `map/chNN.json` comes first (format in `tools/CONTENT_SPEC.md`):

- `points` is the **exhaustive** inventory of the material: every point not taught in an earlier DAG node (`taughtIn`)
  sits in a learnable (`map.exhaustive`). Points have a level and categories (pitfall, confusable, falsefriend, detail,
  sequence, multipart, nomenclature, acronym, formula, edge, recent, hard-understand, hard-remember).
- `learnables` group points; each becomes several exercises in different types (**facades**).
- `fits` declares the exercise types, focus tags and paradigms (`mode`) that make sense for the chapter; every other
  value has a reason in `unfit`. The code types without `features.code`, `calc` without `features.math` and the picture
  types in a chapter without a picture are unfit by themselves.
- `sourceQuestions`: every exercise, question and problem of the material, in full, with its answer: `answerFrom`
  `source` (taken as correct, no second check, explained more deeply) or `claude` (solved twice; `check` says how).
  None is ever dropped to meet the mix and coverage checks below: add exercises on top, or lightly adjust source
  exercises into the missing type, focus or difficulty (same substance and answer, small change, `cite.sq` kept).

| Check | Rule |
| --- | --- |
| concept.map (Q0) | the map lists the concepts the chapter introduces (`terms`, `in`, `def`, `needs`) and those it only uses (`known`, with `from`) |
| concept.order (Q0) | no term, unit or symbol before the section that introduces it — in the theory, exercises (with their answer unit), cards, pitfalls and playbooks; no concept before what it `needs`; none that a later chapter introduces |
| concept.undeclared (Q0) | every `terms`-block term, unit after a number (A, mAh, V, W, J, Ω, Hz, dB…) and acronym is in `concepts` or `known` |
| theory.focus (Q0) | every section states its one idea in `focus` and introduces ≤ 3 new concepts |
| theory.depth (Q0) | ≥ 400 words of teaching text per section (+150 per new concept after the first), a `reveal`, every new concept defined there (bold or `terms`) |
| fit.types, fit.focus | every type and focus tag in `fits` ≥ 3 exercises |
| mode.coverage | every paradigm in `fits.modes` ≥ 2 exercises |
| mix.difficulty | difficulty 1 / 2 / 3 = 20 / 25 / 55 % (± 5), each label earned (the checks below) |
| difficulty.steps (rules ≥ 4) | difficulty = reasoning beyond the lesson text, not format: a difficulty-3 exercise names ≥ 2 steps in `beyond` |
| tag.exam (rules ≥ 4) | `exam` = a real exam trap: `trap` {option, misconception, evidence}, a documented misconception the lesson does not already answer |
| distractor.tags (rules ≥ 6) | every wrong option of an `mcq`, `predict` or `odd` names its error in `whyTags`: a failure subtype of `src/contracts/errors/taxonomy.json` and/or a misconception of the chapter's `misconceptions` (Q4d) |
| exercise.restates (rules ≥ 4) | an exercise whose question and answer stand almost word for word in the lesson text before it is difficulty 1 and never `exam` |
| mix.think | recall ≤ 25 %, apply or higher ≥ 40 %, ≥ 3 critical-thinking exercises (analyze, evaluate, create) |
| mix.order (warning) | easier exercises first inside a section |
| lr.link, lr.facades, cats.facades | every exercise names `lr` and `think`; every learnable, and every point with a category, ≥ 2 exercises in ≥ 2 types |
| theory.tables | the theory has a `compare` matrix, a `summary` table and a `breakdown` table (kinds, sizes: CONTENT_SPEC Q2b) |
| source.questions, cite.present | every source question has an exercise citing it (`cite.sq`); every exercise keeps its origin in `cite` |
| self.contained | no text points at the source's structure ("Q2", "page 5", "the source says") |
| explain.depth, mcq.why | explanations ≥ 2 sentences; a why for every option |
| trivial.answer, trivial.longest (warning) | the answer is not in the question, nor by far the longest option (the longest-option warning skips exercises of the sources, `cite.sq`, which keep their options) |
| review.done | the blind re-solve and the rubric are done |
| leak.same, leak.position (errors for packs built since LEAKS.since); leak.* (warnings) | no answer leaks: no option twice, no "all of the above", the key not marked by its length, care, numbers, terms or words of the question or the lesson, word banks with extra words, no key written in another question (docs/ANSWER_LEAKS.md); the bots beat chance by at most 7 points (`leak.bots`: an error for new packs, checked by make_pack.py before the package is written and again at upload) |
| example.restated (warning) | no exercise points at a lesson's example ("the example above"); it writes the example out and asks a question that needs thinking (CONTENT_SPEC Q5b) |
| figure.explained (warning) | every `figure` / `diagram` is explained in detail right after it: what it shows, how to read it, what it teaches (Q7b) |
| sequence.arrows (warning) | an `img_sequence` names why tracing teaches on that picture in `map.sequenceWhy`; on a diagram whose arrows show the order it rarely does (Q5c) |
| visual.cue, visual.layout, visual.masked-cue, visual.swap (Q5d) | the picture decides every answer: each answer names its cue (`cues`), the visible thing that leads to it and to no other; every picture with placement exercises says its `layout` (on an `arbitrary` one the cues name visible parts); a cue's parts stay visible; no two answers share a cue (the swap test); errors from `authoring.rules` 5 |
| visual.derived, plot.axes (Q5d) | a variant picture made for exercises is a changed copy with `derivedFrom`, `derivedWhy` and the original's credit and licence (the original unchanged); a graph states the title and unit of both axes (`axes`) |
| visual.blind (Q5d) | every picture exercise solved from its picture as the learner sees it (`scripts/visual_render.js`), recorded in `review/chNN.json` `visual`; what the picture did not decide is rewritten or given a variant and marked `fixed` |
| visual.tap-size (warning) | an answer region of a tap is ≥ 20 px at 320 px |
| pack.animations (Q12) | ≥ 1 `animation` block per chapter, explained right after it by a `p` / `list` / `callout` of ≥ 200 characters (docs/MULTIMEDIA.md §4); errors for packs built since 2026-12-16 |
| pack.mediaSearch (Q12) | every chapter records its search for videos in `map.mediaSearch` (queries, verdict `used` / `none`, why ≥ 30 characters, the ids kept and shown; docs/MULTIMEDIA.md §5); errors for packs built since 2026-12-16 |

**Sizes are a mild suggestion only — never an error or a warning.** About 2 facades per learnable make the core set,
plus a reserve without a cap. 40–70 learnables per node give ~80–140 core exercises and 160–280 in all; above ~180 in the
core, think about splitting the node.

## 4b. Languages: translations and 文A bridges (every new pack)

`src/features/content/domain/rules.ts` → `LANGUAGES` (`NoemaCore.content.LANGS`; the Python tools read it through the bridge: `noema_core.rules()`). Every pack with
`subject.authoring.rules` ≥ 2 ends its flow with:

| Pack language | Full translations | 文A bridges (every pair: language read → native) |
| --- | --- | --- |
| en | el, ru, de, fr | en→el/ru/ar/de/fr · el→en/ru/ar/de/fr · ru→en/el/ar/de/fr · de→en/el/ru/ar/fr · fr→en/el/ru/ar/de (25) |
| el | en, ru, de, fr | el→en/ru/ar/de/fr · and from each translation into the other five (25) |
| ru | en, el, de, fr | ru→en/el/ar/de/fr · and from each translation into the other five (25) |
| de | en, el, ru, fr | de→en/el/ru/ar/fr · and from each translation into the other five (25) |
| fr | en, el, ru, de | fr→en/el/ru/ar/de · and from each translation into the other five (25) |
| ar | en, el, ru, de, fr | ar→en/el/ru/de/fr · and from each translation into the other five (30) |
| any other | en, el, ru, de, fr | into en, el, ru, ar, de, fr · and from each translation into the other five (31) |

The order matters: **translations first, then the bridges** — a translation's bridges are made from its words
(`bridge.py … --from <locale>`, docs/BRIDGE.md §2.4), and the check refuses a bridge from a translation that is not saved.

- **A translation** is the whole pack in that language — every chapter with only the words changed (terms in brackets
  too): same ids, sections, blocks, exercises, cards, playbooks, answers and code — **and the subject's name**: its title,
  app title, description, search examples, hero and tutor (`subject.i18n.<locale>`; the translation file carries it as
  `"subject"`, so the pack's card, title and tagline are in that language) (`checkTranslation` of the content checks, `validate.py --source`). Each is its own file
  (`noema-translation`, `<id>.tr.<locale>.json`; docs/i18n.md §10), so a learner downloads only their language. The
  connector stores it beside the pack (`packs/<id>.tr.<locale>.json`), the library as `tr.<locale>.js`; shared and
  public copies carry their translations inline.
- **A bridge** is one pair (docs/BRIDGE.md §2.4) and covers ≥ 90 % of the content words of the text it is read with and
  ≥ 80 % of the everyday ones (band 1, and every word no entry covers yet), because learners may be at A2/B1
  (`bridge.py require` checks every pair; `noema_save_bridge` takes `source` for a translation's bridge).
- **A Roadmap's own words** (its title and goal; each step's title, summary, learning goals, domains and every chapter's
  title, teaching goals and coverage — everything the step's panel shows) are translated into the same languages as its
  packs (`c.i18n`, docs/CURRICULUM.md §10): the whole map right after it is made, then each step's goals, domains and
  chapters together with that step's pack translations — `noema_save_roadmap_translation`;
  `noema_create_roadmap`, `noema_finish_upload` and `noema_save_translation` list exactly what is still untranslated.
- Checked at the end of the flow, never on the first upload: `noema_finish_upload` lists what is still missing.
- The Gemini generator translates every chapter into the same languages (`src/features/packgen`, step 3b).

## 5. Tests

- `tests/pack_rules.js`: the checker gives the golden messages on the same chapters; `validate.py` through the bridge; strictness; the
  connector's refusal.
- `tests/pipelines.py`: every flow and step is consistent, every command exists, `detect`, flow 4 end to end in a
  temporary folder with the scripts as the skill ships them, and a blocked upload (`defer`, `next`, `pending`).
- `tests/connector.js`: `noema_pipeline`, and the refusal of a new pack without the rules.
