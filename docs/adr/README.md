# Architecture decision records

One file per decision, numbered in order; a number is never reused. A decision that changes gets its ADR updated in the same change. Statuses: `proposed`, `accepted`, `superseded`, `deprecated`.

| ADR                                               | Decision                                                                                                                           | Status   |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------- |
| [001](001-interactive-activities.md)              | Interactive activities in packs (mini-apps, minigames, simulations)                                                                | accepted |
| [002](002-hexagonal-architecture.md)              | Hexagonal architecture: kernel, ports, adapters, composition roots                                                                 | accepted |
| [003](003-typescript-esbuild.md)                  | TypeScript 6 strict, run by Node's type stripping, bundled by esbuild                                                              | accepted |
| [004](004-result-and-error-reporting.md)          | Result instead of exceptions, coded NoemaErrors, one ErrorReporter, no empty catch                                                 | accepted |
| [005](005-local-day-and-hlc.md)                   | The learner's day is a LocalDay; ordering across devices uses a hybrid logical clock                                               | accepted |
| [006](006-anti-corruption-layers.md)              | Anti-corruption layers for Supabase, Claude and Gemini                                                                             | accepted |
| [007](007-source-index-rag.md)                    | A server-side index of study sources (RAG): chunk once, hybrid search, Gemini embeddings                                           | accepted |
| [008](008-coverage-ledger.md)                     | Reading jobs and the coverage ledger: what the agent read, and what it did with it, checked by the server                          | accepted |
| [009](009-shared-source-library.md)               | The shared library of indexed sources                                                                                              | accepted |
| [010](010-modular-monolith.md)                    | A modular monolith of bounded contexts, each with a public API                                                                     | accepted |
| [011](011-operation-registry.md)                  | One operation registry drives UI, HTTP, MCP, SDK and docs                                                                          | accepted |
| [012](012-result-envelope-failures.md)            | The operation result envelope and the failure taxonomy                                                                             | accepted |
| [013](013-events-outbox.md)                       | Events: CloudEvents, outbox, inbox, at least one event per command, a queue only with a subscriber                                 | accepted |
| [014](014-multi-tenancy.md)                       | Multi-tenancy: one database with tenant_id and RLS, a silo per namespace only by exception                                         | accepted |
| [015](015-authorisation.md)                       | Authorisation: RBAC + ReBAC + ABAC in one function, with generated RLS                                                             | accepted |
| [016](016-settings-registry.md)                   | The settings registry and rollout modes                                                                                            | accepted |
| [017](017-api-in-cluster.md)                      | noema-api and noema-worker run in the Hetzner cluster                                                                              | accepted |
| [018](018-share-contract.md)                      | The share contract per enrolment                                                                                                   | accepted |
| [019](019-learning-agents.md)                     | Learning agents in five layers: a blackboard, a governor, decision records                                                         | accepted |
| [020](020-plugin-kinds-sandbox.md)                | Plugin kinds and their sandbox                                                                                                     | accepted |
| [021](021-interoperability.md)                    | Interoperability standards behind anti-corruption layers                                                                           | accepted |
| [022](022-observability.md)                       | Observability and service levels                                                                                                   | accepted |
| [023](023-retention-audit.md)                     | Retention, erasure and the audit log                                                                                               | accepted |
| [024](024-ai-act-decision-records.md)             | AI Act: decision records and human oversight                                                                                       | accepted |
| [025](025-evidence-conditions.md)                 | Evidence with its observation condition; mastery only from independent evidence                                                    | accepted |
| [026](026-error-ontology.md)                      | One error ontology (5 facets), a hypothesis tracker, diagnosis only when it changes the teaching                                   | accepted |
| [027](027-pedagogy-runtime.md)                    | Pedagogy at run time: bindings, a policy, priorities; the selector never silently overrides the teacher                            | accepted |
| [028](028-metacognition.md)                       | Metacognition as a programme with stages and measures; the learner sees first; no dark patterns                                    | accepted |
| [029](029-api-server.md)                          | noema-api: one HTTP API and one MCP endpoint from the registry, our own router, Supabase sign-in, OpenTelemetry                    | accepted |
| [030](030-worker-dispatch-jobs.md)                | noema-worker: the outbox dispatcher, consumers with an inbox, and jobs with leases and checkpoints                                 | accepted |
| [031](031-google-sign-in.md)                      | Sign in with Google through Supabase Auth (OAuth with PKCE)                                                                        | accepted |
| [032](032-name-noema-academy.md)                  | The app is called Noema Academy (the identifiers stay noema-lite)                                                                  | accepted |
| [033](033-notifications.md)                       | Notifications: ids in the app, e-mail after the quiet hours, through the worker                                                    | accepted |
| [034](034-webhooks.md)                            | Webhooks by Standard Webhooks: a tenant's events to its own systems, signed, retried, replayable                                   | accepted |
| [035](035-assignments.md)                         | Assignments: drafts from a pack or a bank, published to a class or to learners, per-learner variants and extensions, late policies | accepted |
| [036](036-submissions.md)                         | Submissions: parts sent straight to the file store, handed in once, offline with the device's time                                 | accepted |
| [037](037-rubrics-and-feedback.md)                | Rubrics, grades worked out from them, and comments anchored in the work                                                            | accepted |
| [038](038-resubmission-versions.md)               | Asking for work again: every version kept, each graded on its own                                                                  | accepted |
| [039](039-group-work.md)                          | Group work: one submission per group, read and graded for every member                                                             | accepted |
| [040](040-peer-review.md)                         | Peer review: never your own work, anonymous by default, never a grade                                                              | accepted |
| [041](041-ai-draft-from-lesson.md)                | Claude's draft of an assignment from a lesson, approved by publishing it; grades in the learner's log                              | accepted |
| [042](042-tutoring-clients-bookings.md)           | Private tutoring: clients, availability on the tutor's own clock, bookings that never overlap                                      | accepted |
| [043](043-tutoring-ledger-payments.md)            | A tutor's ledger: charges, lesson packages, payments through a provider, refunds and the balance                                   | accepted |
| [044](044-tutoring-reports-reminders-calendar.md) | A tutor's progress reports, lesson reminders and calendar files                                                                    | accepted |
| [048](048-content-quality-from-mistakes.md)       | Content quality from mistakes: item statistics of shared answers, flags, and voided evidence                                       | accepted |
