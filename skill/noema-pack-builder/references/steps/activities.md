# noema-pack-builder — activities

## 3a. Interactive activities — mandatory: a MINIGAME in every chapter, many varied others (flow step `activities`; INTERACTIVE.md)
**Activities are not optional.** Every chapter has at least one **educational minigame, not sliders feeding a plot**; a chapter
where no game would teach anything says why in `map.noGame` (a real reason). Its other activities run on the engine that fits each
idea best (an explorer where reading the plot is the skill, Python, H5P, the circuit bench…), varied, well made and many: ≥ 2 per
chapter and one per 3 sections (rule `pack.games`, Q10 of CONTENT_SPEC.md; make_pack.py and every upload refuse a pack that fails it;
INTERACTIVE_AUTHORING.md "Every activity is a minigame"). A minigame is:
- a small game in a **2D or 3D world** (an `html-app@1` mini-app with `"game": {"goal", "teaches", "play", "world", "levels"}`;
  start from `--from newton-cannon`) whose things **act on their own** — they move, fall, grow, spread, collide, decay — by the model
  of an **engine of the library** it lists in `"engines"` and calls with `noema.engine` (run it at the learner's move for the whole
  stretch that follows; animate the samples with `requestAnimationFrame`);
- the learner **acts in the world itself** (aim, launch, build, connect, route, steer, place, sort, treat, argue, schedule, probe…:
  drag, tap, keys; the same moves from the keyboard and a small number panel for screen readers) — never only a slider;
- a **goal** in the world, **feedback** in the world plus a line that says what happened (never the answer), **levels** from the
  section's idea alone to the hardest case, each using only what the theory taught by then (Q0), and a **score** it reports
  (`noema.result`): a theory block to play and a `sim` exercise (`grade: {"mode": "reported"}`, `task.params` picks the level);
- one in every chapter at least (or `map.noGame` says why); there is no share of games to reach — the other activities are the
  engine that fits each idea best;
- no engine models the world → `noema_request_engine` (what it must compute, inputs, outputs, sources), and build the game on the
  closest engine meanwhile;
- build it on the **game kits** (`"kits"`, references/INTERACTIVE_GAMEKIT.md): `game` (NoemaGame: loop, input, theme colours, levels,
  score), `physics2d` (planck.js: things that push, fall, swing, collide), `three` + `physics3d` (a 3D world; Jolt Physics, cannon-es
  where Jolt cannot start; a 2D view where WebGL is missing) — start from `--from balance-beam` (2D physics) or `--from block-tower` (3D);
- a **3D model** (an organ, a machine part, a molecule) only when the game needs a real-looking object (shapes built in code
  otherwise): `python3 scripts/model_new.py work/<id> <activity-id> <key> recipe.py --what "…"` makes it in Blender as a DRAFT and draws
  it (`models/<key>.v<N>/sheet.png`). **You MUST show the learner that sheet and say what the model is (parts, sizes, what moves, the
  source you checked it against), then STOP and wait for their answer.** Every change they ask for is a new run (version N+1): tell
  them "version N+1 is ready for review" with its new pictures. Only on their explicit yes to version N:
  `python3 scripts/model_approve.py work/<id> <activity-id> <key> N`. make_pack.py and the app refuse a model that is not approved
  in exactly its current version — never approve one yourself, never on a guess of what the learner wants.

