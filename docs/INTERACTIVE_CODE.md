# code@1 — coding activities

A code@1 activity is **real code the learner writes**: starter files in a language, a **Run** button, and tests (some hidden) that
grade the result. The learner edits the files in the activity, presses **Run** to see what the program prints (or the tables a SQL
query returns, or the figures a Python program draws), and **Run the tests** to see which tests pass. The score is the share of the
tests' weight that passes; the attempt passes when every test passes. It is the first part of the plan "teach software tools inside
the app" (`docs/adr/052-code-activities.md`): the code workshop (#/playground, the debugger, more languages) and the real tools come
after it.

Use it when the skill **is** writing code: a function, a query, a small program, reading data with a library. When the idea is a
model the learner explores, use the engine library (sim-spec@1), py-module@1 or a minigame (html-app@1) instead.

## 1. Languages and where they run

Everything runs **in the learner's browser**, sealed off: no server sees the code, and the code reaches no network.

| `language` | Runs on | Files | Notes |
|---|---|---|---|
| `python` | Pyodide 0.27.7 (Python 3.12), the same pinned runtime as py-module@1 | `.py`, `.txt`, `.csv`, `.json` | first use downloads Python once (about 17 MB, more with packages); offline after; `input()` reads the Input box; matplotlib figures appear under the output |
| `javascript` | a Worker in a sandboxed frame | `.js`, `.txt`, `.csv`, `.json` | `console.log`, `input()` / `readLine()` read the Input box; `assert`, `assertEqual` in tests |
| `typescript` | the same, after the types are removed (sucrase) | `.ts`, `.js`, `.txt`, `.csv`, `.json` | types are not checked (the code runs as JavaScript); line numbers stay those of the file |
| `sql` | SQLite (sql.js 1.13.0, `engine/vendor/sqljs/`) | `.sql` | a fresh database per run, built from `sql.setup` |

Go, Rust, Java, C/C++ and Bash come with the code workshop and the server runner (PR 2 and PR 4 of the plan); DuckDB and PGlite
as more `sql.engine`s with the workshop.

**Python packages.** `packages` lists what the code imports, from Pyodide's scientific set (each loads only when an activity lists
it): numpy, scipy, pandas, matplotlib, sympy, networkx, scikit-learn, statsmodels, scikit-image, pywavelets, biopython, astropy,
xarray, shapely, duckdb, polars, pyarrow, sqlalchemy, beautifulsoup4, lxml, pillow, regex, pydantic, nltk, igraph, cvxpy-base, h5py,
opencv-python, mpmath (`PY_BASE` in `src/features/content/domain/activities/rules.ts`, pinned by `tools/fetch_pyodide.py`), and the
allow-listed extras (`tools/pywheels_allow.json`, `requiresNetwork: true`). PyTorch, TensorFlow, JAX and PySpark do not run in a
browser: they come with the server runner.

## 2. The sandbox

* Each run (and each test) is a **new Worker** inside a frame with `sandbox="allow-scripts"` (an opaque origin: no cookies, no
  storage, no access to the app) and a Content-Security-Policy that allows only the runner's own script (by its hash), `blob:`
  workers, WebAssembly and **`connect-src 'none'`**: `fetch`, XHR, WebSocket, `importScripts` and new workers make no request
  (`tests/activities_code.js` D counts them with a beacon server).
* A run that takes longer than `timeMs` (default 5 s, 0.5–10 s) is **stopped** (the Worker is terminated; Python's runner is
  restarted) and says so. An endless loop never freezes the page.
* Python runs in py-module@1's runner (its own sandboxed frame and Worker, the step budget), with the item's files written to a
  fresh folder each time.
* Output is cut at 16 KB per stream; a SQL result at 500 rows.

## 3. In a pack

The folder `activities/<id>/`:

```
activities/<id>/
  code/main.py          the starter files the learner edits (1–8 files; the entry is one of them)
  code/data.csv         …more files (readonly lists those the learner may read but not change)
  solution/main.py      the model answer (shown on reveal; activity_test.py checks that it passes every test)
  checks.json           the tests
  setup.py              (optional) code run before each test (setup.sql: the tables and rows of a sql item)
  strings.<locale>.json the words: title, task, every test's label
```

