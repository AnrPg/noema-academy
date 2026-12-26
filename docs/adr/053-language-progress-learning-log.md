# ADR 053 · A language course's progress on the learning log, scheduled by FSRS-6

* **Status:** accepted (2026-12-23); phase P1 of "finish the redesign" (owner decision 2026-12-23: language progress moves
  from SM-2 in KV keys to the learning log and FSRS-6, existing intervals converted, the old keys kept as a backup until
  verified, a test proves that no progress is lost).
* **See:** the learning log (`src/features/study/domain/events`, noema.events/v1), FSRS-6 (`src/features/study/domain/fsrs.ts`),
  docs/SYNC.md, docs/LANGUAGES.md §5.6 (the learner state), engine/langcore.js (the runtime).
  (2026-12-24, review P1-R1-13: the runtime is `src/features/languages/domain` now — engine/langcore.js is deleted.)

## Context

The language courses kept their learner state apart from the knowledge subjects: one KV record per (language, node),
(language, grammar function) and script stage (`noema1:<account>:s:lang:<course>:<record>`, langcore `toKV` / `fromKV`),
each track scheduled by SM-2, two copies merged by `engine/cloud.js mergeLang`. The knowledge subjects are on the learning
log (event sourcing, sync by the union of events) and FSRS-6. Two models of progress, two schedulers, two sync paths.

## Decision

- **Events.** Six event types of noema.events/v1, subject `lang:<course>`, item `<lang>:<kind>:<key>`, kept for ever:
  `lang.introduced` (a word or letter met), `lang.reviewed` (one answer on a track: r or p, the FSRS rating 1–4, the
  runtime's day number), `lang.checked` (a lesson check's score), `lang.stepped` (a ladder step, D22), `lang.practised`
  (a block of answers on a grammar function), `lang.imported` (a KV record from before the log, carried as it was). The
  course's settings and the screens' preferences are `setting.changed` of the course (keys `settings`, `prefs`). None is
  shareable by a share contract yet (not in `SHAREABLE_TYPES`; a later decision).
  (2026-12-24, reviews P1-R1-05 and -06: the app records them one field at a time, keys `settings.<field>` and
  `prefs.<field>` — a click on a flag records `prefs.lang`, not the whole prefs with the AI comparison notes; a value that is
  not an object, or a field a key cannot name, is still recorded whole. The fold reads each in two layers: the imported KV
  records (origin `migration`, merged field by field, a later import's fields first, as the old sync combined two copies)
  under what the learner set on the log (the latest whole value, then the fields recorded after it). So a record that
  arrives late — an older app, another device, this page while the progress was closed — never rolls back a choice made on
  the log; one written after the learner's last change there (its own time: this device's write, meta:mtime, or the cloud
  copy's, meta:base) is recorded as the learner's own and wins.)
  (2026-12-24, reviews P1-R2-02 and -03: such a newer record is recorded as an import as well as the learner's own — the
  fields in which it differs from what the log holds, one `settings.<field>` / `prefs.<field>` each, as the app records
  them, not a whole value — and a record whose value the log already holds as an import, in any key order, is not imported
  again, neither as an import nor as the learner's own, even when it was stamped again (a copy to the cloud account stamps
  every key). Compaction never forgets a course's imported settings or prefs (`setting.changed` of a `lang:` subject, origin
  `migration`): the fold merges every import field by field under the learner's own, so they are history; the learner's own
  stay "latest" per key. Compaction therefore changes nothing a device reads.)
