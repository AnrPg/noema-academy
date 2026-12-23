# Writing an interactive activity — the playbook

The contract is `docs/INTERACTIVE.md`; this page is how to make one that teaches. **Every chapter has an educational
minigame** (rule `pack.games`, CONTENT_SPEC Q10, user rules 2026-11-29 and 2026-12-15; its other activities use the engine that fits each idea best, varied and many): the reference is `tools/activities_examples/newton-cannon/`
(Newton's cannonball: the learner aims and fires from a mountain, `ode@1` flies each shot, three levels from hitting a beacon to
putting the ball in orbit) and `cheapest-route/` (a route game on `graph@1`). The older reference activities below are explorers
and benches; they keep working and show each engine's model, but a new pack builds its activities as games on those engines.
The older reference activities are
`tools/activities_examples/alias-lab/` (html-app@1, sampling and aliasing) and `tools/activities_examples/rc-lowpass/`
(sim-spec@1, an RC low-pass filter): each an explorer in the theory and a graded sim exercise. For circuits (`circuit-mna@1`,
`docs/INTERACTIVE_CIRCUIT.md`): `rc-transient` (a capacitor charging from a square wave, R and C on sliders, a scope trace) and
`led-bench` (a fault-finding bench: an LED that stays dark). For heat, control loops, radio links and IoT nodes
(`docs/INTERACTIVE_ENGINES.md`): `heatsink` (`thermal@1`), `pid-tune` (`pid@1`), `lora-link` (`rf@1`) and `sensor-node`
(`twin@1`). For Python (`py-module@1`, `docs/INTERACTIVE_PYTHON.md`): `py-filter` (two digital low-pass filters computed with
numpy). For an H5P package (`h5p@1`, `docs/INTERACTIVE_H5P.md`): `planets-quiz` (an H5P multiple choice, in English, Greek and
Russian). For a WebAssembly module (`wasm-module@1`, `docs/INTERACTIVE_WASM.md`): `wasm-oscillator` (a damped oscillator).

## Every activity is a minigame (rule `pack.games`, CONTENT_SPEC Q10)

> **Enforced again since 2026-12-20, at the owner's request** (`RULE_SWITCHES.minigames: true` in
> `src/features/content/domain/switches.ts`, one switch for `pack.games` and `pack.engines`; paused from 2026-12-17 to
> 2026-12-20). Set to `false`, their errors are reported as `[paused]` warnings, and pipeline.py's `activities` step passes
> without activities/; `switches.test.ts` asserts the switch's value.

Sliders that redraw a curve rarely teach: the learner moves a knob, watches a line bend and learns little they could not read.
Every chapter Claude or Gemini makes has at least one **small educational game in a 2D or 3D world** (a chapter where no game would
teach says why in `map.noGame`); the chapter's other activities are whatever engine fits each idea best — a game again, or an
explorer where reading the plot is the skill — at least 2 per chapter and one per 3 sections. A minigame is:

* **Things act on their own.** The world moves, falls, grows, spreads, collides, decays, reacts — by the model of an **engine of the
  library** (`ode@1` flies the cannonball, `agents@1` moves the crowd, `des@1` runs the queue, `graph@1` routes the parcels,
  `clinic@1` makes the patient worse or better, `prob@1` rolls the dice, `genetics@1` breeds the next generation…). The mini-app
  lists the engines in `"engines"` and calls them with `noema.engine(id).run(...)` (`docs/INTERACTIVE.md` §8.1): what happens in
  the game is the tested model, never hand-written physics.
* **The learner acts in the world itself**: aims, launches, builds, connects, routes, steers, places, sorts, treats, argues,
  schedules, probes — by dragging, tapping and keys on the world (`game.play`). "Move a slider and watch a line" is not play.
* **A goal stated in the world** (land the probe on the beacon, stop the outbreak before day 30, get the current to the lamp,
  keep the patient's pressure above 65), **feedback in the world** (it flies, lands, breaks, heals, lights up, spreads) and a
  short line that says what happened and why ("too short: 12° before the beacon").
* **Levels from the section's idea alone up to the hardest case** (`game.levels`; Q0: a level uses only what the theory has
  taught by the section where the game sits; a later section can place the same game at a higher level with `task.params`).
* **A score it reports** (`noema.result`), so the same game is a theory block (play, no grade) and a `sim` exercise
  (`grade: {"mode": "reported"}`, `task.params` picks the level and the case).

A minigame earns its place where **playing** teaches what reading cannot: a cause you can only feel by trying (an orbit is a
fall), a trade-off you must balance, a process you steer over time, a fault you hunt, a decision with consequences. Not for a
fact or a definition (a figure or an exercise type does that). One or two good games per chapter; ≥ 80 % of a pack's activity
uses are games and every chapter with an activity has one. An explorer (sim-spec@1 sliders and plots, py-module@1, an H5P quiz,
an outside page) is the exception, kept for where **reading the plot itself** is the skill (a Bode plot, a histogram).

### The `game` declaration

```json
{ "id": "newton-cannon", "runtime": "html-app@1", "entry": "activities/newton-cannon/app.html", "engines": ["ode@1"],
  "game": { "goal": "gameGoal", "teaches": "gameIdea", "play": ["aim", "launch"], "world": "2d", "levels": 3 },
  "stateVersion": 1, "capabilities": ["state", "events", "resize", "result", "announce"], "fallback": { … } }
```

