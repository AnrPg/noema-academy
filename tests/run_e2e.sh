#!/usr/bin/env bash
# Prepares a throw-away copy of the repo with test fixtures, builds it and runs the e2e suite.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; T="${TMPDIR:-/tmp}/noema-e2e"
# ONLY="connector|lib_.*" bash tests/run_e2e.sh: only the suites whose name matches (after the same preparation; names joined by |)
# SHARD=2/12 bash tests/run_e2e.sh: only the 2nd of 12 shards of about the same running time (tests/e2e_shard.js, the times in
#   tests/e2e_timings.json) — the CI runs the 12 shards on 12 runners side by side. E2E_LIST=1: print the suite names and stop.
# E2E_TIMINGS_OUT=<file.json>: write the measured seconds of every suite that ran (to refresh tests/e2e_timings.json).
MODE=list; NAMES=()
run() {
  local name="$1"; shift
  if [ "$MODE" = list ]; then NAMES+=("$name"); return 0; fi
  local alias="$name"; [[ "$name" == i18n_runtime_? ]] && alias=i18n_runtime   # ONLY=i18n_runtime still selects all six parts
  if [ -n "${ONLY:-}" ] && ! [[ "$name" =~ ^(${ONLY})$ ]] && ! [[ "$alias" =~ ^(${ONLY})$ ]]; then return 0; fi
  if [ -n "${SHARD:-}" ] && [[ "$PICKED" != *" $name "* ]]; then return 0; fi
  RAN=$((RAN+1)); echo; echo "▶ $name"; local t0=$SECONDS; "$@"; local rc=$?
  [ -n "${E2E_TIMINGS_OUT:-}" ] && echo "$name $((SECONDS-t0))" >> "$TIMES"
  [ $rc -eq 0 ] || { echo "✖ $name failed (exit $rc)"; FAILED+=("$name"); }
}
suites() {
  run simexpr node "$ROOT/tests/simexpr.js"          # the expression language of sim-spec@1: the golden outputs bit for bit (docs/INTERACTIVE_SIMEXPR.md)
  run circuit node "$ROOT/tests/circuit.js"           # the circuit engine circuit-mna@1: MNA, transients, faults, instruments (docs/INTERACTIVE_CIRCUIT.md)
  run circuit2 node "$ROOT/tests/circuit2.js"          # the full circuit physics (docs/INTERACTIVE_CIRCUIT.md §9): AC, lines, op-amp GBW/slew, capacitances, pickup, real meters
  for e in thermal pid rf twin; do run "$e" node "$ROOT/tests/$e.js"; done   # the P6 engines thermal@1, pid@1, rf@1, twin@1: the golden checks, the worker (docs/INTERACTIVE_ENGINES.md)
  run activities_h5p node "$ROOT/tests/activities_h5p.js"    # the h5p@1 runtime with a stub host: the sandbox, scores, state, languages, hostile libraries, 0 requests (docs/INTERACTIVE_H5P.md)
  run activities node "$ROOT/tests/activities.js"        # the loop guard, the protocol checks, the golden rules (html-app, sim-spec, checks), never allow-same-origin
  run activities_app node "$ROOT/tests/activities_app.js" "$T" "$T/act-pack.json"   # activities in the app: sandbox, handshake, state, grading, fallbacks, endless loop; sim-spec@1, the checks grader, circuit-mna@1 and the fault bench; py-module@1 over http with the fetched Pyodide; h5p@1 beside the pack; wasm-module@1, the xAPI export, external-embed@1 (card, Settings "Ask again") (BROWSERS=chromium,firefox,webkit)
  run activities_code node "$ROOT/tests/activities_code.js" --python   # code@1: JavaScript, TypeScript and SQL in the sealed sandbox, hidden tests, the score, no request leaves, 320 px; --python adds Python on the pinned Pyodide (section E: tools/fetch_pyodide.py, from $NOEMA_PYODIDE_CACHE or ~/.cache/noema-pyodide, which the CI caches; no network → it says SKIP python) (docs/INTERACTIVE_CODE.md)
  run activities_code_js_review node "$ROOT/tests/activities_code_js_review.js"   # code@1 sandbox regressions (phase 1 review): forged passes, output cap, one time budget, Stop, timers, SQL last statement and row diffs
  run activities_code_py_review node "$ROOT/tests/activities_code_py_review.js"   # code@1 Python regressions (phase 1 review): exit() fails, a test budget each, clean state, output cut, forged replies (needs the cached Pyodide, else SKIP)
  run tool_tasks node "$ROOT/tests/tool_tasks.js"   # tool-task@1's screens (docs/TOOL_TASKS.md §16): the full-screen task with its rail, hints, the course's place (LocalStack or my AWS), watched steps, a check that fails then passes, linking inline and in Settings › Linked tools, unlink, the key only encrypted in IndexedDB and only in the header; LocalStack replayed from src/adapters/aws/fixtures/localstack.json, the API routed; 320 px and desktop screenshots
  run terminal_tasks node "$ROOT/tests/terminal_tasks.js"   # terminal@1's screen (docs/TOOL_TASKS.md §19, owner's pick 3 C): the terminal first and the step folded, Paste, the idle bar and Stay, a lost connection and Reconnect, another tab, closed, Restart, Check my work; the operations and the WebSocket faked; 320 px and desktop screenshots
  run stream_frame node "$ROOT/tests/stream_frame.js"   # desktop@1's screen (docs/TOOL_TASKS.md §20, owner's picks 4 B and 5 A): Selkies refused → KasmVNC (noVNC, lazy) with the toast, the pill, full screen, lost and back, Check my work; Selkies over WebRTC with a peer page; a forced kind; 320 px view only; Settings › Advanced and Test my connection; the operations faked, the streams on the suite's own WebSocket server
  run companion_screens node "$ROOT/tests/companion_screens.js"   # a program on the learner's computer (docs/adr/084 "The screens", the phase-6 picks M1 A, M2 C, M3 A, M4 B, M5 A, M7 B): the Noema Helper's three steps, every blocker card with its fix and way out, the strip, Pop out, the result line of a live design, the course's place for Blender, Settings › Devices and Unpair; the memory Companion routed at 127.0.0.1:47613; 320 px and desktop
  run code_debug node "$ROOT/tests/code_debug.js"   # code@1 debugger (src/runtimes/code/debug): Python traced step by step on the pinned Pyodide, the memory picture (frames, objects, arrows), the step controls and the editor's marked line, the 1,000-step cap, an exception at the last step, 320 px (needs the cached Pyodide, else SKIP)
  run code_sqlview node "$ROOT/tests/code_sqlview.js"   # the code workshop's SQL view: Result · Plan · Schema tabs, EXPLAIN QUERY PLAN hints, the schema, keyboard tabs, insert, 320 px (src/runtimes/code/sqlview.ts)
  run activity_author node "$ROOT/tests/activity_author.js" --browser "$T"   # the activity author (P6): #/author in the built site, by its address and by the subject ⋮ › Create an activity (the frame), the form, preview, .zip, 320 px
  run workshop node "$ROOT/tests/workshop.js" "$T"   # the code workshop (#/playground): who sees its tab, projects and files with Undo, JavaScript and SQL runs, the files kept after a reload, 20 snapshots and History, Open in workshop and Back to exercise, 320 px (docs/INTERACTIVE_CODE.md "The code workshop")
  run workshop_shared node "$ROOT/tests/workshop_shared.js" "$T"   # build/workshop.js on build/runtimes.js's shared modules: one editor door (build/editor.js asked once), a stale runtimes.js or none refused at once with a clear NoemaError (tools/esbuild.mjs runtimesShared, docs/adr/056)
  run activities_wasm node "$ROOT/tests/activities_wasm.js" --app "$T"   # wasm-module@1 + engine wasm@1: the golden reports, the ABI, no network in the worker, runaway, in the app (docs/INTERACTIVE_WASM.md)
  run activities_embed node "$ROOT/tests/activities_embed.js" --browser   # external-embed@1: the allow-list, the URL and item rules, the consent card, a hostile page (a local fake provider; docs/INTERACTIVE_EMBED.md)
  run parts node "$ROOT/tests/parts.js"   # several engines in one activity: the plan, the steppers, the co-simulation (docs/INTERACTIVE_LIBRARY.md §1.6)
  for f in "$ROOT"/tests/lib_*.js; do run "$(basename "$f" .js)" node "$f"; done   # each engine of the library, the kernel, and the snapshots of every engine's outputs
  run enginelib node "$ROOT/tests/enginelib.js"         # the engine library of sim-spec@1: the core, the catalogue, the golden checks of every engine (docs/INTERACTIVE_LIBRARY.md)
  run h5p_import python3 "$ROOT/tests/h5p_import.py"   # H5P import into the exercise types (docs/INTERACTIVE_AUTHORING.md §H5P)
  run shell node "$ROOT/tests/shell.js" "$T"
  run visual_render node "$ROOT/tests/visual_render.js"   # the visual blind solve: a picture exercise rendered as the learner sees it, masks on, nothing of the key (Q5d)
  run subject_switch node "$ROOT/tests/subject_switch.js" "$T"   # opening another subject reopens that one, even over a slow network
  run notices node "$ROOT/tests/notices.js" "$T"   # news (a step ready, a new part…): at most 2 toasts at once, the rest in the 🔔 until cleared
  run run_preview node "$ROOT/tests/run_preview.js" "$T"   # #/run: ‹ › look back at the exercises already met in the round, view only (inert), then back to the one in play
  run round_helps node "$ROOT/tests/round_helps.js" "$T"   # the round's helps: 💡 hints one level at a time, "what happened?" after a mistake, the gym still opens
  run device_storage node "$ROOT/tests/device_storage.js" "$T"   # an account larger than localStorage (5 MB): kept in IndexedDB, nothing lost, no storage-full warning (src/adapters/browser/kv-mirror.ts)
  run roadmap_levels node "$ROOT/tests/roadmap_levels.js" "$T"   # 🪜 the levels of a Roadmap (src/features/roadmaps/ui): the ladder, the level-reached moment, the level test, Claude’s proposed arrangement; 320 px, axe, keyboard, RTL
  run roadmap_map node "$ROOT/tests/roadmap_map.js" "$T"   # 🗺️ the treasure map of a real 20-step Roadmap (Greek): across the whole width, Fit, no path through a label, whole titles, few crossings, no repeated title; 320 px
  run search_catalog node "$ROOT/tests/search_catalog.js"   # the search catalogue (docs/SEARCH.md)
  run search node "$ROOT/tests/search.js" "$T"     # search, stable addresses, collections, the practice round
  run e2e node "$ROOT/tests/e2e.js" "$T"
  run bookmarks_sync node "$ROOT/tests/bookmarks_sync.js" "$T"   # 🔖 🎬 bookmarks and the media a learner adds: one row per entry, two devices (cloud/supabase.sql §17c)
  run glossary_dock node "$ROOT/tests/glossary_dock.js" "$T"   # 📖 the glossary dock: fits 320–1024 px in 5 languages (RTL), clear of the tutor and the tabs; counts, clears and drills only the picked cards the view shows
  run lesson_buttons node "$ROOT/tests/lesson_buttons.js" "$T"   # 🔖 💡 the lesson's buttons: the rail in the margin (mouse), the tap bar and the docked selection bar (touch), the setting (docs/BOOKMARKS.md §2a)
  run socratic node "$ROOT/tests/socratic.js" "$T"
  run tutor_chat node "$ROOT/tests/tutor_chat.js" "$T"   # the tutor chat: no auto-scroll while it writes, ↓ latest, ■ stop, ✎ edit → branches ‹ 2/3 ›, ↻, files to the AI, formulas fitted (no sideways scroll)
  run visual node "$ROOT/tests/visual.js" "$T"
  run thinking_types node "$ROOT/tests/thinking_types.js" "$T"   # flaw, case, predict, tree, inquiry, debate; how sure, ⚑, source chip, facades
  run reports node "$ROOT/tests/reports.js" "$T"         # ⚑ problem reports: the button, the locator, the admins' page, the connector tools (docs/REPORTS.md)
  run enginereq node "$ROOT/tests/enginereq.js" "$T"       # ⚙ requests for new engines: #/engines, the form, the answers, the connector tools (docs/INTERACTIVE_LIBRARY.md §3)
  run validate_visual python3 "$ROOT/tests/validate_visual.py"
  run pack_rules node "$ROOT/tests/pack_rules.js"   # the pack and quality rules: the golden issues, validate.py through the bridge (CONTENT_SPEC.md, docs/PIPELINES.md §4)
  run gradual node "$ROOT/tests/gradual.js"   # Q0, the gradual introduction: the real circuits chapter it was made for, each rule on its own (tools/CONTENT_SPEC.md Q0)
  run learn_how_to_learn node "$ROOT/tests/learn_how_to_learn.js"   # the 12 micro-lessons: chapter k = lesson k, Q0 in English, translations (plan LX-META)
  run audit node "$ROOT/tests/audit.js"   # the deep quality audit (noema_quality_audit, audit.py): today's rules for any pack + the learning report per chapter
  run pipelines python3 "$ROOT/tests/pipelines.py"   # the content flows, step by step (tools/pipelines/, docs/PIPELINES.md)
  run quality_fixtures python3 "$ROOT/tests/quality_fixtures.py"   # the Q1–Q8 good/bad exercise samples (tools/CONTENT_SPEC.md)
  run validate_pack_i18n python3 "$ROOT/tests/validate_pack_i18n.py"   # packs in several languages: subject.i18n, translated chapters (docs/i18n.md §10)
  run revise_patch python3 "$ROOT/tests/revise_patch.py"   # patches that rewrite an exercise, card or block in place, keeping its id (CONTENT_SPEC "Additive updates")
  run package_sources bash -c 'cd "$1" && python3 tests/package_sources.py' _ "$T"
  run source_pages python3 "$ROOT/tests/source_pages.py"   # the text extraction for the index of sources (docs/RAG.md §3)
  run connector node "$ROOT/tests/connector.js" "$T"
  run lesson_updates node "$ROOT/tests/lesson_updates.js" "$T"   # 💬→📖 a chat used to improve a lesson: send, review (diff, moved, refused), approve, undo, the 🔔 row, Me › Conversations (docs/LESSON_UPDATES.md)
  run pack_update node "$ROOT/tests/pack_update.js" "$T"   # a new version of a subject from Claude reaches the device; a failed download says so
  run visual_pack node "$ROOT/tests/visual_pack.js" "$T"
  run sharing node "$ROOT/tests/sharing.js" "$T"
  run pack_i18n node "$ROOT/tests/pack_i18n.js" "$T"   # packs in several languages: picker, Shelf, Explore, home, translated chapters (docs/i18n.md §10)
  run claude_api node "$ROOT/tests/claude_api.js" "$T"
  run imglib node "$ROOT/tests/imglib.js" "$ROOT"
  run curriculum node "$ROOT/tests/curriculum.js" "$T"
  run curriculum_import node "$ROOT/tests/curriculum_import.js" "$T"
  run from_sources node "$ROOT/tests/from_sources.js" "$T"   # 📚 From your sources: one subject or a Roadmap (docs/FROM_SOURCES.md)
  run vault node "$ROOT/tests/vault.js" "$T"          # 🗄️ the vault: shared study files (docs/VAULT.md)
  run social node "$ROOT/tests/social.js" "$T"         # 👥 people, study buddies, conversations, study groups (docs/SOCIAL.md)
  run curriculum_i18n node "$ROOT/tests/curriculum_i18n.js"   # a Roadmap in several languages (docs/CURRICULUM.md §10)
  run curriculum_app node "$ROOT/tests/curriculum_app.js" "$T"
  run roadmap_chapters node "$ROOT/tests/roadmap_chapters.js" "$T"   # 📑🌐 chapters added to prepared steps, a Roadmap's languages, plan receipts (docs/CURRICULUM.md §2c, §10b)
  run curriculum_share node "$ROOT/tests/curriculum_share.js" "$T"
  run shelf node "$ROOT/tests/shelf.js" "$T"
  run bridge node "$ROOT/tests/bridge.js" "$T"         # 文A language help: a pack's words in the learner's own language (docs/BRIDGE.md)
  run sources node "$ROOT/tests/sources.js" "$T"
  run sql_policies python3 "$ROOT/tests/sql_policies.py"   # skips itself when no PostgreSQL is installed
  run rls_isolation python3 "$ROOT/tests/rls_isolation.py"   # I1-TEN gate: tenants kept apart by row-level security (skips without PostgreSQL)
  run authz_matrix node --experimental-strip-types --no-warnings "$ROOT/tests/authz_matrix.js"   # I1-AUTHZ gate: role × action × relation
  run audit_chain node --experimental-strip-types --no-warnings "$ROOT/tests/audit_chain.js"   # X1-AUD gate: tampering with the audit log is found
  run consent_withdraw node --experimental-strip-types --no-warnings "$ROOT/tests/consent_withdraw.js"   # I1-CONS gate: a withdrawal stops processing at the next event
  run erasure_saga node --experimental-strip-types --no-warnings "$ROOT/tests/erasure_saga.js"   # M2-RET gate: an erasure reaches every context, only anonymised proof stays
  run erasure_columns python3 "$ROOT/tests/erasure_columns.py"   # phase-2 review S1-11: every column that can hold a person is erased, anonymised or explained
  run invite_accept node --experimental-strip-types --no-warnings "$ROOT/tests/invite_accept.js"   # E1-INV gate: the same invitation never enrols twice
  run classspace node --experimental-strip-types --no-warnings "$ROOT/tests/classspace.js"   # C4-SPACE gate: a learner sees only their classes; an attached Roadmap reaches them
  run share_contract node --experimental-strip-types --no-warnings "$ROOT/tests/share_contract.js"   # E1-SHARE gate: 20 events, only the allowed ones leave; teacher and learner see the same
  run notifications_quiet node --experimental-strip-types --no-warnings "$ROOT/tests/notifications_quiet.js"   # TH1-NOT gate: quiet hours per time zone; e-mail after them, in the person’s language
  run webhooks node --experimental-strip-types --no-warnings "$ROOT/tests/webhooks.js"   # P0-HOOK gate: Standard Webhooks signatures, retries, replay with the same id
  run assignments node --experimental-strip-types --no-warnings "$ROOT/tests/assignments.js"   # A1-ASG gate, part 1: drafts, publishing, variants, extensions, the late policy
  run submission_offline node --experimental-strip-types --no-warnings "$ROOT/tests/submission_offline.js"   # A1-ASG gate, part 2: parts by signed upload, handed in once, offline with the device's time
  run rubric_feedback node --experimental-strip-types --no-warnings "$ROOT/tests/rubric_feedback.js"   # A1-ASG gate, part 3: a rubric's grade works out the same again; comments anchored; feedback only for its learner
  run resubmission node --experimental-strip-types --no-warnings "$ROOT/tests/resubmission.js"   # A1-ASG gate, part 4: work asked for again keeps every version, each graded on its own, late only against its own due time
  run group_work node --experimental-strip-types --no-warnings "$ROOT/tests/group_work.js"   # A1-ASG gate, part 5: a group hands in once, every member reads it and gets the grade; groups stay once work started
  run rubric_peer node --experimental-strip-types --no-warnings "$ROOT/tests/rubric_peer.js"   # A1-ASG gate of PR 14: a rubric's grade works out the same again; nobody reviews their own work
  run org_small node --experimental-strip-types --no-warnings "$ROOT/tests/org_small.js"   # O1-ORG gate: a tutor with five learners is set up in four steps; members read the settings, managers change them
  run booking_conflict node --experimental-strip-types --no-warnings "$ROOT/tests/booking_conflict.js"   # T1-TUT gate of PR 15: a second booking of the same hour is refused; summer time changes keep the wall time
  run tutor_ledger node --experimental-strip-types --no-warnings "$ROOT/tests/tutor_ledger.js"   # T1-TUT gate of PR 15 part 2: a booking charged once, packages cover lessons, refunds never pass their payment
  run tutor_report node --experimental-strip-types --no-warnings "$ROOT/tests/tutor_report.js"   # T1-TUT gate of PR 15 part 3: a report is sent as previewed, once; reminders a day ahead, once
  run gradebook_calc node --experimental-strip-types --no-warnings "$ROOT/tests/gradebook_calc.js"   # G1-BOOK gate of PR 16: the final grade worked out again from the entries; corrections and locked periods only with a reason
  run dashboards node --experimental-strip-types --no-warnings "$ROOT/tests/dashboards.js"   # G1-DASH gate of PR 18: every number of a dashboard worked out again from the records its tile names; no number under 5 learners
  run pending_board node --experimental-strip-types --no-warnings "$ROOT/tests/pending_board.js"   # A1-BOARD gate of PR 16: what waits to be graded, late or missing per role, on the board at the next read
  run class_insight node --experimental-strip-types --no-warnings "$ROOT/tests/class_insight.js"   # LX-CLASS gate of PR 17a: the class picture from shared answers; a cell under 5 learners is never shown; reteaching lessons for the class's learners
  run pedagogy_policy node --experimental-strip-types --no-warnings "$ROOT/tests/pedagogy_policy.js"   # LX-PED gate: bindings and coverage per term; policies; the selector over seven levels never changes a teacher’s choice silently; every rejection has a reason code
  run teacher_prediction node --experimental-strip-types --no-warnings "$ROOT/tests/teacher_prediction.js"   # LX-PED gate: teacher predictions before a lesson, compared afterwards, private to that teacher
  run inst_shell node "$ROOT/tests/inst_shell.js" "$T"   # UI-2 foundation (ADR 054): the institutions area behind its flag — off leaves no trace; on: the tab, tenant switch remembered, 320 px, axe, five languages, over noema-api in memory; every nav, sub-nav and deep screen per persona by keyboard (R2-S3-15)
  run inst_tutor node "$ROOT/tests/inst_tutor.js" "$T"   # UI-2 tutor screens (ADR 042–044, 054): clients, a client's page, the ledger, reports, weekly hours, the calendar and the learner's side at 320 px, axe, each main action once, five languages, over noema-api in memory
  run inst_class node "$ROOT/tests/inst_class.js" "$T"   # UI-2 class area (ADR 018, 047, 054): classes, stream, invitations, joining, the learner's share consent, the class picture — 320 px, axe, five languages, over noema-api in memory
  run inst_assign node "$ROOT/tests/inst_assign.js" "$T"   # UI-2 area "assign" (ADR 035–041, 054): the teacher's list, assignment, hand-ins and grading, the learner's hand-in and its offline outbox, at 320 px, axe, five languages
  run inst_grades node "$ROOT/tests/inst_grades.js" "$T"   # UI-2 grades area (ADR 045, 046, 048, 051): dashboards per role with tiles that open their source, the gradebook as cards at 320 px, record and correct a grade, setup, a locked period, outcomes, the board, content quality; axe, five languages
  run inst_admin node "$ROOT/tests/inst_admin.js" "$T"   # UI-2 admin area: setup, settings, people, consent & DPA, data, audit log, oversight, my data — 320 px, axe, main actions, five languages, over noema-api in memory
  run inst_school node "$ROOT/tests/inst_school.js" "$T"   # phase 4 school setup and enrolment (ADR 075–077, 079, 073): structure, calendar, branding, rooms, sign-in, import, applications, records and enrolment changes — every view at 320, 390 and 1280 px, axe, main actions, five languages, over noema-api in memory
  run inst_notify node "$ROOT/tests/inst_notify.js" "$T"   # UI-2 notify (ADR 033, 034, 054): the inbox with the nav's unread badge, the settings (quiet hours saved), webhooks for managers (secret once, stop), 320 px, axe, five languages
  run inst_phase3_plan node "$ROOT/tests/inst_phase3_plan.js" "$T"   # UI-3 lesson planning (ADR 054 §Phase 3, 060, 061, 064): the Teaching page, my plans, the editor and its check, the three steps of the pedagogy, outcomes and coverage, Claude's draft beside the plan, predictions in sets, the policy's "Why this?" — 320 and 1280 px, axe, five languages, over noema-api in memory
  run inst_catalog node "$ROOT/tests/inst_catalog.js" "$T"   # UI-3 pedagogy catalogue (ADR 055, 054): home by family, an axis as cards, a term in tabs with a correction proposed and my proposals, search with suggestions and filters — 320 and 1280 px, axe, five languages, over noema-api in memory with release 1.3.0
  run inst_phase5_lms node "$ROOT/tests/inst_phase5_lms.js" "$T"   # UI-5 learning platforms (ADR 103, 092): a card per platform with its four services, connecting one in its own words (any step at any time), a class's list (compare then apply, automatic with its log, people with their source), the gradebook's marks with Send again, #/lti and the welcome, a teacher's pick with its preview — 320 and 1280 px, axe, five languages, over noema-api in memory with a fake Moodle
  run inst_phase5_prog node "$ROOT/tests/inst_phase5_prog.js" "$T"   # UI-5 programmes and registration (ADR 103, 093, 094): programmes as outline, semester board and table with a course over the page (prerequisites up and downstream), the catalogue (list with filters, groups and sorting; week; by year), the window (form; sentences), the CASE 1.1 import (side by side; three steps), the office's registrations (fill; problems; requests), registering (basket with checks; week; guided) — 320 and 1280 px, axe, five languages, over noema-api in memory with a demo university
  run inst_training node "$ROOT/tests/inst_training.js" "$T"   # UI-3 teacher training (ADR 062, 063): the Teaching page's tile, the home, rehearsing a lesson plan phase by phase with the clock, a simulation to its map of branches, a diagnosis on the learner's sheet, the profile, the suggestions — 320 and 1280 px, axe, five languages, over noema-api in memory
  run inst_training6_home node "$ROOT/tests/inst_training6_home.js" "$T"   # UI-6 training home (ADR 099, 100, 073): three groups of tiles, the weekly advisor and its past weeks, reflecting on a lesson from Today in a sheet, insights, progress and reviews sorted by column, badges as a shelf or a grid — 320 and 1280 px, axe, five languages, over noema-api in memory
  run inst_training6_sim node "$ROOT/tests/inst_training6_sim.js" "$T"   # UI-6 simulation screens (ADR 098): a virtual class played (the panel below the room) to its debrief in three views and a branch, the practicum's week planner in two views to its end and a learner's file, a difficult conversation as a chat and in three steps to its map; the practice list without the guard; no number about the teacher — 320 and 1280 px, axe, five languages, over noema-api in memory
  run inst_training6_peers node "$ROOT/tests/inst_training6_peers.js" "$T"   # UI-6 peer observation and practice groups (ADR 100): the groups, the observations hub, asking (one form, from a lesson), the observer's form (whole, notes first), the observation received — 320 and 1280 px, axe, five languages, over noema-api in memory
  run distractor_stats node --experimental-strip-types --no-warnings "$ROOT/tests/distractor_stats.js"   # LX-QUAL gate of PR 17b: a wrong option the strongest choose is flagged and the evidence worked out again without it
  run pedagogy_import node --experimental-strip-types --no-warnings "$ROOT/tests/pedagogy_import.js"   # PD1-CAT gate: the pedagogy catalogue through the ACL; the same release imported twice is idempotent; corrections change nothing until approved
  run dimension_check node --experimental-strip-types --no-warnings "$ROOT/tests/dimension_check.js"   # PD2-PLAN gate: lesson plans with outcomes and pedagogy; a term that needs a dimension without coverage is refused with a stable code and its message in five languages; a person publishes
  run draft_review node --experimental-strip-types --no-warnings "$ROOT/tests/draft_review.js"   # PD2-AI gate: Claude drafts a lesson plan for review; structure checked by fixed rules; nothing reaches a learner until a person publishes it, which approves it and settles the oversight item
  run ai_draft node --experimental-strip-types --no-warnings "$ROOT/tests/ai_draft.js"   # A1-ASG: Claude's draft reaches learners only once a person publishes it; grades enter the log only by contract
  run simulation_seed node --experimental-strip-types --no-warnings "$ROOT/tests/simulation_seed.js"   # TD0-BASE + TD1-SIM gate: a teaching simulation (a dialogue, a diagnosis, a virtual class, a practicum) replays exactly from its seed; no clock or random source in the engines; training is the teacher's own
  run diagnostic_competence node --experimental-strip-types --no-warnings "$ROOT/tests/diagnostic_competence.js"   # LX-TDX gate: a virtual learner's hidden misconception, four criteria of diagnostic competence; two different good probes both earn full credit
  run training_suggestions node --experimental-strip-types --no-warnings "$ROOT/tests/training_suggestions.js"   # LX-TDX gate: private training suggestions from the teacher's own classes; none reaches a third person, the audit log or its export
  run advisor_proposals node --experimental-strip-types --no-warnings "$ROOT/tests/advisor_proposals.js"   # TD1-SIM gate: reflection with data and the weekly advisor; it proposes and never grades, insights hold back small samples, nobody else reads any of it
  run teacher_community node --experimental-strip-types --no-warnings "$ROOT/tests/teacher_community.js"   # TD1-SIM gate: the teacher's progress as derived records (engine version, sources, recomputed on a new engine, history kept), spaced review, unsigned Open Badges 3.0 badges; peer observation with the common rubric read only by the pair; practice groups per subject; no manager reads any of it, no score, no ranking
  run org_tree node --experimental-strip-types --no-warnings "$ROOT/tests/org_tree.js"   # S1-HIER gate: a school's unit tree; roles given in a unit hold there and below, never above or beside, explained in plain words in five languages; the calendar (overlapping periods, colours, school day, exam period); branding with a WCAG contrast check; rooms with no double booking; class staff; the switch `school`
  run enrolment_states node --experimental-strip-types --no-warnings "$ROOT/tests/enrolment_states.js"   # S1-ENR gate: applications and the waitlist (a freed place goes to the first in line, an offer runs out); the enrolment lifecycle as a state machine, every change with a reason, a refusal in plain words in five languages; the student record sealed, each part shown only to whom it is for; accommodations structured for exams; the switch `enrolment`
  run course_copy node --experimental-strip-types --no-warnings "$ROOT/tests/course_copy.js"   # S1-LIB gate: the institution's library (versions sent for approval, decided by someone else who may approve in the unit, published; reached from the unit and below); copying a course to a new term moves every due day to the same day of the new term — and NOTHING about learners copies; the switch `library`
  run roster_import node --experimental-strip-types --no-warnings "$ROOT/tests/roster_import.js"   # S1-SSO gate: roster import previewed then applied, a second import of the same data changes nothing (ExternalIdMap); OneRoster CSV and REST, a sync that removes too much waits; SSO domains proved by DNS; SCIM provisioning; children's picture and QR cards with locks and a class pause; the switch `sso`
  run release_schedule node --experimental-strip-types --no-warnings "$ROOT/tests/release_schedule.js"   # D1-SYL gate: a class's syllabus dated by hand or spread over its lessons; content opens exactly at the tenant's time (LocalDay, time zones, DST gaps and repeats); the timetable on school days only (holidays skipped), rooms reserved, no teacher or room clash; each person's, class's, teacher's and room's week; the switch `schedule`
  run ics_feed node --experimental-strip-types --no-warnings "$ROOT/tests/ics_feed.js"   # L4-ICS gate: a person's secret calendar address (connect, reset, disconnect); valid iCalendar (RFC 5545) with their lessons, syllabus days, openings, due times and school calendar as they may read them (a guardian: their ward's); 404 the same for every reason, ETag, rate limit; the switch `calendar`
  run live_session node --experimental-strip-types --no-warnings "$ROOT/tests/live_session.js"   # S1-CLS gate: a class at work; 30 devices keep one shared live state (questions, answers, the board); standing groups with reasons; video links; attendance with QR check-in, excuses and a summary; the switch `lessons`
  run messaging_rules node --experimental-strip-types --no-warnings "$ROOT/tests/messaging_rules.js"   # TH1-COMM gate: announcements to the school, a unit or a class, now or scheduled (changed or cancelled until they go, sent by the worker as their author), delivered through the notifications; conversations under docs/SOCIAL.md and the school's and guardians' rules (a message to a minor follows both; the rule in force comes back; guardians read by default, opt-out; any hour); the switch `comm`
  run homework_load node --experimental-strip-types --no-warnings "$ROOT/tests/homework_load.js"   # S1-ASG gate: homework load limits per year group (a unit only lowers them), work weighed across a learner's classes by estimate and due day, the warning and the acknowledged publish over a limit (recorded with its event), the load per class, per learner and per year group; the short oral check (flag, schedule, notes and the teacher's judgement after the talk; no proctoring, nothing to the family); the switches `workload` and `oral_checks`
  run exam_blueprint node --experimental-strip-types --no-warnings "$ROOT/tests/exam_blueprint.js"   # S1-ASM gate: exams of a term (a school day, rooms not double-booked), the item bank in versions, the blueprint and its gaps, variants per learner from a seed (the same seed the same paper, every cell filled, within the tolerance; no proctoring: a short oral check), accommodations from the student record (enrol.set_accommodation; extra time, a decision when one changes what is measured, flagged not comparable), oral sheets reconciled offline; people only; the switch `exams`
  run marking_appeals node --experimental-strip-types --no-warnings "$ROOT/tests/marking_appeals.js"   # S1-MARK gate: blind marking under codes (queue by question and by paper), the key's marks, a change with its reason, a sample marked twice and a disagreement moderated, an early reveal with its reason, the lock, the release by a person into the gradebook, appeals in their window reviewed by someone who did not mark (a regrade replaces, never overwrites), item analysis over at least five scripts with flags on item versions; people only; the switch `exams`
  run office_hours node --experimental-strip-types --no-warnings "$ROOT/tests/office_hours.js"   # S1-OFF gate: office hours (weekly windows cut into slots, a room or an outside video link, days off) on the school's calendar (no slot on a holiday, a day without school or outside the terms); a week grid; booking by learners and guardians (for a ward) under the rules of the school's conversations, never two at once, never over capacity; cancel, reschedule, reminders; staff profiles shown part by part to the school, the families or anyone with a link (everything off but the name and the role); the switch `office`
  run exam_diagnosis node --experimental-strip-types --no-warnings "$ROOT/tests/exam_diagnosis.js"   # LX-EXAM gate: the diagnosis after an exam's score is final (nothing before: not_final; no mark changed), per outcome with independent and supported performance apart, misconceptions from tagged distractors (two families at least), the report in two columns, the class and one outcome, suggestions for the teacher only; a person approves before the learner or a guardian sees it, the learner's log takes graded evidence through their share contract; a regrade makes it stale; the switch `exam_diagnosis`
  run school_learning node --experimental-strip-types --no-warnings "$ROOT/tests/school_learning.js"   # LX-INST gate: the school's learning aggregates (coverage of outcomes by unit, the heat map unit x outcome, the trend for a fixed cohort), worked out by the worker; at least five learners in every result, a unit of one teacher held back (no teacher ranked), differencing between units guarded; a class unit has coverage only; managers and those whose role allows learning.overview read it; an approved exam diagnosis outranks practice; the switch `programme_learning`
  run grades_reports node --experimental-strip-types --no-warnings "$ROOT/tests/grades_reports.js"   # S1-GRD gate: the school's grade rules; early warnings as suggestions to the staff only (explainable signals from attendance, work and grades against the school's thresholds; a person reviews and decides; never the learner's, the family's or an agent's); progress reports draft → in review → approved → sent (an AI drafts a comment only as a draft; a person sends to the learner and the guardians who receive reports); normalisation previewed, applied by whom the rules allow, recorded and undone — the raw grades never change, groups under five never compared; the learner's portfolio with who reads each piece and the staff's comments; the switches early_warning, progress_reports, normalisation, portfolio
  run lti_conformance node --experimental-strip-types --no-warnings "$ROOT/tests/lti_conformance.js"   # U1-LTI gate: LTI 1.3 Advantage against a fake learning platform — OIDC login (state bound to the browser, nonce), the id_token checked with the platform's JWKS and every known bad payload of the 1EdTech certification refused (no or wrong kid, bad signature, wrong iss/aud/azp/deployment, expired, replayed nonce, missing claims), the valid launches (roles, no PII, no context) linking people and classes; Deep Linking 2.0 signed by the tool's key; AGS 2.0 scores with the JWT-bearer token grant, line items and retries; NRPS 2.0 paging; the switch `lti`
  run enrol_window node --experimental-strip-types --no-warnings "$ROOT/tests/enrol_window.js"   # U1-PROG gate: a course catalogue with ECTS (in halves) and prerequisites (never a circle), programmes, classes offered as sections with their seats; registration only inside the window (outside it a refusal with its reason code in five languages), prerequisites completed, the ECTS of a term; two learners for the last seat, exactly one gets it (on PostgreSQL too with NOEMA_TEST_DATABASE_URL); a full section refuses, waitlists or overbooks as the policy says; dropping in the drop period only; completion and ECTS earned for U1-GRAD; a CASE 1.1 package into learning outcomes, the same package again changes nothing; the switch `programmes`
  run graduation_rules node --experimental-strip-types --no-warnings "$ROOT/tests/graduation_rules.js"   # U1-GRAD gate: a programme's graduation rule as a tree (all of, any of, at least n, courses, grades, ECTS with caps, an average, another programme), checked; versions bound to intake years, a later one never changes an older learner's audit; the explanation tree complete, its missing exactly what keeps it from being met; what-if writes nothing; scenarios; a signed transcript made again byte for byte; who reads whose; the switch `graduation`
  run vc_verify node --experimental-strip-types --no-warnings "$ROOT/tests/vc_verify.js"   # C1-CRED gate: certificates (the PDF with its QR and the digital credential together, batches), Open Badges 3.0 credentials checked by an independent verifier written from the specs (eddsa-jcs-2022, VC-JWT): tampered, wrong key, revoked (its status bit), expired refused; micro-credentials from outcomes and a module, who meets them with the evidence, awarded with review; OID4VCI 1.0 pre-authorized code end to end (offer, token, c_nonce and proof of possession, credential: ldp_vc and jwt_vc_json); the public check answer first with initials only; a revocation visible within five minutes; the switch `credentials`
  run qa_export node --experimental-strip-types --no-warnings "$ROOT/tests/qa_export.js"   # U1-QA gate: a programme's quality-assurance pack from template plugins (ESG 2015, HAHE's, one a deployment registers; an invalid one refused), every field with its declared source; the same request on the same data gives the same bytes (a manifest with each file's sha-256, fixed order, instants only from the as-of day), whichever manager makes it and whenever; nothing after the as-of day counts; fewer than five learners suppressed and marked; teachers counted, never named; the gap check; the export a job with its event, its receipt and history with the checksum, made again by integ.get_export; managers only; the switch qa_exports
  run school_reports node --experimental-strip-types --no-warnings "$ROOT/tests/school_reports.js"   # S1-REP gate: the school's reports as tabs (attendance, results with their distribution, homework load, exam calendar) for a unit's subtree and a term, nothing about fewer than five learners (suppressed, small bins merged); the staff's workload as a fact sheet, never a ranking; kept snapshots; the anonymous course evaluation (one answer each, no link to who answered, results once closed with five answers, free text only as a person who does not teach the course approved it, never to an agent); exports audited with a receipt and a sha-256, made again the same, OneRoster 1.2 results; the switches school_reports, course_evaluation, report_exports
  run lrs_wellbeing node --experimental-strip-types --no-warnings "$ROOT/tests/lrs_wellbeing.js"   # S1-LRS gate: the school's learning record store (xAPI 1.0.3/2.0: an https public address, the key and secret sealed and never shown back, a pseudonym of the school by default, what is sent; the learning events become statements the worker sends with retries; the record, the switch to stop, the removal); wellbeing alerts for two unit roles only — the counsellor and the wellbeing alert reviewer (explainable signals from the times of hand-ins and attendance against the school's thresholds; a draft until a person reviews it, an agent's too; nothing leaves before a counsellor decides; nobody else sees one); the switches lrs, wellbeing_alerts
  # foreign languages (docs/LANGUAGES.md §11): content validator, reference checker, runtime, the course, the UI
  run lang_rules python3 "$ROOT/tests/lang_rules.py"
  run lang_validate python3 "$ROOT/tests/lang_validate.py"
  run lang_facade python3 "$ROOT/tests/lang_facade.py"   # D19: the explanation-field registry, round trip of the master facade, parity, lint
  run lang_refcheck python3 "$ROOT/tests/lang_refcheck.py"
  run lang_phenomena bash -c 'python3 "$1" > /dev/null' _ "$ROOT/tools/lang_phenomena.py"   # the catalogues of phenomena agree with the implementation (D14)
  run langcore node "$ROOT/tests/langcore.js"
  run lang_courses node "$ROOT/tests/lang_courses.js"
  run lang_ui node "$ROOT/tests/lang_ui.js" "$T"
  run lang_lessons node "$ROOT/tests/lang_lessons.js" "$T"
  run lang_grammar node "$ROOT/tests/lang_grammar.js" "$T"   # the grammar lane (P5): generators, validator, widgets, lane, session
  run lang_vocab2 node "$ROOT/tests/lang_vocab2.js" "$T"   # vocabulary depth: the remaining §6.2 types (P5v)
  run lang_wordcard node "$ROOT/tests/lang_wordcard.js" "$T"   # R3: the word card shows the word's parameters right under the word (wordParams, Arabic plurals, German nouns and verbs)
  run lang_sync node "$ROOT/tests/lang_sync.js" "$T"   # progress across devices (docs/SYNC.md)
  run lang_script node "$ROOT/tests/lang_script.js" "$T"   # P4: script modules, keyboards, pinyin input, the 🔤 lane (docs/LANGUAGES.md §4.9, §6.1, §8)
  run lang_poly node "$ROOT/tests/lang_poly.js" "$T"   # P6 polyglot layer: parallel sentences, bridges, comparisons, the five polyglot exercises, the compare lane
  run lang_prod node "$ROOT/tests/lang_prod.js" "$T"     # production and reading, the tutor (P7; Gemini mocked)
  run lang_claude node "$ROOT/tests/lang_claude.js" "$T"   # courses and content through Claude: tasks, checks, connector, app (docs/LANGUAGES.md §10.1)
  run lang_speech node "$ROOT/tests/lang_speech.js" "$T"   # P9 listening and speaking: speech synthesis, dictation, shadowing, recognition (speech services mocked)
  run lang_walkthrough node "$ROOT/tests/lang_walkthrough.js" "$T"   # QA: the whole language part end to end — three learners, two widths, every route (docs/LANGUAGES.md §13 QA)
  run lang_frame node "$ROOT/tests/lang_frame.js" "$T"   # the language courses inside the new frame: the Languages tab, #/lang/<course>/…, Today, + New language (docs/LANGUAGES.md §8)
  run lang_native node "$ROOT/tests/lang_native.js" "$T"   # D19: taught through the learner's native language — the question once, only the native's notes, the explanation facade (docs/language-packs.md)
  run lang_home node "$ROOT/tests/lang_home.js" "$T"   # D29: a language's own home, the strip of your languages, other languages under a word
  run lang_lanes node "$ROOT/tests/lang_lanes.js" "$T"   # ⫴ parallel lanes: the same subject level across the languages (D13, §9.2)
  run lang_select node "$ROOT/tests/lang_select.js" "$T"   # D21: the learner chooses the languages to study — one, several or all; the course, the Languages tab and Today follow
  run lang_package node "$ROOT/tests/lang_package.js" "$T"   # a whole language in one prompt: the package, the connector's guide / start / finish, the app on two devices (§10.2)
  run i18n node "$ROOT/tests/i18n.js"   # the interface languages: runtime, plurals per CLDR, drafts, pseudo-locales, catalog checks (docs/i18n.md)
  run i18n_errors node "$ROOT/tests/i18n_errors.js"   # error-code contract, Auth mapping, account locale, e-mail templates (docs/i18n.md §6)
  for p in A B C D E F; do [[ "${I18N_ONLY:-ABCDEF}" == *"$p"* ]] || continue; run "i18n_runtime_$p" env I18N_ONLY="$p" node "$ROOT/tests/i18n_runtime.js" "$T"; done   # the runtime audit, its six parts as six suites (they are independent; a caller's I18N_ONLY=E keeps only those parts; tests/i18n_runtime.js A classic · B frame + Roadmaps · C language course · D cloud · E Create with Claude · F right to left): every surface in the pseudo-locale en-XA — no untranslated interface text; ar-XB right to left (docs/i18n.md §5.3)
  run mt node "$ROOT/tests/mt.js" "$T"   # machine translation of shared content: policy, cache, caps, toggle (docs/i18n.md §11; provider mocked)
  run weblate_tools python3 "$ROOT/tests/weblate_tools.py"   # Weblate tools: facade round trip, prune_drafts, draft-import and setup plans (no network)
  run i18n_rtl node "$ROOT/tests/i18n_rtl.js" "$T"   # RTL (ar-XB): dir switching, mirroring, bidi isolation, LTR islands, self-hosted script fonts
  run a11y node "$ROOT/tests/a11y.js" "$T"   # accessibility (axe): start screen, a subject's chapter, settings, the activity author, a language course's home and a word card, the UI kit (#/ui-kit), at desktop and 320 px; chapter, course and kit for robot, litF, fruit in light and dark — no serious/critical violation
  run ui_kit node "$ROOT/tests/ui_kit.js" "$T"   # the UI foundation (src/ui) through #/ui-kit: lazy, 1280 / 320 px, 24 px targets, keyboard, forms, appearance, right to left
  run pwa node "$ROOT/tests/pwa.js" "$T"   # the installable app: web manifest, one service worker, offline after the first visit, "update ready"
}

