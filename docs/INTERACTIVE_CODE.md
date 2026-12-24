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

**Data files (JavaScript, TypeScript).** The item's files that are not code (`.txt`, `.csv`, `.json`) are there for the program to
read: `readFile(name)` returns a file's text (`readFile("data.csv")`, also `"./data.csv"`), `readJson(name)` its JSON value, and a
name the item does not have throws a `FileNotFoundError`. The program reads the files as the learner has them now (an editable data
file too); like `assert`, both names are locked. Python reads the same files with `open()` from its work folder.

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
* That is how JavaScript, TypeScript and SQL run. Python does not get a new Worker per run or per test: it runs in one interpreter
  per page, kept between runs (see below and §6).
* A run that takes longer than `timeMs` (default 5 s, 0.5–10 s) is **stopped** (the Worker is terminated; Python's runner is
  restarted) and says so. An endless loop never freezes the page.
* How `timeMs` counts (§6): **Run** gets `timeMs`. In Python each test gets its own `timeMs`, and the first import of the listed
  packages does not count against it. A JavaScript, TypeScript or SQL test run has **one** budget for all its tests together. A **Stop**
  button ends a run or a test run at once, in every language.
* Python runs in py-module@1's runner (its own sandboxed frame and Worker, the step budget), with the item's files written to a
  fresh folder each time.
* Every Python run and every test starts from a clean slate on the shared interpreter: the work folder is emptied, and builtins,
  `sys.modules` (the learner's own modules are removed), `sys.path`, the standard streams, the recursion limit, `os.environ`,
  warnings, the random seeds and matplotlib are put back (`src/runtimes/code/python.ts`). The state inside a library the code
  imported (numpy's print options, pandas' options) is not put back. An `exit()` or `sys.exit()` before a code test's own code ends
  fails that test.
* Output: JavaScript, TypeScript and SQL keep 16,384 characters of stdout and stderr together (`CODE_LIM.outputChars`); Python cuts
  its output to fit the runner's reply, keeping the error first. Either way the output then says that it was cut. A SQL result keeps
  500 rows. 16 KB (`CODE_LIM.output`) is also the most an output test's expected `output` may hold.
* JavaScript and TypeScript run in strict mode. `isMain` is true in Run and in output tests and false in code tests, like Python's
  `__name__ == "__main__"`: code that reads input at the top level belongs under `if (isMain) { … }`. After the main part ends, Run
  and output tests wait, within the budget, for the timers the program set.
* What the tests grade cannot be forged by accident: each run carries a secret the harness keeps out of the learner's reach
  (JavaScript also locks `assert`, `assertEqual` and `input`), and a Run of Python carries no tests. A determined learner who
  rewrites other built-ins, or reads the harness's frames in Python, may still fool a test; tests compare with `assert` /
  `assertEqual`.
* Python's harness keeps its own `exec`, `compile` and builtins, and puts back the builtins and the modules it relies on before
  each test. A code test counts only when its own last line ran, and any exit during a code test fails it. `js`, `pyodide`,
  `pyodide_js` and `_noema_bridge` cannot be imported while the learner's code runs. An output test compares the whole output up to
  16,384 characters and draws no figures; its regular expression (`"match": "regex"`) is matched in the sandbox's Worker, like
  JavaScript's. Still possible for a determined learner: walking frames, closures or the garbage collector to the harness's secret,
  rewriting closure cells, skipping test lines with a trace function, shadowing a builtin with a module-level name, or an object
  whose `__eq__` is always true. Write tests that check types as well as values where it matters (`assert type(x) is int`).

### Earlier wording (a record)

The lines in this part are what the doc said before the reviews of the coding activities, kept word for word; where they differ
from the text above, the text above holds.

**Before the phase 1 review.** The first two lines below described the sandbox before the phase 1 review of the coding activities; the two after them are the
corrections made then ("the line above" is the second line, "the line before it" the first). They are kept word for word as a
record; the bullets above say how the runners work now.

* The folder is fresh, the interpreter is not: modules the learner's code changes, and the state of the libraries it imported,
  can outlive a run. Tests must not depend on a clean interpreter.
* Output is cut at 16 KB per stream; a SQL result at 500 rows.
* Correction to the line above: JavaScript, TypeScript and SQL keep 16,384 characters of stdout and stderr together
  (`CODE_LIM.outputChars`); Python cuts its output to fit the runner's reply (about 50,000 Latin or 6,000 Greek or Cyrillic
  characters), keeping the error first. Either way the output then says that it was cut. 16 KB (`CODE_LIM.output`) is also the most
  an output test's expected `output` may hold.