| field | what it is |
|---|---|
| `goal` | a key of the string tables: the goal in the world's terms ("Land the ball on a beacon, then put it in orbit") |
| `teaches` | a key: the idea that playing makes the learner discover ("An orbit is falling while the ground curves away") |
| `play` | 1–6 of `aim argue balance bid build catch connect cut defend diagnose dodge draw drag explore grow launch measure mix navigate place probe rotate route schedule sort steer time trade treat`: what the learner does in the world |
| `world` | `2d` (a `<canvas>` or `<svg>`) or `3d` (WebGL: `getContext("webgl2")` or `"webgl"`, with a 2D picture where WebGL is missing) |
| `levels` | 1–30 levels, from the section's idea alone to the hardest case |

The validators check the fields, that `capabilities` has `result`, and that the bundle really is a game: it draws a world (a
`<canvas>` or `<svg>`), something in it moves on its own (`requestAnimationFrame`) and it answers the learner directly
(`pointer…`, `touch…`, `mouse…` or `key…` listeners). A game that lists no engine is warned: let an engine drive the world.

### How to build one (start from `activity_new.py --from newton-cannon`, `--from balance-beam` or `--from block-tower`)

**Use the game kits** (`"kits"`, `docs/INTERACTIVE_GAMEKIT.md`) rather than writing the loop, the input, the physics and the
3D renderer yourself. `game` (NoemaGame: loop, input, theme colours, levels, score) is always worth it; add `physics2d`
(planck.js) for things that push, fall, swing and collide in 2D, and `three` + `physics3d` (three.js, Jolt Physics with a
cannon-es fallback) for a 3D world, with a 2D view where WebGL is missing. A real-looking object (an organ, a machine part) can
be a Blender model, made and approved with the learner first (`model_new.py` → the learner's yes → `model_approve.py`,
`docs/INTERACTIVE_GAMEKIT.md` "Models"). Most games need none.

1. **Pick the learnable and the misconception the game breaks** (map/chNN.json): what should the learner *feel* happen?
   ("faster balls land further round — until they never land").
2. **Choose the engine whose model is that world** (the full list: "Variety in every pack" below and `docs/INTERACTIVE_LIBRARY.md`).
   Write its model as its chapter in `docs/library/` says; check it once with `noema.engine(id).check(spec)`. **No engine models
   it?** Ask for one with `noema_request_engine` (what the world must compute, the sources) and build the game on the closest
   engine meanwhile.
3. **Call the engine at the learner's moves, animate in between.** An engine run is asynchronous, takes up to 12 s and at most 30
   requests a second, so never call it every frame: run it when the learner acts (a shot, a move, a new day, a dose) and ask it
   for the whole stretch that follows (a trajectory as series, the next 30 days, the route), then animate those samples with
   `requestAnimationFrame` at a steady pace (`newton-cannon` shows 2.5 units of model time a second). Handle a rejected promise
   (`e.code`) with your own words.
4. **Design the levels** (Q0): level 1 is the section's idea alone with a generous tolerance; each next level adds one
   complication the theory has taught by then; the last is the hard case. `task.params` (e.g. `{"level": 3}`) sets the level of a
   graded task; the explorer remembers the stars won (`noema.saveState`).
5. **Controls in the world, and for everyone.** Drag, tap and keys act on the world (`touch-action: none` on the canvas, pointer
   capture). The same moves are reachable from the keyboard (the canvas has `tabindex="0"`, arrow keys and Enter) and there is a
   small "with numbers" panel (number boxes) for screen readers and precise play — `activity_test.py` drives the game through it.
   Live text says what happened (`aria-live`, `noema.announce`); `prefers-reduced-motion` shows the end state at once.
6. **Feedback and score.** After each try: the world shows the outcome, a line says what happened and what to change (never the
   answer), the score goes to `noema.result({score, passed, detail})` — `passed` only for the task's level in a `sim` exercise.
7. **Look and size**: colours from the `--noema-*` tokens (read with `getComputedStyle`, again on `noema.on('theme')`), the
   canvas scaled by `devicePixelRatio`, from 320 px wide, every word from the string tables, ≤ 256 KB.
8. **Test it** (`tests.json`): the right play passes, each tempting wrong play fails, the state is saved — through the number
   panel (`{"set": "#spd", "value": "0.85"}`, `{"click": "#fire"}`, `{"waitFor": "body[data-shot]"}`); then `activity_preview.py`.

## Variety in every pack — the full list first, the best engine each time (rule `pack.engines`, CONTENT_SPEC Q9)

Every pack — every Roadmap node on its own — uses a **heterogeneous mix of engines**, each chosen because it models its idea best.
A quota met with token uses is not the goal: an author who builds everything on one familiar engine and adds four others once each
is refused.

1. **Explore the full list before planning**: all the engines of this app are `formula@1`, `ode@1`, `des@1`, `field@1`,
   `agents@1`, `prob@1`, `graph@1`, `geom@1`, `logic@1`, `genetics@1`, `seq@1`, `med@1`, `clinic@1`, `anatomy@1`, `timeline@1`,
   `music@1`, `map@1`, `text@1`, `craft@1`, `rhetoric@1`, `philo@1`, `law@1` (the library, `docs/INTERACTIVE_LIBRARY.md` and each
   chapter of `docs/library/`), `circuit-mna@1` (`docs/INTERACTIVE_CIRCUIT.md`), `thermal@1`, `pid@1`, `rf@1`, `twin@1`
   (`docs/INTERACTIVE_ENGINES.md`), `wasm@1` (`docs/INTERACTIVE_WASM.md`), and the runtimes with no engine of their own: mini-apps
   (`html-app@1`, which can also call library engines), Python (`py-module@1`), H5P (`h5p@1`), outside pages (`external-embed@1`).
   The deep audit (audit.py, `noema_quality_audit`) names the library engines that fit each chapter.
