# ADR 052 · Coding activities (code@1): real code in the browser, graded by hidden tests

* **Status:** accepted (2026-12-23); PR 1 of the plan "teach software tools inside the app" (plan doc "Πλάνο: κώδικας και
  εργαλεία", 2026-11-08; the owner lifted the hold on 2026-12-23).
* **See:** ADR 001 (interactive activities: the sandbox, the protocol, D7/D9 Pyodide), the activity runtimes as plugins
  (`src/runtimes`), docs/INTERACTIVE_CODE.md

## Context

The owner wants learners to practise software, first by writing code, then in real tools (Blender, AWS, Docker, Kubernetes,
Git, Databricks, Fabric, Palantir…). The existing runtimes let a pack's author run code (html-app@1, py-module@1, wasm-module@1),
but none lets the **learner** write code and be graded on it. The plan puts code first: an activity in a pack (this ADR), then a
code workshop with a debugger, then the tools (a Tool port, a server runner on the cluster, streamed desktop programs).

## Decision

- **One generic runtime, code@1**, for every language, separate from py-module@1 (the owner's choice: py-module@1 stays the
  author's Python engine behind a sim-spec; code@1 is the learner's code). An item names its `language`; each language is an
  adapter behind one small interface (`CodeRunner.run(job)` in `src/runtimes/code/types.ts`): JavaScript and TypeScript (types
  removed by sucrase) in a Worker, SQL on SQLite (sql.js), Python on py-module@1's pinned Pyodide service. A new language is a new
  adapter, not a new runtime.
- **In the browser, sealed.** A frame with `sandbox="allow-scripts"` and a CSP with `connect-src 'none'`. JavaScript, TypeScript
  and SQL get one Worker per run and per test, terminated when its time runs out; Python runs in py-module@1's sandboxed runner, one
  interpreter per page, restarted when its time runs out. No server sees the learner's code.
- **One time rule, stated once** (docs/INTERACTIVE_CODE.md §6). `timeMs` (0.5–10 s) is the time of **Run** in every language. A
  Python test gets its own `timeMs` (the first import of the listed packages is part of the start, not of a test); a JavaScript,
  TypeScript or SQL test run has one budget for all its tests together, so a function that never returns cannot lock the page for
  `timeMs` × the number of tests. A **Stop** button ends any run or test run at once.
- **An output cap.** 16,384 characters of stdout and stderr together in JavaScript, TypeScript and SQL (`CODE_LIM.outputChars`); in
  Python what fits the runner's reply (the error kept first); cut by the runner and marked as cut;
  a SQL result at 500 rows. Go, Rust, Java and the heavy Python libraries
  (PyTorch, TensorFlow, JAX, PySpark) need the server runner (gVisor pods on the cluster, a later PR and its own ADR).
- **Tests decide, the activity reports.** Tests are code, expected output (five match modes), SQL rows or a SQL query; each has a
  label, a weight and may be hidden (the learner sees only ✓ / ✗). The activity reports `{score: passed weight / total weight,
  passed: all pass, detail: "p/t"}` through the protocol; a sim exercise grades it with `{"mode": "reported"}`.
- **One check, shared.** `checkCodeItem` (`src/features/content/domain/activities/code.ts`) is pure and runs in the app, the
  connector and the tools; the pack carries the files inline (make_pack.py reads `activities/<id>/code/`, `solution/`,
  `checks.json`, `setup.<ext>`). Limits keep one Python run inside one 64 KB `py:step` message of py-module@1's runner (files 48 KB;
  the job, with `setup`, `sql.setup`, `stdin` and the tests, 56 KB); the other languages keep the same limits, so that no item
  depends on its language. An output test's regular expression runs on the page, so the check refuses a pattern over 500
  characters, a repeated group that repeats inside and a back-reference. Since the second review of phase 1 the pattern runs off
  the page instead: JavaScript and TypeScript match it in the sandboxed frame, in a Worker of its own, on what is left of the test
  run's budget (a slow pattern is a timeout), and the runner's `matchRegex` does the same for Python's output tests. The check
  stays as a lint, and also refuses a group repeated a fixed number of times (`(.*a){12}`) and a repeated alternation whose
  branches can match the same text (`(a|a)*`). The check also refuses a Python import of a package of the scientific set that
  `packages` does not list, in the starter files, the model answer, `setup` and the tests' code.
- **The author's proof.** `activity_test.py` starts the activity in every language of the string tables, then runs the model
  answer (every test must pass) and the starter files (they must not all pass) once, in English when the item has it: the tests do
  not depend on the language.
- **Practice is not a model.** code@1 counts neither in the engine mix (Q9) nor in the minigames' share (Q10): those rules are
  about how ideas are explored, and code@1 is the skill itself. The owner can reverse this in one line
  (`PRACTICE_RUNTIMES` in rules.ts).
- **Data files and test messages (second review of phase 1).** A JavaScript or TypeScript program reads the item's data files
  (`.txt`, `.csv`, `.json`) with `readFile(name)` / `readJson(name)`, locked like `assert`; Python reads them with `open()`. A
  failed `assertEqual` without its own message sends the two values (`CodeError.expected`, `got`), and the activity words them in
  the learner's language. `timeMs` is clamped once (`clampTime`, `src/runtimes/code/types.ts`); a unit test
  (`src/composition/code-limits.test.ts`) keeps the constants the runtime copies from `CODE_LIM` and `PY_IMPORTS` equal to them.
- **Pyodide's scientific set.** Activities may list 29 Pyodide packages (data, AI/ML, biology, physics, maths, data
  engineering: `PY_BASE`), each pinned and loaded only when listed; matplotlib draws with Agg and the figures (at most two
  small PNGs) are shown under the output.

## Consequences

- A pack can teach programming with graded practice that works offline after the first use (Python) or at once (JS, TS, SQL).
- The harness bundle grows by sucrase (budget 5984 → 6272 KB); the app's start path does not (the runtime is a lazy piece).
- The author form (#/author) and the code workshop (#/playground, CodeMirror, the debugger, more SQL engines) are the next PR.
- Hidden tests are hidden from the learner's view, not secret: they travel in the pack like every exercise's key.
- The CI runs the Python path too (`tests/run_e2e.sh` runs `tests/activities_code.js --python`; the e2e job caches the pinned
  Pyodide files in `~/.cache/noema-pyodide`, keyed on `tools/pyodide_manifest.json` and `tools/pywheels_allow.json`).