* Correction to the line before it, since the phase 1 review: every Python run and every test starts from a clean slate on the
  shared interpreter. The work folder is emptied, and builtins, `sys.modules` (the learner's own modules are removed), `sys.path`,
  the standard streams, the recursion limit, `os.environ`, warnings, the random seeds and matplotlib are put back
  (`src/runtimes/code/python.ts`). An `exit()` or `sys.exit()` before a code test's own code ends fails that test.

**Before the second review.** An output test's regular expression ran on the page; §3 and §6 said so in these words (§3 now says
where it runs):

An output test with `"match": "regex"` has a pattern of at most 500
characters, with no repeated group that repeats inside (such as `(a+)+` or `(\d+,)*`) and no back-reference: the pattern runs on the
page, and such a pattern could freeze it (`riskyRegex` in `code.ts`).

* What a run sends back is data: the activity compares it with the tests (output modes, rows, check queries) on the page, and an
  output test's regular expression is kept safe by the check (§3).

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

A failed `assertEqual` without a message of its own sends the two values (`expected`, `got` on the error), and the activity words
them in the learner's language; an author's message is shown as it is.

A rows test compares the **last result set** the learner's statements return: a statement that returns no rows (an UPDATE after the
SELECT) does not replace it. The result is cut at 500 rows before it is compared, so an expected result has at most 500 rows.