2. **Give each idea the engine whose model is that idea** (see "Which engine for which learning goal" below), never the familiar
   one by habit and never `formula@1` when a specific engine models the idea. Plan the pack's activities across its chapters first.
3. **Spread the uses**: each interactive block and each `sim` exercise is one use of every kind of engine its activity runs on.
   A pack needs ≥ 5 kinds (the floor, never the target: aim for 8 or more; fewer is warned), no kind over 35 % of the uses and ≥ 4 kinds in effect (1 / Σ share²). The checker (make_pack.py, the
   upload, `noema_check_pack`, the audit) prints the mix and what is missing.
4. When none fits an idea, ask for an engine (`noema_request_engine`) and use the closest real fit meanwhile.

## First: the engine library

A minigame drives its world — and an explorer computes its values — with an **engine of the library** whenever one fits
(`docs/INTERACTIVE_LIBRARY.md`, decision 2026-11-05; a minigame calls it through `noema.engine`): `formula@1` (any relation; explorers only), `des@1` (queues and events), `field@1` (fields and grids), `agents@1` (crowds and multi-agent systems), `logic@1`, `rhetoric@1`, `philo@1`, `law@1`, `ode@1` (dynamical systems), `prob@1` (probability and statistics), `graph@1` (networks),
`geom@1` (constructions), `genetics@1`, `seq@1` (DNA, RNA, protein sequences; not protocol timing or ordered steps), `med@1` (physiology and pharmacology), `clinic@1` (clinical reasoning: virtual
patients, differential diagnosis, decisions), `anatomy@1`, `timeline@1` (dates in every calendar, not protocol timing), `music@1`, `map@1`, `text@1`, `craft@1`.
Each has its chapter in `docs/library/<name>.md` (its model, outputs, sources, limits and a reference activity). Search the
catalogue with the subject's words (`NoemaCore.engines.catalog.suggest`, or the connector's `noema_request_engine` with `check_only`).
When the world of a game needs a model the library does not have, **ask for a new engine** (`noema_request_engine`, or ⋮ ›
*Engines of activities* in the app: say what the game must compute, its inputs and outputs, the sources) and build the game on the
closest engine meanwhile; only rules that are the game itself (a score, a level's layout) live in the bundle.

## A minigame (html-app@1 with `game`) — and when an explorer instead

**Build a minigame** (above) by default: an html-app@1 mini-app with `game`, its world driven by library engines. It is code, so
its look in light and dark, on a phone, with keyboard and screen reader, and its grading (`noema.result`) are yours to get right —
start from `newton-cannon`, which does all of that.

A **sim-spec@1 explorer** (sliders, number boxes, readouts, curves; the app draws it and grades it with `checks`) is the
exception, at most a fifth of a pack's uses: use it only where reading the plot itself is the skill (a frequency response, a
distribution), or a fault-finding bench whose instruments are the point. The rest of this page (the engine library, Python,
H5P, parts, benches) still describes how each engine's model is written — a game sends the same models to `noema.engine`.

| | minigame (html-app@1 + `game`) | explorer (sim-spec@1) |
|---|---|---|
| what you write | one HTML file: the world, the play, the levels; models for the engines | `spec.json`: controls, formulas, readouts, plots |
| look, dark mode, phones, accessibility | yours (tokens, 320 px, keyboard, number panel) | the app's own, automatically |
| grading of a sim exercise | `reported`: the game calls `noema.result` | `checks`: rules the app evaluates on the values |
| the checks before delivery | lint (banned code, the `game` fields) + the browser test | every expression and key checked by `activity_lint.py` |
| limits | 512 KB; library engines through `noema.engine` (not the circuit, P6 or formula engines) | 24 controls, 6 plots, 2000 points; formulas only |

Two more, rarely: **wasm-module@1** when the model needs a real program (an emulator, a long iterative solver) — the page is
still a sim-spec, only the computing is a WebAssembly module (`docs/INTERACTIVE_WASM.md`, start with `activity_new.py --from
wasm-oscillator`); **external-embed@1** for a well-known outside simulation (PhET, GeoGebra, Desmos) in a theory block — explore
only, needs the network, off unless the site switches it on, mind the licences (`docs/INTERACTIVE_EMBED.md`). Write the theory
so that it stands without either.

**A minigame computes with the engines.** A game or puzzle (html-app@1) that needs a shortest path, a virtual patient,
a date in another calendar, a tuning, a distribution… lists the engine in its registry entry (`"engines": ["graph@1"]`) and calls
`noema.engine('graph@1').run({model, outputs}, inputs)`: the app runs the library's engine for it (`docs/INTERACTIVE.md` §8.1) — the
same tested model as a sim-spec, nothing re-implemented in the bundle. Write the model as the engine's chapter says, check it once
with `.check(spec)` while you write, handle a rejected promise (`e.code`) with your own words, and wait for the answer in
`tests.json` with a step `{"waitFor": "<selector>"}`. Start from `activity_new.py --from cheapest-route` (a route game on `graph@1`).
The circuit-mna@1 and P6 engines (thermal, pid, rf, twin) are not open to mini-apps yet (their benches hide faults): for a game in
those fields use the library engine that models the part you need (`ode@1` for an RC charge or a heat balance, `des@1` for a
radio channel's traffic) or ask for one with `noema_request_engine`.

## When code (code@1)?

When the skill is writing code itself (a function, a query, a small program, reading data with pandas), the learner writes it in a
code@1 activity and its tests grade it (`docs/INTERACTIVE_CODE.md`). Start from `code-median` (a Python function with hidden
tests) or `sql-top-customers` (a SQL query over two tables). Keep the starter files a start, never the answer; write visible tests
that say what is asked and hidden ones for the edge cases and the usual mistakes. `activity_test.py` checks that the model answer
(`solution/`) passes every test and the starter files do not. code@1 is practice, not a model: it counts neither in the engine mix
(Q9) nor in the minigames' share (Q10), so a programming chapter still explores its ideas with engines and games.

## When Python (py-module@1)?

Only when the numbers need **real numerical work** that the expression language cannot do in a few lines: a frequency response from
filter coefficients, an FFT of a signal, a linear system or eigenvalues, an ODE that needs a proper solver, an optimiser, a statistical
test, a random experiment repeated thousands of times. The learner still sees the app's own controls, readouts and plots (a sim-spec
`spec.json`); `main.py` only computes them in `step(inputs, state)`, and a sim exercise is graded by `checks` on Python's outputs
exactly like a sim-spec.

