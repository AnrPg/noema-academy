# ADR 024 · AI Act: decision records and human oversight

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §14.3, docs/compliance/, src/features/compliance/

## Context

Systems that evaluate learning outcomes or steer learning in education are high-risk under Annex III point 3 of the AI Act
(applicable from 2 December 2027). They need logging (art. 12), transparency (art. 13), human oversight (art. 14),
accuracy and robustness (art. 15), a risk system and a technical file. Art. 5(1)(f) bans emotion inference from biometric
data in education.

## Decision

- Every agent decision gets a **DecisionRecord**: the agent and its version, the policy version, the inputs (event ids,
  signal and model versions), the candidates and their scores, the chosen action, the reasons, the governor's checks, the
  rollout mode, the seed, the outcome measure, and who overrode it. A record is enough to **explain** the decision to the
  learner (in their language) and to **replay** it (same inputs, same output).
- Operation descriptors carry `risk` (`aiActHighRisk`, `humanOversight`: `none`, `review`, `approve`). `review` and
  `approve` go through a human queue with an override.
- The technical file and the DPIA live in `docs/compliance/`; every task that touches a high-risk function updates its
  section before it closes (checked by `tests/compliance_file.py`).
- No camera or microphone affect detection: wellbeing comes only from behaviour (ADR 028, learning experience §4.7).

## Consequences

- On the device the records stay in the learner's storage; `agents.get_decision_record` and `agents.explain_decision` read
  them.

## Implementation of human oversight on the server (X1-AUD, phase 2)

- `oversightGuard` (`src/features/compliance/application/audit.ts`) is the guard of noema-api's bus: it runs after the
  bus checked the scopes and the input and answered a replayed idempotency key, so a retry of an approved call gets its
  receipt and an invalid call queues nothing. When an agent calls an operation whose descriptor says `approve`, the call
  does not run: it waits in `inst.oversight_items` and answers `human.approval_required` with the item's id. A manager of
  the tenant approves or rejects it (`decideOversight`; the screens come with UI-2), and the next identical call (same
  operation, same input: `inputHash`) then runs once. A person calling it is the human in the loop and is not queued.
  `review` runs, and leaves an item that names its result (the receipt's correlation id) for a person to see before a
  learner does; publishing such a result waits for that item, a gate that comes with the first `review` operation. A
  call that names no tenant does not run for an agent or a service (no one to ask). Queueing and deciding are audited.
- The queue is served to the screens of UI-2 by two operations (C21, `audit.ts` of the catalog): `audit.list_oversight`
  lists what waits in a tenant (its managers see every item, anyone else only their own; `oversight_items.pending`) and
  `audit.decide_oversight` approves or rejects one item through `decideOversight`, a person only, and tells the event
  `OversightDecided` with the audit entry. The screen is `#/inst/admin/oversight` (src/features/org/ui/inst-oversight.ts).
- Who is an agent: every call over MCP (an AI client acting for the token's person); a call over HTTP is the person's own
  app. A `service_role` token is a service. A service principal is not a member of the tenant, so it has no queue of its
  own yet: its call to an `approve` or `review` operation waits, and a person makes it.
- Only a person decides: `decideOversight` refuses an agent or a service, even one holding a manager's id, and decides
  an item only in the tenant it was authorized for. An item starts pending and undecided (the generated policies and
  the memory adapter refuse any other insert), only a manager moves it to approved or rejected and the decision names
  them, and one call has at most one open approval (a lock on the call's fingerprint and a unique index).

## Phase-2 review, round 1 (2026-12-24)

- Who is an agent is read from the token too (review S1-07): a token whose client (`client_id` or `azp`) is one of
  `NOEMA_AGENT_CLIENTS`, or which holds the scope `agent`, is an agent's over HTTP as over MCP, so human oversight
  follows the token and not the transport.
- The audit log names an agent's action as one (review S1-08): the unit of work sets `noema.via` to `agent`, and the
  entry's `actor_kind` is `agent`.
- An approval is spent only by a run that succeeds (review S1-25): a run that fails or throws gives it back
  (`CallGuard.failed`, `inst.oversight_restore`). A rejected call is refused for a day, without a new item:
  `auth.forbidden` with the reason `oversight_rejected` and the rejected item's id; after that it may be asked again.

## Phase-2 review, round 2 (2026-12-24)

- Who is an agent fails closed (review R2-S1-16): `NOEMA_PERSON_CLIENTS` names the app's own OAuth clients, and a token
  that names any other client is an agent's on every transport; `NOEMA_AGENT_CLIENTS` and the scope `agent` still make
  one an agent's.
- A run that answers `invariant.failed` gives its approval back, as any failed run does (review R2-S1-17).
- A service's acts are audited with the actor kind `service`, never `person` (review R2-S1-12).

## Phase-4 review, round 2 (2026-12-27)

- An approval shows what it approves (review S2-R2-05): an operation may name the input fields an approver must read
  (`approverReads`); its item keeps a copy of them, readable by those who may decide it and cleared once it is decided or
  its requester is erased (migration `070_phase4_r2_features.sql`, columns `copy` and `decider`). For such an item the
  requester, the person the agent acted for, decides it too (`decider = 'requester'`); for every other item only a
  manager does, as before.
