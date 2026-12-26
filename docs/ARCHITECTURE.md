# noema-academy architecture

This is the target architecture of the redesign and how far phase 1 has come. The decisions behind it are in
`docs/adr/002-…` to `docs/adr/006-…`. The code is in `src/`, which is TypeScript 6 strict, bundled by esbuild. The old
UI in `engine/` keeps running and reaches the new code through one global, `window.NoemaCore` (see §6).

## 1. The picture

```
                       ┌──────────────────────────── composition roots (src/composition/) ───────────────────────────┐
                       │  app.ts → browser.ts   worker.ts        tools.ts           connector.ts                       │
                       │  (build/app.js)      (build/worker.js) (Node scripts)     (the MCP server)                    │
                       │  pick adapters · register them in the typed Container · publish window.NoemaCore (browser only)│
                       └───────┬──────────────────────────────┬──────────────────────────────────────────────┬───────┘
                               │ wires                        │ wires                                        │
             ┌─────────────────▼──────────────┐   ┌───────────▼───────────────────────┐            ┌─────────▼────────┐
             │ adapters (src/adapters/)       │   │ features / engines / plugins      │            │ the old UI       │
             │ browser · memory · local ·     │   │ (src/features, src/engines,       │            │ engine/*.js      │
             │ supabase · claude · gemini     │   │  src/plugins: phase 2 onward)     │  NoemaCore │ (phases 1–2)     │
             │ implement ▲ ports              │   │ use ▼ ports                       │◄───────────┤                  │
             └────────────┼───────────────────┘   └───────────┬───────────────────────┘            └──────────────────┘
                          │                                   │
                    ┌─────┴───────────────────────────────────▼─────┐
                    │ ports (src/ports/): Storage · Remote · Auth ·  │   interfaces + contract suites
                    │ Clock · AI · Compute · ErrorReporter · I18n ·  │   (src/ports/contract/*.contract.ts)
                    │ Telemetry · Notifier · Lifecycle               │
                    └─────────────────────┬─────────────────────────┘
                                          │ use
                    ┌─────────────────────▼─────────────────────────┐
                    │ kernel (src/kernel/): Result · NoemaError ·    │   pure TypeScript: no I/O, no globals
                    │ ids · LocalDay · HLC · statecharts · invariants│
                    └───────────────────────────────────────────────┘
```

## 2. Layers and the dependency rule

Dependencies point inward only: **roots → adapters → ports → kernel**. Features, engines and plugins use ports and the
kernel. They never use an adapter.

| Layer | May import | Never imports | Holds |
|---|---|---|---|
| `src/kernel/` | nothing outside itself | everything else | values and rules without I/O: `Result`, `NoemaError` and its codes, branded ids, `LocalDay`, the hybrid logical clock, `invariant` |
| `src/ports/` | kernel | adapters, roots, DOM types in signatures | the interfaces the core needs from the world, and their contract suites |
| `src/adapters/` | kernel, ports, `adapters/local` (shared helpers), the platform | roots, other vendors' adapters, features | one technology per folder; the vendor's formats stop at its anti-corruption layer (ADR 006) |
| `src/ui/` (the new UI, phase 3) | kernel, contracts, ports, itself (its tests in `src/ui/test/` also the adapters, as a root would) | adapters, roots, the old UI | a driving adapter: Lit components that reach the core through the ports they are handed (§6.3) |
| `src/composition/` | everything | (no one imports a root) | the only code that picks adapters; the only holders of a `Container` |
| `engine/` (old UI) | `window.NoemaCore` | `src/` modules directly | the screens phase 3 moves to `src/features/` |

Helper 1's ESLint `boundaries` configuration checks these rules. Inside the layers, the rules are:

- **Errors.** Every failure is a `NoemaError` with a stable code (ADR 004). The domain returns `Result<T, NoemaError>`
  and does not throw. Adapters turn exceptions into Results at their edge. Every user code has a catalog text
  (`i18n/errors/en.arb`, `err.<code>`). An internal code has none, because it never reaches the learner as itself.
- **No empty catch.** A caught failure is reported (`ErrorReporter.report` / `catcher`) or carries a comment that says
  why ignoring it is right.
- **Time.** All time comes from the Clock port. A learner's day is always a `LocalDay` (ADR 005).
- **Platform objects.** No module touches `document`, `localStorage`, `setTimeout` and the like when it is imported.
  Adapters look them up on first use, so every root also loads in a bare `vm` (tests) and in a Worker.

## 3. Kernel

| Module | What |
|---|---|
| `result.ts` | `ok`, `err`, `map`, `andThen`, `match`, `all`, `fromThrowable`, `fromPromise`, … ; `Result<T, E = NoemaError>`, `AsyncResult<T>` |
| `errors.ts` | `NoemaError {code, params, retryable, status}`; `USER_ERROR_CODES` (exactly the table of docs/i18n.md §6.2, checked by a test); `INTERNAL_ERROR_CODES`; `NoemaError.from(thrown)` |
| `ids.ts` | branded ids (`AccountId`, `CourseId`, `NodeId`, `CardId`, …) whose constructors return a `Result` |
| `day.ts` | `LocalDay` "YYYY-MM-DD"; arithmetic through local noon, so it is DST-safe (ADR 005) |
| `hlc.ts` | the hybrid logical clock `{wall, count, node}` with a drift guard, encoded so that it sorts as text |
| `statechart.ts` | a small typed statechart: states, events, guards, context updates, timed transitions, effects as data; `transition()` is pure, `createActor` runs one on an injected scheduler, `transitionIds` lists every transition for coverage tests (the sync loop and the lease, docs/SYNC.md) |
| `invariant.ts` | `invariant`, `defined`, `assertNever` |

## 4. Ports

Each port is an interface in `src/ports/<name>.ts`. Each one also has a contract suite in
`src/ports/contract/<name>.contract.ts` that every adapter of the port must pass. A network adapter passes it against a
fake of its service (`src/adapters/testing/`).

