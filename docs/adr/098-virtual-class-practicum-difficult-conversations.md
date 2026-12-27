# ADR 098 · Teacher training: a virtual class, a virtual practicum and difficult conversations

* **Status:** accepted (2026-12-26); plan task TD1-SIM of phase 6 (docs/plan/INSTITUTIONS_PLAN.md, code Τ2; context C18;
  pattern Simulation), part 1: the advanced simulations. The locked text of Τ2: a virtual practicum of 12 virtual weeks
  with three virtual learners, each with a history, memory, hidden information and their own cognitive model, whose
  consequences appear with a delay; a virtual class of 20–25 learners for school teachers (classroom management,
  differentiation, group work and noise); difficult conversations with a parent, a discouraged learner or a colleague;
  every simulation's state deterministic, an LLM at most giving the characters natural speech so the result is graded
  fairly.
* **See:** ADR 062 (rehearsals, simulations from a seed, the engines as plugins of kind `simulation`, storage, privacy,
  the switch), 063 (diagnostic competence and suggestions), 055 (the pedagogy catalogue), 020 (plugin kinds)

## Context

Phase 3 built short simulations: `dialogue@1` (a few beats, one move each) and `diagnosis@1` (one virtual learner with a
hidden misconception). They train single moves. Τ2 asks for longer practice whose effects build up and come late: a whole
class in a lesson, and a term with a few learners. The rules of ADR 062 stay: a run is its scenario, its seed and its
actions; nothing of an engine's state is stored; the same seed and actions replay byte for byte; training is the
teacher's own; events carry ids only.

## Decision

