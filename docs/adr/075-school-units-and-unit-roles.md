# ADR 075 · A school's units and the roles given in them

* **Status:** accepted (2026-12-25); plan task S1-HIER of phase 4 (docs/plan/INSTITUTIONS_PLAN.md).
* **See:** ADR 015 (authorisation: roles, relations, attributes), 014 (tenants and row-level security), 016 and 039 (feature
  switches per tenant), 049 (organisation settings), 073 (spaces and the words per kind of institution), 076 (the calendar,
  branding, rooms and a class's staff, built on these units).
* **Builds on it:** S1-ENR, S1-LIB, S1-SSO, D1-SYL, S1-CLS, TH1-COMM. The section "The contract" is what they may rely on.

## Context

A school, a centre or a university is not flat: the school itself, its sections (lower and upper school), its departments,
its classes. Phase 2 gave a tenant tenant-wide roles (owner, admin, teacher, staff, learner, guardian) and relations
(teacher_of, guardian_of, co_teacher); `inst.class_spaces` has had a `unit_id` column, unused. Phase 4 needs a head of
department who manages their department and nothing beside it, a secretary of the upper school who keeps its calendar, and
a way to say in plain words why someone may or may not do something in one part of the school. The owner's rule for
authorisation stands: one system (ADR 015), extended, never a second one beside it.

## Decision

### The tree

- **A tenant whose structure is `units`** (centre, school, university; ADR 014) has one tree of **org units**: the root is the
  school itself (kind `school`, no parent, exactly one per tenant); below it units of kind `section`, `department` or
  `other`, in any nesting, at most 12 levels and 5000 units; a unit of kind `class` stands for one phase-2 class
  (`class_id`, at most one unit per class) and has nothing below it. A tenant of structure `single` (a tutor) has no units
  (rule `no_units`).
- A unit is **created** under an active parent, **moved** under another (never the root, never below itself, never under a
  class; with the revision it was read at) and **archived** once nothing active is below it (never the root). Names are
  free text in the tenant's own words; the screens name the kinds with the tenant's words (ADR 073: a class is
  `{classWord}`, `org.get_settings` terms).
- The tree is kept twice: `parent_id` on each unit, and a **closure table** (`inst.org_unit_paths`: every pair ancestor →
  descendant with its depth, the unit itself at depth 0) that a trigger keeps for inserts and moves. Every question "is
  this unit at or below that one" is one indexed read of the closure table, never a recursive walk.
- Every member of the tenant reads the whole tree (the screens draw it as a breadcrumb and a collapsible side tree; UI-4).

### Roles given in a unit

- A **unit role** is a role given to an active member in one unit: a **built-in** one (`admin`: every unit action;
  `teacher`: reserve rooms, see and assess the unit's learners; `staff`: keep the calendar and the rooms, reserve rooms;
  `UNIT_BUILTIN_ROLES` in src/contracts/authz.ts) or one the tenant **defines** (`rl_…`, a name used once and the unit
  actions it allows; changing it changes every unit where it is given at once).
- The **unit actions** (`UNIT_ACTIONS`): `unit.manage`, `role.assign`, `calendar.manage`, `resource.manage`,
  `resource.reserve`, `class.staff`, `learner.view`, `learner.assess`. The first six are new actions of ADR 015's list; a
  tenant's owner and admin hold them everywhere (tenant-wide RBAC, unchanged); teacher and staff hold `resource.reserve`
  tenant-wide.
- **Inheritance: down, never up or sideways.** A role given in unit U allows its actions in U and in every unit below U —
  and nowhere else. `authorize()` (src/features/identity/domain/authorize.ts) takes, for a resource in unit X, the roles
  given to the asker in X and every unit above X (`facts.unit.grants`, nearest first, each with its depth) and allows when
  one of them holds the action; for `learner.view` and `learner.assess` the learner must also be enrolled in a class of
  X's subtree (`not_in_unit` otherwise). The roles the asker holds in units below or beside X are named in the answer
  (`role_elsewhere`) and never allow. Tenant-wide roles are asked first, as before; unit roles add, they never take away.
- **No escalation:** a role is given (`iam.assign_role`) or ended (`iam.revoke_role`) by whoever holds `role.assign` in that
  unit (a manager, or a role given there or above), and only a role whose actions they hold there themselves (rule
  `role_actions`). Roles are defined (`iam.define_role`) by a manager only.
- **Explain access:** `iam.explain_access` takes a `unitId`; its answer carries the unit's path from the root and, per
  reason, the role's name, the unit it was given in (`fromUnitName`) and how many levels up (`depth`). The words are
  `inst.admin.why.code.unit_role`, `not_in_unit` and `role_elsewhere` (i18n/inst-admin, five languages): "as Head of
  department in Mathematics (one level up)", "your role Head of department is given in Mathematics, which is below or beside
  this one: it doesn't reach here".
- **The switch:** all of this is the tenant's feature `school` (setting `school.enabled`, default on, off only at tenant
  level; ADR 016, 039). Off, every operation of ADR 075 and 076 is refused with the reason `switched_off`, and no unit role
  counts in `authorize()`; the data stays and is all there when it is on again.

