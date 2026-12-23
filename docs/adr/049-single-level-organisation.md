# ADR 049 · A single-level organisation: a practice's settings and its setup, worked out live

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan O1-ORG.
* **See:** ADR 010 (institutions), 014 (tenancy), 015 (authorisation), 018 (invitations, the DPA before learners)

## Context

A private tutor or a small learning centre is one level: no faculties, departments or terms, only the practice and its
people. It needs a few things set once for the whole practice — its clock, the language its messages default to, the
currency it charges in, its usual lesson and cancellation notice, the day its week starts, what it teaches — and it must
get from "nothing" to "five learners in" in under five minutes (the plan's acceptance). Units, roles per unit, calendars
and branding belong to schools and universities (S1-HIER), not here.

## Decision

- **Settings are one aggregate per tenant** (`inst.org_settings`, `026_org.sql`): time zone (IANA), locale (`en`, `el`,
  `ru`, `de`, `fr`), currency (ISO 4217), lesson length (15–240 minutes), free-cancellation notice (0–168 hours), week
  start (Monday or Sunday) and up to 20 subjects (trimmed, each once). A change replaces the aggregate at the next
  revision, from the revision the caller read (`org.update_settings`, compare-and-swap; a trigger lets a save move the
  revision on by one only).
- **Defaults, not a form first:** a tenant without a row reads its country's defaults (time zone, language, currency,
  week start; any other country: UTC, English, euro, Monday) at revision 0 (`org.get_settings`, `saved: false`). Nothing
  has to be filled in before inviting learners; the first save starts from the defaults.
- **Who:** every member reads the settings; only the owner and admins change them (`tenant.update` in authorize(); the
  generated policies say the same). A tenant the caller does not belong to answers as not found. Switched off
  (`enabled: false`), only its managers read them — the plan's rollback: the data stays, the feature hides.
- **Setup is worked out, never stored** (`org.get_setup`, managers only): settings saved, DPA signed (no learner joins
  before it, ADR 018), an invitation to learners out (or learners in), learners in — with the next step, the number of
  learners and the seats left of the tenant's limit. Being computed from what the tenant has, it cannot go stale.
- **No personal data:** the row has no person's id. Who changed the settings is in the audit log, with the names of the
  fields changed (never their values); the event `OrgSettingsChanged` carries the tenant, the revision and those names.
  Erasure (`006_retention.sql`) has nothing to do here; the row goes with its tenant.
- Custom roles per unit, which ADR 015 placed with O1-ORG, move to S1-HIER with the units they belong to.

## Consequences

- A tutor's part of the setup is four steps — create the practice, save the settings, sign the DPA, send one invitation —
  and learners join with the code on their own devices (gate `tests/org_small.js`).
- The settings are the practice's defaults: features that ask for a time zone, a currency or a lesson length (tutoring
  availability, ledger, calendars, the screens of UI-2) may prefill from them; what a feature stores stays its own.
- The setup checklist's screen and texts come with UI-2 (PR 19).
- The checklist is the admin area's first screen, `#/inst/admin` (src/features/org/ui/inst-setup.ts): the four steps from
  `org.get_setup`, each a link to the screen that does it (settings, consent & DPA, people), with the learners in and
  the seats left; the settings are `#/inst/admin/settings`, checked with `settingsProblem` before the server checks them.
