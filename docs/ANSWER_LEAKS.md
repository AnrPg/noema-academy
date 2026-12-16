# Answer leaks — the exercise quality engine that stops a question from giving its answer away

Adapted from the Lil Greekling contract (its §8 Quality Assurance Engine, §9 Adversarial QA, §10 self-containment, §11
evaluators) for noema-lite, where **Claude (or Gemini) writes most exercises**. The baseline is kept: every one of the 120
checks Q01–Q120 and every one of the 25 bots is listed below with how noema-lite meets it. What changes is _who_ checks:

1. **Deterministic first** (`src/features/content/domain/leaks.ts`, word lists in `leak_rules.ts`): cheap, exact, never
   hallucinates. Runs in every pack check (`checkPack`: make_pack.py, the pipeline's gates, `noema_check_pack`, every upload)
   and the deep audit.
2. **Statistics second** (`bots.ts`): 25 examinees with no knowledge of the subject, plain algorithms with no LLM, take the
   whole bank; a bot that beats chance by more than 7 percentage points means the bank leaks. Plus a classifier of form
   features trained on the other chapters and tested on an unseen one. In the deep audit (`noema_quality_audit`, `audit.py`).
3. **The LLM last, and only where it is needed**: the blind reviewer (CONTENT_SPEC.md Q8, `review/chNN.json`) reads the
   questions the bots flag first (the audit lists them), with the checks no program can judge (marked **LLM** below:
   tone, plausibility, a second right answer, grammar agreement…). It never re-checks what a rule already proved.

No step needs a person. Serious, exact violations block a new pack; statistical findings ask for an automatic revision;
older content is checked gradually and never disappears (§6).

Legend of the _noema-lite_ column: **D** a deterministic rule (its id), **S** a bot or bank statistic, **UI** guaranteed
by the app's code (named), **LLM** the blind reviewer's rubric, **N/A** does not apply (why), **Later** not built yet
(the follow-up).

## 1. What the first run found

The shipped Databricks pack (13 chapters, 967 choice questions, made before these checks) through the bots:

| Bot                                          |       Right | Chance |   Advantage |
| -------------------------------------------- | ----------: | -----: | ----------: |
| Longest Bot                                  |        79 % |   29 % |  **+50 pp** |
| Form classifier (unseen chapters)            |        79 % |   29 % |  **+50 pp** |
| Combined Heuristic Bot                       |        68 % |   29 % |      +39 pp |
| Always Error Bot (true/false always "false") |        79 % |   50 % |      +29 pp |
| Verbose Bot                                  |        54 % |   29 % |      +26 pp |
| Textbook Bot                                 |        48 % |   29 % |      +20 pp |
| Technical Bot / Keyword Bot                  | 41 % / 37 % |   29 % | +12 / +8 pp |

The same leak Lil Greekling found (the right option is the longest), and a second one: four true/false statements in five
are false. The writer also puts the key first 60 % of the time; the app shuffles the options, so that one does not reach the
learner. The deterministic rules flag 820 places (all warnings: the pack predates the rules).

## 2. The checks of one question — language and style (Q01–Q20)

| ID  | Check                                               | noema-lite                                                                                               |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Q01 | The key is systematically the longest               | D `leak.longest` (>= 1.5 × every other) · S Longest Bot                                                  |
| Q02 | … the shortest                                      | D `leak.shortest` (<= 0.6 × every other) · S Shortest Bot                                                |
| Q03 | … has more sentences                                | D `leak.sentences` · S Verbose Bot                                                                       |
| Q04 | … has more explanation                              | D `leak.sentences` (a dash, colon or "because" only in the key) · LLM                                    |
| Q05 | … has more technical terms                          | D `leak.terms` (the map's concepts, code, acronyms) · S Technical Bot                                    |
| Q06 | … a more formal register                            | LLM                                                                                                      |
| Q07 | … noticeably better grammar                         | LLM                                                                                                      |
| Q08 | … the only one spelled or accented correctly        | LLM · Later: a Greek accent checker (lil-greekling has one)                                              |
| Q09 | … the only one with careful hedges                  | D `leak.hedge` · S Cautious Bot                                                                          |
| Q10 | The wrong ones overuse "always" / "never"           | D `leak.hedge` · S Absolute Avoider                                                                      |
| Q11 | The key says "depends", "may" more often            | S Cautious Bot                                                                                           |
| Q12 | The key repeats words of the question               | D `leak.stem` · S Keyword Bot                                                                            |
| Q13 | The key copies a sentence of the lesson             | D `leak.textbook` (a run of >= 6 words) · S Textbook Bot                                                 |
| Q14 | Only the key agrees grammatically with the question | LLM                                                                                                      |
| Q15 | Different punctuation                               | D `leak.unique` (a final full stop only in the key)                                                      |
| Q16 | Only the key has parentheses or examples            | D `leak.unique`                                                                                          |
| Q17 | Only the key has numbers, percentages or names      | D `leak.unique` (numbers, code spans) · S Numeric Bot · names: LLM (a capital-letter rule was too noisy) |
| Q18 | Different person or tense                           | LLM                                                                                                      |
| Q19 | More positive or supportive wording                 | S Positive Bot · LLM                                                                                     |
| Q20 | Only the key names the lesson's goal                | LLM                                                                                                      |

The word lists (hedges, absolutes, positive and balanced wording, "cannot be determined", "all of the above") exist for
English, Greek, Russian, German and French, the languages every pack is translated into. A pack in another language is
measured on its form alone (lengths, numbers, punctuation, overlaps).

## 3. The checks of one question — logic of the options (Q21–Q38)

| ID  | Check                                                    | noema-lite                                                                |
| --- | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| Q21 | Every distractor stands for a plausible misconception    | D `mcq.why` (every option has its why) · LLM                              |
| Q22 | No absurd or irrelevant options                          | LLM                                                                       |
| Q23 | No two options that say the same                         | D `leak.same` (**error**), `leak.near` (>= 85 % shared words)             |
| Q24 | No second equally right answer                           | the blind solve (Q8) · LLM                                                |
| Q25 | The key does not follow from comparing the options alone | LLM: the options-only pass (§5)                                           |
| Q26 | No option that is a subset of another                    | D `leak.subset`                                                           |
| Q27 | No mutually exclusive pairs that narrow the field        | LLM                                                                       |
| Q28 | No predictable "all of the above"                        | D `leak.position` (**error**: the app shuffles, so "above" means nothing) |
| Q29 | No predictable "none of the above"                       | D `leak.position` (**error**, same reason)                                |
| Q30 | The key is not systematically the most moderate          | S Balanced Bot, Cautious Bot                                              |
| Q31 | All options at one level of abstraction                  | LLM                                                                       |
| Q32 | All options answer the same question                     | LLM                                                                       |
| Q33 | Every reading of the question is graded fairly           | the blind solve · LLM                                                     |
| Q34 | No unstated preference of the writer needed              | LLM                                                                       |
| Q35 | "Not enough data" is sometimes the key, sometimes not    | S (the audit counts it both ways)                                         |
| Q36 | Scientific uncertainty stated accurately                 | LLM                                                                       |
| Q37 | A priority question states its criterion                 | LLM                                                                       |
| Q38 | Wrong options stay attractive to partial knowledge       | LLM · S (a bank the bots pass has unattractive distractors)               |

## 4. Place, order, presentation (Q39–Q54)

| ID      | Check                                                                    | noema-lite                                                                                                                                                                                                                                                                                           |
| ------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q39     | The key's place is balanced                                              | UI: choices are shuffled each time they are shown (`exercise/basic.ts`, `thinking.ts`), except flaw reasons and tree nodes, shown as written · S First/Last/Middle Bots: on shuffled choices the writer's habit, never flagged; on the choices shown as written their own rows, flagged like any bot |
| Q40     | No predictable sequences                                                 | UI (shuffle) · S Pattern Bot (habit only)                                                                                                                                                                                                                                                            |
| Q41     | No fixed order after the shuffle                                         | UI · D `leak.position` (options that name places)                                                                                                                                                                                                                                                    |
| Q42–Q46 | Same colours, font, icons, animations, hover and focus before the answer | UI: every option is the same `opt` button until the answer is checked (`McqWidget`); `right` / `wrong` only after · Later: a Playwright check                                                                                                                                                        |
| Q47     | Nothing pre-selected                                                     | UI: the selection starts empty                                                                                                                                                                                                                                                                       |
| Q48     | Card heights and line wraps                                              | S: a card's height follows its text, so the Longest Bot measures it                                                                                                                                                                                                                                  |
| Q49     | Phones and small screens                                                 | Later: a Playwright layout check of the exercise types at 360 px                                                                                                                                                                                                                                     |
| Q50     | Only the key needs scrolling                                             | S (Longest Bot)                                                                                                                                                                                                                                                                                      |
| Q51     | No tooltip reveals it                                                    | UI: options carry no `title`                                                                                                                                                                                                                                                                         |
| Q52     | No accessibility label reveals it                                        | UI: no `aria-*` that differs by correctness                                                                                                                                                                                                                                                          |
| Q53     | Keyboard order                                                           | UI: the number keys follow the order on screen                                                                                                                                                                                                                                                       |
| Q54     | No timing that differs by correctness                                    | UI: nothing is timed per option                                                                                                                                                                                                                                                                      |

## 5. Mechanisms of interaction (Q55–Q72)

| ID      | Check                                                                  | noema-lite                                                                                                                                                                   |
| ------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q55     | Slots do not show the length of the answer                             | UI, **fixed here**: a typed blank's width came from its answer's length; every blank now has the same width and grows with what is typed                                     |
| Q56     | Shapes do not show where pieces fit                                    | N/A: no shaped pieces                                                                                                                                                        |
| Q57     | Pieces can go to wrong but legal places                                | UI: any item to any bucket, any chip to any blank                                                                                                                            |
| Q58     | No magnetic pull to the right place                                    | N/A: no snapping                                                                                                                                                             |
| Q59–Q60 | Right links do not lock early; wrong ones are not refused before Check | UI: graded only on Check                                                                                                                                                     |
| Q61     | The number of right options stays hidden                               | UI shows "select N" on multiple-response questions today · decision kept for now (it is part of how those questions are written); Select All / Select Half Bots measure them |
| Q62     | Bucket capacities do not reveal the answer                             | UI: no capacities shown                                                                                                                                                      |
| Q63     | A forced last match pair is not graded as recall                       | Later: `grade.ts` match counts it in the share                                                                                                                               |
| Q64     | The starting order is not near the solution                            | UI, **fixed here**: `unsolved()` — an order or match exercise never starts solved · Default Bot                                                                              |
| Q65     | Sorting does not start with groups formed                              | UI: buckets start empty                                                                                                                                                      |
| Q66–Q67 | Sliders do not start at, or centre on, the answer                      | Later: the activity checker (`sim` exercises with `task.params`)                                                                                                             |
| Q68     | The token bank has plausible extras                                    | D `leak.bank` (cloze bank, picture labels' distractors)                                                                                                                      |
| Q69–Q70 | Check is enabled by completeness, not correctness                      | UI: `grade.ts` answers `incomplete` before `graded`                                                                                                                          |
| Q71     | Undo works the same for right and wrong                                | UI                                                                                                                                                                           |
| Q72     | Help lines are about handling, not the answer                          | UI (fixed strings of the interface) · LLM for a pack's own hints                                                                                                             |

## 6. Pictures, sound, video (Q73–Q86)

| ID      | Check                                                           | noema-lite                                                              |
| ------- | --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Q73–Q74 | No outline or cursor change on the right hotspot                | UI (regions are drawn after the answer) · Later: Playwright check       |
| Q75     | The right part is not systematically central                    | S Centre Bot                                                            |
| Q76     | … not systematically the largest                                | S Largest Region Bot                                                    |
| Q77–Q79 | No quality difference, editing marks or isolation of the target | LLM (vision), on pictures the bots flag                                 |
| Q80–Q84 | Audio options, speakers, durations, auto-pause, waveforms       | N/A: subject packs have no audio options yet (the language courses: §9) |
| Q85     | Captions and alt texts do not answer the question               | LLM · Later: D on an alt text that contains a region's label            |
| Q86     | Region tolerance across resolutions                             | UI: regions are in picture coordinates (`grading/regions.ts`)           |

When a skill depends on sight or hearing, an accessible alternative may test a different skill: the review records it.

## 7. Between questions and stages (Q87–Q98)

| ID      | Check                                                        | noema-lite                                                                                                        |
| ------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Q87     | One question does not give the answer of another             | D `leak.cross` (a key of >= 4 words inside another question of the chapter: drills and the Mistakes gym mix them) |
| Q88     | Feedback does not reveal coming items                        | UI: `why` and `explain` appear only after the answer · LLM                                                        |
| Q89     | The reasoning is not shown before the decision               | UI                                                                                                                |
| Q90     | The next branch does not reveal correctness                  | N/A for single questions · tree and scenario show feedback per step by design                                     |
| Q91–Q92 | Session length and next difficulty do not betray performance | N/A: sessions are fixed sets                                                                                      |
| Q93–Q94 | Section titles, tags, breadcrumbs do not reveal it           | LLM (a section title naming the technique an exercise of mixed drills asks for)                                   |
| Q95     | Study links not shown early                                  | N/A                                                                                                               |
| Q96     | The same case not reused with a minimal change               | D `leak.twin` (>= 80 % of 3-word runs shared)                                                                     |
| Q97     | No reliance on memory of an earlier example                  | D `example.restated`, `self.contained` (Q5)                                                                       |
| Q98     | An earlier wrong answer does not make the next impossible    | LLM (scenario, tree)                                                                                              |

## 8. Technical protection (Q99–Q110)

noema-lite is a study app the learner owns: the pack is on their device, works offline, and there is no official attempt
to protect. So:

| ID                                | Check                                                            | noema-lite                                                                                                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q99, Q102, Q105, Q106, Q108, Q110 | Answers not in the browser, server-side grading, no free retries | N/A by design: grading is local (`grade.ts`) and a retry is learning, not cheating                                                                                                                        |
| Q100                              | Option ids do not encode correctness or place                    | UI: an option's `data-nf` (the problem-report locator) holds its place as written; the key is not marked, but writers put it first 60 % of the time · Later: make_pack.py shuffles the options as written |
| Q101                              | No revealing classes or attributes                               | UI: `right` / `wrong` only after Check                                                                                                                                                                    |
| Q103                              | No answers in client logs                                        | UI                                                                                                                                                                                                        |
| Q104                              | No revealing file names of pictures and sound                    | Later: D on a media id that contains the key's label                                                                                                                                                      |
| Q107                              | Changing the language keeps the attempt                          | UI: progress is shared between languages                                                                                                                                                                  |
| Q109                              | Agents get the same public version                               | the tutor (Gemini) grades free answers with the key, by design · Later: a guard that it does not state the key before the learner answers                                                                 |

## 9. Translations (Q111–Q120)

| ID   | Check                                                          | noema-lite                                                                                                                                |
| ---- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Q111 | The key stays right in every language                          | the translation check keeps the pack's answers (`translation.ts`) · LLM                                                                   |
| Q112 | Distractors keep their misconception                           | LLM                                                                                                                                       |
| Q113 | Translation adds explanation only to the key                   | D `leak.translation` (the key lengthened >= 1.35 × more than the others)                                                                  |
| Q114 | Grammatical endings do not reveal the key                      | LLM (gender and case agreement in el, ru, de, fr)                                                                                         |
| Q115 | Transliteration is not a hint                                  | LLM                                                                                                                                       |
| Q116 | Comparable demand in every language                            | S: one bank per language, the bots compared                                                                                               |
| Q117 | Switching language does not reveal a translation that is asked | N/A for subject packs · the language courses (`engine/langcore.js`) are out of scope here; a follow-up must follow docs/LANGUAGE_RULES.md |
| Q118 | Length and style measured per language                         | D and S: every check and bot runs per language                                                                                            |
| Q119 | Cultural references explained                                  | LLM                                                                                                                                       |
| Q120 | Media labels and instructions fully translated                 | the translation and pack checks (missing strings are errors)                                                                              |

## 10. Adversarial QA — the bots (bots.ts)

No LLM. Each takes every question of a bank (one bank per language) and is scored by the app's own grading:

| Bot                             | Strategy                                                                    | Where                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Random Bot                      | a random option — the baseline                                              | every choice                                                                                                              |
| Longest / Shortest Bot          | the longest / shortest option                                               | choices                                                                                                                   |
| First / Last / Middle Bot       | a fixed place as written                                                    | shuffled choices: the writer's habit, never flagged; flaw reasons and tree nodes (shown as written): flagged like any bot |
| Keyword Bot                     | the most words shared with the question                                     | choices                                                                                                                   |
| Textbook Bot                    | the longest run of words shared with the lesson                             | choices                                                                                                                   |
| Technical Bot                   | the most technical terms                                                    | choices                                                                                                                   |
| Cautious Bot                    | the most hedges                                                             | choices                                                                                                                   |
| Absolute Avoider                | the fewest absolutes                                                        | choices                                                                                                                   |
| Positive Bot                    | the most positive wording                                                   | choices                                                                                                                   |
| Verbose Bot                     | the most sentences, then connectives                                        | choices                                                                                                                   |
| Numeric Bot                     | the most numbers                                                            | choices                                                                                                                   |
| Balanced Bot                    | the most even-handed option, no absolutes, the median length                | choices                                                                                                                   |
| Pattern Bot                     | the place right most often so far                                           | choices (habit only)                                                                                                      |
| Select All / Select Half Bot    | every option / half of them                                                 | multiple response                                                                                                         |
| No Error Bot / Always Error Bot | always true / always false                                                  | true/false, case parts                                                                                                    |
| Centre Bot / Largest Region Bot | the part nearest the centre / the largest                                   | `img_hotspot`                                                                                                             |
| Default Bot                     | keep the starting order                                                     | order, match: guaranteed 0 by the app (Q64)                                                                               |
| Greedy Bot                      | at every step the shortest, cheapest-looking move; the path is graded whole | scenario, tree                                                                                                            |
| Combined Heuristic Bot          | the option most surface bots pick                                           | choices                                                                                                                   |

"Choices" are every place the learner picks among options: mcq, odd, predict and img_reveal with options, inquiry (the best
test), debate (the best counter), case parts, scenario steps, tree nodes, flaw reasons.

### 10.1 The measure

Chance is computed from the real grading: 1/n for one key among n options, 1/C(n, k) for a multiple response (the app says how
many to tick, so one set of that size), ½ for true/false, 1/regions for a hotspot, the product over the steps for a path (a tree is scored on its right path only: the other
nodes come only after a mistake). A bot that cannot tell options
apart (a tie) splits its pick evenly, so it gains nothing where the options do not differ in what it reads.

    advantage L(h) = P(h) − P(chance)        e.g. Longest Bot 0.79 − 0.29 = +50 pp

| Advantage over chance | Reading | What happens                                             |
| --------------------- | ------- | -------------------------------------------------------- |
| <= 3 pp               | low     | nothing                                                  |
| 3–7 pp                | watch   | shown in the audit                                       |
| 7–12 pp               | review  | ⚠ automatic revision: rewrite the questions it wins      |
| > 12 pp               | high    | ⚠ first priority; the pack can no longer be rated "high" |

A bot is flagged only with >= 20 items and when its one-sided z test stays significant at 5 % after Holm's correction over
all the bots of the bank (`leak_rules.ts` LEAKS.bands, minItems, alpha). A strongly _negative_ bot (the Shortest Bot at 7 %)
is the mirror of a positive one and is read through it.

### 10.2 The classifier of form

A logistic regression on 15 form features of each option against the others of its question (longest, shortest, length,
sentences, hedges, absolutes, positive words, numbers, parentheses, terms, overlap with the question and the lesson,
explanations, final stop, code), **trained on all chapters but one and tested on the one left out** (>= 40 questions in >= 2
chapters). If it finds the key of unseen chapters well above chance, the bank leaks in a combination no single rule names;
the audit prints the features it leans on (Databricks: length, longest, textbook).

## 11. The LLM layer — the blind reviewer, at the lowest cost

The blind solve already exists (every exercise answered without its key, Q8). It gains a leak pass, in this order:

1. Run the checks (`make_pack.py` / `pipeline.py`) and fix every `[leak.*]` they report. Then run `audit.py` (or
   `noema_quality_audit`): fix the questions the flagged bots win and run it again, until no bot is flagged.
2. Read **the suspects first**: the audit lists the questions three or more surface bots answer right.
3. **Options-only pass** (Q25) on the suspects: show the reviewer the options _without the question_. If it still picks
   the key with confidence, the options leak; rewrite them.
4. Then the LLM rubric on the suspects and a sample of the rest (the audit's judgement question on leaks): Q06, Q07, Q14,
   Q18–Q22, Q24, Q27, Q31–Q34, Q36–Q38, Q72, Q85, Q93, Q98, Q111–Q116, Q119.
5. Record it in `review/chNN.json`:

```json
"leaks": { "read": 48, "suspects": 12, "fixed": ["ch03-e044", "ch03-e051"], "notes": "e051: the key was the only hedged option" }
```

The reviewer never re-checks what a rule proved, so most of the cost goes to the questions the bots could not settle.

## 12. Self-containment (contract §10)

| Rule                                                                 | noema-lite                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10.1 Independent of the lesson text, the sources and other exercises | `self.contained` (no "Q2", pages, "the source"), `example.restated` (an exercise writes its example out) — CONTENT_SPEC Q5                                                                                                                                                                                           |
| 10.2 Independent of untaught knowledge; metadata per exercise        | the knowledge map: `lr` (the learnable = the main goal), `map.concepts` with `needs` (prerequisites), `map.known` (what it uses from earlier), Q0 (nothing used before it is taught); the misconception of each distractor is its `why` · Later: a screen with the table of a chapter's exercises and their metadata |
| 10.3 Every main goal has its own evidence                            | `lr.facades`, `cats.facades` (>= 2 exercises in >= 2 types per learnable)                                                                                                                                                                                                                                            |
| 10.4 Blind assessment in advanced exercises                          | LLM (Q93) · Later: hide the section title in boss battles and mixed drills                                                                                                                                                                                                                                           |

## 13. The seven evaluators (contract §11)

The app's grading (`src/features/study/domain/grading/grade.ts`) already covers them without an LLM:

| Evaluator          | In noema-lite                                                      |
| ------------------ | ------------------------------------------------------------------ |
| Answer Key         | mcq, odd, tf, calc (with tolerance), cloze (alternatives), predict |
| Set                | multiple response, spotbug, img_select, img_drag                   |
| Graph              | order, match; the graph engine in activities                       |
| Constraint         | `sim` exercises graded by the activity's checks                    |
| Rule               | inquiry (scores), flaw (lines + reason), debate                    |
| Spatial & Temporal | img_hotspot / img_sequence regions, the timeline engine            |
| State Transition   | scenario, tree (paths and mistakes)                                |

Variants from checked templates (level × goal × difficulty × …) are not needed where Claude writes the exercises; the
deterministic checks and the bots hold every generated exercise to the same bar instead.

## 14. Levels and rollout (contract ΣΤ)

> **Switched off since 2026-12-16, at the owner's request** (`LEAKS.enforced: false` in
> `src/features/content/domain/leak_rules.ts`): until the owner turns it back on, every leak error — the deterministic
> checks and the bots — is reported as a warning, so no pack is refused for leaks and CI's "skill round trip" passes. The
> gate's own unit tests switch it on for themselves (`leakGate.enforced = true`). To turn it back on: `enforced: true`, and
> update the test that asserts the switch is off.

- **Errors** (refused at upload): `leak.same` and `leak.position` — exact, with no false alarm in the Databricks pack — for
  packs built since `LEAKS.since` by Claude or Gemini or through the connector.
- **Warnings**: every other rule, every pack; older packs get every rule as a warning, so no bank disappears.
- **The bots are a gate** (`leak.bots`): a bot with no knowledge that beats chance by more than 7 points (significant after
  Holm, >= 20 questions) is an error for those same new packs, a warning for older ones. The message names the bot and the
  questions it wins; the agent rewrites them. A high classifier alone keeps the audit from rating the pack "high". No step
  needs a person.
- **Checked once, before the package leaves the sandbox.** `make_pack.py` runs the upload's own check (`checkPack` with
  `requireQuality`, `checkTranslation` for each translation file: the same code as `noema_finish_upload`) on the finished
  pack before it writes anything, and refuses on any leak error. The upload checks again, because it cannot trust a file it
  did not check, but a package that left the sandbox passes, so the learner's storage serves the pack once instead of once
  per rejected attempt (Supabase egress). `make_pack.py` also prints any other error the upload would give (`UPLOAD WILL
  REFUSE`), so it is fixed before the upload too. `noema_check_pack` is not needed before an upload.

## 15. Where it lives

| What                                               | Where                                                                                                                                                                                                                              |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The rules as data (levels, thresholds, word lists) | `src/features/content/domain/leak_rules.ts` (also in `PACK_RULES.leaks`)                                                                                                                                                           |
| The deterministic checks                           | `src/features/content/domain/leaks.ts` → `checkPack`                                                                                                                                                                               |
| The bots and the classifier                        | `src/features/content/domain/bots.ts` → the deep audit                                                                                                                                                                             |
| Toolkit                                            | `noema_core.check_leaks(pack)`, `noema_core.leak_bots(pack)` (ops `leaks.check`, `leaks.bots`); `make_pack.py` runs the checks on the pack and its translations before it writes it; `audit.py` prints the bots                    |
| Translation files                                  | `checkTranslation(file, pack)` runs the checks in the file's language and against the pack (Q113), so a translation uploaded on its own is held to them too; the audit of a stored pack names the translation files it did not run |
| UI fixes                                           | `src/features/study/ui/dom.ts` `unsolved()`, the cloze blank in `exercise/basic.ts`                                                                                                                                                |
| Tests                                              | `leaks.test.ts`, `bots.test.ts`, `study/ui/dom.test.ts`                                                                                                                                                                            |
