# ADR 101 · Graduation rules, the degree audit and what-if

* **Status:** accepted (2026-12-26); plan task U1-GRAD of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, codes Η1–Η3; the
  design rows Η1–Η3: a Specification kept as data, a versioned evaluator, each learner bound to the rule version of their
  intake year, "a rule change never affects older students", an explanation of what is missing that agrees with the final
  check); the owner's decisions that hold for every phase (the app is unreleased: replace, do not layer; no knowledge
  graph; aggregate views need groups of at least five; teachers are never ranked; every user-visible noun through the
  tenant's own words).
* **See:** ADR 002 (hexagonal architecture), 010 (contexts: C10 credentials), 011 (the operation registry), 016 and 039
  (the settings registry and the switches), 045 (the gradebook: scales, final grades, who reads grades), 093 (U1-PROG:
  programmes, ECTS and the read port of progress), 102 (transcripts, the same task).

## Decision

### A rule is a tree kept as data

- A programme has at most one graduation rule (`rl_…`, `inst.grad_rules`): a name and a draft tree that the office edits.
  The tree's nodes (`src/contracts/graduation.ts`, `RuleNode`): `all_of`, `any_of`, `at_least` n of its children;
  `course_passed` (a course completed with a passing grade, or with no grade at all: a pass/fail course);
  `course_grade` (a course's final grade at least `min`, written in a scale: a built-in one or the tenant's own);
  `all_passed` (every course of a set); `min_ects` (ECTS earned from a set, none: every course, each cap counting at most
  its `max` ECTS of its own set); `max_ects` (at most so many ECTS from a set); `min_average` (the mean of the final grades
  of a set, by ECTS or plain, at least `min` on a scale); `in_programme` (admitted to another programme: a specialisation
  is a programme of its own). A set of courses (`CourseSet`) is read in the tenant's catalogue: named courses, a
  programme's compulsory or elective courses, a unit (a department), code prefixes and the level (the first digit of the
  code's number, CS301 → 3); every condition given holds.
- Every node has an id, unique in the tree and kept across versions (define_rule gives `n1`, `n2` … to a node without
  one), and may have a label (the institution's own words, "Electives A"). A tree has at most 300 nodes, 10 levels and 60
  children a node. The tree is read and checked (`src/features/credentials/domain/rules/tree.ts`): a malformed one is
  refused with where and why (`tree_invalid`, params.path and params.problem); the courses, programmes and scales it names
  must exist and its grades must be of their scales (`node_unknown_course`, `node_unknown_programme`,
  `node_unknown_scale`, `grade_not_in_scale`), checked again when a version is published.
- There is no knowledge graph and no free code: the tree is data, read by an interpreter of a known version.

### Versions, bound to intake years

- Publishing freezes the draft as a version (`inst.grad_rule_versions`: number, intake year, evaluator version, the tree,
  its sha-256 digest over the canonical JSON, a note, who and when). Versions are never changed or deleted (the database
  grants no update or delete).
- A learner is bound to the version of their intake year: the version with the greatest intake year not after the year
  the learner was admitted to the programme (their running admission, else the last), in the institution's time zone.
  No version for that year: the audit says `no_version`; no rule: `no_rule`.
- A version is published only for a year after the last one's, or before the first one's (`intake_year_bound`
  otherwise), so publishing never moves a learner who is already bound: a rule change never affects older learners.
- A version records the evaluator it was published with (`EVALUATOR_VERSION`, now 1); the audit reads it with that
  evaluator. A new way of reading a tree is a new evaluator version, and the old one stays in the code as long as a
  version names it.

### The audit explains every node

- `evaluate(evaluator, tree, facts)` (`src/features/credentials/domain/rules/evaluate.ts`, pure and deterministic) returns
  the explanation tree: for every node whether it is met, what it has and needs in its measure (requirements, courses,
  ECTS, a grade), its progress in basis points, a grade or an average as its scale writes it, the courses that count
  towards it, and what is still missing (a course to pass, a grade to reach, ECTS to earn, ECTS over a maximum, an average
  to reach, a programme to be admitted to, or n more of several options). A node is met exactly when it misses nothing,
  and the root misses exactly what its leaves miss: "what am I missing" is the final check itself, not a second
  computation. The ECTS still needed are counted from the missing items (of a choice, the cheapest n options).
- The facts are read with the caller's rights: U1-PROG's read port (`readProgrammeProgress`: the programmes the learner is
  admitted to, the courses completed, the ECTS earned), the tenant's course catalogue and the programmes' courses, and
  the gradebook's final grade of each completed course's class (`finalGrade`, ADR 045) with its scale.

### What-if writes nothing

- cred.what_if applies changes to the facts in memory (`applyChanges`, pure): another programme to check (a change of
  programme or specialisation), programmes added or removed, courses planned (with a grade assumed or not) and grades
  assumed. It answers the audit now and after, their compare node by node, and the courses with the hypothetical ones
  marked. A learner in another programme is bound to that programme's version for the current year. It writes nothing:
  not even an audit entry (a refused one is audited as every refusal is).
- Scenarios (`ws_…`, `inst.what_if_scenarios`): a learner keeps up to 20 named sets of changes (cred.save_scenario,
  cred.list_scenarios, which can evaluate each one); a manager keeps them with a learner. These two operations are not in
  the plan's list; the screens' choice "What if: change and compare, and saved scenarios" needs them.

### Who

- The office (owner, admin, staff) or a role that allows `enrolment.manage` in the programme's unit keeps a programme's
  rule and publishes its versions; every member reads the rules and their versions (they are the programme's
  regulations). The office sees how many learners each version binds now.
- A learner reads their own audit, what-if and scenarios; a guardian reads their child's (never saves a scenario for
  them); a manager of the tenant (owner, admin) reads any learner's. Staff without a manager's role read no one else's
  audit, because the audit shows grades and the gradebook's row rules let only the learner, their guardians, the class's
  teachers and the managers read grades (ADR 045). Teachers read no audit of their learners here.

### The contract

- Migration 064_graduation.sql: `inst.grad_rules` (one per programme), `inst.grad_rule_versions` (one per rule and intake
  year), `inst.what_if_scenarios` and `inst.transcripts` (ADR 102), with row-level security generated from
  `TABLE_POLICIES`; the feature `graduation` added to the switches.
- Port `GraduationStore` (src/ports/graduation.ts) in memory and on PostgreSQL, with its contract
  (src/ports/contract/graduation.contract.ts).
- Operations: cred.define_rule, cred.get_rule (one rule with its versions, a version's tree, the compare of two versions
  or of a version and the draft), cred.publish_rule_version, cred.check_progress, cred.what_if, cred.save_scenario,
  cred.list_scenarios. Events (ids only): CredentialRuleDefined, RuleVersionPublished, WhatIfScenarioSaved.
- Every operation is behind the tenant's switches `programmes` and `graduation` (off: refused with `switched_off`, the data
  stays); the setting `graduation.enabled` turns it off for a tenant or the platform. A refusal by a rule is
  input.constraint with params.rule; its words are `inst.cred.problem.<rule>` (i18n/inst-cred).
- Erasure and export: a person's scenarios go and are part of their export; their name on the rules and versions they
  wrote stays, anonymised.
- The gate is tests/graduation_rules.js, run by tests/run_e2e.sh.

## Consequences

- The screens (Graduation & transcripts) build on these answers: the rule tree editor with its versions and their
  compare, the audit's progress per requirement, what-if with compare and saved scenarios.
- A registrar who should read grades without being a manager needs a decision on the gradebook's row rules (ADR 045); until
  then the office's staff keep rules but do not audit learners.