It has a price, so weigh it:

* **17 MB the first time** (Python + numpy), **37 MB with scipy**; a few seconds to start every time (8–10 s with scipy). A
  learner on a phone with mobile data is asked first. After that it works offline.
* **Only on the website**: never in the one-file app or a copy opened from disk — the fallback picture and text show there, so they
  must teach the same idea.
* Extra packages beyond numpy and scipy come only from the reviewed allow-list (`tools/pywheels_allow.json`) and need
  `"requiresNetwork": true`.

Keep **every step fast** (aim for < 50 ms; the budget is 3 s, then the learner sees Restart): compute what does not change at the top
of `main.py`, vectorise with numpy, a few hundred points per curve. Use scipy only when numpy really cannot do the job (it costs
20 MB and 3–5 s per start). If a formula can say it, use sim-spec@1.

## When to use H5P (`h5p@1`)

Use an **H5P package** when the activity already exists as one, or is best made in an H5P editor (h5p.org, Lumi, Moodle,
WordPress…): a drag and drop onto a picture, fill in the blanks, mark the words, drag the words into a text, dialog cards, a set of
single-choice questions, a summary to build. The `.h5p` file goes into the pack unchanged; the app plays it with its own H5P player
in the activity sandbox, offline, and records the score H5P reports. It needs no code and no string tables of yours. Do not use it
for what the exercise types already do (a plain multiple choice or a cloze is better as an exercise: it joins the Mistakes gym,
drills and reviews); use it when the package's own interaction is the point, or when a teacher's existing H5P item should come
along with the course.

**Which content types.** Tested (played and scored in Chromium, Firefox and WebKit): `H5P.MultiChoice`, `H5P.TrueFalse`,
`H5P.DragQuestion` (drag and drop), `H5P.Blanks` (fill in the blanks), `H5P.DragText`, `H5P.MarkTheWords`, `H5P.SingleChoiceSet`,
`H5P.Summary`, `H5P.Dialogcards`. Allowed with a warning (not yet tested): `H5P.QuestionSet`, `H5P.InteractiveVideo` (the video
must be inside the package: a YouTube or other outside link is refused), `H5P.BranchingScenario`, `H5P.CoursePresentation`.
Refused: anything that loads from the network (`H5P.MathDisplay`, `H5P.IFrameEmbed`, `H5P.Twitter`, `H5P.GoogleMap`, …), any outside
link in the content, files H5P itself would refuse (`.php`, `.html`, `.exe`). `python3 activity_lint.py work/<id>` says exactly what is
wrong with a package. Content-type libraries come inside the package with their own licences (normally MIT); give the content's own
licence in `activity.json`.

**Steps.** `python3 activity_new.py <subject-dir> <id> --runtime h5p@1 --from item.h5p` copies your package to
`activities/<id>/item.h5p`, checks it, and writes `activity.json`, a fallback picture to replace, and `tests.json`. (Without
`--from` it copies planets-quiz.) Then:

1. **Translations through `h5pByLocale`.** H5P keeps every word of an item in its `content.json` — the question, the answers, the
   feedback and the button labels (`UI` / `l10n` fields). Unzip `content/content.json` from the package, translate every text
   value (keep the keys, the structure, the HTML tags and the media paths unchanged), and save it as
   `activities/<id>/content.<locale>.json`: one for each language the pack is read in other than the package's own. The
   validators refuse a missing one and one for a language the pack does not have. `l10n.<locale>.json` (optional) translates
   H5P's own core strings ("Close", confirm dialogs). Only when a language needs other pictures or a recording, give a whole other
   package instead (`h5pByLocale.<locale> = {h5p, sha256}` in `activity.json`).
2. **The theory block** `{"t": "interactive", "activity": "<id>"}` or **the sim exercise** with `"grade": "reported"`: the score H5P reports
   when the learner presses its Check button is the answer (passed when H5P says so, or at a score of at least half). The `q`
   still states the task fully (Q1), and is explained after the block as for every activity.
3. **The fallback**, as for every activity: a still picture and a text that teaches the same idea.
4. **Check**: `activity_lint.py` runs the package rules on the file and each translation; `activity_test.py` plays the item in
   every language (`tests.json`: `{"click": ".h5p-answer:nth-child(1)"}`, then `{"click": ".h5p-question-check-answer"}`,
   `expect.passed`; `"locale": "el"` with `expect.text` to see a translation); `activity_preview.py` shows it.
5. **Delivery**: `make_pack.py` keeps `item.h5p` **beside** the pack (in the `.noema.zip`); through the connector,
   `noema_finish_upload` asks for it with one curl command per file and checks it before it accepts the pack.

