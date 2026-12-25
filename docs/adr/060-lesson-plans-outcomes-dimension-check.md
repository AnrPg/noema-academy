# ADR 060 · Lesson plans with outcomes, pedagogy per axis, templates and the dimension check

* **Status:** accepted (2026-12-24); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan PD2-PLAN (contexts C5, C17).
* **See:** ADR 002 (hexagonal architecture), 010 (contracts), 024 (AI Act records and oversight), 047 (the class
  picture), 055 (the pedagogy catalogue), docs/PEDAGOGY.md

## Context

A teacher plans a lesson: its phases and their minutes, the learning outcomes it serves, and the pedagogy it uses,
chosen per axis of the catalogue (ADR 055). Some terms dimensionalise the items they are used with (a Bloom process on
every item, a predict–observe–explain phase on each of its values): a plan that chooses such a term without items that
carry the dimension is a plan that does not do what it says. The owner fixed the frame: exactly 20 axes; the objective
taxonomies are the sub-axis `objective-taxonomy` of `planning-model`; no fixed item facets; no knowledge graph and no
strategy loadouts; nothing produced by AI reaches a learner without a teacher's approval; no emotion inference.

## Decision

- **The domain** lives in `src/features/planning/domain/lesson/` (plan, templates, dimensions, outcomes, suggest) and
  `src/features/pedagogy/domain/taxonomy.ts` (the objective taxonomies of a release); the use cases in
  `src/features/planning/application/lesson.ts`; the contracts in `src/contracts/planning.ts`. The plan named
  `src/features/planning/lesson`; the layers stay under `domain/` and `application/` so that the boundary rules of ADR 002
  (which match `src/features/*/domain` and `src/features/*/application`) hold for them.
