# ADR 053 · A language course's progress on the learning log, scheduled by FSRS-6

* **Status:** accepted (2026-12-23); phase P1 of "finish the redesign" (owner decision 2026-12-23: language progress moves
  from SM-2 in KV keys to the learning log and FSRS-6, existing intervals converted, the old keys kept as a backup until
  verified, a test proves that no progress is lost).
* **See:** the learning log (`src/features/study/domain/events`, noema.events/v1), FSRS-6 (`src/features/study/domain/fsrs.ts`),
  docs/SYNC.md, docs/LANGUAGES.md §5.6 (the learner state), engine/langcore.js (the runtime).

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
- **Migration** (`progress-migration.ts`, `LanguageProgress.migrate`): every record becomes one event with a content id, so a run
  repeated adds nothing and a record an older app changed adds one import that the fold merges. The old keys stay in the KV as
  the backup (nothing deletes them); a test proves that the fold of the migrated events equals the records and that
  langcore `fromKV` reads the same learner (`src/features/languages/domain/progress.test.ts`, the real runtime over
  tests/fixtures/lang-mini).
- **Sync** like the knowledge subjects: the events channel (by id). The `s:lang:` KV rows still sync as the backup until the
  runtime stops writing them.

## Consequences

- The runtime calls `LanguageProgress` (introduce, review, check, step, practise, saveSettings, records) instead of writing KV
  records; langcore's `sm2` stays only for the parity harness until langcore.js is deleted (P1's last step).
  (2026-12-24: engine/langcore.js is deleted; the parity harness became the golden test `tools/lang_golden.mjs`.)
- +40 KB on the start path (the compiled contract of six event types), budget raised in tools/esbuild.mjs.
- Once every device runs an app with this, the `s:lang:` rows can go like the old progress rows (docs/SYNC.md §Cleaning up).