- **One fold** (`src/features/languages/domain/progress.ts` `LanguageFold`) gives back the records langcore `toKV` wrote, so the
  runtime reads `fromKV(C, records)` as before. The study fold passes `lang:` subjects over. Imports merge as `mergeLang` did
  (the later review per track, the earliest first-seen day, a check's best score and most tries, a step's earliest day, a
  grammar function's fuller entry per day).
- **FSRS-6 at day granularity.** A track's schedule is its imported SM-2 state (the seed) and the answers after it, replayed by
  the shared scheduler with no learning steps (an item comes back on a later day, as with SM-2) and the account's FSRS
  settings. The SM-2 → FSRS conversion (`fromSm2`): in review, stability = the SM-2 interval (as `fromLeitner` takes a box's
  interval), difficulty from the ease (2.5 → 5, 1.3 → 10, 3.7 → 1, linear, clamped), due and last review unchanged, reps and
  lapses kept. Nothing changes for the learner until the next answer. The track keeps the fields the runtime reads (`ivl`,
  `streak`, `due`, `last`, `reps`, `lapses`, `ease`) and adds `s` and `d`. Grades: SM-2 quality < 3 → again, 3 → hard,
  4 → good, 5 → easy (true → good, false → again).
- **When a word is known under FSRS-6** (2026-12-24, review P1-R1-02; **decided by the owner on 2026-12-24**, review
  P1-R2-04). The item states were tuned for SM-2, where two right answers the same day give an interval of 3 days and make a
  word `known_r`; FSRS-6 with no learning steps does not grow the stability the same day. On purpose, not by accident: **a
  word (or letter) is known on a track only after a right answer on a later day than its first right one**, with no wrong
  answer between. An FSRS track's `streak` counts the days with a right
  answer in a row (more right answers the same day count once; a wrong one: 0; an imported SM-2 streak keeps its count and its
  last day — its `last`, or `due − ivl` for a record without one, as `fromSm2` reads it (2026-12-24, P1-R2-05: else a right
  answer that same day made it known) —; each distinct day counts once even when its reviews reach the log out of day order, as from another device), and `trackKnown` (lang-learner.ts) reads an FSRS track (one with `s`) as known at a streak of 2 whatever its
  interval; an SM-2 track keeps its rule (interval ≥ 3 and the last 2 answers right), so nothing changes without the log and
  until a track's next answer. `mastered` stays an interval of 21 days. (2026-12-24, review P1-R2-06: a track's reviews are
  replayed in day order, then by stamp within a day — not in the log's order — so an answer that reaches the log after a
  later day's, from another device's clock or back-dated, is scheduled on its own day, and `last` and `ivl` are measured from
  the latest day.) The node states (`known`, `mastered`), the known sets
  R and P (production, sentence choice), D23's strict mode and the script stage follow from the item states. Tested by
  `src/composition/language-progress-hook.test.ts` (the hook over a scripted session, same day vs next day, both schedulers).
- **Migration** (`progress-migration.ts`, `LanguageProgress.migrate`): every record becomes one event with a content id, so a run
  repeated adds nothing and a record an older app changed adds one import that the fold merges. (2026-12-24, review P1-R1-12:
  the ids stay as they were — a new hash would import every record once more — but a record the log already holds with its
  keys in another order, as another device's merge writes it, is not imported again (compared with sorted keys), and
  runs go one at a time, so the open and a sync batch never pass the same record together.) The old keys stay in the KV as
  the backup (nothing deletes them); a test proves that the fold of the migrated events equals the records and that
  langcore `fromKV` reads the same learner (`src/features/languages/domain/progress.test.ts`, the real runtime over
  tests/fixtures/lang-mini).
- **Sync** like the knowledge subjects: the events channel (by id). The `s:lang:` KV rows still sync as the backup until the
  runtime stops writing them.

## Consequences

- The runtime calls `LanguageProgress` (introduce, review, check, step, practise, saveSettings, records) instead of writing KV
  records; langcore's `sm2` stays only for the parity harness until langcore.js is deleted (P1's last step).
  (2026-12-24: engine/langcore.js is deleted; the parity harness became the golden test `tools/lang_golden.mjs`.)
  (2026-12-24, review P1-R1-13: `sm2` is not only the golden test's: it is the live scheduler wherever the progress is not
  open — the page's KV fallback, the connector, Node and the skill's scripts.)
  (2026-12-24, review P1-R1-03: the golden test reads frozen copies of its inputs, `tests/fixtures/lang-golden/inputs.json.gz`,
  and fails when they do not hash as recorded, instead of skipping a section; `--record` needs `--because`, since it now
  records the TypeScript runtime's own answers. It runs without a hook (SM-2); the FSRS-6 hook path is pinned by a scripted
  session in `src/composition/language-progress-hook.test.ts`.)
- +40 KB on the start path (the compiled contract of six event types), budget raised in tools/esbuild.mjs.
- Once every device runs an app with this, the `s:lang:` rows can go like the old progress rows (docs/SYNC.md §Cleaning up).

## Wiring (phase P1, wave 3)