- **Two new engines, plugins of kind `simulation`** (`src/engines/teaching/classroom.ts`, `practicum.ts`; manifests
  like the others in `index.ts`), behind the same `SimulationEngine` contract and the same operations
  (`tdev.start_simulation`, `tdev.act`, `tdev.get_simulation_view`, `tdev.complete_episode`, `tdev.replay`). No new
  operation, event, table or port method. `ENGINE_IDS` (`src/contracts/tdev.ts`) has four engines; the table's list of
  engines grows by `cloud/sql/institutions/063_tdev_sim.sql` (the union of what is there and the new ids, so it runs in
  any order and again; `tests/rls_isolation.py` checks the table accepts every id of `ENGINE_IDS`). Every draw comes from
  a mulberry32 stream of the seed named by its part (`streamOf(seed, "<purpose>:<segment or week>:<seat or learner>")`),
  so a draw never depends on the order others are made in; no clock, no `Math.random` (`tests/simulation_seed.js` checks
  the engines' sources and `src/kernel/memory.ts`).
- **`classroom@1`, a virtual class.** The seed picks the size (the scenario's 20 … 25) and, per learner, the hidden
  traits: prior knowledge (`even` or `mixed` spread), pace, attention, shyness, one misconception of the scenario's
  library or none (by its share), a need (`reading` support or `focus`, by share) and whether they chat with the
  neighbour they share a pair with (`chatty` percent of pairs). Learners sit at tables of four (`t1` …), seats `s01` ….
  A lesson is 6 … 10 segments; each segment the teacher picks one move of the scenario's menu. The engine knows fourteen
  kinds (`CLASSROOM_MOVE_KINDS`): explain, think–pair–share, cold call (a learner), mini-whiteboards, groups without roles,
  groups with roles, tiered tasks, individual practice, practice with an extension task, reteaching, proximity (a
  table), a quiet non-verbal signal (a learner), a public reprimand (a learner) and a reset routine; the scenario names
  and words its moves. A targeted move is written `<move>--<seat or table>` (`cold-call--s07`, `proximity--t3`;
  `TARGET_SEPARATOR`), which the existing `choice` pattern accepts. Dynamics: learning grows for the learners on task by
  the move, their pace and how the task fits them (a reading task without support, a task far above them, or done early
  with nothing more to do); drift off task grows with low attention, a loud room, teacher talk in a row, a chatting
  neighbour or tablemates off task (so it spreads), and finishing early; the noise follows the learners off task and the
  moves; a misconception is invisible until a check (mini-whiteboards, a cold call) shows it, only a visible one is put
  right on purpose by reteaching (or tiers set after a check), and one never surfaced shows at the exit ticket at the end
  — the delayed effect of a skipped check. A management move happens while the class goes on with its activity. The
  **view** shows the room as a teacher sees it (each seat on or off task, a hand up, talking, the answer on a whiteboard
  after a check or a cold call, the noise and its band), the segment and the menu, and the visible effects of the last
  move; never a hidden trait. The **debrief** reveals every learner and explains each segment's effects by code, each with
  the catalogue terms that explain it (`EFFECT_TERMS`), with the exit ticket.
- **`practicum@1`, a virtual practicum.** 12 weeks, three learners of the scenario (name, history, usual minutes a week,
  the material's difficulty for them) and their hidden information (`shifts`: weeks with little time — the seed picks
  which; `anxiety`: bare right/wrong marks on a retrieval week make them do worse and avoid the next week's work;
  `misconception`: the units learnt while they hold it go wrong and they keep making the same error), each held with the
  scenario's chance by the seed, found only by asking the check-in question of its kind. **Memory reuses the app's own
  learner model**: every unit a learner learns is an FSRS-6 memory (`src/kernel/memory.ts`, the formulas the study
  scheduler uses — moved to the kernel so the engines may import them; `src/features/study/domain/fsrs.ts` takes them from
  there): stability and difficulty, recall falling with the days between weeks along FSRS's power curve, moved by each
  review; a lapse is relearnt in the lesson when the feedback says what was wrong. **One week is one action**: a plan per
  learner, three letters each — content (`n` new, `r` retrieval of the last two weeks, `s` spaced review of the weakest
  units, `x` rest), feedback (`e` elaborated, `c` corrective, `v` verification only, `o` none, with `x` only) and the
  question (0 none, 1 … 9) — joined by `-` in the scenario's order (`ne1-rc0-xo0`; `PRACTICUM_PLAN_PATTERN`). So 12 weeks
  take 12 actions and `MAX_ACTIONS` keeps its meaning: at most 40 actions of whatever kind the engine takes. A plan costs
  the learner minutes (`LOAD`); over their week's time the homework is partly or not done. Consequences come late: each
  week from the third a quick retention check asks each learner about the unit of two weeks before. The **view** shows the
  week, each learner's history, usual minutes, units learnt, what was found by asking and a log of each week (plan, load,
  homework, the check, the answer to the question, visible notes); never a model, a shift week or a recall before it is
  found. The **debrief** shows each learner's model, hidden information (found when, used or not), every unit's recall at
  the end and every week with its capacity and notes, each note with its catalogue terms (`NOTE_TERMS`).
- **Criteria and scores.** `classroom@1`: learning (the mean understanding shown at the exit ticket, 0 for a learner who
  still holds a misconception), time on task (the share on task, segment by segment), fairness of participation (half the
  share of learners who took a visible part, half one minus the Gini coefficient of their turns: a spread, never a
  ranking of learners), climate. `practicum@1`: retention (mean recall of the units two weeks after the last lesson),
  progress (the share of the course's units learnt), hidden information found and used (half for finding each fact by
  asking, half for acting on it: no overload in the weeks of little time after it was found, no bare marks on a retrieval
  week after test anxiety was found, the misconception put right by elaborated feedback once found; left out when the seed
  gave no hidden fact) and workload balance (the share of learner-weeks whose load fits their time and is not idle). Each
  raw value is a share 0 … 1; **the score is where it lies between the worst and the best of the engine's reference plays
  of the same seed** (`src/engines/teaching/reference.ts`: 0 at or below the worst, 10 000 at or above the best, the span
  at least 0.05), the total their mean. The reference plays are fixed policies: for a class a lecture (whole-class
  explanation every segment), free group work every segment, and a reference teacher that reads the room as the view
  shows it (a reset when loud, proximity or a quiet signal when a fifth is off task, a check, reteaching what the boards
  showed, tiers after a check, cold calls to the quietest, roles when calm); for a practicum only new material with bare
  marks, only retrieval, and a reference tutor (new, retrieval, new, spaced review in turn, elaborated feedback, one
  question a week, acting on what it hears). Scoring against plays of the same seed makes a hard class make hard
  references too: the score says how the teacher did with these learners, not how lucky the draw was. The debrief gives
  per criterion the raw value, the worst, the best and the score, and each reference's raw values. As in ADR 062, a
  criterion scores the run, never the teacher.
- **Difficult conversations are `dialogue@1` scenarios** (`upset-parent-grade`, `discouraged-learner`,
  `colleague-disagrees`), each with its own criteria (listening, clarity, partnership; belief, honesty, a doable step;
  respect, evidence, a shared decision) and catalogue terms. The characters' lines are **authored text** in the five
  languages, and no LLM is called: the locked rule allows an LLM only to give the characters natural speech, and with
  authored lines every run of a seed says the same, so the grading stays fair and checkable and nothing is sent anywhere.
  A later version may let an LLM rephrase a line, never choose the branch or the score.
  A difficult conversation says whom it is with: `partner` (`parent`, `learner` or `colleague`; `CONVERSATION_PARTNERS`),
  a field of a `dialogue@1` scenario only (`scenarioProblems` refuses it elsewhere), carried by `tdev.get_rehearsal`'s
  scenario cards. The screens list the conversations by it and open them as a conversation; the other dialogues stay
  classroom moments. Adding it changes no run, so the scenarios keep their versions (UI-6).
- **Whom a scenario fits.** Every scenario has `audience`: `class` (a class teacher), `tutor` (a tutor of one learner or
  a few) or `any` (`AUDIENCES`); the virtual classes are `class`, the practicums `tutor`, the dialogues and diagnoses
  `any`. `tdev.get_rehearsal`'s scenario cards carry it, so the screens offer a class simulation to school teachers and
  the practicum to tutors. Adding the field changes no run, so the phase-3 scenarios keep their versions.
- **Rehearsals keep the short scenarios** (`REHEARSAL_ENGINES`: dialogues and diagnoses): a lesson with a virtual class
  (about 20 minutes) and a practicum (about 30) are played on their own, not as part of a rehearsal before a lesson.
  Training suggestions (ADR 063) are unchanged in their rules and may now name a virtual class that practises their terms
  (e.g. `learners_need_help` → graded help and the mixed class, which both practise scaffolding).
- **Scenarios are data** in three files of format `noema.tdev-scenarios/1`: `scenarios.json` (dialogues, the difficult
  conversations among them, and diagnoses), `classroom.json` (`class-after-break`: classroom management;
  `mixed-class-fractions`: differentiation in a mixed class; `group-work-noise`: group work and noise) and
  `practicum.json` (`adult-learners-term`: three adult language learners; `maths-tutoring-term`: three secondary maths
  learners), every text in en, el, ru, de and fr, addressing the teacher informally. `scenarioProblems` checks the new
  engines too: the class's size within 20 … 25, 6 … 10 segments (demand 1 … 3, disturbance 0 … 30), shares, move kinds and
  ids (no `--`), at least six kinds and a whole-class explanation (the reference lecture needs it), catalogue terms on every
  move; three learners, units 4 … 12, a question for every hidden kind, `{weeks}` in every text of `shifts`; minutes per
  engine (a short scenario 1 … 15, a virtual class 10 … 30, a practicum 15 … 60); the audience. The domain test and the
  gate check them against `library/pedagogy/1.3.0.json`.
- **Texts**: the labels the screens need (the two engines, the eight new criteria, the audiences, the effects and noise
  bands of a class, the contents, feedback, hidden kinds, homework and notes of a practicum, the reference plays) are in
  `i18n/inst-tdev` in all five languages. The screens wait for UI-6; until then the practice list shows only the kinds
  that have screens (dialogues and diagnoses).

## Consequences

- A teacher practises a lesson and a term whose consequences build up and come late, and the debrief shows the hidden
  side and why; the same seed and actions give the same run, so replays and branches work as in ADR 062.
- The FSRS-6 memory formulas live in the kernel; the study feature re-exports them, its behaviour unchanged.
- The reference plays are folded on every `result` and `debrief` (three plays of at most 10 segments or 12 weeks), cheap
  like the fold itself; a change of an engine's dynamics or of its reference policies changes scores, so it is a new
  engine version (`classroom@2`), never an edit of `classroom@1` once released.

## Alternatives considered

- **Score against fixed numbers per scenario.** Rejected: a seed that draws a hard class would score low whatever the
  teacher did; plays of the same seed compare like with like.
- **One action per learner per week (36 actions).** Rejected: it fits 40 but leaves no room and splits one decision —
  a week's plan across three learners, whose time and attention compete — into three; one action per week is checked
  as a whole.
- **A new memory model for the practicum.** Rejected: the app already has FSRS-6 for its learners; one model, in the
  kernel, used by both.
- **Let an LLM play the parent, the learner or the colleague.** Rejected for now: the state and the grading must be
  deterministic; an LLM may at most voice authored lines, and authored lines alone already keep the run fair.

## The screens (UI-6)

The owner's choices of phase 6 (the mockups' CHOICES.md), built into the training area (`src/features/teacher-dev/ui`,
paths `teaching/training/…`, the lazy piece `build/inst-training.js`):