and its entry in `activities/activities.json`:

```json
{ "id": "code-median", "runtime": "code@1", "language": "python", "entry": "activities/code-median/code/main.py",
  "task": "task", "title": "title", "stdin": "3 1 2", "timeMs": 4000, "packages": ["numpy"],
  "readonly": ["data.csv"], "stateVersion": 1, "capabilities": ["state", "events"],
  "fallback": { "media": "code-median-still", "text": "…what it asks and the idea of the answer, for a learner who cannot run it" } }
```

`make_pack.py` puts the files inline (`files`, `solution`, `tests`, `setup`, `sql.setup`); `unpack.py` writes them back as folders.
A sql item has `"sql": {"engine": "sqlite"}` and its tables in `setup.sql`.

**Tests** (`checks.json`, 1–40; at least one visible):

| Kind | Fields | Passes when |
|---|---|---|
| code | `code` | the test code (run after the learner's entry, in the same namespace: Python `assert`, JavaScript `assert(c, msg)` / `assertEqual(a, b)`) raises nothing |
| output | `output`, `stdin?`, `match?` (`exact`, `trim`, `lines`, `contains`, `regex`) | the program run with `stdin` prints `output` |
| sql rows | `rows`, `columns?`, `ordered?` | the last statement's result has these rows (in any order unless `ordered`) |
| sql query | `query` | the query, run on the database after the learner's statements, returns a true first value (for INSERT / UPDATE tasks) |

Every test has a `label` (a key of the string tables), and may have `weight` (default 1) and `hidden: true`. A hidden test shows
the learner only "Hidden test n" and ✓ / ✗, never its code or its expected output; a visible failure says why (the assertion's
message, expected / printed, the rows that differ).

**Grading.** A sim exercise uses the activity with `"grade": {"mode": "reported"}`: the activity reports `{score, passed, detail}`
after each **Run the tests** ("3/4"). `checks` grading is refused (the app does not see a program's values).

**Limits.** Files 32 KB each and 48 KB together; one run (files, setup, tests) at most 56 KB (it travels in one message of the
activity protocol); test code 8 KB; `stdin` 16 KB.

**Practice, not a model.** code@1 is practice of a real skill, not a simulation: it counts neither in the mix of engines
(`pack.engines`, Q9) nor in the share of minigames (`pack.games`, Q10). A chapter about programming still needs its explorations and
games for the ideas; code@1 is where the learner writes the code.

## 4. For authors

1. `python3 activity_new.py SUBJECT_DIR my-id --runtime code@1` (a Python function, from `code-median`) or
   `--from sql-top-customers` (a SQL query over two tables).
2. Write the task, the starter files (enough to start, never the answer), the model answer and the tests: the obvious case,
   the edge cases (empty input, repeats, unsorted, large values), the mistakes learners make. Hide the tests that would give the
   answer away, keep the ones that say what is asked visible.
3. `python3 activity_lint.py SUBJECT_DIR` (the rules above) → `python3 activity_test.py SUBJECT_DIR`: every language starts, and
   **the model answer passes every test while the starter files do not**. Python items need the pinned Python files
   (`NOEMA_PYODIDE_SITE`, as for py-module@1).
4. Add the block (`{"t": "interactive", "activity": "my-id"}`) or the sim exercise (`"grade": {"mode": "reported"}`).

## 5. In the app

The editor shows the files as tabs (read-only ones marked), with line numbers; Tab indents, Shift+Tab unindents, Ctrl/⌘+Enter runs,
Escape then Tab leaves the editor. **Start over** (after a confirmation) puts back the starter files. The learner's files are saved
as the activity's state. On a reveal a **Model answer** tab appears. It fits 320 px: the editor, the output and the tables scroll
inside themselves, the page never sideways. The words are the app's (`engine.act.code.*`, every UI language).

The runtime is `src/runtimes/code` (`runtime.ts` the view, `sandbox.ts` JavaScript / TypeScript / SQL, `python.ts` Python); the
checks are `src/features/content/domain/activities/code.ts` (the app, the connector and the tools share them).
