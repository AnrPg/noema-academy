# ADR 018 · The share contract per enrolment

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.2

## Context

The learning log belongs to the learner. An institution needs to see the learning of its courses, and nothing else.

## Decision

- An enrolment carries a **share contract**: which courses and Roadmaps, which kinds of events, raw or aggregated, from when
  to when, under which consent.
- The device filters its log by the contract and sends the matching events tagged with the enrolment; the server keeps
  them idempotently per event id. When the enrolment ends or consent is withdrawn, the stream stops and retention applies.
- What a teacher sees, the learner sees too: every teacher read model has a matching learner query.
- Personal derived records (evidence, hypotheses, metacognition) stay on the device outside the contract (decision Σ-Β,
  learning experience §13.2).

## Consequences

- Phase 1 shows the learner everything first (ADR 028); no hypothesis leaves the device without a contract.

## Implementation of invitations and enrolment (E1-INV, phase 2)

- An invitation (`cloud/sql/institutions/007_enrolment.sql`, `src/contracts/enrolment.ts`) lets people join a tenant with
  one role (teacher, staff, learner or guardian: never owner or admin), in a class when it names one (the class space
  comes with C4-SPACE), up to a number of uses (at most 500) and until a time (at most 90 days). It is shared as a link
  (`/#/join/<code>`), an 8-character code from 31 characters without look-alikes (no 0/O, 1/I/L), or a QR code the app
  draws from the link. A manager invites to any of those roles, a teacher invites learners; they see and revoke their
  own, a manager every one (`enrol.create_invitation`, `enrol.revoke_invitation`).
- Anyone signed in may look a code up (`enrol.get_invitation`): the tenant's name and kind, the role and whether it can
  still be used, nothing more. Accepting (`enrol.accept_invitation`) runs in `inst.accept_invitation`, since the person
  is not a member yet: in one transaction the membership (made, started again when it ended, or given the role when the
  person is a member already) and the enrolment. One enrolment per invitation and person: accepting again, also while
  another acceptance races it, answers the same enrolment and the same `InvitationAccepted` (its id is the enrolment's;
  the outbox writes an event id once). No learner is admitted before the tenant's owner signed the DPA, nor past the
  tenant's member limit (a membership that ended starts again only if there is room). An invited membership becomes
  active by accepting. Nobody joins while their erasure runs: the acceptance and the erasure's enrolment and identity
  steps take the same lock per tenant. A learner who says they are under the age of consent is marked so, and the answer asks for a
  guardian next (docs/adr/023).
- Codes cannot be guessed: 31^8 of them, the API's limit per caller, and at most 10 unknown codes per person in 15
  minutes. Every change and refusal is audited.
- Erasure (docs/adr/023) has an `enrolment` context: the person's enrolments go, the invitations they made stay under an
  id linked to nobody (others joined through them).
- Gates: `tests/invite_accept.js` and `tests/rls_isolation.py` (four acceptances at once in separate connections).