**And every pack — every Roadmap node on its own — uses a heterogeneous mix of engines, each chosen as the best fit for its idea**
(rule `pack.engines`, Q9 of CONTENT_SPEC.md; make_pack.py and every upload refuse a pack that fails it):
1. **First read the FULL list of engines** — references/ENGINES_CATALOGUE.md (every engine and runtime — the library, the circuit,
   thermal, pid, rf and twin engines, Python, H5P, mini-apps, WASM, outside pages — each in its chapter's own words) and
   references/INTERACTIVE_LIBRARY.md, then the whole chapter of every engine you consider for an idea (its section of
   references/LIBRARY_ENGINES.md, or its references/INTERACTIVE_*.md) — and `python3 scripts/audit.py work/<id>`, which names the library engines that fit each chapter.
2. **For each idea where playing teaches, pick the engine that models that idea best** (a process over time → ode or des, chance →
   prob, a network → graph, a shape → geom, inheritance → genetics, events in time → timeline, a place → map, an argument → logic,
   rhetoric, philo or law, a diagnosis → clinic or med, a crowd → agents, a field → field…), never the familiar one out of habit.
   Plan the pack's games across its chapters before writing.
3. **Spread the uses**: each interactive block and each `sim` exercise is one use of every kind of engine its activity runs on;
   ≥ 5 kinds (the floor, not the target: aim for 8 or more, one per idea whose best engine differs), no kind over 35 % of the uses, the uses spread over ≥ 4 kinds in effect (1 / Σ share²). One engine almost everywhere
   plus four token uses is refused. A kind is a `sim-spec@1` engine, an engine a mini-app or a part uses, `wasm-module@1`, or a
   runtime with no engine of its own (a mini-app without engines, `py-module@1`, `h5p@1`, `external-embed@1`).
4. No engine fits an idea → `noema_request_engine`.

Each one goes where the learner learns by **playing**: a cause to feel, a trade-off to balance, a process to steer, a fault to hunt,
a decision with consequences. Never for a fact or a static diagram.
```bash
python3 scripts/activity_new.py work/<id> <activity-id> --from newton-cannon   # A MINIGAME (also the default without --from): a canvas world on ode@1, drag to aim and fire, 3 levels, a number panel, tests.json — change the world, the engine's model, the levels
python3 scripts/activity_new.py work/<id> <activity-id> --from cheapest-route  # a minigame on graph@1 (an SVG map, a route to choose)
python3 scripts/activity_new.py work/<id> <activity-id> --from balance-beam    # a minigame on the game kits: NoemaGame + 2D physics (planck.js), drag blocks onto a lever
python3 scripts/activity_new.py work/<id> <activity-id> --from block-tower     # a 3D minigame: three.js + 3D physics (Jolt, cannon-es fallback), a 2D side view without WebGL
python3 scripts/activity_new.py work/<id> <activity-id> --runtime sim-spec@1   # rarely, an explorer (rc-lowpass): spec.json, strings, tests.json, a fallback picture — only where reading the plot itself is the skill
python3 scripts/activity_new.py work/<id> <activity-id> --from rc-transient     # a circuit (circuit-mna@1): a netlist, R and C on sliders, a scope trace
python3 scripts/activity_new.py work/<id> <activity-id> --from led-bench        # a fault-finding bench: a hidden fault, multimeter/scope/logic, a diagnosis graded by checks
python3 scripts/activity_new.py work/<id> <activity-id> --from py-filter        # Python (py-module@1, numpy): main.py step() feeds a spec's controls and plots — only when numbers need real numerics (17–37 MB download, website only)
python3 scripts/activity_new.py work/<id> <activity-id> --runtime code@1        # the learner writes code (code@1: Python, JavaScript, TypeScript, SQL), hidden tests grade it; --from sql-top-customers for a SQL query; activity_test.py checks the model answer passes and the starter does not (docs: INTERACTIVE_CODE.md)
python3 scripts/activity_new.py work/<id> <activity-id> --from heatsink        # or pid-tune, lora-link, sensor-node: heat (thermal@1), a control loop (pid@1), a radio link (rf@1), an IoT node twin (twin@1)
python3 scripts/activity_new.py work/<id> <activity-id> --from wasm-oscillator # rarely: a spec whose model is a WebAssembly module (wasm-module@1); activity_lint checks the module
python3 scripts/activity_new.py work/<id> <activity-id> --from alias-lab   # an older plain mini-app (sliders, no game): only as a starting point for code, never as the finished activity
python3 scripts/activity_new.py work/<id> <activity-id> --runtime h5p@1 --from item.h5p   # an existing H5P package (drag and drop, blanks…), unchanged; translate its content.json
python3 scripts/activity_lint.py work/<id>                 # the same rules as make_pack.py (also what an H5P package, a WebAssembly module or an outside page may be)
python3 scripts/activity_test.py work/<id>                 # in a real browser with the app's runtime: every language, tests.json cases (right AND tempting wrong)
python3 scripts/activity_preview.py work/<id> <activity-id>  # light, dark, 360 px, fallback screenshots: look at each one
```
Use it as a theory block `{"t": "interactive", "activity": "<id>"}` (explained in detail right after it) and/or a `sim` exercise
(`task.params`; `grade: {"mode": "checks", "checks": [{"expr": "err <= tol", "label": "checkFc"}]}` on a sim-spec — the app checks
the values itself, also on Python's outputs — or `{"mode": "reported"}` on a mini-app or an H5P item (the score H5P reports); hints that lead to the idea, never the answer; add `"sim"` to the map's
`fits.types`; a bench is graded on `correct` and `measurements`, its fault set by `task.params.fault` — INTERACTIVE_AUTHORING.md
"A good fault-finding bench"). Every word from the string tables (a spec names keys; a mini-app calls `noema.t(key)`), one table per language of
the pack (an H5P item instead: `activities/<id>/content.<locale>.json`, its content.json translated, one per language of the pack;
its `item.h5p` travels beside the pack and `noema_finish_upload` asks for it — INTERACTIVE_AUTHORING.md "When to use H5P"); a
fallback picture + text that teaches the same An outside page (`external-embed@1`: PhET, GeoGebra, Desmos — only
the providers in `scripts/embed_allow.json` with status allowed; `activity_lint.py` checks the URL) goes only in a theory block, never a
`sim`; the theory must stand without it (it is off unless the site enables it, and needs the network) — INTERACTIVE_EMBED.md.
