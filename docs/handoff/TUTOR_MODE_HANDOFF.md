# Handoff — tutor mode, round 2 (paused 2026-12-16 19:16 UTC)

> **Status 2026-12-16 (later): finished.** Every pending item below is done on this branch and in its pull request into
> `main`; this file is kept as the record of the round.

Branch: `claude/project-thread-ot8xa3` (restarted from `main` after PR #96 merged). Nothing of this round is merged yet.
Read first: `README.md`, `docs/TUTOR_MODE.md` (the design of tutor mode), `docs/CLAUDE_CONNECTOR.md` §E, and
`skill/noema-tutor/SKILL.md` (the tutor's rules). Ignore `CLAUDE.md`'s language rules: they are for language courses only.

## Context

noema-academy is a study app. Its MCP connector (`src/connector`, a Netlify function at `/mcp`) lets a learner's own LLM chat
(Claude, etc.) act on their account. **Tutor mode** (PR #96, merged) turns that chat into a tutor: a mandatory opening
questionnaire → a learner profile → a session with a concept plan → every teaching reply ends with ≥ 3 hard exercises,
checked by `noema_tutor_turn` before the reply is sent, graded later against hidden solutions stored on the server.
Code: `src/connector/services/tutor.ts` (pure rules), `tutorstore.ts` (kv rows `a:tutor:*`), `tutorplan.ts` (paywall
switch), tools `src/connector/tools/tutor_*.ts`, tests `src/connector/tools/tutor.test.ts`. The owner (Xristoforos)
tunes the rules in rounds with real sessions (`docs/TUTOR_MODE.md` §6).

## The owner's requests of this round (verbatim intent)

1. **Turn off the answer-leak checks in CI until told to turn them back on.** The library's Databricks pack fails the
   no-knowledge bot gate since `LEAKS.since` (2026-12-16), so every CI run's "skill round trip" step fails.
2. **Exercises never need typing.** An exercise that would need a typed answer gets a "reveal" button: the learner thinks
   the answer in their head, reveals the model answer as clickable bullets, and honestly clicks the bullets they had.
   Socratic guiding questions should also avoid typing where possible (not enforced) — the owner asked for ideas.
3. **The first teaching reply shows** an exhaustive ontology graph of the domain and all its entities, a knowledge graph
   of how they interconnect (explained), a mind map, and a quick introduction + summary of what later turns explain.

4. **Socratic without typing — the owner's design (2026-12-16 19:33 UTC, binding):** when the method is Socratic, the
   agent asks whether the learner wants to **type / dictate** their answers to guiding questions or **click on options**
   (this is the questionnaire's `answering` question; make sure it is asked whenever method = socratic). With "click on
   options", every guiding question runs like this:
   1. the learner first takes time to **think and predict** (the agent says so and waits for a tap);
   2. they click **Reveal** — which does NOT show the answer, but **2–5 options that all sound plausible** (the right one
      and the tempting wrong ones, built from real misconceptions);
   3. they click one option and then, **mandatorily**, their **confidence** (sure / unsure / guessing);
   4. the agent then discusses the correct answer (why it is right, why the chosen one is or is not, what the confidence
      says — confidently wrong is the strongest signal and goes to review) and the Socratic elicitation continues.
   Implement it in the skill (§3 loop, method Socratic) and in `profileRules` (`answering: taps`), and record each such
   step's choice + confidence (e.g. a `confidence` field on grades of `choice` items, mastery weighting confidently-wrong
   as a misconception due for review at the next turn).

## Done (uncommitted work committed with this handoff; `npx tsc -p tsconfig.json --noEmit` passes)

* **Request 1:** `LEAKS.enforced: false` in `src/features/content/domain/leak_rules.ts`; `leakGate` in `leaks.ts`
  (`leaksHard` returns false when off → every leak error, deterministic checks and bots, is a warning). The gate's own
  unit tests turn it on for themselves (`leakGate.enforced = true` at the top of `leaks.test.ts` and `bots.test.ts`), and a
  new test asserts the switch is off. To re-enable: set `enforced: true` and update that test. These two test files pass.
* **Request 2 (server side, in `services/tutor.ts`):** `Exercise.answer_mode` = `reveal` | `choice` (+ `options`,
  `correct` 1-based); `checkTurn` refuses a prompt that asks to type (`TYPE_RE`), rubric > 6 points or > 220 chars a point,
  a choice exercise without 3–6 distinct options / valid `correct` / a `trap`. `Grade.checked` (rubric points ticked) and
  `Grade.picked` (options tapped) + `resolveGrade()` compute the verdict and the misconception from the taps. New
  questionnaire question `answering` (taps / voice / typing, for guiding questions), with profile rules.
  `TUTOR_VERSION` → `tutor-2026.12.16-r2`.
* **Request 3 (server side):** `DomainMap` (root, entities with kind + def, relations with type + why), `checkDomainMap()`
  (exhaustive: ≥ max(15, plan + 5) entities, every plan concept an entity, every entity related, connected to the root),
  `domainDiagrams()` → Mermaid ontology (is_a / part_of / instance_of), knowledge graph (all relations), mind map, and a
  text outline; `mapStatus()` colours mastery. `noema_tutor_session` `start` now **requires** `ontology` and returns the
  pictures + the first-reply instructions; new action `maps`; `plan_add` adds new concepts to the map.

## Pending (in order)

1. `src/connector/tools/tutor_turn.ts`: before `checkTurn`, load the graded exercises (`getExercises` from
   `tutorstore.ts`, turns from the ids `e<turn>.<n>`) and map every grade through `resolveGrade`; add `checked` / `picked`
   (integer arrays) to the `grades` item schema, `answer_mode` (enum), `options`, `correct` to the `exercises` item schema;
   make the verdict optional when taps are given (the schema's enum still applies when present); update the description
   ("the learner never types: reveal + tick, or tap").
2. `src/connector/tools/tutor.test.ts`: every `ex()` helper needs `answer_mode: 'reveal'`; `ANSWERS` needs `answering`;
   every `start` call needs an `ontology` (write a ≥ 15-entity fixture whose ids include the plan's); add tests: a typing
   prompt refused, a choice exercise graded from `picked`, a reveal graded from `checked` (all ticked ✅, half 🟡, fewer
   ❌ with "missed: …"), the refused ontology (too small, unlinked entity, disconnected), `maps`, `plan_add` growing the map.
3. Regenerate the contract: `src/contracts/schemas/noema.mcp-tools.v1.schema.json` `$defs` must equal each tool's
   `{description, ...inputSchema}` in `TOOLS` order (`src/connector/tools/tools.test.ts` checks). A generator like
   `/tmp/w/gen.mts` in the old session: load `TOOLS`, rewrite the `noema_tutor_*` defs, then `npx prettier --write` the
   file. If `contracts.js` / `harness.js` grow past their budgets, raise them in `tools/esbuild.mjs` with a comment.
4. Request 4 above (Socratic by taps: think → Reveal → plausible options → pick + mandatory confidence → discussion):
   `resolveGrade` / `Grade.confidence` (`sure` | `unsure` | `guessing`, required with `picked` in Socratic steps), the turn
   tool's schema, tests, and the skill text.
5. `skill/noema-tutor/SKILL.md` (bump its version comment to r2): rule 2 — exercises answered without typing; §3 the reply
   format: each exercise ends with **Reveal** (or its options); how to present the reveal — preferably an interactive
   widget/artifact whose buttons send the taps back as a message (e.g. `e3.1 ✓1 ✓3` or `e3.2 → B`) where the app supports
   it; otherwise the learner sends the short token `reveal e3.1`, the tutor shows the model answer and the rubric points
   numbered, and the learner sends the numbers they honestly had (`e3.1 ✓1 ✓3`); grade with `checked` / `picked`. §4
   exercise craft for reveal (atomic, checkable rubric points) and choice (distractors are real misconceptions; still
   hard). Socratic without typing: guiding questions as 2–5 tappable options (candidate next steps / hypotheses incl. the
   tempting wrong ones) + "🤔 not sure"; predict-then-reveal; confidence taps (sure / unsure / guessing); voice where the
   app has it. §2 the first teaching reply: intro, ontology + explanation, knowledge graph + relations explained, mind map
   (or outline), summary of the path, then the first concept and exercises. Build the ontology from the sources at
   planning time (§2 step 3).
6. `docs/TUTOR_MODE.md`: §2 add the `answering` question (17 questions now); §3 the no-typing rules and grading from taps;
   new section on the domain map and the first reply; the log of rounds: round 1 → r2 with these changes; the ideas for
   Socratic without typing. `docs/ANSWER_LEAKS.md`: one line that the gate is switched off (`LEAKS.enforced`) since
   2026-12-16 at the owner's request.
7. `npx prettier --write src`, `npm run check` (all must pass), then `python3 tools/build.py site` to confirm the bundles and
   the connector build (the leak gate off, the CI "skill round trip" step should pass locally too:
   unpack `library/subjects/databricks/pack.json` and `make_pack.py` it with the built skill zip).
8. Commit, push, open a PR against `main` (body: the attribution lines the session requires, what changed, tests), assign
   `AnrPg`. Then rebuild the standalone skill zip (`tools/plugins.py` `build_tutor_skill`) into
   `/mnt/project-files/tutor/noema-tutor-skill-r2.zip` for the owner's next tuning round, and reply to the owner with the
   PR link, the ideas for Socratic without typing, and what to try in round 2.