- **The hook.** The runtime (`src/features/languages/domain/lang-learner.ts`) has a `ProgressHook` installed by
  `setProgressHook` (2026-12-24, review P1-R1-08: a module-level singleton, a phase bridge — the composition roots hand it
  over only through `noemaLang({ hook })`, src/composition/langcore-api.ts, with the texts and the clock; passing it as a
  parameter is TECH_DEBT TD-12's last item); `review`, `introduce`, `recordCheck`, `recordStep`, `practiceFunction`, `reviewGlyph`, `introduceGlyph`
  hand it each change (a word or letter met only once, a step only the first time, an answer without a separate
  `introduce`). For an answer the hook returns the track to keep; `null` (or no hook: Node, the connector, the parity harness)
  leaves SM-2 to schedule in L alone, so `sm2` stays the default and the parity harness is unchanged. (2026-12-24, review P1-R1-10: `sm2` takes
  an FSRS track — one with `s` — back as an SM-2 track: `s` and `d` dropped, its derived ease clamped to 1.3–2.5, so a page
  that falls back does not stretch the intervals by FSRS's ease.)
- **In the page.** `src/composition/languages.ts` registers `LanguageProgress` (token `languages.progress`) and exposes
  `NoemaCore.languages.progress` (open, isOpen, records — a copy —, saveSettings, migrate, onChange, live, hook); called as
  `progress(acc, course)` it stays the courses service's progress of a course (the Languages tab, Today).
  `progressHook(progress, live)` (application/progress.ts) records only for the learner the page keeps:
  the course runtime (`src/adapters/lang-legacy/base-learner.ts`, formerly `engine/lang/00_base.js`) says which (`live(L => L === UI.L)`), so a copy made for a what-if (the script lane's questions
  "as if the letters were met") records nothing. The page's runtime build installs a hook that looks
  `NoemaCore.languages.progress.hook` up at each call (`src/composition/langcore-progress.ts`); until engine/langcore.js is
  deleted it does the same lookup. (2026-12-24, review P1-R1-13: it is deleted; `build/langcore.js` is the page's only
  runtime and hands the hook over through `noemaLang({ hook })`.)
- **Open after the log.** `src/composition/shell/learning.ts` opens the progress right after the learning log (the migration
  runs then, once; a later run adds only what is new). The rows an older app still writes arrive through the sync
  (`noema:remote` with `s:lang:` keys) and are migrated as they come.
- **The course runtime.** `loadLearner()` reads `records(course)` (the fold) through `fromKV`; `save()` records the settings
  and prefs that changed (`saveSettings`, at once rather than after the old 250 ms debounce, so the write starts before a
  quick navigation; a copy, as the runtime changes its objects in place; compared with the stored settings and prefs only,
  and the fold replays only a track that changed — 2026-12-24, P1-R1-04: one answer on 2,000 words × 2 tracks × 30 reviews
  went from about 90 ms to about 1 ms) and writes no KV row; events of another device or tab (`onChange`, never the page's
  own) read the open course's learner again in place. While the progress is not open (the log could not be opened) the old
  KV path stays: the records read and written as before, `noema:remote` folding the stored copies.
  (2026-12-24, review P1-R2-01: not "written as before". The `s:lang:` rows hold the progress as it was at the migration, so
  a page that wrote them back from that stale copy, freshly stamped, made them win at the next good open — a track's seed
  later than the log's reviews, a settings row newer than the learner's choice. While the progress is not open the page now
  works on **this device's copy**: `offlineRecords(acc, course)` (the `s:lang:` rows with what it saved since,
  `meta:langfb:s:lang:<course>:<record>`, over them) and `offlineSave` (writes only there); and **every change made then is
  kept as the event the app would have recorded** — the hook's answers, words met, checks, steps and blocks of answers,
  and each field of the settings or prefs that changed since the copy (a course with no stored settings record: its first
  save only sets what later saves compare with) — in `meta:langfb:journal`, each with an id of its own. The next good open
  records them after the migration, on top of the log: the answers after its history (FSRS goes on from it), the fields
  over the learner's own; then it forgets the copy and the journal, in the same step as it opens, so a change kept
  meanwhile is never left in a journal that was emptied. A journal that cannot be recorded stays for the next open (its ids
  add nothing twice). Under `meta:`, neither the cloud sync nor a backup takes them; other devices get the events. The
  `s:lang:` rows are never written over by this app; a row an older app writes still moves in as the import rules say.)
  (2026-12-24, review P1-R1-01: the progress is open only once the account's events were read and its old records moved in;
  when either fails `open` returns `languages.unavailable`, `isOpen` stays false — the KV path above — and the loader tells
  the learner (`loader.languages.unavailable`); the next start tries again. A later migration of an older app's rows that
  fails leaves it open: the rows stay in the KV and the next run moves them.)
- **Courses service.** `src/features/languages/application/courses.ts` reads a course's progress, settings and prefs from
  the log while it is open on the account, and `setCourseLang` writes the prefs there.
- **Durability.** An event is in the page's fold at once and stored in IndexedDB in the background (the learning log's
  queue, as for every subject): a script that records many and reloads at once awaits `NoemaCore.learning.flush()` first
  (the browser suites do). Suites that start "a new learner" clear the account's log as well as localStorage.