## Steps

A minigame follows "How to build one" above (`--from newton-cannon`). These steps are for the explorers and benches:

1. **Pick the learnable** (map/chNN.json): what the learner should see happen, and the misconception the activity breaks.
2. **Start from the reference**: `python3 activity_new.py <subject-dir> <id> --runtime sim-spec@1` copies rc-lowpass (spec.json,
   strings, tests.json, the registry entry, a fallback picture); change the params, the formulas (`derived`), the readouts and the
   plots, and give every label a key in every string table. A good spec: few controls (2–4), the quantity the learner should
   watch as a readout, one plot that shows the relation, marks on the values that matter (the cutoff, the target).
   `--from rc-transient` starts from a circuit (a netlist, sliders bound to its parts, a scope plot); `--from led-bench` from a
   fault-finding bench (below); `--from heatsink`, `pid-tune`, `lora-link` or `sensor-node` from the heat, control-loop, radio and
   IoT-twin engines (`docs/INTERACTIVE_ENGINES.md`; tests.json then starts from two of the reference's own cases). Without `--runtime`, `activity_new.py` copies the minigame newton-cannon (above); `--from alias-lab` copies the older plain
   mini-app (app.html, strings in en/el/ru, the registry entry, a fallback picture) under the new id. A mini-app keeps this structure:
   - every word in `strings.<locale>.json`, shown with `noema.t(key)`;
   - wait for `noema.ready`, then read `noema.task`, `noema.state`, `noema.exercise`;
   - colours from `--noema-*` tokens; redraw on `noema.on('theme', …)`;
   - `noema.saveState(…)` on every change worth keeping; `noema.event(…)` for what the learner did;
   - graded: `noema.result({score, passed, detail})` **only after the learner did something** (else Check would grade
     the untouched start), and again on each change.
3. **The theory block** goes right after the text that explains the idea, and is itself explained right after it (Q7b):
   what is on screen, how to read it, what to try first, what to notice.
4. **The sim exercise**: `q` states the goal fully (self-contained, Q1), `task.params` set the case, `hints` go from the idea
   to the method (never the answer), `reveal` says why the right setting works, `explain` covers the tempting wrong one.
   On a sim-spec: `grade: {"mode": "checks", "checks": [...]}` — one check per condition of the goal (the target reached, and
   whatever must stay as given: "C is still 100 nF"), each with a `label` the learner sees after Check (✓ / ✗); start the
   defaults away from the goal; the tolerance in a const (`tol`) so the task can set it.
   Add `"sim"` to the chapter map's `fits.types` (it is opt-in).
5. **The fallback**: a still picture of the most telling state plus a text (>= 40 characters) that teaches the same idea in
   words; a learner who never sees the activity still learns it.
6. **Translate** the string tables into every language the pack is read in (its own + en, el, ru, de, fr), naturally, as for the
   chapters; units and symbols stay.
7. **Check** (docs/INTERACTIVE.md §11): `activity_lint.py`, `activity_test.py` (with solutions and wrong attempts),
   `activity_preview.py`, then `make_pack.py`.

## The authoring page (`#/author`): a sim-spec@1 activity with a form

For a sim-spec@1 activity there is also a page in the app: open any subject, then **⋮ › Create an activity** (a line icon, next
to Edit; the route is `#/author`, the crumbs end with “Activity author”). It is a form generated from the same JSON Schemas the
validators enforce (`src/contracts/schemas/noema.sim-spec.v1.schema.json`, `noema.activities.v1.schema.json`; ADR 001 D12), with the
activity running beside it in the app's own `sim-spec@1` runtime — the preview is exactly what a learner will see.

* **Kind**: a simulation with formulas (`formula@1`) or a circuit simulation (`circuit-mna@1`, with its netlist, bindings and an
  optional fault-finding bench). Switching keeps the fields both have.
* **Tabs**: *Activity* (the registry entry: id, fallback picture and text, licence), *Simulation* (controls, constants, computed
  values, readouts, plots; the model and bench of a circuit), *Words* (every key × every language; add a language). Under every key
  field its text in each language; every formula is checked as you type, with the names that place may use.
* **Problems** are the validators' own messages (`checkSimSpec`, `checkActivities`, the words of `activity_lint.py`), at their
  field, as a count on each tab and in a list with *Show*. While there are problems the preview keeps the last good version.
* **Files**: *Download .zip* gives `activities/activities.json`, `activities/<id>/spec.json` and `activities/<id>/strings.<loc>.json`
  — the folder `make_pack.py` takes (add the fallback picture to `media/`); *Import* reads the same back (.zip or JSON files).
  Nothing leaves the device, and the activity is not added to the subject that is open. Undo / redo: buttons, Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z.
* Then go on with step 3 above (the theory block, the sim exercise and its `checks`) and run the checks of step 7 on the folder.

The page's words are ordinary engine strings (`engine.author.*` in `i18n/engine/en.arb`, drafted in every UI locale); a field's
label is `engine.author.f.<schema title>` (`p.<property>` for the netlist), so a new schema field needs its label key there.
How it is built: `docs/activities-dev/authoring_ui.md`.

## activity_test.py cases — `activities/<id>/tests.json`

```json
{ "cases": [
  { "name": "right rate",  "exercise": "ch01-e900", "steps": [{ "set": "#fs", "value": "10" }], "expect": { "passed": true } },
  { "name": "too slow",    "exercise": "ch01-e900", "steps": [{ "set": "#fs", "value": "5" }],  "expect": { "passed": false } },
  { "name": "explorer",    "steps": [{ "set": "#fs", "value": "10" }], "expect": { "text": { "#out": "3 Hz" } } }
] }
```
`steps`: `{"set": selector, "value": …}` (an input gets the value and an `input` event), `{"click": selector}`,
`{"wait": ms}`. `expect`: `passed` (the last reported result), `text` (selector → a part of its text), `state` (keys of the
saved state). In a sim-spec@1 activity `set` names a control by its id, with the value as the number box shows it (in the
control's `prefix`: 20 for 20 mA). A value off the control's grid (not `min` + a whole number of `step`s) or outside `min`…`max`
fails the case, naming the control, the value given and the value the control would run with: the control moves such a value
silently, so the case would check another input.

For a sim-spec activity `set` names a **param** (`{"set": "R", "value": 1600}`), `passed` is the exercise's checks grader on the
values after the steps, `values` checks computed values (`{"fc": [950, 1050]}`: a range, or an exact number), `state` the keys of
the saved values:

```json
{ "cases": [
  { "name": "the right R", "exercise": "ch01-e901", "steps": [{ "set": "R", "value": 1600 }], "expect": { "passed": true, "values": { "fc": [950, 1050] } } },
  { "name": "the right fc with another C", "exercise": "ch01-e901", "steps": [{ "set": "C", "value": 1e-6 }, { "set": "R", "value": 160 }], "expect": { "passed": false } }
] }
```

For a **py-module@1** activity the cases are the same as for a sim-spec (`set` names a param, `values` are Python's scalar
outputs): `{"name": "N = 8 removes the tone", "exercise": "ch01-e911", "steps": [{"set": "N", "value": 8}], "expect": {"passed": true,
"values": {"att1k": [-130, -60]}}}`. They run when the Python files are there (`NOEMA_PYODIDE_SITE=<site with vendor/pyodide/>`);
otherwise `activity_test.py` skips them.

For a **bench**, `task` picks the hidden fault (`{"fault": "rOpen"}`, over the exercise's own `task.params`), `{"measure":
{"instrument": "V", "a": "TP3", "b": "GND"}}` (or `{"instrument": "I", "part": 0}`) takes a measurement, `{"diagnose": 2}` picks
an option (from 0); `readings` checks the numbers in the log (`[[i, lo, hi]]`, the i-th measurement from 0), `log` how many there
are, `values` the bench's `diagnosis`, `measurements`, `correct`:

```json
{ "name": "open resistor: 0 V at TP3", "exercise": "ch01-e903", "task": { "fault": "rOpen" },
  "steps": [{ "measure": { "instrument": "V", "a": "TP3", "b": "GND" } }, { "diagnose": 2 }],
  "expect": { "passed": true, "log": 1, "readings": [[0, -0.05, 0.05]] } }
```

## Which engine for which learning goal

Pick the engine by what the learner should come to understand, not by the topic's name. The engine only has to compute the
quantities the idea is about; everything else (a picture of the device, the story) belongs in the text.

| the learner should… | engine | a typical activity |
|---|---|---|
| see how quantities depend on each other through formulas you can write down (a law, a closed-form answer, a trade-off curve) | `formula@1` (no `model`) | a lens equation, a sampling rate against aliasing, the cost of a design against one parameter |
| read and design circuits: voltages, currents, an RC or RL transient, a filter's response, a switching stage | `circuit-mna@1` | an RC charging from a square wave; a divider loaded by a sensor |
| reason from measurements to a fault on a board | `circuit-mna@1` with a `bench` | an LED that stays dark: open resistor, reversed LED or a broken track? |
| read a frequency response: corners, resonance, an op-amp's bandwidth and phase margin | `circuit-mna@1` with `model.ac` (a Bode plot) | find the cut-off of an RC filter; see the gain-11 amplifier's bandwidth fall to gbw/11 |
| see the real-world traps: a floating input, a DMM on PWM, an op-amp's slew and bandwidth, a MOSFET's gate charge, reflections, a long scope ground lead | `circuit-mna@1` (§9 of `docs/INTERACTIVE_CIRCUIT.md`) | a CMOS input that reads random values until a pull-down is fitted; a 15 cm clip lead that "makes" ringing |
| understand heat flow: thermal resistance chains, the steady temperature, time constants, a duty-cycled load, a thermostat's hysteresis | `thermal@1` | size a heatsink so the junction stays under its limit; a heater with a thermostat |
| tune or compare controllers: what P, I and D each do, overshoot against speed, steady-state error, windup, dead time, noise | `pid@1` | tune a PID to a step-response spec; switch anti-windup on and off on a saturated actuator |
| plan a radio link: the link budget, path loss against distance, spreading factor against airtime and range, the Fresnel zone | `rf@1` | pick SF and antenna for a margin at a distance within an airtime limit |
| design a battery-powered node's duty cycle: average current, battery life, what each wake costs, delivery over a marginal link | `twin@1` | choose the wake period for a year of battery and enough readings a day |
| find a fault in a deployed device from its battery, current, radio and event log | `twin@1` with a `bench` | a node whose battery dies in weeks: an antenna off, an aged cell, a wrong wake period? |
| what temperature, a drifting clock and a crowded channel do to a deployed node | `twin@1` with `env`, `clock`, `network` | a node that loses messages every cold night; a fleet that collides after a power cut |

Rules of thumb. If the answer is one formula, use `formula@1`: an engine adds nothing but a run. If the idea is a process over
time (a transient, a loop settling, a battery draining), use the engine that integrates it and show the series. When two engines
could do it (a heater as a `thermal@1` network or a `pid@1` `thermal` plant), choose the one whose controls are what the learner
should change: the network's resistances and capacities, or the controller's gains. Keep one engine per activity when you can; a system that
spans two (a node whose radio link is the question) uses the engine of the question (`rf@1`) and states the rest as constants.
When the idea itself is the **coupling** of two models, use parts (next section).

## Several engines in one activity — parts (`docs/INTERACTIVE.md` §12.8)

Use parts only when the learner should see one model feed another: a drug's concentration driving an effect, a simulated count
judged by a test, a route's length turned into a date. Otherwise one engine (and constants for the rest) is clearer.

1. **Name the hand-over.** Write down which number (or series) goes from which part to which: that is each part's `inputs`.
   A part sees the consts, the params and its own inputs only, so a missing input is an error, not a silent zero.
2. **Choose the coupling.**
   - *A chain* (the default) when the information flows one way: genetics → test, map → calendar. The parts may be listed in any
     order; the validators find the order and name any cycle.
   - *A loop* when two parts need each other's answer at a steady state (an equilibrium, a matching): give `tol`, and `relax` < 1
     and an `init` guess when it oscillates. Test a setting where it does **not** settle: the readouts show "—" and the note says so.
   - *A co-simulation* when they evolve **together in time** (pharmacokinetics feeding an ODE, a patient and a controller): only
     engines with a stepper; `dt` small against the fastest time constant you want to see (and ≤ 5000 macro steps); `time` names
     the series for the x axis. Use `iterate` only for strong two-way coupling.
3. **Reuse.** A part used by several activities of the pack goes into `activities/_parts/<name>.json` and each spec says
   `{"id": "pk", "use": "<name>", "with": {…the changes…}}`.
4. **Test the coupling, not only the parts.** In `tests.json`, one case per regime the learner should notice (fast and slow
   equilibration; sea open and closed), each checking a value that only the coupled model gets right (the effect-site peak, the
   arrival date). Values of seeded parts (drift, Monte Carlo) get ranges, never exact numbers.
5. Start from a reference: `activity_new.py SUBJECT ID --from pk-ode` (co-simulation), `--from genetics-prob` (a chain with a
   derived value between parts), `--from ancient-voyage` (two library engines and a scene from each).

## A good fault-finding bench

A bench teaches **reasoning from measurements**: each reading should rule something out. Write it like a good practical:

1. **One board, one symptom.** A small, real circuit the chapter explains (a supply, a switch, a resistor, an LED; a transistor
   stage; an RC timer), and a symptom in the intro ("the LED stays dark"). Six to twelve parts; more is noise, not difficulty.
2. **Faults that look alike from the outside but read differently inside.** Pick 3–6 faults with the same symptom, each with a
   measurement that tells it apart: an open resistor (0 V after it), a resistor far too high (the right voltages, a tenth of the
   current), a broken track (both legs of the next part at 0 V), a part in backwards (the voltage on the wrong leg). Check with
   the engine that the readings really differ (`activity_test.py` cases with `readings`) — and say in a case which faults a given
   reading cannot tell apart (an ohmmeter on an open and on a reversed LED both read OL one way).
3. **Probe points where a technician would put the leads**: labelled test points (`{"name": "TP3", "probe": "a"}` in the netlist)
   and the legs of the suspicious parts (`@D1.0`). Name them for what they are ("TP3 (resistor–LED junction)", "LED anode leg"),
   never for what is wrong there.
4. **Instruments that fit the question.** A voltmeter is the workhorse; an ammeter on one or two parts; an ohmmeter when "the
   part is open" must be confirmed (it reads unpowered and in circuit); a scope or logic analyser only when the signal changes in
   time (a PWM, a clock, an RC timer). The instruments are real ones (`docs/INTERACTIVE_CIRCUIT.md` §9): a DMM with 10 MΩ input
   and modes (`modes: ["dc", "ac", "rms", "avg"]`: the average-responding mode misreads PWM, a classic trap), a scope with a choice
   of ground leads (`leads`), a Bode analyser, and floating nodes that pick up hum — so a fault such as "the pull-down is missing"
   or "the wrong meter mode" can be on the bench. On `twin@1`, `T` and `clock` read the environment and the crystal.
5. **Tempting wrong options.** Every fault has its option; add one or two that the symptom suggests but the readings exclude ("the
   supply is dead" when TP1 reads 5 V; "the switch does not make contact"). The option labels describe the fault, never the
   reading that proves it.
6. **A budget that rewards thinking**, not luck: about twice the measurements an expert needs (an expert needs 3–4 here, the
   budget is 8), and a check on efficiency that is generous (`measurements <= 6`) and weighs less than the diagnosis
   (`weight: 3` on `correct`, `pass: 0.75`): a right diagnosis found the long way still passes.
7. **Noise** (`model.noise: {"rel": 0.005}`) makes the readings look like a real meter's (1.76 V, not 1.7600000 V); it is
   seeded, so tests and a learner's device stay reproducible. Keep it small: it must never blur the difference between faults.
8. **The exercise**: `task.params.fault` fixes the fault (one id: everyone gets the same case, as in a worked example) or lists
   some (the seed draws one per attempt); the `q` gives the circuit and the symptom in words (Q1); `hints` give the method
   ("measure from the supply towards the LED: each voltage to GND clears or blames the part before it"), never the fault;
   `reveal` names the fault and the reading that proves it; `explain` says why the tempting option is wrong.
9. **The explorer**: the same bench as a theory block lets the learner practise; "Check my diagnosis" reveals the fault,
   "Another device" draws a new one. Explain it after the block: what to measure first, how to read a 0 V and a 5 V.
10. **The fallback text** is the diagnosis method in words (where to measure, what each reading means), with the still schematic.

A `twin@1` bench follows the same rules with a device instead of a board (`docs/INTERACTIVE_ENGINES.md` §5.3): its points are the
battery (`vbat`, `vload`), the supply current (`i`) and `gnd`; its instruments the voltmeter, the average current, a scope on
the current, the event log and the RSSI. Give each fault one instrument that shows it (the RSSI for a detached antenna, the
average current for a wrong wake period, the voltage under load for an aged cell, the log for a brown-out level set too high).
A faulty sensor (`sensor-stuck`, `sensor-drift`) has no instrument on the bench: keep it out of a bench's faults.

## Importing H5P quizzes — `h5p_import.py`

When the sources include ready-made **H5P packages** (`.h5p` files from H5P.org, Moodle, Lumi, a teacher's course), import them
into the pack's **own exercise types** instead of retyping them. This is not the `h5p@1` runtime (which plays a package as H5P):
the importer writes ordinary `mcq`, `tf`, `cloze`, `bucket`, `match`, `order`, `spotbug`, `img_drag`, `img_reveal` exercises and
flashcards that the app grades, drills and schedules like any other.

```
python3 h5p_import.py a.h5p b.h5p … --out <subject-dir> --chapter ch07 [--title "…"] [--src <source id>] [--summary-order] [--report report.json]
python3 validate.py <subject-dir>/chapters/ch07.json
```

* It writes `chapters/<chapter>.json` (one section per package), the pictures to `media/` and their entries to
  `media/media.json` (an id already there is kept). It prints ✓ / ✗ per package and notes; exit 2 when nothing was imported.
* What maps to what: MultiChoice → `mcq` (`img_reveal` with its picture), TrueFalse → `tf`, Blanks → `cloze`, DragText → `cloze`
  with a bank (or `bucket`), MarkTheWords → `spotbug`, DragQuestion → `img_drag` / `match` / `bucket` / `mcq`, SingleChoiceSet
  and Summary → `mcq`, QuestionSet and Column → their questions, Dialogcards → flashcards. Anything else is reported as
  unsupported, never guessed. The package's title, author and licence go to each exercise's `cite` and the section's first line.
* **Nothing of the package runs:** only `h5p.json`, `content/content.json` and the PNG / JPG / WebP pictures it names are read
  (no SVG, no URLs, no libraries).

**Every quality rule still applies after the import** (`CONTENT_SPEC.md`, Q1–Q8). The importer gives you a draft, not a chapter:

1. Put the imported exercises into the chapter they belong to (or keep the imported chapter and give it a knowledge map
   `map/chNN.json`, Q1): they count toward the chapter's quotas like any exercise of the sources (every one kept, Q3).
2. **Self-contained** (Q2): an H5P question that leaned on a video, audio or an outside picture lost it (see the notes) —
   rewrite it so that it stands alone; no "the video", "above", "slide 3".
3. **Explanations:** the importer fills `explain` from the H5P feedback or with the right answer; write the *why* (and each
   wrong option's `why` for an mcq), as for every exercise.
4. **Test the idea** (Q5): H5P quizzes are often recall of one lesson's example; rewrite those into questions about the idea,
   adjust `think`, `difficulty`, `tags`.
5. Write the theory around them (an import has no `lr` and no theory beyond the section's first line), then the blind solve and
   review (`review/chNN.json`) as for every chapter. A chapter left as a raw import is checked as `authoring.by: "import"`,
   which gives quality *warnings* only — never deliver it that way.

## Pitfalls

- A minigame that is a plot in disguise: a slider or number box as the only way to play, nothing in the world moving, no goal.
  The validators refuse the bundle's absence of a world, motion and input; the rest is yours — play it and ask "what does the
  learner *do* here?".
- An engine call every frame: refused above 30 a second and slow. Run the engine at the learner's move for the whole stretch that
  follows; animate the samples.
- A level that uses what the theory has not taught yet (Q0), or a first level so hard the idea is lost in the fiddling.
- A busy loop (`while (!done) {}`) or a long synchronous computation: stopped after 1.5 s. Split the work with
  `requestAnimationFrame` / `setTimeout`, or keep it small.
- `onclick="…"` and other inline handlers do not run (scripts only by hash): use `addEventListener`.
- Anything from the network (scripts, fonts, pictures, `fetch`): blocked. Inline it (`data:` URIs), keep it under 256 KB.
- `localStorage`, cookies: not available. Use `noema.saveState`.
- Text in the HTML: the learner reading Greek sees English. Every word through the tables.
- A result that is right by accident (the start state already meets the goal): start the task away from the goal.
- Too small on a phone: test at 360 px; controls >= 36 px; no horizontal scroll.
- sim-spec: a formula that uses a value defined below it (`derived` are computed in order), a label key missing in one
  language, a check whose label gives the answer away ("R is 1.6 kΩ"): `activity_lint.py` catches the first two; the third is yours.
- H5P: a package that needs the network (a YouTube video, MathDisplay, an embedded page) is refused; a translation that changed
  a key or a media path breaks the item in that language (test it with a `"locale"` case); sounds that a library asks for by URL
  (SingleChoiceSet's sound effects) stay silent.
- A bench: a probe point or option label that gives the fault away ("TP4 (broken track)"); two faults no instrument can tell
  apart (then they are one option, or the bench needs another point); a fault without an option (the validators refuse it); a
  budget so tight that a careful learner runs out.