| Port | Purpose | Adapters |
|---|---|---|
| Storage | key-value store (sync), document store (IndexedDB-like, with transactions), quota, the **storage-full signal** | browser (the key-value store: an account's keys `noema1:<account>:…` in IndexedDB `noema-kv` behind an in-memory copy loaded before the app reads an account — no 5 MB cap; localStorage only for the device's small keys and `a:settings`, which the first screen reads — `src/adapters/browser/kv-mirror.ts`; documents: IndexedDB `noema-lite` with the collection `sync`, the same DB the loader opens), memory |
| Remote | rows with compare-and-swap versions that are always strictly later, objects, rpc; an append-only **log** (idempotent by id, read by cursor) and last-writer-wins **registers** (by clock stamp, one from the future clamped) — docs/SYNC.md | supabase (PostgREST + Storage), memory |
| Auth | session, sign in/up/out, refresh, change events | supabase (GoTrue), memory |
| Clock | now, today (`LocalDay`), time zone, timers, `onDayChange` | browser (system), memory (manual) |
| AI | provider-neutral chat with tools, JSON mode, streaming deltas, usage | claude (Messages API, SSE), gemini (generateContent) |
| Compute | named jobs off the main thread, with timeouts, cancellation and progress | browser (Worker pool, which terminates a Worker on timeout), local (inline) |
| ErrorReporter | journal (persisted, bounded), console, telemetry count, learner notice (throttled) | local |
| I18n | `t`, `has`, `err`, `plural`, `format.*`, locale and direction | browser (over `NoemaI18n`), memory (catalogs) |
| Telemetry | local counters and events only, never sent | local |
| Notifier | toast · notice (at most 2 on screen, then overflow to the 🔔 bell) · alert (also the assertive live region `#noema-alert`) | browser (DOM), memory (recording) |
| EventStore | the learning log of each account: append-only, idempotent by event id (a forgotten event's id stays known), read in order or after a stamp, one snapshot of the fold (dropped when an event lands at or before it), meta values, a watch for other tabs, the **storage-full signal** (all or nothing per append); an append of events made here also queues them in the sync's outbox **in the same transaction** (`EventOutbox`; received ones never) | browser (the app's IndexedDB `noema-lite` v3, collections `log.events`, `log.ids`, `log.snapshots`, `log.meta` beside `sync`; BroadcastChannel to the other tabs), memory; both over the document store (`adapters/local/event-store.ts`) |
| Lifecycle | the page: shown or hidden, on line, left, touched; this device's kind and browser; this tab's id | browser (document, window, sessionStorage), memory (manual) |
| Speech | the language courses' voices (by name and tag), one utterance attempt, cancel, a recording in memory, one recognition (ADR 058) | browser (speechSynthesis, MediaRecorder, SpeechRecognition), memory |
| LangLlm · LangInbox | the in-lesson Claude: one JSON answer from the learner's own key, checked and repaired; the connector's answers of the signed-in account (ADR 058) | browser (over window.NoemaLLM and window.NoemaCloud: src/composition/ai.ts and cloud.ts), memory |
| Companion | the Noema Companion on the learner's computer (ADR 083): its state, pairing with a code, the programs it found, folder grants, a program's probe line (unparsed), a published starting file by sha256, opening a file, its events | companion-http (loopback `fetch` with `targetAddressSpace: 'loopback'`, the token in `DeviceSecrets`), memory (an in-memory Companion app; `src/adapters/testing/fake-companion.ts` serves it as `fetch`) |
| Web | one GET to a public address (status, headers, text / json / bytes; manual redirects, a timeout) for the picture finder `src/features/images` (ADR 067); the caller checks the address first | web (`src/adapters/web/fetch-web.ts`: the platform's fetch) |

## 5. Composition roots and the container

`src/composition/container.ts` is a small typed DI container. **Its API is stable. Changing it needs an ADR.**

```ts
const STORAGE = token<Storage>('core.storage', 'this device’s storage');
c.register(STORAGE, () => browserStorage());          // lazy singleton, made on first get
c.register(ERRORS, r => createErrorReporter({ notifier: r.get(NOTIFIER) }));
c.value(CONFIG, cfg);
c.get(STORAGE); c.has(STORAGE); c.keys();
c.freeze();                                            // a root is done: register/value now throw container.frozen
```

The rules:

- A token is registered once. `{ replace: true }` is for tests only.
- A cycle between factories fails with `container.cycle`.
- An unknown token fails with `container.unknown`.

The core's tokens are in `src/composition/tokens.ts`: `CONFIG`, `STORAGE`, `CLOCK`, `I18N`, `NOTIFIER`, `TELEMETRY`,
`ERRORS`, `JOBS`, `COMPUTE`, `AI` and `CLOUD`; `ENGINES` is the engine library (`src/engines`); `EVENT_STORE` and `LEARNING`
are the learning log (`src/composition/learning.ts`).

| Root | Built to | What it picks |
|---|---|---|
| `app.ts` → `browser.ts` | `build/app.js` (IIFE) | browser storage, clock, i18n and notifier; local reporter and telemetry; Worker Compute with the inline fallback; the Claude/Gemini factory; Supabase when `config.js` names a project; the engine library (`ENGINES`, on the bridge as `NoemaCore.engines`, its code in the lazy `build/engines.js`), the data contracts (`CONTRACTS`, `NoemaCore.contracts`, the validators in `build/contracts.js`; §6.1) and the content checks (`NoemaCore.content`, `src/features/content`). It wires `storage.onFull` to the reporter, which raises the learner's alert. |
| `harness.ts` | `build/harness.js` (IIFE) | `NoemaCore = { version, contracts, engines, content }` for a page that hosts one activity without the app: the skill's activity harness (its zip carries it as `activity_host/noema-core.js`) and the test pages that do the same. Never loaded beside `build/app.js`. |
| `noema-tools.ts` | `build/noema-tools.cjs` (Node, CommonJS) | the content checks with the contracts and the engine library, and the runtimes' package checkers (`src/runtimes/checks.ts`) run in a scope of their own: the one bridge of the Python tools and the skill's scripts (`tools/noema_core.py`; commands `validate`, `check-pack`, `rules`, `batch`) |
| `ui.ts` → `ui-root.ts` | `build/ui.js` (IIFE, kind `dev`: not in the site) | the I18n port over `window.NoemaI18n` (`src/features/i18n`), the system clock, the device storage for the demo's appearance, the Notifier policy over the frame's toaster; defines the feature screens (the Roadmaps') and provides their data port (`roadmaps-ui.ts`); mounts the frame and the kit's demo for `#/ui-kit` (§6.3) |
| `worker.ts` | `build/worker.js` | the job registry (`jobs.ts`) served over `worker-protocol.ts` |
| `tools.ts` | (imported by Node scripts) | memory storage, the system clock, the given catalogs, a recording notifier and inline Compute; no network |
| `connector.ts` | the MCP server (Netlify function) | `register()` wires `src/connector` (one module per tool, sagas, the entry tables) with the app engine files it shares, loaded in a scope of their own (`src/connector/engine/legacy.ts`), and hands those files `NoemaCore = { contracts, engines }`: the ES modules of `src/contracts` and the engine library with every engine in hand (`src/engines/node.ts`, the pack checks are synchronous); bundled by `tools/connector_bundle.mjs` |

The language courses' checks run through the same bridge: `src/composition/noema-tools-lang.ts` adds the operations
`lang.*` (the course validator, the catalogue of phenomena, the parallel order, the script modules, the playbook's plan, adding a
package, the helpers of `tools/langlib.py`) over `src/features/languages/domain`, and the command `serve` keeps one node process
for the many small calls of `tools/langlib.py` (`noema_core.serve_call`). The domain reads a course folder through the
`CourseTree` it is handed (`course-tree.ts`); the Node bridge hands it the disk.

The Worker script is the file next to `build/app.js` (`build/worker.js`), loaded by URL: the app is served over http(s)
only (ADR 003; the `file://` mode and the one-file bundle were dropped 2026-12-23). Where no Worker can start (a blocked
script, Node), the jobs run inline. The Compute port promises the same results either way.

## 6. The phase bridge: `window.NoemaCore`

`index.html` and the bundle load `build/app.js` after the vendor scripts and before `engine/i18n/en.js` and every other
engine script. The global is defined once, non-writable and frozen. Surface version 1 (the source of truth is the
header of `src/composition/bridge.ts`):

```
NoemaCore.version                       1
NoemaCore.day.of(moment?)               "YYYY-MM-DD" of a Date / epoch ms / date text (now when left out)
NoemaCore.day.add(day, n)               n calendar days later (n < 0: earlier), DST-safe
NoemaCore.day.between(a, b)             whole days from a to b
NoemaCore.day.weekStart(day, first=1)   the Monday (first = 0: Sunday) of that week
NoemaCore.day.compare(a, b)             -1 | 0 | 1
NoemaCore.day.is(x)                     a real "YYYY-MM-DD" day?
NoemaCore.clock.now() · today() · timeZone() · onDayChange(fn) → unsubscribe
NoemaCore.errors.report(error, { where, severity, context, notify }) → journal entry
NoemaCore.errors.catcher(where, { severity, context, notify }) → (error) => undefined
NoemaCore.errors.journal() · clearJournal() · onReport(fn) → unsubscribe
NoemaCore.storage.kv.get(key) → text | null · set(key, text) → boolean · delete(key) · keys(prefix) → string[]
NoemaCore.storage.estimate() → Promise<{ usage, quota, persisted } | null> · persist() → Promise<boolean>
NoemaCore.notify.toast(text, { ms }) · notice(text, { ms }) · alert(text, { ms }) · onOverflow(fn) → unsubscribe
NoemaCore.i18n.t · has · err · plural · locale · dir · format.{number,percent,date,time,relative,list,compare} · onChange
NoemaCore.telemetry.count(name, by) · event(name, data) · snapshot() · reset()
NoemaCore.compute.run(job, input, { timeoutMs, signal, onProgress }) → Promise (rejects with a NoemaError)
NoemaCore.NoemaError                    the error class
NoemaCore.contracts                     the compiled data contracts (src/contracts)
NoemaCore.engines                       the engine library (src/engines/library.ts): expr, catalog, plugins, ids(), has(id),
                                        load(ids) → Promise<report>, loaded(id), engine(id), loadSchema(), schema(), supports(requires)
NoemaCore.runtimes                      the activity runtimes (src/runtimes/library.ts, §6.4): ids(), has(id), manifest(id),
                                        switchOf(id), isOn(id, flags), load(id) → Promise<module>, loaded(id), checks (null until
                                        build/contracts.js is in)
NoemaCore.learning.open(account) → Promise<report>   the learning log (src/composition/learning.ts, its header is the source)
NoemaCore.learning.record({ type, subject?, item?, data, origin?, id?, day? }) → event | null · recordOnce(drafts) → Promise
NoemaCore.learning.progress(subject) · progressOf(account, subject) · hasProgress · stats()
NoemaCore.learning.settings(subject?) · settingsWritten(value) · setSubjectSetting(subject, key, value) · onSettings · onChange
NoemaCore.learning.events() · eventsOf(account) · exportLog() · xapi(subject) · archive() · append(events) · restore(events, o)
NoemaCore.learning.cardRating(grade) · playbookRating(grade, ticked) · idFor(prefix, parts) · backupStamp · flush · pending · migrate
                                        · compact() · clear(account) · account()
NoemaCore.learner.call(op, input) → Promise<data>   the learning loop and the learning helpers (learn.*, agents.*) over the
                                        log, the decision records and the packs (src/composition/learner-door.ts; the lazy piece
                                        build/learner.js) · planToday(): today's session planned once a day on this
                                        device · content(fn): the reader of a subject's pack · study(subject): the
                                        study pages' port (hints in the round, "what happened?", the gym by pattern)
NoemaCore.study                         the study domain (src/features/study, the source of truth is the header of
                                        src/composition/study.ts): grade(ex, answer, { regions }) → { ok: true|false|null, score,
                                        items, typos, missing, parts } · targets · hits · fsrs.{review, memory, isDue, dueDay,
                                        retrievability, later, box, defaults, optimize} · cards.{queue, countDue} ·
                                        practice.{mistakes, countMistakes, solved, order, spread, sibling} ·
                                        progress.{chapter, chaptersDone, levels} · xp.{today, goalReached, streak, level, dayOf} ·
                                        models.{current, apply, start, rebuild, optimize, refit, onChange}
NoemaCore.catalog                       the search index's records (src/features/catalog): fromPack · fromCurriculum ·
                                        fromLangCourse · fromConvos · blockIds · blockText · trapId · cardKey · hash36 · plain ·
                                        toneNumbers · BLOCK_KIND · SCHEMA · index(account, sources) → { load, refresh, records,
                                        byKey, state, on, forget } (the records built in the Worker, kept in noema-lite-search)
NoemaCore.content                       the content checks (src/features/content): checkPack, checkChapter, checkActivities,
                                        checkSimSpec, checkQuality, checkTranslation, checkBridge, the rules (a BRIDGE_EXTENSION)
NoemaCore.<extension>                   names helpers add through BRIDGE_EXTENSIONS (browser.ts)
NoemaCore.sync                          the sync loop, the lease, the settings registers (src/composition/sync.ts, docs/SYNC.md)
NoemaCore.search                        the query side of search (src/features/search): fold, forms, latin, matches,
                                        search(records, q, filters), snip(hit), params, saved, recent, keeper, roundSteps
NoemaCore.vault                         the vault (src/features/vault): FORMATS, checkFile, fields(), the server's use cases
NoemaCore.social                        people (src/features/social): state, onChange, refresh, search, putFile, the rules
NoemaCore.reports · engineRequests      problem reports ⚑ and engine requests (src/features/reports); promised calls
                                        reject with a NoemaError
NoemaCore.roadmaps                      the Roadmaps domain (src/features/roadmaps/domain), levels, restructure, and curriculum: the
                                        Roadmap builder with .Gen and .Edit (src/features/roadmaps/application; window.NoemaCurriculum
                                        is the same object, browser.ts GLOBAL_ALIASES)
NoemaCore.languages                     the language courses before any is loaded (src/features/languages, §6.5)
                                        runtime() → Promise<NoemaLang>: the course runtime, the lazy piece build/langcore.js
NoemaCore.languages.speech · translit · claude   the services of an open course (ADR 058): voices, say, hear, record;
                                        the reading help; the in-lesson Claude (AI-judged answers, tutor, notes, queue, inbox)
NoemaCore.mt                            🌐 the machine translation of shared texts (src/features/translation, docs/i18n.md §11):
                                        translate · estimate · detect · differs · check · provider · settings · cache · usage;
                                        its screens are NoemaShell.mt (build/ui.js: mark · toggle · bar · panel · consent)
NoemaCore.bridges                       文A the bridges' lookup and service (src/features/bridges, docs/BRIDGE.md): settings ·
                                        native · words · available · load · attach · detach · report; its screens are
                                        NoemaShell.bridge (build/ui.js: section · tag · menuItem · panel)
NoemaCore.viewer                        👁 the file viewer (src/features/viewer): kindOf · KINDS · youtube at once; open ·
                                        extract · jszip · loadZip run the lazy piece build/viewer.js
NoemaCore.ai                            the learner's own AI keys (src/features/ai, src/composition/ai.ts): .llm (available ·
                                        pick · json · research · check · parseJSON · replyLang · chatRule · fieldsRule …) and
                                        .claude ("Create with Claude", src/features/pack-builder: Key · models · cost · create ·
                                        run · answer · jobs …, the job code in the lazy piece build/pack-builder.js); the
                                        older scripts reach them as window.NoemaLLM and window.NoemaClaude
NoemaCore.cloud                         the account's cloud, the same object as window.NoemaCloud (src/composition/cloud.ts,
                                        ADR 068): sign-in, the key/value and conversation channels of the sync
                                        (src/features/sync), files, snapshots, sharing, self-test (src/features/cloud); it
                                        sends the page events noema:remote and noema:pulled; plain and writable (suites
                                        stand in for its methods)
NoemaCore.sourceFiles                   👁 the subject's files (src/features/source-files), the same object as
                                        window.NoemaSrcFiles: this device, the account's folder, packages
NoemaCore.packgen                       the generator of browser-made packs (src/features/packgen): generate · forget
                                        run the lazy piece build/packgen.js
NoemaCore.xapi                          the learning record as xAPI 1.0.3 and the course as cmi5 (src/adapters/xapi, ADR 021):
                                        record · course · load run the lazy piece build/xapi.js (the subject menus of
                                        study-area.ts and library-area.ts)
```

**The learning log.** What the learner does is an event (`noema.events/v1`,
`src/contracts/schemas/noema.events.v1.schema.json`: an id, an HLC stamp, the learner's day, the device, the account, the subject
and item, and the data of its type — answer given, card reviewed, section read, XP earned, setting changed, …). The log only
grows: an undo is itself an event (`log.restored` for a backup brought back, `subject.reset`). The progress the screens read
is its fold (`src/features/study/domain/events/projection.ts`; the old screens hold the same objects while events fold in),
kept as a snapshot with the tail after it; compaction forgets only events a later one of the same key supersedes ("latest"
types: an activity's saved state, a section opened, a setting). On each open the log converts what this device still keeps in
the old places (`s:<subject>:state`, `a:stats`, the first time `a:settings`): the old texts are archived in the log's meta, the
events are added (their ids are made from their content, so converting twice adds nothing), then the old keys leave the
key-value store. `a:settings` stays the old screens' copy: what they write there becomes `setting.changed` events
(the UI root (src/composition/ui-root.ts) and the areas (src/composition/*-area.ts, src/composition/shell/languages.ts)) and the copy follows the log. Backups (version 3) carry the events. Cards and drills fold as the read
models fold them (FSRS-6 replayed on the imported schedule with the learner's `fsrs` setting; a change of it schedules every
card again). Events are stamped by the sync's device clock (`DEVICE_CLOCK`); the log fills the seams of the other features
(`src/composition/learning.ts` `learningSeams`): `STUDY_EVENTS` (the read models' feed, which merges the imports the way the
log does and asks for a rebuild after a restore), `SYNC_EVENT_LOG` (another device's events, kept once and never sent back),
`LEGACY_PROGRESS` (the cloud's old progress rows, converted like this device's own) and `ROADMAP_EVENTS` (levels reached and
tested, restructurings: `roadmap.*` events, the read models' level too); a restructuring hands the subjects the progress of
the items that moved to them (`adoptProgress`: what a subject lacks becomes its events; XP stays where it was earned).

The community parts are composed in `src/composition/community.ts` (`COMMUNITY_REGISTRATIONS`, `COMMUNITY_BRIDGE`): the
tokens `REST`, `VAULT`, `SOCIAL`, `REPORTS` and `ENGINE_REQUESTS`. `REST` is a second Supabase client over PostgREST, RPC
and Storage that shares the signed-in session (`noema1:cloud:session`) with `CLOUD`; without a cloud project every call
answers `auth.not_signed_in`.

#### 6.0 The study domain and its read models (phase 2)

- **Grading** (`src/features/study/domain/grading`): every exercise type is graded by one pure function from the
  exercise and the learner's answer in the exercise's own indices (the answer shapes are in the header of `grade.ts`).
  The answer areas (`src/features/study/ui/exercise/*.ts`; the `sim` type's in `src/features/activities/ui/host.ts`) only
  collect the answer (`answer()`) and show the verdict; `tests/thinking_types.js`, `visual.js`, `e2e.js` and the sweep in
  `grading.test.ts` (every exercise of the library and the fixtures) prove the results are the old ones.
- **FSRS-6** (`fsrs.ts`, `fsrs-optimizer.ts`): the scheduler of py-fsrs 6 (its reference values in the tests) and an
  optimiser that fits the 21 parameters to the learner's reviews (Adam on the log loss, in the Worker:
  `study.fsrs.optimize`). Cards (`S.fc`) and drills (`S.pb`) hold FSRS memories; an entry in the old Leitner shape
  `{ box, due }` is read as the memory it stands for (`fromLeitner`) and replaced at its next review, so no schedule is
  lost. The three card buttons are the ratings Again, Good, Easy; a drill's blank / partly / nailed are Again, Hard,
  and Easy (with ≥ 70 % of the checklist) or Good. The fitted parameters are kept in `a:settings.fsrs`.
- **Read models** (`projections/`, CQRS): the learning log's events folded into the model of every subject (answers,
  card and drill memories, reading, XP per day, the streak, the goal, levels, the FSRS setting). A rebuild runs in the
  Worker (`study.project`); after it the page folds each new event itself. The events the read models read are listed
  in `projections/input.ts`; the log reaches them through the `EventFeed` port of `application/read-models.ts`,
  registered as `STUDY_EVENTS` by the learning log's store.
- **Queries** (`queries.ts`): the card queue, due counts, the Mistakes gym, a round's order and siblings, chapter and
  level progress, the day's XP, the goal, the streak (days with XP, plus a run carried over from before) and the XP level.

The bridge speaks the old code's language. It returns plain values and throws exceptions instead of returning
Results: a failed write is `false`, and a bad day throws `day.invalid`. Every failure it swallows goes to the
ErrorReporter, once per code and page. A full storage needs no call from the caller. The adapter raises the
storage-full signal, and the root reports it as `storage.quota`. The reporter then shows the learner `⚠️` plus the text
of `loader.storage.full` at most once a minute, as a long toast and in the live region. In phase 1 these old globals
moved behind the bridge:

- `NoemaDay` (`engine/day.js`, deleted);
- the `noema:storagefull` event and its loader listener;
- the three toast implementations (`toastL`, `Notices.add` and the engine's `toast`);
- every empty catch in `loader.js`, `shell.js`, `cloud.js` and `engine/src/10_core.js`;
- the engine globals (`NoemaExpr`, `NoemaCircuit`, `NoemaSimKit`, `NoemaLibCore`, `NoemaLibSchema`, `NoemaEngineCatalog`, every
  `NoemaLib<Engine>`) and their page scripts `engine/src/35_simexpr.js`, `36_engine_circuit*.js`, `39–42_engine_*.js`,
  `43_engines_p6.js`, `46–49_lib_*.js`: they are `NoemaCore.engines` now (§6.1).

### 6.1 Engines and contracts out of the start path

Every engine of sim-spec@1 is an ES module in `src/engines/<name>/` and a plugin of the microkernel (`src/plugins`: a manifest
with its capabilities, a lazy entry, a lazy Worker bundle; `src/engines/plugins.ts` lists them). `tools/esbuild.mjs` builds the
library; its plugin `noemaWorkers` turns `noema-worker:<module>#<export>` into the engine's Worker bundle as text, with the
kernels several engines share built once.

**Lazy pieces.** The start path of the page is `build/app.js` (about 470 KB, 133 KB gzipped: the core, the expression
language, the catalogue and the 26 manifests of `src/engines/manifests.ts`; phase 2's learning log, sync, read models, Roadmaps
and community, about 330 KB; and the learning log's event contract, about 140 KB) and `build/ui.js` (the frame and the shell's
screens: about 240 KB). Pieces of kind `lazy` stay out of it:

| piece | entry | what | when it runs |
|---|---|---|---|
| `build/engines.js` | `src/composition/engines.ts` | every engine's code, its Worker bundle (text) and the schema kernel (about 3.6 MB) | the first time `NoemaCore.engines.load()` or `schema()` asks (`src/engines/lazy.ts`): an activity before it mounts, the content checks before they check a pack that names an engine, the author |
| `build/lang-activities.js` | `src/composition/lang-activities.ts` | the screens of area 5 (languages and activities) on `build/ui.js`'s Lit and kit (about 36 KB) | the first language page (`NoemaShell.area5`, §6.5) |
| `build/langcore.js` | `src/composition/langcore.ts` | the language courses' runtime (`src/features/languages/domain`: `window.NoemaLang`, its words through NoemaI18n; about 300 KB) | the first time a language course opens (`NoemaCore.languages.runtime()`, from `src/composition/shell/languages.ts`) |
| `build/runtimes.js` | `src/composition/runtimes.ts` | the code of every typed activity runtime (§6.4) | the first time an activity needs one (`ACT.runtime(id)`) |
| `build/contracts.js` | `src/composition/contracts.ts` | the compiled data contracts (`src/contracts`, about 1.4 MB) and the content checks built on them (`src/features/content`, about 120 KB) | before the shell opens a subject or a language course (`ui-root.ts` awaits `NoemaCore.contracts.ready()`, which brings both), after the first screen on Today, and before the Roadmaps start their jobs; a check before that is a bug and throws (`src/contracts/lazy.ts`, `src/features/content/application/lazy.ts`) |
| `build/author.js` | `src/composition/author.ts` | the activity author (`src/features/author`, `src/ui/screens/author`: `noema-schema-form`, `noema-author`; about 115 KB) | the first time `#/author` opens (`src/composition/shell/author-page.ts`, after the engines, the schema kernel and the content checks) |
| `build/learner.js` | `src/composition/learner-piece.ts` | the learning loop and the learning helpers' operations (`src/composition/learner-loop.ts`: `learn.*`, `agents.*` over the log, the decision records and the packs; about 205 KB) | the first time Today or Progress asks (`NoemaCore.learner.call`, `src/composition/learner-door.ts`) |
| `build/roadmap-services.js` | `src/composition/roadmap-services-piece.ts` | 📥 importing a map, 📚 From your sources and 👥 the owner's and the invitations' side of sharing (`src/features/roadmaps/application` `import.ts`, `source-plan.ts`, `share-owner.ts` and their domain; about 70 KB) | the first time one of them is used: an operation of `NoemaCore.roadmaps.import`, `.sourcePlan` or `.share` that returns a promise loads it, the others answer after `NoemaCore.roadmaps.ready()` (`src/composition/roadmap-services-door.ts`; the Roadmap dialogs' door awaits it) |
| `build/pack-builder.js` | `src/composition/pack-builder.ts` | "Create with Claude" (`src/features/pack-builder`: the prompts, the job loop; the Claude code agent `src/adapters/claude/agent.ts`, the web pictures `src/adapters/browser/web-pictures.ts`, the jobs' IndexedDB store `src/adapters/browser/job-store.ts`; about 38 KB) | the first time a job is made, run or listed (`NoemaCore.ai.claude`, `src/composition/ai.ts`) |
| `build/ai.js` | `src/composition/ai-piece.ts` | the AI providers' adapters (`src/adapters/claude`, `src/adapters/gemini`: chat and models over HTTP; about 15 KB) | the first time an AI is asked something: the app's AI port hands out an AI at once and loads the piece on its first call (`src/composition/ai-door.ts`) |
| `build/packgen.js` | `src/composition/packgen-piece.ts` | the generator of browser-made packs with Gemini (`src/features/packgen`: the diagram kit, the prompts, the quantity rules, the run kept in IndexedDB `noema-packgen`; about 36 KB) | the first time a Roadmap step is built without a Claude key (`NoemaCore.packgen`, `src/composition/packgen-door.ts`) |
| `build/viewer.js` | `src/composition/viewer.ts` | 👁 the file viewer (`src/features/viewer`: the readers, the vendor libraries' loader `src/adapters/browser/viewer-libs.ts`, the screen) on `build/ui.js`'s Lit (about 38 KB) | the first time a file is opened or read (`NoemaCore.viewer.open` / `extract`) |
| `build/art.js` | `src/composition/art.ts` | the characters' pictures (`src/ui/art`: mascots, landscapes, glyphs, collections, line icons; about 175 KB), ADR 067 | while the page loads: `build/ui.js` starts it and `start()` awaits it before the first face (`src/composition/art-door.ts`; `window.NoemaArt` for the older screens) |
| `build/images.js` | `src/composition/images-piece.ts` | the picture finder (`src/features/images` on the Web port, `src/composition/images.ts`; about 19 KB), ADR 067 | the first picture search in the browser (`window.NoemaImgLib.searchImages`, `src/composition/images-door.ts`) |
| `build/xapi.js` | `src/composition/xapi-piece.ts` | the learning record as xAPI 1.0.3 statements and the course as a cmi5 package (`src/adapters/xapi`, the use case `src/features/study/application/learning-record.ts`, the archive writer over JSZip `src/adapters/browser/jszip-archive.ts`; about 27 KB) | the first time `NoemaCore.xapi.record` / `course` asks (a subject's ⋮) |

**One copy of the shared code.** `build/app.js` runs first, and its start puts a table of the modules it holds whole on
`globalThis.__noemaAppShared` (`src/composition/app-shared.ts`: the kernel with `NoemaError`, the adapters and domains other
bundles use too). `build/ui.js` (`shared: 'app'`) and every lazy piece built with `shared: 'app'`, `'ui'` or `'inst'` read
those modules from there instead of bundling them again (the esbuild plugin `uiShared`), so an error made in a piece is
`instanceof` the app's `NoemaError` and keeps its `retryable`; a `shared: 'ui'` piece (the study pages, the account pages, the
screens' pieces) also reads Lit and the kit from `build/ui.js` (§6.5). A piece with its own Lit (`build/community.js`) keeps it.
Each table carries the build's stamp (a hash of its keys and of each module's bundled code, `tools/esbuild.mjs`
`sharedStamps`, `build/manifest.json` `sharedStamps`): its owner puts it beside the table (`globalThis.__noemaAppSharedStamp`,
`src/composition/shared-stamps.ts`), and a piece refuses to run beside an owner of another stamp, a cached older `build/app.js`
under a newer piece, with the code `piece.stale` (the learner reads "reload the page"), as `build/workshop.js` refuses
another build's `build/runtimes.js`.

The learning log checks every event it reads or makes, and it opens before the first screen: its contract
(`noema.events.v1#event`, `tools/contracts.mjs` `START_CONTRACTS`) is compiled a second time into
`src/contracts/validate-start.ts`, and `build/app.js` and `build/ui.js` bundle `src/contracts/page.ts` in place of
`src/contracts/index.ts` (the esbuild plugin `pageContracts`): that contract at once, every other one from the piece.

A piece is a classic script: the page adds it as `<script src>` next to `build/app.js` (`pieceLoader` in
`src/composition/pieces.ts`), always by URL. The piece hands its module over on
`globalThis.__noema<Name>Piece`. A failed load (offline before the service worker has cached it) is tried again on the next ask.
Such a load answers `piece.unavailable`, and a piece whose first lines threw (a refusal such as `piece.stale`) answers what it threw.
`tools/esbuild.mjs` holds `build/app.js` to 480 KB, so a change that pulls the engines or the validators back into the start
path fails the build. `build/harness.js` (one activity without the app) and the Node bundles keep the whole library inline.

**Exact arithmetic.** No bundle is minified with `minifySyntax` (whitespace and names only): the engines must compute every
double as their source writes it, bit for bit with the golden outputs of their former Python twins (`tests/fixtures/parity/`).

The same library reaches the other environments as named entries of the same list: `build/harness.js` (above),
`build/engines-node.cjs` (`src/engines/node.ts`, every engine in hand, for the node suites through `tests/engines.cjs`), and the
connector, whose root imports `src/engines/node.ts` (`tools/connector_bundle.mjs` uses `noemaWorkers` too).

### 6.2 Design tokens

`src/ui/tokens/` holds the typed token sets (the base set and the 29 characters). `tools/esbuild.mjs` writes them on every build
as `engine/tokens.css` (`tools/tokens.mjs`; generated, never committed), which `index.html` links after `engine/engine.css`.
The page-wide sheets read them too: `src/ui/styles/base.css` (the elements, the classic screens' classes, the drawer, windows,
toasts), `rtl.css` (what logical properties cannot say in a right-to-left interface) and `fit.css` (every screen fits down to
320 px). `tools/build.py` writes them into `engine/engine.css` in the order of its list `ENGINE_CSS` (first, and after the
shell's sheets: the places of the `engine/src` files they replaced), so the cascade is unchanged. A value becomes a token only where the token
never changes with a character (spacing, motion, z-index, `--grad-ai`, `--streak`): radii, colours and shadows that a character
redraws stay as they were written.

Contrast is part of the tokens, not of each rule: `contrast.ts` names which text token is read on which surface and derives
the text-safe colours — `--acc-text` (the accent as text), and for a colour used as a fill under text, `--<name>-fill` and
`--<name>-on` for c, violet, ok, warn, bad and info (`fillFor`: white, else a dark ink, else white on the colour darkened
just enough; a character: its accent under its accent ink, a tint's ink under its paper). A
chapter's colours (`chapters.ts`) are rules on `[data-ci="<n>"]`, in light and dark; `setAccent` only sets the number.
`tokens.test.ts` checks every pair at 4.5:1 for every character and chapter colour in both schemes; CSS never writes white
on a token colour or a token colour as text without such a pair.

**When the bridge goes:** phase 3 moves the last old screens into `src/features/`. That phase deletes
`src/composition/bridge.ts`, the global, and every `NoemaCore.` left in `engine/`, then `engine/` itself. Until then:

- the surface only grows (a new name, never a changed meaning);
- `version` goes up when a name is removed.

### 6.3 The UI foundation and the app's root

`src/ui/` is the new UI's foundation in Lit (`lit` 3.3.3): the parts every phase-3 screen is built from. The app's root is
`build/ui.js` (`src/composition/ui.ts` → `ui-root.ts`, kind `page`), loaded right after `engine/i18n/en.js`. It publishes the
bridge's UI half and starts the app:

| Part | Where | What |
|---|---|---|
| `window.Noema` | `src/composition/shell/core.ts` | the profiles, the timed key/value store, the stats, the Gemini key (this device only), the app's IndexedDB, backups and restore points, the auto-backup, the 🔔 news of this device, the start's overlays |
| `window.NoemaThemes` | `src/composition/shell/themes.ts` over `src/features/shell/domain/characters.ts` | the characters on the tokens: the 5-minute try, free changes for 15 days, then one every 5 days |
| `window.NoemaArt` | `src/composition/art-door.ts` over `src/ui/art` (the piece `build/art.js`) | the characters' pictures for the older screens: MASCOTS · LANDS · I · svg · mascot · face · land · glyph · item · collection · has (ADR 067) |
| `window.NoemaShell` | `src/composition/shell/host.ts`, `src/ui/screens/shell/` | the frame (`noema-shell-frame`), the router over every hash route (`routes.ts`), Today, Progress, Settings, the character gallery, the Me menu, the first-time questions, the profile picker; the toolkit the areas draw their pages with |
| the areas | `src/composition/shell/languages.ts` and the typed areas of the two rows below | the older screens of each feature: they add their parts to `Noema`, their pages with `NoemaShell.registerPage` (the study area its pages of the open subject with `{ subject: true }`: the frame waits for the subject's engine; its host's frame part is `NoemaShell.studyFrame`), their steps of the start to `Noema.boot` (`openEngine`, `started`, `connectClaude`, `wanted`, `langBoot`); what one needs of another goes through `Noema.app` |
| the Roadmaps and Claude area | `src/composition/roadmaps-area.ts`, `src/composition/claude-ui.ts`, the screens of `src/features/roadmaps/ui` (`claude-guide.ts`, `claude-connect.ts`, `overlay-parts.ts`) | TD-13 B: it replaced `engine/app/roadmaps.js` (deleted). The root installs it (`ui-root.ts`): Knowledge (`#/learn`) and a map (`#/map/<id>`), the classic overlays, ✨ Create with Claude, ❓ Set up Claude and the connector's OAuth consent; `Noema.curricula`, `Noema.curriculumMap`, `Noema.fromSources`, `Noema.claudeGuide`, `Noema.claudeSetupView`, `Noema.app.claudeGuide`, `Noema.app.reviewChanges` and `Noema.boot.connectClaude` keep their API |
| the areas in typed code (TD-13 A/B) | `src/composition/library-area.ts`, `community-area.ts`, `study-area.ts` over `src/features/library`, `src/features/community`, `src/features/study` | the library (subjects, the Shelf and its chips, the subject picker, ✏️ edit, delete, hide, packs, their copies and translations, import and export), sharing, the 🔔 and 🌍 Explore, and the study area's adapter (its ⋮, the xAPI and cmi5 exports): the same parts of `Noema` and `Noema.app`, pages and steps of the start as the row above; `engine/app/library.js`, `community.js` and `study.js` are deleted, `languages.js` is the older area left |
| the activity author | `src/composition/shell/author-page.ts`, the piece `build/author.js` (`src/features/author`, `src/ui/screens/author`) | `#/author` (`NoemaShell.registerPage`; `Noema.app.author` for the classic router): `noema-schema-form`, a form from a JSON Schema, and `noema-author` (docs/activities-dev/authoring_ui.md) |

`NoemaCore.notify` draws on the kit's toaster once the root has started (`NoemaCore.toasts.use`); what does not fit goes to
the 🔔. With `config.shell: false` the classic screens run without the frame until a subject or a language course opens, which always
opens in the frame (the older browser suites use them).

| Folder | Holds |
|---|---|
| `core/` | `NoemaElement` (the base: services, `t()`, the direction, `emit()`), the services (`UiServices`: I18n, Clock, the interface languages) handed down by a `noema-ui-services` event from the nearest provider, the shared styles (`--u-*` aliases of the tokens), the keyboard helpers (`moveIndex`, type-ahead; ← → swap right to left), `place()` for popovers, focus helpers, the overlay stack (`openOverlay`: Escape and a press outside close the top one only, never past a modal) and the appearance (`applyAppearance`: `data-theme`, `data-m`, `data-motion`, the theme colour) |
| `kit/` | buttons and icon buttons, menus, dialogs (native `<dialog>`, modal or a sheet), the toaster (the Notifier port's surface: toasts, notices with `role="status"`, alerts through an assertive live region), tabs, chips, cards, ⓘ tips, form fields (form-associated: text, select, switch, radio group), lists and collapsibles, progress (bar, ring), the level badge, line icons |
| `router/` | `defineRoutes()` (typed hash routes: `:name`, `:name?`, `*rest`, the query) and `createRouter()` over a `HashLocation` (`browserHash`, `memoryHash` for tests) |
| `frame/` | `noema-app-frame` (top bar with back and crumbs, the tabs as a bottom bar on phones and a rail from 760 px, skip link, `<main>`) and `noema-layer` (toasts and dialogs; `confirmDialog`) |
| `demo/` | `noema-ui-kit`, the demo of every component (`#/ui-kit`) |

The rules:

- **Words.** Every text comes from the I18n port (`i18n/ui/`, keys `ui.*`, drafts in the 14 other locales); keys built at
  run time are listed in `i18n/ui/dynamic_keys.txt`. A component follows a locale change; the frame sets `lang` and `dir`.
- **Accessibility.** Each component carries its role, name and state; it works with the keyboard alone; every target is at
  least 24 × 24 px; nothing scrolls sideways at 320 px; logical properties and the `--u-flip` switch mirror right to left.
- **Look.** Only the tokens (`engine/tokens.css`), pale surfaces, few and short animations (`data-motion="reduced"` and the
  system setting stop them).
- **Loading.** `build/ui.js` is on the start path (with `build/app.js`, §6.1) and carries the feature screens; the kit's
  demo `build/ui-kit.js` is kind `dev`: the root adds it only for `#/ui-kit` on localhost.
- **Tests.** `src/ui/test/` (happy-dom: roles, keyboard, events, the catalogs), `src/composition/ui-kit-root.test.ts`,
  `src/features/shell/domain/domain.test.ts`, `src/composition/shell/kv.test.ts`, `src/ui/screens/shell/routes.test.ts`, and in a
  browser `tests/ui_kit.js` (layout, targets, focus, form association, right to left) and `tests/a11y.js` (axe).

**A feature's screens** live in its slice: `src/features/<name>/ui/` (eslint element `feature-ui`: it may import the kernel,
contracts, ports, its domain and application, `src/ui` and other feature UIs; its tests in `ui/test/` also the adapters).
Each slice hands its screens **one data port** the same way the kit hands its services: a bubbling, composed request event
that the nearest provider answers. The Roadmaps' (`src/features/roadmaps/ui/`, the event `noema-roadmaps-data`, port
`data.ts` `RoadmapsData`): the library and its invitations, the map (classic, treasure, list; level bands, `layout.ts`) with
the selected step and its preparation, the levels (the ladder, the level test, the level-reached moment, Claude's proposed
arrangement), a step's placement test, sharing, the public Roadmaps (`public.ts`, the classic screens' Explore), a
member's review of the owner's changes (`review.ts`, `Noema.app.reviewChanges`), the Claude app's inbox, preparing ahead
and From your sources. A screen
never reads a global: `src/composition/roadmaps-ui.ts` implements the port over the engine's scripts today, and the lead
swaps that file, never the screens. The root (`ui-root.ts`) defines the elements and provides the port on `<body>`; the
area `src/composition/roadmaps-area.ts` mounts them: the Knowledge page (`#/learn`, the library) and the map page (`#/map/<id>`,
its ⋮ holding the legend, the view, sharing, settings and export) with the frame, and the same elements in an overlay
with `config.shell: false` (`Noema.curricula()`, `Noema.curriculumMap(id)`, `Noema.fromSources()`). What belongs to
another screen (opening a subject, editing a step) a screen asks for by an event (`roadmap-study`, `roadmap-edit-step` …);
the page that mounts it answers. The Roadmap dialogs (a new Roadmap, import, a step's editor, attaching subjects,
the Roadmap's settings) are Lit elements in the light DOM of an overlay (`src/features/roadmaps/ui/dialogs`, the same markup and
classes as before), their rules in `src/features/roadmaps/domain/dialogs.ts` and `application/attach.ts`, the app's
globals behind their port (`src/composition/roadmap-dialogs.ts`, `data.dialogs`); they are the lazy piece
`build/roadmap-dialogs.js`, opened through `NoemaShell.roadmaps` (`src/composition/roadmap-dialogs-door.ts`;
`window.NoemaCurMap` is its alias while the browser suites call it by that name).

### 6.4 The activity runtimes

The runtimes that show an item of `pack.activities` are plugins of kind `runtime` in `src/runtimes/<name>/` (strict TypeScript,
layer `runtimes` of the ESLint boundaries: kernel, contracts, ports, plugins and itself). `manifests.ts` lists each with its
switch (`on`: unless `config.js` says false; `opt-in`: only when it says true), `plugins.ts` its lazy entry, `checks.ts` the
pure checks (`RUNTIME_CHECKS`, which the roots hand the content checks through `runtimeCheckers`). A runtime module's
`create(host)` takes a `RuntimeHost` (`types.ts`: the app's words, the protocol's envelope and its check, the account settings, the
deployment's switches, the compute side) and returns the `ActivityRuntime` the activity core mounts (`mount(box, ctx) → port`, `waits`,
`failText(code, act)`), or null when it is off. The core (`src/features/activities/application/core.ts`) knows every runtime by its manifest
at once (`ACT.caps()`, `ACT.hasRuntime(id)`), loads its code when an activity starts (`ACT.runtime(id)` → Promise), and
`ACT.loadedRuntime(id)` is the registered one. A runtime may bring engines of sim-spec@1 (`ActivityRuntime.engines`, named in
its manifest line so that `ACT.engines()` and `ACT.caps()` know them at start): the core loads the runtime when an activity needs
one of them and registers them (`wasm-module@1` brings `wasm@1`). The host gives a runtime the open pack's items (`items()`), the
expression language (`expr()`), the runtimes registered now (`loadedRuntime(id)`), a deployment setting (`config(key)`), the
app's numbers (`num`) and the sim-spec view (`simView`, which `py-module@1` draws its controls with). Where a runtime can run at all,
when not everywhere, is its descriptor's `available` rule (`manifests.ts`, `availableHere`; `py-module@1`: only the website), so
`ACT.enabled(id)` and the fallback's words are known before its code is loaded. The page has the code in the lazy piece
`build/runtimes.js`; the node suites read `build/runtimes-node.cjs` (`src/runtimes/node.ts`); the activity host
(`build/harness.js`) holds it inline and makes them for its stub core (`NoemaCore.attachRuntimes(act, host)`). A runtime's styles
are `src/runtimes/<name>/*.css` (`tools/build.py` adds them to `engine/engine.css`). The runtimes that compute reach the
engines, the expression language, the content checks and the pack's parts only through `host.compute` (`compute.ts`; the core
hands them over), never by importing those layers; `host.check` is the protocol's rules for a message a frame sent. Moved so far:
`external-embed@1`, `wasm-module@1` / `wasm@1`, `py-module@1`, `sim-spec@1` (`sim-spec/`: the view, the bench, the engine runner
and the parts orchestrator; the core preloads it for an item that draws with its view), `html-app@1` (`html-app/`: the bootstrap,
the document with its policy and wrapper frame, the engine bridge; the loop guard is `loop-guard.ts`) and `h5p@1` (`h5p/`: the package
rules of `tools/h5p_allow.json` in `RUNTIME_CHECKS.h5p`, the frame's bootstrap, the document in html-app@1's frames, the reader and
the mount; the player is the app's own file, loaded through `host.asset`, which the core answers with the app's `engine/` folder
(or `NOEMA_ENGINE_BASE`)). No runtime is a script of `engine/src` any more.

The activity core itself left `engine/src/32_activities.js` in P4 (2026-12-24, ADR 070): it is the feature
`src/features/activities` — `domain/` (the protocol's checks `protocol.ts`, an item's words, state and box `activity.ts`, the
graders `grading.ts`), `application/core.ts` (the registries, the sessions, the live slots and the watchdog over the ports of
`application/ports.ts`) and `ui/` (Lit in the light DOM: `noema-activity`, the sim exercise `noema-sim-exercise`, the block and its
text). `src/composition/activities.ts` wires it in the lazy piece `build/study.js`; the study bridge
(`src/composition/study-ui.ts`) installs it before a subject's engine starts and holds what it returns, typed: the core with
`mount` (`NoemaCore.studyUi.act()`), the study area's blocks and sim exercises, `dropUnrunnable` and `checkRequires`; nothing of
it is on the page by name. What it reads of the open subject is one interface, `ActivitiesScope`
(`src/composition/engine-scope.ts`, the one module of src that reads the open subject; ADR 071). Its sheet `src/features/activities/ui/activities.css`, and the study pages' sheets
`src/features/study/ui/css/visual.css` and `media.css`, are written into `engine/engine.css` at the place of the files they
replaced (`tools/build.py` `ENGINE_CSS`), so the cascade is the same. The frame's two former sheets
(`engine/src/30_shell.css`, `95_shell.css`) are 31 sheets beside what they style — `src/ui/screens/shell/css/*.css` (the frame,
Today, Progress, Me, the gallery, a subject's pages), `src/ui/styles/*.css` (shared: the calm `.btn`, ⋮ menus, help, sharing),
`src/features/{tutor,roadmaps,viewer,shell,study}/ui/…css` — at the same two places, in the old order; their values that are the
same for every character are design tokens (`--space-*`, `--motion-*`, `--ease`, `--spring`, `--z-*`, `--r-pill`). A page without the app (the skill's harness) checks
messages with `NoemaCore.activityProtocol` of `build/harness.js`.

More sheets of `engine/src` moved beside the features they style in the same way (P4, 2026-12-24), each at the place in
`engine/engine.css` of the file it replaced: `src/features/study/ui/css/sources.css` (the sources deck, the badges of what is new,
the filter bar, the rich markdown), `glossary.css` and `lessonbtns.css` there too, `src/features/workshop/ui/workshop.css`,
`src/features/bridges/ui/bridge.css`, `src/features/translation/ui/mt.css`, `src/features/languages/ui/screens.css` and
`src/features/reports/ui/report.css`. They read the design tokens (`src/ui/tokens`) for spacing, motion, z-index and the
mark of something new (`--new-mark`).

### 6.5 Area 5's screens: languages and activities (phase 3)

The screens of area 5 are Lit elements in the light DOM (`src/ui/screens/screen.ts`, `NoemaScreen`): the page's sheets
(`engine/engine.css`, the courses' sheet `src/ui/screens/languages/css/*.css`, put into the page by `build/lang-activities.js`: `src/composition/lang-css.ts`) style them, so their markup
keeps the class names those sheets and the browser suites use. Each screen reads through one port of its own, a small
interface beside it (`languages-port.ts`, `course-port.ts`); the root that mounts a screen hands it the
adapter.

| File | Holds |
|---|---|
| `src/ui/screens/languages-activities.ts` | **the one route file of area 5**: `AREA5_ROUTES` (`#/lang`, `#/lang/:code`), `mountArea5(match, host, ports, t)` → the element and the frame's chrome (crumbs, back, tab), the parts that are not pages (`mountArea5Part`: `lang-strip`, `study-chooser`, `lang-courses`, `lang-today`, `lang-lanes`, `lang-lesson`), `defineArea5()` |
| `src/ui/screens/languages/` | the Languages tab (`languages-page.ts`, D21), the question "Which languages do you want to study?" (`study-chooser.ts`), Today's card (`lang-today.ts`), a language's home (`lang-home.ts`, D29: continue, the path, the study areas, the bookshelf, the tools) the chip strip (`lang-strip.ts`), ⫴ the parallel lanes (`lang-lanes.ts`), the head of a lesson: its four-step ladder and Continue, Deepen and Aa· in the frame's ⋮ (`lang-lesson-head.ts`); and the views of a course address (`course-views.ts`, every view of the course runtime's router: `src/adapters/lang-legacy/shell.ts` render): `noema-lang-word` — every foreign word and run, its reading under it (D24), its words underlined and opening their card, the new-word marker (D23), plain inside controls and exercises (`lang-word.ts`, with the Aa· switch `noema-lang-translit`) —, the aspect pages (`lang-aspect.ts`), 🧩 sorting and 🔁 principal parts (`lang-drills.ts`), the peculiarities (`lang-peculiar.ts`), a lesson's page, its run and its result (`lang-lesson.ts`), *In other languages* and the table of a meaning (`lang-others.ts`). The parts the course runtime's models carry (a lesson's word tiles, the notes, a foreign word, the deepening items, the script and speech exercises) are made by the screens (`lang-parts.ts` courseParts, typed by `CourseParts` in `src/ports/lang-screens/parts.ts`), and so are the word card over the page and a run of production items (`lang-word-pop.ts`, `lang-prod.ts` prodRunIn): the composition root hands them to the adapter, which names no element of the screens |
| `src/features/languages/` | the courses of the device before any course is loaded: the pure rules (`domain/courses.ts`: the courses, the languages offered and studied, a course's progress from its stored records, the course of a language) and the service over the device's keys (`application/courses.ts`) |
| `src/composition/languages.ts` | `NoemaCore.languages`: that service over the root's storage, clock and settings writer (`NoemaThemes.putSettings`) |
| `src/features/languages/application/{speech,translit,claude}.ts` | the services of an open course (ADR 058): speech over the Speech port, the reading help (pure), the in-lesson Claude over LangLlm and LangInbox; `src/composition/languages.ts` adds them to `NoemaCore.languages` with the browser adapters and the page's runtime (`NoemaLang`) |
| `src/composition/area5.ts` | `NoemaShell.area5`: `has(hash)`, `mount(hash, host, ctx)` → the chrome, `part(name, host, ctx, options)`, `load()`, `now()`; the first call runs the lazy piece `build/lang-activities.js` (`src/composition/pieces.ts`, kind `lazy`: next to `build/ui.js`) |
| `src/composition/ui-shared.ts` | the modules `build/ui.js` shares with that piece (Lit, its directives, the kit's core, dialog, icons, the router's routes) on `globalThis.__noemaUiShared`; the esbuild plugin `uiShared` (`tools/esbuild.mjs`) reads every such import from there and fails the build on any other module of Lit or `src/ui/{core,kit,frame,router}`, so the page keeps one Lit, one overlay stack and one class per element |
| `src/composition/lang-activities-root.ts` · `-ports.ts` | the root of that piece: the services (the I18n port over `window.NoemaI18n`, the system clock, the interface languages) and the adapters of the ports (`NoemaCore.languages`, the open course's ports: `src/adapters/lang-legacy/index.ts` legacyCourseOf) and what the screens do for the course (`PageScreens`: its views, its parts, the tutor's drawer, the word card, the frame's sheet and icons, the device's store) |

The pages mount these screens through `NoemaShell.area5`: `src/composition/shell/languages.ts` (the Languages tab, registered with
`NoemaShell.registerPage('lang', …)`; Today's card; Choose another course; the course runtime is loaded with the piece) and
the course runtime (`src/adapters/lang-legacy/base.ts` and its page shell `shell.ts`: a language's home, the strip, the chooser inside a course, the lanes, a
lesson's head).
`#/engines` belongs to the Community area (`src/features/reports/ui/engines.ts`). A dialog of a screen goes to the frame, outside the screen, and gets
the screen's services itself (`NoemaScreen.openDialog`).

Tests: `src/ui/test/languages.test.ts` (happy-dom), `src/features/languages/application/courses.test.ts`, and in a browser
`tests/lang_home.js`, `tests/lang_select.js`, `tests/lang_lanes.js`, `tests/lang_lessons.js`.

### 6.6 The study area's pages (phase 3, area 2)

The subject's pages are `src/features/study/ui` (element `feature-ui` in `eslint.config.js`: the kit, the ports, the
feature's domain, never an adapter): home (`#/subject`), chapter (`#/ch/<id>[/<tab>[/<focus>]]`), section (`#/s/<id>`),
practice and its round (`#/practice/<id>`, `#/run`, `#/srun`), boss, lightning, cards and drills, the Mistakes gym,
what's new, one exercise (`#/ex/<id>`), the sources deck and the file viewer's entry points, the knowledge map and the
reported exercises. The route table is `ui/routes.ts` (`STUDY_ROUTES`, typed with `defineRoutes`), one file for the lead
to merge into the app's.

- **One adapter.** Every screen reaches the world through `StudyHost` (`ui/host.ts`): the progress record, the frame,
  the character's reactions, the Roadmap, activities, 文A, the search's rounds, the source files, the tutor and the AI.
  Today the frame's study area implements it (`src/composition/study-area.ts` `studyHost()`) and mounts the area with
  `NoemaCore.studyUi.mount(host)` (`src/composition/study-ui.ts`); the shell's root will hand in its own.
- **A round is a statechart.** `domain/session.ts` (`roundMachine`: asking → answered → summary, the boss's lives, a
  sibling exercise after a mistake) on `kernel/statechart.ts`; the run page only sends `ANSWER` and `NEXT`.
- **Only my level.** A chip in the round's filters and the mixed round (`app.onlyMyLevel`, saved in
  `settings.onlyMyLevel`): offered when the subject has a level ladder (the Roadmap's or the pack's) with exercises at
  several levels; it keeps the exercises at the level the read models say the learner reached.
- **Lit, light DOM.** Every page and element is a Lit element on the study base (`ui/lit/base.ts`: `StudyElement`,
  `StudyScreen` and `show()`, `StudyPage`, `tag()` and `defineStudyElements()`), drawn in the light DOM with the classes
  the existing CSS and suites know, and drawn at once (`redraw()` renders synchronously: the keys, the suites and the unit
  tests read the page in the same task). An exercise type is an `ExerciseWidget` (`ui/exercise/widget.ts`), a picture type
  a `PictureWidget` (`ui/exercise/picture/`); grading stays the domain's `verdictOf`. Each tag is named once (`tag()`
  refuses a second). `build/study.js` reads Lit and the kit from `build/ui.js`, and the kernel, the AI's domain and the study
  domain from `build/app.js` (`shared: 'ui'`, below §6.1). The frame draws the crumbs and ⋮.
- **Tests.** `src/composition/study-ui.test.ts` (the pages over a fake host in happy-dom), the domain's tests, and the
  browser suites (`e2e`, `socratic`, `visual`, `visual_pack`, `thinking_types`, `sources`, `bridge`, `shell`), which look
  in through `NoemaCore.studyUi.current()` (`app`, `exerciseCard`, `inspect`).

### 6.7 The tutor, its conversations and its threads (phase 3)

The mascot's help in lessons and exercises is `src/features/tutor` (formerly `engine/src/20_ai.js`, `60_convos.js`,
`65_threads.js`):

- **Domain** (pure): `domain/prompts.ts` (the modes, the task of each button, the course context, the reply language,
  the one-shot jobs' prompts and schemas), `domain/threads.ts` (Socratic elicitation threads: budgets, the hidden
  `<noema-state>` control line, closure), `domain/conversation.ts` (the in-memory shape ↔ the canonical
  `noema.conversation/v1` record, titles, the Markdown export, origins, other apps' modes).
- **Use cases**: `application/tutor.ts` `TutorSession` (one per open subject: the drawer's state, a turn streamed over
  the AI port, saving, history, resume, rename, delete, export) and `application/jobs.ts` `TutorJobs` (grading, a new
  question, a drill; each saved as a conversation too). Their ports: `AI` (`ports/ai.ts`) and `ConversationStore`
  (`ports/conversations.ts`).
- **Adapters**: the Gemini key (`adapters/gemini`, with the model list and the 404 re-detect in the composition), a
  Claude key on this device (`adapters/claude`), else the copy fallback (`adapters/local/copy-prompt.ts`: nothing is
  sent; the drawer offers the whole prompt to copy). The store is `adapters/browser/conversations.ts` over
  `NoemaCore.conversations` (IndexedDB, the backup folder, cloud sync and the search keep reading it; the record shape did not
  change, so nothing is migrated).
- **Screens** (Lit, light DOM, the classes the CSS and suites know): `ui/panel.ts` (the drawer, its thread tracker and
  history), `ui/conversations.ts` (Me › Conversations, the frame's window), `ui/explain.ts` (💡).
- **Composition**: the drawer is used only with a subject open, so it is part of the lazy study piece
  (`build/study.js`, on `build/ui.js`'s Lit; the study pages stay typed DOM):
  `NoemaCore.studyUi.tutor(host)` (`src/composition/tutor.ts`), mounted with `src/composition/subject-engine.ts` `tutorHost()`
  before the study area, which gets its `TutorPort` and `AiPort` from it. Me › Conversations is in `build/ui.js`
  (`src/composition/conversations-window.ts`: `NoemaShell.convos` / `goConvo`). `window.NoemaTutor` gives the mounted
  tutor (`current()`: `session`, `ai`, `port`, …) and its markdown (`md`); the browser suites look in through it.
- **Since P4 (2026-12, ADR 065)** the store itself is typed `src` code: the record's rules are `domain/record.ts`, the store
  `application/conversation-store.ts` (the DocumentStore, KeyValueStore and `ConversationFolder` ports; the folder's adapter
  `adapters/browser/conversation-folder.ts`), composed as `NoemaCore.conversations` (`src/composition/conversations.ts`) and
  published as `window.NoemaConvos` for the older scripts; `engine/convos.js` is deleted.

### 6.8 The interface language, word linking and the content contract (P4, ADR 065)

- The i18n runtime: `src/features/i18n/domain/locales.ts` (the locales, chains, flags, matching, drafts, bidi isolation) and
  `src/features/i18n/application/runtime.ts` (catalogs, ICU, Intl helpers, the locale switch) over the `I18nHost` port
  (`src/adapters/browser/i18n-host.ts`). `build/app.js` makes it (`src/composition/browser.ts`, token `I18N_RUNTIME`) and
  publishes `window.NoemaI18n`; the catalogs are still `engine/i18n/<locale>.js`. `engine/i18n.js` is deleted.
- 文A word linking: `src/features/bridges/domain/words.ts` (finding words; `NoemaCore.bridges.wordlink`) and
  `src/features/bridges/ui/words.ts` (wrapping them in the page). `engine/wordlink.js` is deleted.
- The content contract for packs generated in the browser: the lazy piece `build/authoring.js`
  (`src/composition/authoring-piece.ts`, `NoemaCore.authoring.spec()`), bundled from `tools/CONTENT_SPEC.md` and
  `docs/VISUAL.md`; the generated `engine/authoring.js` is gone.

### 6.8 The open subject's page (P4, 2026-12-24)

What every older screen of an open subject shared (formerly `engine/src/05_i18n.js`, `10_core.js`, `15_inbox.js`,
`75_help.js`, `80_math.js`, `85_locate.js`, `90_boot.js`) is `src/features/subject`:

- **Domain** (pure): `domain/course.ts` (the indexes `CH`, `SEC`, `EX`, `PB`, `ALL_EX` and the back links `_i`, `_ch`, `_j`;
  the tutor's defaults; a card's positional progress moved to its id), `domain/settings.ts` (the page's copy of
  `a:settings` and the diff-save: a save writes only the keys changed on this page), `domain/inbox.ts` (the results inbox,
  `noema.results/v1`), `domain/locate.ts` (⚑ the place of a report), `domain/guides.ts` (the setup guides and banner).
- **Use cases**: `application/page-state.ts` (`S` over the learning log, `learnt`, `save` 150 ms later, `flushSave` when the
  page is left: the Lifecycle port) and `application/inbox.ts` (record, flush, push, then delete; one check at a time); their
  ports are `application/ports.ts`.
- **Screens and adapters**: `ui/dom.ts` (`h`, `$`, `$$`), `ui/feedback.ts` (the modal box, yes/no, confetti, the theme),
  `ui/help.ts` (ⓘ tips, guides, the setup banner); `src/adapters/browser/tones.ts` (Web Audio) and `math-typeset.ts`
  (KaTeX's auto-render).
- **Composition**: `src/composition/subject-page.ts`, in the lazy piece `build/study.js`. The loader
  (`src/composition/library-area.ts`) opens it (`NoemaCore.studyUi.openSubject()`, which builds its hooks from the subject
  engine, ADR 071) and then starts the subject with one call, `NoemaCore.studyUi.start()` (the boot that ran in `90_boot.js`).
  There is no `engine/engine.js` any more: nothing of the open subject is on the page by name.

**What it publishes**: the `SubjectScope` of `src/composition/subject-page.ts` (the words `tE`, `uiLang`, `errText`; the course
`COURSE`, `SUBJ`, `ACCOUNT`, `TUTOR`, `APP_TITLE`, `CH`, `SEC`, `EX`, `PB`, `ALL_EX`; `$`, `$$`; the state `LOG`, `S`, `learnt`,
`save`, `flushSave`, `seeSettings`, the account's settings `accountSettings` and `putAccountSettings` (the one read and write
of `a:settings` outside the diff-save); the toolkit `toast`, `modal`, `confirmBox`, `beep`, `confetti`, `applyTheme`; the
help `tip`, `GUIDES`, `guideBody`, `openGuide`, `guideBtn`, `setupBanner`; `sectionText`, `chapterOutline`, `locateItem`,
`checkInbox`), held by the study bridge and reached only through it: a composition module asks
`src/composition/engine-scope.ts` (`openSubject()`, `engineScope()`, null while no subject is open) and hands what it needs
to its feature through a port; the study area of the frame gets `StudyAreaScope`, which the bridge builds from the page, the
subject engine and the activities it holds (`NoemaCore.studyUi.area()`); the browser suites read
`NoemaCore.studyUi.subject()`, `.engine()` and `.act()`. A feature imports the pure parts directly
(`src/features/subject/domain/*`).

## 7. Patterns

| Pattern | Where |
|---|---|
| Ports and adapters (hexagonal) | `src/ports`, `src/adapters`, ADR 002 |
| `Result` instead of exceptions, ErrorReporter port, no empty catch | `src/kernel/result.ts`, `errors.ts`, ADR 004 |
| Anti-corruption layer | `src/adapters/supabase`, `claude`, `gemini`, ADR 006 |
| Contract tests (one suite per port, every adapter passes it) | `src/ports/contract/` |
| Composition root + typed DI container | `src/composition/` |
| Hybrid logical clock, compare-and-swap versions | `src/kernel/hlc.ts`, `adapters/supabase/client.ts` `versionAfter`, ADR 005 |
| Schema-first contracts | `src/contracts/` (helper 2) |
| Microkernel plugins | `src/plugins/` (manifest, registry, capability checks), the engines in `src/engines/` (§6.1) |
| Design tokens | `src/ui/tokens/` → `engine/tokens.css` (§6.2) |
| Event sourcing of learning events (append-only log, content-hash ids, snapshots, compaction, undo as an event) | `src/features/study/domain/events/`, `application/learning-log.ts`, the EventStore port (§4, §6) |
| Web components, context by event, an overlay stack | `src/ui/` (§6.3) |
| CQRS read models in a Worker (Compute jobs `study.project`, `catalog.records`), followed on the page event by event | `src/features/study/application/read-models.ts`, `src/features/catalog/application/index-store.ts` (§6.0) |
| Pure domain graders and schedulers (Strategy per exercise type; FSRS-6) | `src/features/study/domain/grading`, `fsrs.ts` (§6.0) |
| Local-first with an outbox, statecharts | `src/features/sync` (the outbox in the event append's own transaction, the loop and the lease as statecharts), `src/kernel/statechart.ts`, docs/SYNC.md |
| Saga with idempotency keys, specifications | phases 2–3; Compute, Storage (documents and transactions), the HLC and the container already leave room for them |

## 8. How to add …

**A feature.**

1. Put its domain in `src/features/<name>/`. That code uses ports and the kernel only and returns Results.
2. Give its screens to the root through a `Registration` (`c => c.register(TOKEN, r => make(r.get(STORAGE), …))`)
   appended to `APP_REGISTRATIONS` in `browser.ts`.
3. While old screens still need it, add a `BridgeExtension` to `BRIDGE_EXTENSIONS`. A core name is refused.
4. Every word goes through `I18n` with keys in `i18n/<component>/en.arb` plus drafts.

**A port.**

1. Write `src/ports/<name>.ts`: the interface, with Result-returning methods and no platform types in the signatures.
2. Write `src/ports/contract/<name>.contract.ts`: the behaviour every adapter must have.
3. Add a token in `tokens.ts` and register an adapter in each root that needs it.
4. Add its internal error codes to `INTERNAL_ERROR_CODES`. A user code also goes into docs/i18n.md §6.2 and
   `i18n/errors/en.arb`.

**An adapter.**

1. Write `src/adapters/<technology>/`: one technology, its formats converted at the edge (ADR 006). Platform objects
   are looked up on first use, and options let tests pass fakes.
2. Write a test that runs the port's contract suite against it. A network adapter uses a fake in
   `src/adapters/testing/`.
3. Register it in the root that should use it. No other code changes.

**A plugin.**

1. Give it a manifest (`src/plugins/manifest.ts`: id, kind, version, needs, provides) and register it with the registry of its
   kind; an engine of sim-spec@1 is one line of `src/engines/plugins.ts` and of `src/engines/node.ts` (`src/engines/plugins.test.ts`
   checks they agree with the catalogue).
2. It reaches the core only through the ports its manifest names, which the root hands it.
3. A heavy job is a Compute job: append a `JobRegistration` to `JOB_REGISTRATIONS` in `src/composition/jobs.ts`, so
   the Worker and the inline fallback run the same code.

## 9. Building and testing

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc` over `src/` |
| `npm run test:unit` | `node --test --experimental-strip-types "src/**/*.test.ts"`: kernel, every adapter against its contract, the roots, and `build/app.js` in a bare `vm` |
| `npm run build` | esbuild, every entry of `tools/esbuild.mjs` `ENTRIES` within its size budget: `build/app.js`, the pieces `engines.js` and `contracts.js` (§6.1), `ui.js` (the UI root, §6.3), `pwa.js`, `worker.js`, `sw.js`, `harness.js`, `ui-kit.js` (development only), `engines-node.cjs`, `runtimes-node.cjs` (the activity runtimes for the node suites, §6.4), `roadmaps-node.cjs` (the Roadmaps domain for the node suites, `tests/roadmaps_core.js`), and `engine/tokens.css`. Generated, never committed. |
| `npm run gen` · `npm run test:gen` | the generators of the operation registry (`tools/gen/`): OpenAPI 3.2, the MCP tool list, the TypeScript SDK (in `dist/`, not committed) and `docs/api/` (committed); `test:gen` checks they are deterministic, match the golden files in `tests/fixtures/gen/` and that `docs/api/` is up to date |

The old suites (`tests/*.js`) load `build/app.js` wherever they load engine scripts that use `NoemaCore`.

## 10. Institutions: the foundations (phase 1)

The plan is `docs/plan/INSTITUTIONS_PLAN.md`; the decisions are ADR 010–028. Phase 1 runs on the device; nothing here needs a
server yet.

| Piece | Where | What it is |
|---|---|---|
| Failure classes | `src/kernel/failure.ts` | every `NoemaError` code → failure class, retry class, HTTP status and next action; RFC 9457 problem details both ways (ADR 012) |
| Operation registry | `src/contracts/operations/` | one `OperationDescriptor` per operation (query, command, job), checked for CQS (a query emits nothing, a command or job emits at least one event), JSON Schema input and output, scopes, examples (ADR 011); `defaultRegistry()` refuses a bad descriptor |
| Result envelope | `src/contracts/result/` | `OperationResult`: data, receipt (idempotency key, correlation id, events), reasons, next actions, warnings, provenance (ADR 012) |
| Event catalogue | `src/contracts/events/catalog.json` | the 245 integration events as CloudEvents types `noema.<context>.<Name>.v1` with their privacy class; every type of the learning log (noema.events/v1) maps to one (ADR 013) |
| Settings registry | `src/contracts/settings/`, `src/features/platform/domain/settings.ts` | every setting with its levels, lock, direction and range; the resolver walks the levels and says why a value was refused (ADR 016) |
| Operation bus | `src/features/platform/application/operation-bus.ts` | checks the operation, scopes, input and idempotency, then runs the handler and wraps its result |
| Plugins | `src/plugins/manifest.ts`, `sandbox.ts` | the plugin kinds (also scale, signal-detector, agent, variant, export, provider), permissions `read|propose:<context>`, the sandbox context (ADR 020) |
| Decision records | `src/features/compliance/` | every decision of a learning helper, replayable from its inputs and seed, explained in the learner's language (`ui.decision.*`), stored in IndexedDB `records` (APP_DB version 4) (ADR 019, 024) |
| Generators | `tools/gen/` | OpenAPI, MCP tools, SDK and docs from the registry (ADR 011, 021) |
| Compliance | `docs/compliance/` | the AI Act technical file, one section per high-risk function, and the DPIA template; `tests/compliance_file.py` (ADR 024) |
| Attempt v2 | `noema.events.v1.schema.json` (`answer.given`), `src/features/study/domain/events/` | optional fields on `answer.given` (choice, ms, hints, changes, mode, probe) and new types only for what the learner does (hint used, cause reported, prediction, reflection, self-explanation, study method, disagreement …); xAPI carries time and hints (ADR 019, 025) |
| Learner model | `src/features/study/domain/learner/` | L0 observations (the upcaster) → L1 signals (detectors, also from plugins) → L2 evidence with its observation condition and mastery → L3 reading of errors and the misconception map → L4 proposals; a pure fold of the log with versions per layer, no layer imports a higher one (ADR 019, 025) |
| Error ontology | `src/contracts/errors/` | 10 families of failure subtypes with the causes D01–D21, and the crosswalk from the chapter map's cats (ADR 026) |
| Error tags of content | `src/features/content/domain/error_tags.ts` | each wrong option names its error (`whyTags`), the chapter's `misconceptions`, rival misconceptions need a discriminating exercise (CONTENT_SPEC Q4d, rule `distractor.tags`) |
| Learner operations | `src/contracts/operations/catalog/learner.ts`, `src/features/study/application/learner-operations.ts` | `learn.record_attempt`, `record_session`, `record_mood`, `get_signals`, `get_evidence`, `get_learner_model`, `get_failure_trace`, `get_misconception_map`, `rebuild_projection`, and `library.tag_distractor` (a proposal a person approves) |
| Diagnosis, metacognition, wellbeing | `src/features/study/domain/learner/l3/` | hypotheses (gap, misconception, interference, prerequisite, slip) with states, support and closure after rechecks; discriminating probes; the prerequisite search through `needs`; calibration, stages 0–5 and micro-lesson triggers; the cognitive state of a session from behaviour only (ADR 026, 028) |
| Remediation and feedback | `src/features/study/domain/learner/l4/` | a card of the error ontology per hypothesis with its material from the pack (tables, `with` neighbours, pitfalls, playbooks), never the failed item; 13 feedback forms, graded hints after time to think, 14 self-explanation forms (ADR 025, 026) |
| Learning agents | `src/features/agents/domain/` | the blackboard, ten agents that only propose, the governor (myths, manifest, power, policy, conflicts, quiet mode, quiet hours, budget, rollout) writing one decision record per proposal, the pedagogy policy `noema-self-study@1.0.0`, the session blueprint, the outcomes and the promotion rule (ADR 019, 024, 027) |
| Loop and agent operations | `src/contracts/operations/catalog/learner.ts` (`LEARNER_LOOP_OPERATIONS`), `src/contracts/operations/catalog/agents.ts`, `src/features/study/application/learner-loop-operations.ts`, `src/features/agents/application/agent-operations.ts` | `learn.answer_probe`, `answer_what_happened`, `list_hypotheses`, `explain_hypothesis`, `choose_study_method`, `get_metacog_profile`, `record_prediction`, `record_reflection`, `set_metacog_stage`, `request_hint`, `submit_self_explanation`, `set_quiet_mode`, `use_streak_freeze`; `agents.get_blackboard`, `list_proposals`, `decide_proposal`, `override`, `plan_session`, `get_session_blueprint`, `set_rollout_mode`, `get_outcomes`, `compare_interventions` |