**Grading.** A sim exercise uses the activity with `"grade": {"mode": "reported"}`: the activity reports `{score, passed, detail}`
after each **Run the tests** ("3/4"). `checks` grading is refused (the app does not see a program's values).

**Limits.** Files 32 KB each and 48 KB together; one run (files, setup, tests) at most 56 KB (it travels in one message of the
activity protocol); test code 8 KB; `stdin` 16 KB.

The 56 KB cover everything one run carries: the files, `setup`, `sql.setup`, `stdin` and the tests. Only a Python run travels in one
message (py-module@1's `py:step`, at most 64 KB); JavaScript, TypeScript and SQL reach the sandbox over a private channel, and keep
the same limit so that no item depends on its language.

An output test with `"match": "regex"` (a JavaScript regular expression, flag `m`) has a pattern of at most 500 characters. In
JavaScript and TypeScript the pattern is matched in the sandboxed frame, in a Worker of its own, on what is left of the test run's
budget: a slow pattern makes that test a timeout and never freezes the page (`matchRegex` of the runner in `sandbox.ts` offers the
same to Python). The check refuses the patterns that are slow by construction: a group repeated more than once that holds a
repetition of variable length (`(a+)+`, `(\d+,)*`, `(.*a){12}`), a repeated group whose alternatives can match the same text
(`(a|a)*`, `(\d|x)+`; `(ab|cd)+` is fine) and a back-reference (`riskyRegex` in `code.ts`).

**Practice, not a model.** code@1 is practice of a real skill, not a simulation: it counts neither in the mix of engines
(`pack.engines`, Q9) nor in the share of minigames (`pack.games`, Q10). A chapter about programming still needs its explorations and
games for the ideas; code@1 is where the learner writes the code.

## 4. For authors

1. `python3 activity_new.py SUBJECT_DIR my-id --runtime code@1` (a Python function, from `code-median`) or
   `--from sql-top-customers` (a SQL query over two tables).
   The new item's `entry` is the reference's own entry (`code/main.py`, `code/query.sql`), whatever other files `code/` holds.
2. Write the task, the starter files (enough to start, never the answer), the model answer and the tests: the obvious case,
   the edge cases (empty input, repeats, unsorted, large values), the mistakes learners make. Hide the tests that would give the
   answer away, keep the ones that say what is asked visible.
3. `python3 activity_lint.py SUBJECT_DIR` (the rules above) → `python3 activity_test.py SUBJECT_DIR`: every language starts, and
   **the model answer passes every test while the starter files do not**. Python items need the pinned Python files
   (`NOEMA_PYODIDE_SITE`, as for py-module@1).
   The languages are checked for their words (each string table starts the activity); the tests are graded once, in English when
   the item has English strings, because tests do not depend on the language.
4. Add the block (`{"t": "interactive", "activity": "my-id"}`) or the sim exercise (`"grade": {"mode": "reported"}`).

## 5. In the app

The editor shows the files as tabs (read-only ones marked), with line numbers; Tab indents, Shift+Tab unindents, Ctrl/⌘+Enter runs,
Escape then Tab leaves the editor. **Start over** (after a confirmation) puts back the starter files. The learner's files are saved
as the activity's state. On a reveal a **Model answer** tab appears. It fits 320 px: the editor, the output and the tables scroll
inside themselves, the page never sideways. The words are the app's (`engine.act.code.*`, every UI language).

The runtime is `src/runtimes/code` (`runtime.ts` the view, `sandbox.ts` JavaScript / TypeScript / SQL, `python.ts` Python); the
checks are `src/features/content/domain/activities/code.ts` (the app, the connector and the tools share them).

## 6. The runners: time, output and size

Every language is an adapter behind one port, `CodeRunner.run(job)` in `src/runtimes/code/types.ts`: the activity (`runtime.ts`)
hands it the learner's files, `setup`, `stdin` and the tests, and gets back what the program printed, its error, its tables and
figures, and one result per test. The limits are those of `CODE_LIM` in `src/features/content/domain/activities/code.ts`, stated
once for every adapter:

| | Run | Run the tests |
|---|---|---|
| JavaScript, TypeScript | one new Worker, stopped after `timeMs` | one new Worker per test; **one** budget for the whole test run |
| SQL | one new Worker, stopped after `timeMs` | one new Worker per test; **one** budget for the whole test run |
| Python | the shared interpreter, stopped after `timeMs` (then restarted) | each test stopped after its own `timeMs`; the tests that finished before a stop keep their result |

* `timeMs` is 500–10,000 ms (default 5,000). Python's first start (the runtime and the listed packages, with their first import) has
  its own budget and never counts against `timeMs`.
* **Stop** ends what runs now: the Worker is terminated, or Python's interpreter is restarted (the next press starts it again).
* Output: 16,384 characters of stdout and stderr together in JavaScript, TypeScript and SQL (`CODE_LIM.outputChars`), and what
  fits the runner's reply in Python; cut in the runner and marked as cut; a SQL result at 500 rows (a cut result never passes a rows
  test, and a rows test compares the last statement's result);
  at most two small figures (PNG) per Python run.
* Size: one run's job at most 56 KB (`CODE_LIM.jobBytes`, §3 "Limits"), because a Python job travels in one 64 KB `py:step`
  message.
* What a run sends back is data: the activity compares it with the tests (output modes, rows, check queries). A regular expression
  of an output test is matched off the page, under the budget (§3).
* `timeMs` is clamped once, by `clampTime` (`src/runtimes/code/types.ts`, also exported by `grade.ts`), for the activity and every
  runner; the limits the runtime copies from `CODE_LIM` (`OUT_MAX`, `ROWS_MAX`, the time bounds, the Python imports of
  `PY_IMPORTS`) are checked against it by `src/composition/code-limits.test.ts`.

## The code workshop (#/playground)

A free place to write and run code, beside the activities: `src/composition/shell/workshop-page.ts` (the page, its tab, who sees
it), `src/composition/workshop-screen.ts` (the screen, the lazy piece build/workshop.js) and `src/features/workshop/domain` (the
projects as data, with their unit tests). It reuses code@1's parts: the editor door, the browser sandbox (JavaScript, TypeScript,
SQL) and the Python runner on the app's Pyodide service, each Run with a 10 s budget; the SQL view (Result · Plan · Schema) and the
Python debugger come in as plugins of the piece (`src/composition/workshop-piece.ts`).

* **Projects.** A project is a few files in one language (Python, JavaScript, TypeScript or SQL: the list at the top), with the
  file Run starts and what the Input box holds. They are kept in the account's store (`noema1:<account>:a:workshop` and one key
  per project, `workshop.p.<id>`), so the backups and the sync carry them; at most 16 files and 200,000 characters a project.
  The side list (one button on a phone) has the projects, the open project's files, each with ⋮ Rename · Duplicate · Delete
  (Undo for 8 s), and Examples (two or three per language) at its foot; an example opens as a new project.
  There is no synced list of the projects: the list is the project keys that exist (`workshop.p.<id>`), so projects made on two
  devices all stay once the sync has brought them, and which project is open is this device's own (`meta:workshop.current`, never
  synced). A project's key holds its files only; its History (the snapshots, and the activity's files as last handed over) is a key
  of its own, `workshop.s.<id>`, written only when a Run keeps a snapshot, so typing never rewrites the History. An older index
  (`a:workshop`) gives its open project to the device and is removed; an older project's snapshots move to its History key the
  next time it is saved.