### The contract (for the tasks that build on it)

- **Tables** (cloud/sql/institutions/042_school.sql; row-level security generated from `TABLE_POLICIES`, 090):
  - `inst.org_units` (`id` `ou_…`, `tenant_id`, `parent_id`, `kind` school|section|department|other|class, `name`, `code`,
    `class_id` → `inst.class_spaces`, `status` active|archived, `created_by`, `created_at`, `archived_at`, `updated_at`,
    `revision`); one root per tenant, one unit per class.
  - `inst.org_unit_paths` (`tenant_id`, `ancestor_id`, `descendant_id`, `depth`): the closure table, written only by its
    trigger.
  - `inst.role_definitions` (`id` `rl_…`, `tenant_id`, `name`, `actions` text[] ⊆ unit actions, `created_by`, `created_at`,
    `updated_at`, `revision`).
  - `inst.unit_roles` (`id` `ur_…`, `tenant_id`, `unit_id`, `person_id`, `role` admin|teacher|staff|`rl_…`,
    `granted_by`, `granted_at`, `revoked_by`, `revoked_at`); one live row per unit, person and role; a role only ends.
- **The inheritance query** — may the current person do action A in unit X:
  `inst.person_may_in_unit(tenant, X, 'A')` (security definer): true for a manager; else a live `unit_roles` row of the
  person in any `ancestor_id` of X (`org_unit_paths` where `descendant_id = X`) whose role allows A (a built-in role:
  `inst.unit_builtin_allows(role, A)`, generated into 090 from `UNIT_BUILTIN_ROLES`; a defined role: `A = any(actions)`).
  A row rule names it as `{ unitMay: { tenant, unit, action } }` (src/contracts/authz.ts), so a later table's policy may
  say "whoever may A in this row's unit"; the memory adapters answer the same through `RowFacts.mayInUnit`.
- **Ports:** `SchoolStore` (src/ports/school.ts) on `TenancyTx.school`, in the caller's unit of work: `createUnit`, `unit`,
  `units`, `ancestors` (the unit and every unit above it, nearest first, with depth), `descendants`, `unitOfClass`,
  `saveUnit`; `saveRole`, `role`, `roles`, `assignRole`, `unitRole`, `revokeRole`, `unitRoles`, `learnerInUnit`; and the
  calendar, branding, rooms and class staff of ADR 076. A rule of the tree is thrown as `input.constraint` with
  `params.rule` (one of `SCHOOL_RULES`, src/contracts/school.ts; words `inst.school.problem.<rule>`, i18n/inst-school).
- **In the application:** `check(tx, person, action, { tenantId, unitId })` (src/features/identity/application/access.ts)
  loads the unit facts whenever a resource names a unit; a feature that acts in a unit passes its `unitId` and gets the
  inheritance for free. `heldUnitActions(facts)` (unit-roles.ts) says what someone may do in a unit.
- **A class in the tree:** the link is `inst.org_units.class_id` (the unit of kind class). `inst.class_spaces.unit_id`
  stays as phase 2 left it; whether a class is placed in the tree when it is created is S1-CLS's decision.
- **Operations:** org.get_tree, org.get_unit, org.create_unit, org.move_unit, org.archive_unit, iam.define_role,
  iam.assign_role, iam.revoke_role, iam.list_roles (with a tenant: the unit roles too), iam.explain_access (with a unit).
  **Events** (ids only): OrgUnitCreated, OrgUnitMoved, OrgUnitArchived, RoleDefined, RoleAssigned, RoleRevoked.
- **Erasure and export:** a person's unit roles are deleted with their erasure (006 `erase_step`), the names they left as
  giver or creator anonymised; their unit roles are a part of their export (`unit_roles`).

### Review round 1 (S2-10)

- **One change of a tree at a time.** The cycle check reads the closure table, so "move A under B" and "move B under A"
  in two transactions could each pass before the other committed and leave A and B each other's parent. The tree's
  trigger (`inst.org_unit_check`, 042) now takes a transaction-scoped advisory lock on the tenant's tree
  (`inst.org_tree:<tenant>`) before it checks an insert under a parent or a move, so the second change waits and then
  reads the first's paths; the memory adapter runs one unit of work at a time already. The contract test runs the two
  moves at once and finds the tree still a tree.

## Consequences

- One authorisation: the matrix of tests/authz_matrix.js gains the six actions and the unit cases (in the unit, below it,
  above it, beside it, the learner outside it, the switch off); the gate tests/org_tree.js runs it over the bus.
- A role's reach is one indexed read, also inside row-level security; a deep tree costs nothing more at read time.
- A head of department sees what their role allows in their part of the school; a class they do not teach they still do not
  see as a member (the classroom's rules are unchanged) — S1-CLS may widen that through `unitMay`.
- Rollback: the tenant's switch `school` off hides it all; the tables are additive (no phase-2 flow changes).