- **LearningOutcome:** a text, optionally a code, a subject and an objective taxonomy of the release with its levels
  (`levels: [{dimension, value}]`, each a dimension and value of the taxonomy's term; the required dimensions named once).
  `plan.define_outcome` writes one; `plan.import_framework` (managers) imports a framework (name, version, its outcomes)
  once — the same content again answers `unchanged`, another content under a taken version is refused (`version_taken`),
  a code twice is refused (`code_twice`); its hash is the SHA-256 of its canonical JSON. `plan.map_outcome` maps an outcome
  to an item (subject, item) or to another outcome; `plan.get_outcome_coverage` counts per outcome the published plans and
  drafts that serve it, the items mapped to it and those placed in a plan (`placed`: mapped items a published plan's
  phases use). An outcome is covered by a published plan that serves it or by a placed item; an item mapped but placed
  in no published plan is "mapped, not yet taught" (`items` − `placed`) and covers nothing (review S2-13). The count runs
  over the first 2 000 outcomes and plans and says `cut` beyond.
- **LessonPlan:** a title, the release it is planned against, its minutes, its outcomes, its phases (title, minutes,
  text, outcomes, items with their dimension values `dims: [{dimension, values}]` and, optionally, the item's name
  `title` — changed 2026-12-24, phase-3 review S3-03: the packs live on the devices, so the server knows an exercise by
  `subject` and `item` only, and the screens showed `maths-s01 · q3`; the plan now carries the name its author or Claude
  gives the exercise (its title or the start of its question, at most 200 characters), which every screen shows with the
  id small beside it; the checks still go by `subject` and `item`) and its pedagogy (terms per axis, the
  template applied, the variants declared). Records are arrays, not maps, since the schema subset of the registry knows
  only closed objects. A plan is a draft that changes by revision (optimistic, `expectedRevision`) until a **person**
  publishes it: `plan.publish_lesson_plan` refuses an agent or a service (`auth.forbidden`, reason `person_publishes`,
  audited) and a plan whose check still has errors (rule `check_failed` with the codes). A published plan never changes
  (the trigger of `033_lesson_plans.sql`, which also records who published it from the session's person); its class's
  learners read it only then.
- **Templates** (`plan.list_templates`, `plan.apply_template`): the release's templates and «Αυτομελέτη noema»
  (`noema-self-study`), derived from the self-study policy of LX-PED0 through the release's bindings by one rule
  (changed 2026-12-24, review S2-02): a catalogue term is the policy's when all its binding's rules are; it is
  *unconditional* when its rules act on every lesson, *conditional* when they wait for the learner's state (the
  policy's `when`: a known misconception for cognitive conflict, confusables for interleaving, a need for support for
  scaffolding), *optional* when only the questionnaire's answers add it. An axis whose policy terms are all unconditional
  is **locked** to them (principle: metacognition; assessment type: assessment for learning; learner strategy:
  self-explanation); an axis with an unconditional term and conditional or optional ones is **restricted** to all of
  them, so the teacher picks and nothing conditional is imposed (instructional strategy: retrieval, spacing,
  interleaving, cognitive conflict); an axis with no unconditional term stays **open** (learning theory, technique), so
  no conditional strategy is imposed and no one-term restriction leaves no choice. Cognitive conflict answers a known
  misconception (Posner et al. 1982; Limón 2001): locked on every plan it made every plan on the default template ask for
  elicit, discrepant-event and resolve items, which a vocabulary or first-exposure lesson does not have. Applying a template sets its locked axes, filters a
  restricted axis to the allowed terms (the dropped terms are answered) and clears the variants. Choosing another term on
  a locked axis, or a term outside a restricted axis, is an error unless a variant is declared for that axis with a
  reason (`plan.declare_variant`); a variant is shown as information. Open axes stay free. Who declared a variant is in
  the audit log, not on the plan.
- **DimensionCheck** (`plan.check_dimensions` for any terms and items, `plan.check_lesson_plan` for a plan) uses the
  catalogue's `itemSchema(release, terms)`: per term and dimension, no item (`dimension_no_items`), items without it
  (`dimension_missing`), a value never covered when each value is asked for (`dimension_value_uncovered`), fewer items
  than the minimum (`dimension_too_few`), a value the dimension does not allow (`dimension_value_not_allowed`), a
  dimension no chosen term asks for (`dimension_unknown`: one the release does not know, or one it knows that no chosen
  term asks for, so the tag means nothing in this plan — review S2-12) and two terms that ask for one dimension
  differently (`dimension_conflict`). A coverage finding takes its severity from the term whose rule it checks: an error
  when that term requires the dimension, a warning when it only asks for it, so a term that only asks never blocks
  publishing because another requires the same dimension (review S2-11; the schema's coverage entries carry `required`). The plan check adds the
  pedagogy (unknown term, term on the wrong axis, a myth, template rules), the time (phases over or under the plan's
  minutes), the outcomes (unknown, served by no phase, a taxonomy not chosen) and an older release. Every finding has a
  stable code, a severity, an i18n key `inst.plan.check.<code>` with its parameters and the path it concerns; the
  messages are in `i18n/inst-plan` in en, el, ru, de and fr.
- **Suggestions from the class** (`pedagogy.suggest_from_class_data`) read the class picture of ADR 047 read-only and
  answer terms with a reason (`common_wrong_answer` → cognitive conflict and predict–observe–explain; `stuck` →
  assessment for learning; `teach_again` → a worked example, then retrieval (re-instruction first: a group taught again
  has not learnt the idea yet, review S2-17); `needs_help` → scaffolding; `knows_most` → interleaving) and
  `applied: false`: nothing is applied; the teacher chooses with `plan.set_pedagogy`. They are fixed rules over counts,
  not AI.
- **A write made by an agent** (an MCP tool call) marks the plan with `aiRef` (the call's correlation id), which is never
  taken away; publishing stays a person's (PD2-AI, ADR 061, builds on this).
- **Operations** (registry first): the twelve of the plan and five more the screens and agents need —
  `plan.update_lesson_plan` (event `LessonPlanUpdated`), `plan.get_lesson_plan`, `plan.list_lesson_plans`,
  `plan.list_outcomes`, `plan.list_templates`. Events: `FrameworkImported`, `LessonPlanCreated`, `LessonPlanUpdated`,
  `LessonPlanPublished`, `OutcomeDefined`, `OutcomeMapped`, `PedagogySet`, `PedagogyTemplateApplied`,
  `PedagogyVariantDeclared`. A repeated publish or import answers its first event's id.
- **Storage:** the port `LessonPlanStore` (`TenancyTx.plans`) in the memory and PostgreSQL adapters, with the contract
  tests; `033_lesson_plans.sql` (`inst.outcome_frameworks`, `inst.learning_outcomes`, `inst.outcome_maps`,
  `inst.lesson_plans`), row rules in `TABLE_POLICIES`, erasure in `006_retention.sql`.
- **The switch:** the tenant's own switch (`enabled`), as for the other phase-2 features; with it off, only the managers
  read and nobody plans. Lesson planning also has its own switch, the setting `plan.enabled` (ADR 016, per-tenant
  feature switches; phase-3 review S2-10): a manager sets it with `org.set_feature`; off, every `plan.*` operation of a
  tenant (outcomes, frameworks, plans, their checks, AI drafts, `pedagogy.suggest_from_class_data`) is refused for every
  member with the reason `switched_off`, a rehearsal does not read a plan, and the data stays. The check of terms and
  items named in the call (no plan, no tenant) is not tenant data and is not switched.
- **The frameworks listed (UI-3, 2026-12-24).** The screen "Outcomes and framework coverage" (choice B, framework
  first) starts from a framework, so `plan.list_frameworks` (query, any member, over MCP) lists the tenant's imported
  frameworks, the newest import first; `LessonPlanStore.frameworks` reads them in every adapter, checked by the
  contract tests.
- **A framework is closed once imported (phase 3 review, round 1, S1-09).** An outcome of a framework comes only with the
  framework's import: the row rule lets only a manager insert an outcome with a `framework_id`, and a trigger of
  `038_phase3_r1.sql` lets it in only in the transaction that inserted the framework, so a framework's outcomes, their
  count and its hash never change afterwards (`addOutcome` refuses a `frameworkId` in every adapter).
- **A page at a time, and counted by the store (phase 3 review, round 1, S1-06, S1-13).** `plan.list_outcomes` and
  `plan.list_lesson_plans` (version 1.1.0, `pagination: 'cursor'`) answer a page and `next`, the cursor of the next one:
  where the page's last row stands in the list's order (outcomes: framework, code, made, id; plans: the newest change
  first, then id), read by keyset in both adapters (`OutcomeQuery.after`, `PlanQuery.after`; the contract tests page
  through ties). `plan.get_outcome_coverage` no longer reads the plans: `LessonPlanStore.coverage` counts, per outcome,
  the published plans and the drafts the person may read (in SQL over `outcomes`, with row-level security), so its
  `cut` means only that more than 2000 outcomes were asked. A framework's outcomes are inserted in one statement
  (`unnest`). Someone who does not teach lists published plans only (what row-level security lets them read anyway),
  which the index `lesson_plans_listed` (tenant, status, class, newest change; `038_phase3_r1.sql`) answers.
- **The dead ends of a plan (changed 2026-12-24, phase-3 review S3-05).** A typo in a title, a 45 → 50 minute lesson,
  next term's copy of a published plan and the teacher's own draft left beside Claude's had no way out. Now:
  - **The head:** on a draft, the editor changes the title and the minutes in place (`plan.update_lesson_plan` already
    took them); the title is not empty and at most `MAX_PLAN_TITLE` (120) characters, the minutes whole from 1 to 600,
    each said beside its field (`aria-invalid`), as the phases' minutes are.
  - **`plan.archive_lesson_plan` and `plan.unarchive_lesson_plan`** (events `LessonPlanArchived`, `LessonPlanUnarchived`;
    whoever may change the plan; not on MCP): a draft or a published plan is put aside (`archivedAt`, the column
    `archived_at` of `041_plan_archive.sql`) and brought back. Nothing else about it changes, its revision neither (the
    plan's guard lets an update of `archived_at` alone through, for a published plan too; `041_plan_archive.sql` redefines
    033's guard rather than changing 033, which production and staging have already applied); an archived
    draft is neither changed nor published until it is unarchived (rule `archived`). Archived plans leave the default
    list (`plan.list_lesson_plans` 1.2.0 lists them only with `archived: true`), the counts and the coverage
    (`LessonPlanStore.coverage` and `placed` leave them out). A published plan stays published: its learners still read
    it. Archiving again answers `already` and announces nothing. Who archived is in the audit log, not on the plan.
  - **`plan.delete_draft`** (event `LessonPlanDeleted`; its author or a manager, a person's decision: an agent's call is
    refused, `person_deletes`; not on MCP): a draft never published is deleted from the revision read. A published plan
    never changes, so it is only archived (rule `published`); a discarded one stays as a record (rule `discarded`). The
    database deletes only a draft (`lesson_plan_delete_guard`; the row rule `lesson_plans_remove`: those who may change
    it), and deleting an AI draft settles its maker's pending review items as rejected, as discarding does
    (`inst.lesson_plan_ai_settle_delete`, docs/adr/061).
  - **`plan.duplicate_lesson_plan`** (event `LessonPlanDuplicated`, naming the source as `from`): any plan the person
    reads (a draft, a published or an archived one) is copied into a new draft for the same class or another the person
    teaches (a manager: any), through the same use case as `plan.create_lesson_plan`, in the source's release, with its
    minutes, phases, outcomes and pedagogy (template and variants). The title is the caller's: the screen gives
    "<title> (copy)" in the person's language, cut to fit 120 characters. The copy never carries the source's reteaching
    lesson, AI mark or review (docs/adr/061); a plan whose AI review a manager rejected is not copied
    (`ai_draft_rejected`).
  - **Screens:** the editor's ⋮ menu offers Duplicate, Archive or Unarchive and, on a draft, Delete draft, which asks in
    place and names what is lost (the phases, the outcomes, the pedagogy); the list of plans has an Archived filter.
- **Round 3 of the phase-3 review (changed 2026-12-24).** These supersede the sentences above where they differ.
  - **Archiving is the staff's tidying (S1R3-07, S2-3-09).** An archived plan leaves the teachers' and managers'
    default lists and their counts, nothing else: a published plan stays in its learners' list (for a caller who is
    not a teacher or a manager, `plan.list_lesson_plans` 1.3.0 lists published plans archived or not:
    `PlanQuery.archived: null`), and it still counts in the coverage and in `placed`, since it was taught. Only an
    archived draft leaves the coverage (`LessonPlanStore.coverage` and `placed` in every adapter, the contract test).
    `plan.archive_lesson_plan` (1.1.0) refuses Claude's draft not yet published (`ai_draft_unpublished`, docs/adr/061).
  - **"Mine" is the server's (S2-3-05, S3R3-06).** `plan.list_lesson_plans` (1.3.0) takes `mine: true`: only the plans
    the caller made (`PlanQuery.madeBy`, every adapter, the contract test). The plans list, the Teaching tiles and
    "Rehearse · Your lesson plans" read the person's own plans with it, page after page, instead of filtering a page of
    everybody's plans on the device. The Postgres adapter filters `made_by` with the listing's order; an index on
    (tenant, author, newest change) is left until a tenant's plans make it worth a migration.
  - **A retried delete (S2-3-12).** `plan.delete_draft` (1.1.0) answers `{ planId, deleted: true, already }`: sent again
    for a draft the person no longer finds (a retry after a lost answer, past the idempotency receipts), it answers
    `already: true` and writes and announces nothing, as a repeated discard does. A deleted row leaves nothing to tell a
    retry from an id never seen, so both answer so, which reveals nothing; a plan of the tenant the person reads is
    still checked as before.
  - **A copy (S2-3-01..03).** `plan.duplicate_lesson_plan` (1.1.0) copies Claude's plan only once it is published
    (`ai_draft_unpublished`, docs/adr/061); every other plan as above.
  - **Coverage is the reader's (decided, S3R3-09).** `plan.get_outcome_coverage` counts the plans the person may read,
    as row-level security lets them: a manager's is the school's, a teacher's the plans of their classes and their
    own. Counting other classes' plans for a teacher would tell them about classes they do not teach; so coverage stays
    per reader, and the screen says so to a teacher ("Counted over the plans you can see: those of your classes").
    "Someone who does not teach lists published plans only" above means a member who is not a teacher or a manager
    (a learner: their classes' published plans); a teacher reads the plans of the classes they teach and their own.
- **Round 4 of the phase-3 review (changed 2026-12-24).** These supersede the sentences above where they differ.
  - **A retried delete answers "already" only for the person's own delete (R4-09).** When the person finds no such
    plan, `plan.delete_draft` answers `already: true` only if their own entry in the audit log shows they deleted it
    (`AuditStore.did`, `inst.audit_did` in `041_plan_archive.sql`: a person learns only of what they did themselves).
    Any other id they cannot read (never seen, another teacher's draft hidden by row-level security, another
    tenant's, or a plan someone else deleted) is `state.not_found`, so the answer is never "deleted" for a plan that
    may still exist.
  - **The database deletes as the use case does (S1R3-10).** The row rule `lesson_plans_remove` (generated from
    `src/contracts/authz.ts` into `090_policies.sql`) lets a draft be deleted by a manager, or by its author while they
    may change it: a plan for no class, or a class's plan while they teach the class. A co-teacher of the class reads
    and changes another teacher's draft but does not delete it, as `mayDiscardPlan` decides.
  - **Rehearse lists the plans the person may rehearse, page after page (R4-12).** "Rehearse · Your lesson plans" reads
    the person's own plans and the published plans of the classes they teach (a co-teacher's too), every page of each.

## Consequences

- The gate `tests/dimension_check.js` (in `tests/run_e2e.sh`) shows a plan with a term whose dimension has no coverage
  refused with a stable code and its message in five languages, the templates' rules, the outcomes and their coverage,
  the suggestions left unapplied and the person who publishes.
- The registry that build/learner.js carries grew with these operations; its budget moved from 372 to 392 KB
  (tools/esbuild.mjs).
- The Teaching piece's budget moved from 92 to 104 KB (tools/esbuild.mjs; 96.1 KB built with the screens of S3-05).
- No screens yet (UI-3). The runtime use of a plan's pedagogy (the policy and the teacher's predictions) is LX-PED.

## Alternatives considered

- **Fixed facets on items (a Bloom level on every item).** Rejected by the owner: the chosen terms decide what items
  carry.
- **Apply suggestions from the class picture directly.** Rejected: a teacher's choice is never changed silently.
- **Let an agent publish a plan it wrote.** Rejected: the AI Act rule of the owner; an agent drafts, a person publishes.
- **The tenant switch of phase 2 alone.** Rejected in the phase-3 review (S2-10): the plan's rollback asks for a flag
  per feature; `plan.enabled` is one of the shared per-tenant feature switches (ADR 016).