* **Language.** The language list never changes a project by itself. With a project open, picking another language asks: a new
  project in that language, convert this one, or cancel. With no project, it picks the language of New. The Examples list every
  language, grouped, the chosen language first.
* **Run and the entry.** Run starts the project's entry (▸ in the file list; ⋮ › "Run this file first" moves it). When the open
  file is other code of the project's language, "Run <file>" under the editor runs that file once, without moving the entry.
* **History.** Each Run keeps a copy of the files (none when nothing changed since the last one), the last 20. History brings one
  back; the files as they were are kept first, so that step can be taken back too.
* **From an activity.** code@1's "Open in workshop" (`RuntimeHost.openWorkshop`, only where the app has the workshop) opens the
  activity's own project: made from the learner's files the first time (an SQL item's `sql.setup` as `setup.sql`), the same
  project every later time, with the learner's own changes. "Back to exercise" returns to the page the activity was on;
  ⋮ › "Take the exercise's code again" brings its files back (the project's files kept in History first). The model answer and the
  tests never go to the workshop.
* **SQL.** `setup.sql` and `schema.sql` build the database; Run runs the open query file on it.
* **Who sees the tab.** Settings › What I learn › Code workshop: Automatic (the default), Show or Hide. Automatic shows it to a
  learner who met a coding activity (the activity core notes each subject whose pack has one), studies a subject of a
  programming, computer-science or data field (the registry's group `ai-cs` or `data-cloud`, or a pack that teaches code), or
  already has projects. The page is always reachable by its address.

`tests/workshop.js` checks it in the built app (and `src/features/workshop/domain/projects.test.ts` the projects).

Since the first review of the workshop: it never makes a project by itself (with none it shows New and the examples), and a
project opened from an activity also takes the activity's `setup` and `packages`, so a Python exercise that imports numpy runs in
the workshop too. The runners are made once a page load and closed five minutes after the learner leaves; the first Python run
says how much it downloads and shows the download's progress. A run or a trace that ends after the learner switched projects is
kept with its own project. In the memory picture, an item whose object is far down the column shows that object's number
(→ 3) instead of an arrow, and "Show all arrows" draws those too.

Since the second review of the workshop (`src/composition/workshop-store.ts` and its unit tests in
`src/composition/workshop-store.test.ts`):
* **Nothing typed is lost to a refused save.** When the store refuses a write (the account is in use on another device or was just
  restored, or the device is full), the project as typed stays in the store's memory for the page load, per account. Opening any
  project, the open one included, gives that copy back, and it is written as soon as the store takes it (every 5 s, on the next
  change, when the page hides). Closing the tab while a copy waits asks first.
* **Changes made elsewhere.** The page listens to the sync's pulls (`noema:remote`) and to the other tabs (the store's mirror). A
  change to the open project is loaded at once when this page holds no change of its own. When both changed, this page's version
  stays and is saved, the other version is kept in History ("From another device or tab"), and a notice offers "Load the other
  version" and "Keep both". A project deleted elsewhere is closed with "Keep a copy", and a keystroke never writes it back. A
  project's History is written only while the project exists.
* **History's size.** A project's History key holds at most 1,000,000 characters, so the oldest snapshots go first. All the
  account's Histories together hold at most 4,000,000. Past that budget a Run keeps fewer snapshots and says so.
* **Under a Run.** The language question closes, and Bring back and "Take the exercise's code again" are off until the Run ends.
* **Debug after an edit.** An edit makes the trace out of date: the Debug view says so, the step's line is no longer marked, and
  "Debug again" traces the code as it is now.
* **SQL.** Leaving an SQL project while its plan is asked, then coming back, asks for the plan again. "Stopped." shows only after
  the learner's own Stop.
* **Python packages.** The Python runner boots with every package asked for so far (up to 12), so switching between a free project
  and an activity's numpy project starts Python once.
* **The page.** With no project, the language list sits beside New with its label, Run is hidden, and the examples are listed once.
  On a desktop the editor takes about half the window's height. On a touch screen the page's controls are at least 44 px. The
  tutor's character shows only its small face on this page, without its name or greeting.
* **Load failure.** When build/workshop.js cannot load (offline), the page says so with "Try again". An "Open in workshop" that
  could not open is dropped, so a later visit does not open it.

### The Python step-through (Debug)

Debug runs a Python project under `sys.settrace` (`src/runtimes/code/debug/`, the harness's `trace` step in
`src/runtimes/code/python.ts`) and shows it as a memory picture: a timeline above the editor (call-depth bars, a green mark where a
step prints), frames and objects with arrows from names to objects, the call stack as a trail, and what the step printed. The
step's line is marked in the editor. Only the learner's own files are traced (library frames are not followed). Caps: 1,000 steps,
60 % of the run's time, 40 frames (the global one and the innermost calls; the rest counted), 120 objects at most 12 links deep,
40 items a container, 80 characters a text value; a class's own `__repr__` is never called. The trace comes back in pages under
the runner's reply limit. The view has keyboard steps (arrows, Home, End) and a text alternative for screen readers.
`tests/code_debug.js` checks it in a browser.

The trace keeps the objects it saw alive while it runs, so that an id is never given to another object, but within bounds: past
64 MB of objects that only the trace still holds, it lets the oldest go (an object let go that shows up again counts as new), and
when the trace ends it drops everything it held and collects the cycles, so a later Run starts with the memory it had before. A
frame shows at most 60 variables (the rest counted). The picture is read without running the learner's code: names, attributes,
items and sizes come from the built-in types' own slots, never from a class's `__repr__`, `__str__`, `__getattribute__` or
properties, and an exception shows as its type's name and its arguments.

Since the second review of the workshop, the trace does not keep the learner's objects alive. An object that can be weakly referenced (an instance of a Python class, a function, a class, a set) is held through a weak reference: it dies when the program lets go of it, so its `__del__`, `weakref.finalize` and weak-dictionary entries act, and print, at the same moments as in a Run. A new object that later gets a dead object's id is drawn as a new object. Only the builtin containers that cannot be weakly referenced (list, tuple, dict…, which have no `__del__`) are held for their id, within the bounds above. Names (variables, attributes, keys) are cut to 80 characters and a type's name to 60 before their repr, and an int of any type past 3,000 bits shows by its size (`≈10^n`), never through `str()`.

An error of the tracer's own never becomes the program's: a value the tracer cannot read shows as `<Type object>`, a step it cannot record is left out, and the program goes on exactly as in a Run. Python switches a trace function off when it cannot call it (a program at its recursion limit leaves the tracer no room) or when the program sets its own. The trace then ends there with stop "cut", and the debugger says "The trace stopped here: Python stopped following the program (near its recursion limit, for example). The rest of the run was not followed." The output is still the whole run's.

### The SQL view (Result · Plan · Schema)

After a SQL Run the workshop asks the sandbox for `sqlInfo(setup, query)` (`src/runtimes/code/sandbox.ts`): in the same sealed
frame, on a fresh database, the setup and the query's earlier statements run, then SQLite's `EXPLAIN QUERY PLAN` of the last
statement, and the schema is read (columns with types, primary and foreign keys, NOT NULL, indexes, row counts), within 2 s.
`src/runtimes/code/sqlview.ts` shows Result · Plan · Schema as tabs: the plan as a foldable tree with plain-language hints (a scan
reads every row, a search jumps by an index, a temporary b-tree sorts…), and a click on a table or column name puts it into the
editor. `tests/code_sqlview.js` checks it in a browser.

The Result is drawn as soon as the run answers; Plan and Schema fill in when `sqlInfo` answers (they say "Reading the plan…" until
then), and the chosen tab stays chosen across Runs. `sqlInfo` is not asked after a run that timed out, failed or met an error in the
setup: Plan and Schema then say why they are empty. Stop ends a `sqlInfo` still working (`SandboxRunner.stop()`, or the
`AbortSignal` its caller passes as `sqlInfo(setup, query, { signal })`), and so does a new Run. The pure parts of the view (the
plan's tree, a step's hint, a name as SQL reads it) live in `src/runtimes/code/sqlplan.ts`, so the runner never imports the view.

## The server runner (phase 4a)

The languages a browser cannot run — Go, Rust, Java, C, C++, C#, Kotlin, Ruby, PHP, R, Bash, and Python with PyTorch,
TensorFlow, JAX or PySpark (`python-ml`) — run on our server, in the service `noema runner` (`docs/adr/072-server-runner.md`).
Each run gets its own container under gVisor, with no network, the language's limits, and is removed after. The browser's
code@1 runtime and the workshop do not send these languages there yet: the screens come in a later step, chosen by the owner.

**Where each language runs** is one table, `RUN_LANGUAGES` in `src/contracts/code-runner.ts`: `where: 'browser'` (exactly the
languages of code@1's validator, `CODE_LANGS`) or `where: 'server'`, with the server language's image, entry file, file
extensions and limits.

| Limit | Default | Notes |
|---|---|---|
| run time | 10 s | wall clock; `python-ml` 30 s |
| compile time | 30 s | none for Ruby, PHP, R, Bash, `python-ml` |
| CPU | 1 core | `python-ml` 2 |
| memory | 256 MB | Java, Kotlin, C#, Rust, R 512 MB; `python-ml` 2 GB |
| processes | 64 | Java, Kotlin, C# 128 (on Kubernetes the node's `podPidsLimit`) |
| output | 64 KB of each stream | cut and marked `truncated` |
| files | 900 KB with stdin and args | at most 64 files, safe relative paths |
| /work and /tmp | 64 MB each | /tmp allows exec: the entry compiles there |

A job may ask for less than its language allows (`limits`), never for more.

**The operation** `code.run_server` (on the API, for a signed-in learner; `docs/api/code.md`) takes `language`, `files` as
`[{path, text}]`, and optionally `entry`, `stdin`, `args`, `limits` and `activityId`, and answers the RunResult: `phase`
(`compile` or `run`), `exitCode` (null when the program was killed), `signal`, `stdout`, `stderr`, `truncated`, `timedOut`,
`oom`, `wallMs`, `compileMs`, `runMs`. A compile error, a non-zero exit, a timeout or running out of memory are results, not
errors. Each person may start 30 runs in 10 minutes, two at a time. Without a runner (`NOEMA_RUNNER_URL` unset) or with one that
does not answer, the answer is `runner.unavailable`, which the learner reads in their language. This port is
`src/ports/code-runner.ts`, the server's; the browser runners' `CodeRunner` of §6 (`src/runtimes/code/types.ts`) is another.

**The image contract** (the images: `cloud/runner/images/`, their shared entry `noema-run`): the job's files are in `/in`, read-only
to the program, with `.stdin`, `.args` (a JSON array of strings) and `.entry` (the main file) beside them; the entry copies the
files to `/work`, compiles, runs within `NOEMA_COMPILE_TIMEOUT_S` and `NOEMA_RUN_TIMEOUT_S`, lets the program's output through,
and writes last on stderr a newline and the line `NOEMA-RESULT {"phase":…,"exitCode":…,"compileMs":…,"runMs":…}`, which the
runner removes and reads.

**Running it locally.** `node tests/runner_docker.js` builds a small test image (`noema-run-test:local`, a `sh` entry that keeps
the contract), runs the Sandboxes contract against Docker and the runner over HTTP with its signature, under runsc when the Docker
Engine has it, and skips with a message when no Docker daemon answers. The settings of the runner and of the API:

| Setting | Where | What |
|---|---|---|
| `NOEMA_RUNNER_URL`, `NOEMA_RUNNER_SECRET` | API | the runner's address inside the cluster and the shared key (at least 32 characters); unset: `runner.unavailable` |
| `NOEMA_RUNNER_SECRET` | runner | the same key: every `POST /v1/run` carries `Noema-Runner-Signature` (HMAC-SHA256, 60 s, each signature once) |
| `NOEMA_RUNNER_BACKEND` | runner | `docker` (default) or `kubernetes` |
| `NOEMA_RUNNER_MAX_RUNS`, `NOEMA_RUNNER_QUEUE` | runner | runs at once (default 8) and jobs waiting (default twice that); past both `runner.busy` |
| `NOEMA_RUNNER_IMAGE_PREFIX`, `NOEMA_RUNNER_IMAGE_TAG`, `NOEMA_RUNNER_IMAGES` | runner | the images (`ghcr.io/anrpg/noema-run-<image>:1`), and per-language references `lang=ref,…` |
| `NOEMA_RUNNER_DOCKER_SOCKET`, `NOEMA_RUNNER_DOCKER_RUNTIME` | runner, Docker | the Engine's socket; `runsc` for gVisor |
| `NOEMA_RUNNER_NAMESPACE`, `NOEMA_RUNNER_RUNTIME_CLASS`, `NOEMA_RUNNER_KUBECONFIG`, `NOEMA_RUNNER_IMAGE_PULL_SECRET`, `NOEMA_RUNNER_K8S_SPLIT_STREAMS` | runner, Kubernetes | the namespace (default the pod's), the RuntimeClass (default `gvisor`, empty for k3d), a kubeconfig outside the cluster, the run pods' pull secret, `1` where the cluster splits a pod's log into stdout and stderr |

### The server runner: the screens (added 2026-12-24)

The owner picked the screens (questions 1 and 2 of the mockups): code@1 and the code workshop now send the server languages
that have an image (`SERVER_LANGUAGES_READY` in `src/contracts/code-runner.ts`: Go, Rust, Java, C, C++, Ruby, PHP, R, Bash) to
`code.run_server`, through the device's operations client (`src/composition/code-server.ts`: the site's `apiUrl` and the
signed-in learner's token). C#, Kotlin and `python-ml` follow when their images are built.
Since the first review of phase 4 (R22) that client is a device adapter, `src/adapters/device/code-server.ts`.

**Choosing a language (1 A).** The workshop's language list has two groups, "In your browser" (Python, JavaScript, TypeScript,
SQL) and "☁ On our server". A server language keeps the cloud mark beside the list once picked, with an ⓘ that gives its
limits from `RUN_LANGUAGES` (run and compile time, memory, output). A code@1 activity has one language and no list: an
activity in a server language shows the line "☁ <Language> runs on our server." with the same ⓘ above its editor.

**A run (2 B): one status line in the console's header.** While the run waits, "Running on our server…" with a spinner; the
operation answers once, so the phases come with the answer: "Done · exit 0 · run 0.4 s", and its ⓘ gives "Queued … s ·
compiled in … s · ran in … s" (queued is the time the learner waited less the compile and run times). The other endings, each
with an ⓘ that says why:

| Ending | The line |
|---|---|
| a non-zero exit | Ended with exit code N |
| a compile error | Compile error · line N, "Go to line N" (the line is marked in the editor and gets the focus); the compiler's message below |
| the time limit | Stopped at the 10 s limit (the compile limit: Stopped at the 30 s compile limit) |
| memory | Stopped · memory limit 256 MB |
| output over 64 KB | Done · output cut at 64 KB, and a mark at the end of the output |
| 30 runs in 10 minutes | Too many runs: wait N min (two at once: Your other runs are still going) |
| offline | "<Language> runs on our server: connect to run it.", and the ⓘ names the languages that run in the browser, offline too |
| not signed in | <Language> runs on our server: sign in to run it. |
| `runner.unavailable` | <Language> runs on our server, which cannot be reached right now. Try again in a moment. |

The first compile error's line comes from the compiler's text (`src/runtimes/code/compile-errors.ts`: Go, rustc, javac,
gcc/g++; a linker error has no line). The words are `engine.act.code.srv.*` in every UI language.

**Grading a server language.** code@1's tests for a server language compare the output (`output`, with `stdin`) or the exit
code (`exitCode`, 0–255), never code: the runner makes one run for each distinct input, at most five, in turn, and a compile
error ends them all. An item in a server language needs `requiresNetwork: true`, and has no `setup` and no `timeMs` (the
language's limits apply). `exitCode` is refused for the browser languages.

The browser side is `src/runtimes/code/server.ts` (a `CodeRunner` of §6 over the operation) and `server-line.ts` (the line);
`tests/workshop.js` K checks the grouped list, the line's endings, the compile error's mark and the offline message at 320 px
with a fake operation.

## The terminal workspace (phase 4b, added 2026-12-24)

A tool task with `terminal@1` (docs/TOOL_TASKS.md §19) gives the learner a terminal in the browser on a small Linux machine of
their own on the server runner: bash, git and the usual tools, no network (docs/adr/072 "Phase 4b"). It is not a run: the
machine keeps its files while the learner works (closed after 15 minutes without typing, or 2 hours), and the terminal comes
back with its last output after a reconnect. The screen is the owner's pick 3 C, "Terminal first, the step folded": the
terminal takes the screen, the step is one line above it with Show, and Check my work reads the machine's state. The
terminal is xterm.js in build/terminal.js, loaded the first time a terminal task opens.