- **A virtual class** — `training.class` (`teaching/training/class`, the virtual classes) and `training.class-run`
  (`…/class/:simulationId`). Playing: "B · Room with a side panel", the panel **below** the room on every width: the
  segment, the room as the view gives it (tables of four, each seat on or off task, a hand up, talking, the answer shown
  after a check), what one sees (on task, hands, noise in words, the visible effects of the last move); below, your move
  and whom it is for (tap a learner or a table; "Whole class"), the moves in folds by purpose, Play the segment, Start
  again (the same seed), the timeline. The debrief: "B · A story in folds" by default, with "A · Room, then segments" and
  "C · Compare with a branch" as views of the same debrief; a branch is a new run of the same seed with one move changed,
  played to its end and closed, then compared (the address's `vs`).
- **A virtual practicum** — `training.practicum`, `training.practicum-run` (`…/practicum/:simulationId`) and
  `training.practicum-learner` (`…/practicum/:simulationId/:learnerId`). The week planner: "B · One learner per tab" by
  default with "C · Grid of learners and weeks" as a view; a plan starts as the learner's last one without its question;
  Finish the week sends the plans as one action. A learner's file: "A · Tabs" (history, found out, memory, results), the
  end of the practicum as a button once it is over.
- **Difficult conversations** — `training.talk` (`teaching/training/talk`) and `training.talk-run`
  (`…/talk/:simulationId`): "A · As a chat" by default, with "C · Prepare, talk, map" as a view; the lines so far of a run
  opened again are read with `tdev.replay`; at the end, the map of every branch with yours marked, what follows each and
  the catalogue's terms, Replay from any turn.
- The practice list shows every engine (the guard "until UI-6" is gone): classroom moments, diagnoses, virtual classes,
  practicums and conversations, each opening on its own screen.
- **No number about the teacher.** A run's criterion is a level in words — near the weakest reference play, between them,
  near the best (`score` below a third, below two thirds, above) — with what it measures in its ⓘ; the practice list says
  how often a scenario was done, not a best or last score; a conversation's branches carry no tone. Numbers about the
  virtual learners (on task, the exit ticket, a unit's recall) are the simulation's, not the teacher's.
- A view is switched by a small "View" control (the chosen letter first); the address's `view` may open another; no view
  is remembered on the device (no training screen remembers one).
  Every training screen with views (the simulations', the observations' and the badges') draws the same control and
  picks its view the same way: one `viewSwitch` and `TrainScreen.viewIn` in src/features/teacher-dev/ui/inst-base.ts
  (phase-6 review R1-05).