suites   # MODE=list: collect the names only
if [ -n "${E2E_LIST:-}" ]; then printf '%s\n' "${NAMES[@]}"; exit 0; fi
PICKED=" "   # (a plain string, not an associative array: the bash 3.2 of macOS runs this script too)
if [ -n "${SHARD:-}" ]; then
  PICKED=" $(printf '%s\n' "${NAMES[@]}" | node "$ROOT/tests/e2e_shard.js" "$SHARD" | tr '\n' ' ')" || { echo "✖ bad SHARD=$SHARD (i/N)"; exit 2; }
  echo "shard $SHARD:$PICKED"
fi

# the generated files are never committed: build the repo itself first (the suites that read "$ROOT" use them; npm ci once before)
[ -d "$ROOT/node_modules/esbuild" ] || (cd "$ROOT" && npm ci --no-audit --no-fund)
(cd "$ROOT" && python3 tools/build.py --no-validate >/dev/null)
export NOEMA_BUILT=1   # tests/built.js: every suite finds the files built (no suite builds again)
rm -rf "$T"; mkdir -p "$T"; (cd "$ROOT" && tar --exclude=.git --exclude=.claude --exclude=dist --exclude=data --exclude=node_modules -cf - .) | (cd "$T" && tar xf -)
ln -s "$ROOT/node_modules" "$T/node_modules"   # the copy builds with the repo's own tools (esbuild)
cp -r "$T/tests/fixtures/demo-physics" "$T/library/subjects/demo-physics"
mkdir -p "$T/accounts/anr/packs"; cp -r "$T/tests/fixtures/demo-physics" "$T/accounts/anr/packs/secret-notes"
# (sed -i.bak works with both GNU sed on Linux and BSD sed on macOS)
sed -i.bak 's/"id": "demo-physics"/"id": "secret-notes"/; s/"title": "Demo Physics"/"title": "Secret Notes"/' "$T/accounts/anr/packs/secret-notes/subject.json" && rm -f "$T/accounts/anr/packs/secret-notes/subject.json.bak"
# the older suites start without the frame's Today (shell: false: the subject picker at start, no first-time questions); a subject and a language course always open in the frame; tests/shell.js sets noema-test:newUI for the frame from the start
echo "if (typeof localStorage !== 'undefined' && localStorage.getItem('noema-test:newUI') !== '1') Object.assign(window.NOEMA_CONFIG, { askSubjectOnStart: true, onboarding: false, shell: false });" >> "$T/config.js"
# no app-shell service worker in the suites (page.route must see every request; tests/pwa.js turns it on for itself); py-module@1
# still registers the same worker for its Python files, as on the website
echo "Object.assign(window.NOEMA_CONFIG, { pwa: false });" >> "$T/config.js"
# interactive activities: a pack with the reference activity, built and unpacked with the skill (tests/activities_app.js imports it)
(cd "$T" && NOEMA_REBUILD_SKILL=1 NOEMA_ACT_PACK="$T/act-pack.json" python3 tests/activities_pack.py)
(cd "$T" && python3 tools/build.py site >/dev/null)

# every suite runs, even after one fails; the failed ones are listed at the end (and the script fails)
set +e; FAILED=(); RAN=0; TIMES="$(mktemp)"; MODE=run
suites
if [ -n "${E2E_TIMINGS_OUT:-}" ]; then node -e 'const fs=require("fs"),o={};for(const l of fs.readFileSync(process.argv[1],"utf8").split("\n")){const[n,s]=l.split(" ");if(n)o[n]=+s;}fs.writeFileSync(process.argv[2],JSON.stringify(o,null,0)+"\n")' "$TIMES" "$E2E_TIMINGS_OUT"; fi

echo
if [ ${#FAILED[@]} -gt 0 ]; then echo "✖ ${#FAILED[@]} suite(s) failed: ${FAILED[*]}"; exit 1; fi
if [ "$RAN" -eq 0 ]; then echo "✖ no suite matched ONLY=${ONLY:-} SHARD=${SHARD:-} (join names with |)"; exit 1; fi
echo "✔ every suite passed ($RAN)"
