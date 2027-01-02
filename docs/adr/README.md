# Architecture decision records

One file per decision, numbered in order; a number is never reused. A decision that changes gets its ADR updated in the same change. Statuses: `proposed`, `accepted`, `superseded`, `deprecated`.

| ADR | Decision | Status |
|---|---|---|
| [001](001-interactive-activities.md) | Interactive activities in packs (mini-apps, minigames, simulations) | accepted |
| [002](002-hexagonal-architecture.md) | Hexagonal architecture: kernel, ports, adapters, composition roots | accepted |
| [003](003-typescript-esbuild.md) | TypeScript 6 strict, run by Node's type stripping, bundled by esbuild | accepted |
| [004](004-result-and-error-reporting.md) | Result instead of exceptions, coded NoemaErrors, one ErrorReporter, no empty catch | accepted |
| [005](005-local-day-and-hlc.md) | The learner's day is a LocalDay; ordering across devices uses a hybrid logical clock | accepted |
| [006](006-anti-corruption-layers.md) | Anti-corruption layers for Supabase, Claude and Gemini | accepted |
| [007](007-source-index-rag.md) | A server-side index of study sources (RAG): chunk once, hybrid search, Gemini embeddings | accepted |
| [008](008-coverage-ledger.md) | Reading jobs and the coverage ledger: what the agent read, and what it did with it, checked by the server | accepted |
| [009](009-shared-source-library.md) | The shared library of indexed sources | accepted |
| [010](010-modular-monolith.md) | A modular monolith of bounded contexts, each with a public API | accepted |
| [011](011-operation-registry.md) | One operation registry drives UI, HTTP, MCP, SDK and docs | accepted |
| [012](012-result-envelope-failures.md) | The operation result envelope and the failure taxonomy | accepted |
| [013](013-events-outbox.md) | Events: CloudEvents, outbox, inbox, at least one event per command, a queue only with a subscriber | accepted |
| [014](014-multi-tenancy.md) | Multi-tenancy: one database with tenant_id and RLS, a silo per namespace only by exception | accepted |
| [015](015-authorisation.md) | Authorisation: RBAC + ReBAC + ABAC in one function, with generated RLS | accepted |
| [016](016-settings-registry.md) | The settings registry and rollout modes | accepted |
| [017](017-api-in-cluster.md) | noema-api and noema-worker run in the Hetzner cluster | accepted |
| [018](018-share-contract.md) | The share contract per enrolment | accepted |
| [019](019-learning-agents.md) | Learning agents in five layers: a blackboard, a governor, decision records | accepted |
| [020](020-plugin-kinds-sandbox.md) | Plugin kinds and their sandbox | accepted |
| [021](021-interoperability.md) | Interoperability standards behind anti-corruption layers | accepted |
| [022](022-observability.md) | Observability and service levels | accepted |
| [023](023-retention-audit.md) | Retention, erasure and the audit log | accepted |
| [024](024-ai-act-decision-records.md) | AI Act: decision records and human oversight | accepted |
| [025](025-evidence-conditions.md) | Evidence with its observation condition; mastery only from independent evidence | accepted |
| [026](026-error-ontology.md) | One error ontology (5 facets), a hypothesis tracker, diagnosis only when it changes the teaching | accepted |
| [027](027-pedagogy-runtime.md) | Pedagogy at run time: bindings, a policy, priorities; the selector never silently overrides the teacher | accepted |
| [028](028-metacognition.md) | Metacognition as a programme with stages and measures; the learner sees first; no dark patterns | accepted |
| [029](029-api-server.md) | noema-api: one HTTP API and one MCP endpoint from the registry, our own router, Supabase sign-in, OpenTelemetry | accepted |
| [030](030-worker-dispatch-jobs.md) | noema-worker: the outbox dispatcher, consumers with an inbox, and jobs with leases and checkpoints | accepted |
| [031](031-google-sign-in.md) | Sign in with Google through Supabase Auth (OAuth with PKCE) | accepted |
| [032](032-name-noema-academy.md) | The app is called Noema Academy (the identifiers followed in ADR 059) | accepted |
| [033](033-notifications.md) | Notifications: ids in the app, e-mail after the quiet hours, through the worker | accepted |
| [034](034-webhooks.md) | Webhooks by Standard Webhooks: a tenant's events to its own systems, signed, retried, replayable | accepted |
| [035](035-assignments.md) | Assignments: drafts from a pack or a bank, published to a class or to learners, per-learner variants and extensions, late policies | accepted |
| [036](036-submissions.md) | Submissions: parts sent straight to the file store, handed in once, offline with the device's time | accepted |
| [037](037-rubrics-and-feedback.md) | Rubrics, grades worked out from them, and comments anchored in the work | accepted |
| [038](038-resubmission-versions.md) | Asking for work again: every version kept, each graded on its own | accepted |
| [039](039-group-work.md) | Group work: one submission per group, read and graded for every member | accepted |
| [040](040-peer-review.md) | Peer review: never your own work, anonymous by default, never a grade | accepted |
| [041](041-ai-draft-from-lesson.md) | Claude's draft of an assignment from a lesson, approved by publishing it; grades in the learner's log | accepted |
| [042](042-tutoring-clients-bookings.md) | Private tutoring: clients, availability on the tutor's own clock, bookings that never overlap | accepted |
| [043](043-tutoring-ledger-payments.md) | A tutor's ledger: charges, lesson packages, payments through a provider, refunds and the balance | accepted |
| [044](044-tutoring-reports-reminders-calendar.md) | A tutor's progress reports, lesson reminders and calendar files | accepted |
| [045](045-gradebook.md) | The gradebook: categories, scales as plugins, entries and locked periods | accepted |
| [046](046-pending-work-board.md) | The pending-work board: a read model read when asked, one board per person | accepted |
| [047](047-class-insight.md) | The class picture: four questions and a misconception map from shared answers, k-anonymous | accepted |
| [048](048-content-quality-from-mistakes.md) | Content quality from mistakes: item statistics of shared answers, flags, and voided evidence | accepted |
| [049](049-single-level-organisation.md) | A single-level organisation: a practice's settings and its setup, worked out live | accepted |
| [050](050-compliance-gate.md) | The compliance gate before the first institution: a risk map, the DPIA, the DPA, records and instructions, checked | accepted |
| [051](051-dashboards.md) | The dashboards per role: tiles that name their source, no number under five learners | accepted |
| [052](052-code-activities.md) | Coding activities (code@1): real code in the browser, graded by hidden tests | accepted |
| [053](053-language-progress-learning-log.md) | A language course's progress on the learning log, scheduled by FSRS-6 | accepted |
| [054](054-institution-screens.md) | The institution screens: one area behind a flag, a typed client of noema-api, a registry of screens | accepted |
| [055](055-pedagogy-catalogue.md) | The pedagogy catalogue: 20 axes, terms that dimensionalise items, immutable releases imported through an ACL | accepted |
| [056](056-code-workshop.md) | The code workshop (#/playground): projects on the device, a Python step-through and a SQL view | accepted |
| [057](057-tool-tasks.md) | Tool tasks (tool-task@1) and the Tool port: the learner's work in the real software, checked by exact assertions | proposed |
| [058](058-language-course-device-ports.md) | The language courses' speech, reading help and in-lesson Claude as ports and services | accepted |
| [059](059-identifiers-noema-academy.md) | The identifiers are renamed noema-academy, the addresses move to noema-academy.com | accepted |
| [060](060-lesson-plans-outcomes-dimension-check.md) | Lesson plans with outcomes, pedagogy per axis, templates and the dimension check | accepted |
| [061](061-lesson-plan-ai-draft.md) | Claude's draft of a lesson plan, for review: a proposal that a person approves by publishing it | accepted |
| [062](062-teacher-rehearsal-and-simulations.md) | Teacher training: rehearsals, short simulations from a seed, and the teacher's own progress | accepted |
| [063](063-diagnostic-competence-and-training-suggestions.md) | Diagnostic competence: virtual learners with a hidden misconception, four criteria, and private suggestions | accepted |
| [064](064-pedagogy-policy-runtime.md) | Pedagogy policies at run time with the teacher: bindings per tenant, coverage per term, seven priority levels, reason codes; teacher predictions | accepted |
| [065](065-text-runtimes-in-the-core.md) | The interface language, the conversations, word linking and the content contract in typed `src` | accepted |
| [066](066-learners-ai-and-pack-builder.md) | The learner's own AI and the pack builder behind ports (engine/llm.js, claude.js, react.js retired) | accepted |
| [067](067-art-and-images-ported.md) | The characters' pictures and the picture finder in TypeScript (engine/art.js, engine/imglib.js retired) | accepted |
| [068](068-cloud-files-and-packgen-in-src.md) | The account's cloud, the subject's files and the browser's pack generator in typed code | accepted |
| [069](069-open-subject-page.md) | The open subject's page in TypeScript, reached through the study bridge | accepted |
| [070](070-activity-core-in-src.md) | The activity core in src: a feature with ports, the page's names kept through the bridge, its sheets at their old place | accepted |
| [071](071-subject-engine-and-account-pages.md) | The open subject's engine in TypeScript, held by the study bridge, and the account pages as a lazy piece | accepted |
| [072](072-server-runner.md) | The server runner: languages the browser cannot run, one sealed container per run | accepted |
| [073](073-spaces-staff-workspace.md) | Spaces: My learning, a workspace for an institution's staff, a school space for its learners, a Family space | accepted |
| [074](074-desktop-tool-probes.md) | Blender and Wireshark: desktop tools checked by probes | proposed |
| [075](075-school-units-and-unit-roles.md) | A school's units and the roles given in them | accepted |
| [076](076-calendar-branding-rooms.md) | A school's calendar, its branding and own domain, rooms and reservations, a class's staff | accepted |
| [077](077-applications-lifecycle-student-record.md) | Applications and the waitlist, the enrolment lifecycle, the student record | accepted |
| [078](078-school-library-and-course-copy.md) | The institution's library with approved versions, course templates and copying a course to a new term | accepted |
| [079](079-school-sign-in-and-rosters.md) | A school's single sign-on, children's cards and rosters that keep in sync | accepted |
| [080](080-class-schedule.md) | A class's schedule: a dated syllabus, a publication schedule in the tenant's time, a timetable with meetings | accepted |
| [081](081-class-groups-live-attendance.md) | A class at work: standing groups, video links, live lessons with one shared state, attendance | accepted |
| [082](082-school-announcements-and-conversations.md) | A school's announcements and conversations, under the school's and the guardians' rules | accepted |
| [083](083-noema-companion.md) | The Noema Companion: a local helper on the learner's computer, its API, pairing and limits | accepted |
| [084](084-programs-on-the-learners-computer.md) | `fusion@1` and programs on the learner's computer (environment `companion`) | accepted |
| [085](085-calendar-feed.md) | A person's calendar feed: a secret address to the iCalendar of what they may read | accepted |
| [086](086-homework-load-and-oral-checks.md) | Homework load across a learner's classes, and a short oral check instead of proctoring | accepted |
| [087](087-school-exams-bank-blueprint-variants.md) | A school's exams: an item bank, blueprints, variants from a seed, accommodations and oral sheets | accepted |
| [088](088-office-hours-bookings-and-staff-profiles.md) | Office hours, their bookings and the staff's public profiles | accepted |
| [089](089-marking-blind-appeals-item-analysis.md) | Marking a school's exams: blind marking, moderation, release, appeals and item analysis | accepted |
| [090](090-diagnosis-after-the-score-is-final.md) | The diagnosis after an exam's score is final | accepted |
| [091](091-early-warnings-progress-reports-normalisation-portfolio.md) | Early warnings, progress reports, normalisation of grades and the portfolio | accepted |
| [092](092-lti-1-3-advantage.md) | LTI 1.3 Advantage: launches, deep linking, grades and rosters from learning platforms | accepted |
| [093](093-programmes-ects-and-course-registration.md) | Programmes, ECTS and course registration | accepted |
| [094](094-case-frameworks-into-learning-outcomes.md) | CASE 1.1 frameworks into learning outcomes | accepted |
| [095](095-school-reports-workload-anonymous-evaluation-exports.md) | The school's reports, the staff's workload, the anonymous course evaluation and the exports | accepted |
| [096](096-school-learning-aggregates.md) | The school's learning aggregates: coverage of outcomes and results by unit, k-anonymous, no teacher ranked | accepted |
| [097](097-learning-record-store-and-wellbeing-alerts.md) | A school's learning record store and its wellbeing alerts | accepted |
| [098](098-virtual-class-practicum-difficult-conversations.md) | Teacher training: a virtual class, a virtual practicum and difficult conversations | accepted |
| [099](099-teacher-reflection-indications-and-weekly-advisor.md) | Teacher reflection, indications from the class and the weekly advisor | accepted |
| [100](100-teacher-progress-observation-groups-badges.md) | Teacher progress as derived records, peer observation, practice groups and training badges | accepted |
| [101](101-graduation-rules-audit-and-what-if.md) | Graduation rules, the degree audit and what-if | accepted |
| [102](102-transcripts.md) | Transcripts: a signed snapshot printed as PDF | accepted |
| [103](103-phase5-screens-lms-and-programmes.md) | The phase-5 screens: the LMS (LTI) and programmes & registration | accepted |
| [104](104-verifiable-credentials-open-badges.md) | Verifiable credentials: Open Badges 3.0, signing keys, micro-credentials and the EDC mapping | accepted |
| [105](105-wallets-revocation-and-public-check.md) | Wallet offers over OID4VCI, revocation with a Bitstring Status List, and the public check page | accepted |
| [106](106-quality-assurance-exports.md) | Quality-assurance packs of a programme: templates as plugins, reproducible exports | accepted |
| [107](107-start-teaching-self-serve-practice.md) | "Start teaching": a learner opens their own tutoring practice from the app | accepted |
| [108](108-compact-connector-endpoint-for-codex.md) | A compact connector endpoint for clients that cap tool definitions (OpenAI Codex) | accepted |
