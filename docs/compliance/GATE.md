# Compliance gate before the first institution (plan X1-GATE)

**Gate:** open

No institution is turned on in production (no tenant of an institution created or invited into, no learner admitted)
while this gate is open. The owner closes it by ticking every item below, recording the decision under "Sign-off" and
changing the line above to `closed`; `tests/compliance_file.py` then refuses an unticked item and checks that every task
the gate depends on is done in docs/plan/institutions.plan.json. Staging may hold test tenants at any time. The decision
and the rules for later phases are in docs/adr/050.

## The documents

| Document | What it is |
|---|---|
| [RISK_MAP.md](RISK_MAP.md) | Each task of phase 2: AI Act class, personal data, risk, oversight, its records |
| [DPIA.md](DPIA.md) | The DPIA template (§1–5) and the provider's assessment of phase 2 (§6) |
| [DPA.md](DPA.md) | The data processing agreement an institution's owner signs (`audit.sign_dpa`) |
| [RECORDS_OF_PROCESSING.md](RECORDS_OF_PROCESSING.md) | Records of processing activities, as controller and as processor |
| [INSTRUCTIONS_FOR_USE.md](INSTRUCTIONS_FOR_USE.md) | Instructions for use for institutions (AI Act art. 13, 14, 26) |
| [TECHNICAL_FILE.md](TECHNICAL_FILE.md), [high_risk.json](high_risk.json) | The AI Act technical file and its high-risk codes (X1-FILE) |

## Already in place

- Every task of phase 2 is in the risk map; each one with personal data has its DPIA section and its record
  (`tests/compliance_file.py`).
- Record-keeping: the audit log with a hash chain per tenant (X1-AUD, PR #155; `004_audit.sql` live in staging).
- Human oversight: `oversightGuard` on noema-api's operation bus queues an agent's `approve` and `review` calls for a
  person (X1-AUD, ADR 024).
- Consent per purpose and text version, guardians' consent, the DPA's signature, and admission refused without a signed
  DPA (I1-CONS, PR #157; E1-INV).
- Retention periods, the erasure saga with receipts, the data export (M2-RET, PR #158).

## Before the gate closes

- [ ] **G1 · Tasks done.** Every task the gate depends on is done in the plan: X1-FILE, X1-AUD, I1-CONS, M2-RET,
  E1-SHARE.
- [ ] **G2 · High-risk sections built.** The section Ξ23 of the technical file says `built`, with the tests of what a
  learner sees about themselves (LX-CLASS part 2; Ξ22 is built, ADR 047).
- [ ] **G3 · Oversight and logs live in production.** The migrations up to the latest (`090_policies.sql` last) applied
  in production; `audit.verify_chain` passes for a test tenant there; an agent's `approve` call waits and a manager's
  decision lets it run once.
- [ ] **G4 · Consent texts.** The five consent texts (`learning_data`, `ai_features`, `communications`, `media`,
  `research`) and the DPA are published in the app in en, el, ru, de, fr, their version ids equal to what the app records.
- [ ] **G5 · Screens for the people who oversee.** The oversight queue for managers, the consents and the DPA, a learner's
  disagreement and the share contract are reachable in the screens of UI-2.
- [x] **G6 · Current DPA.** Admitting learners requires the tenant's signature of the DPA version in force
  (`DPA_VERSION`, `inst.dpa_version()`), and only that version is signed.
- [x] **G7 · Retention of school and tutoring records.** Retention categories `grades` and `class_posts`; an erasure
  keeps an erased tutoring client's books, anonymised, for `tutor_ledger` (ADR 023).
- [ ] **G8 · Infrastructure facts.** Recorded in DPA Annex 2 and 3 and the records: the Grafana Cloud zone, the period of
  the ingress's access logs; backups (P0-DEP) encrypted, in the EU, kept at most 35
  days, a restore tested, and erasures since a backup run again after a restore.
- [x] **G9 · The provider's particulars.** Given by the owner and kept out of this public repository (they go on the
  signed copy and the app's DPA text); no DPO is designated (GDPR art. 37; the owner, 2026-12-23); the owner's lawyer
  approved DPA.md.
- [x] **G10 · Sign-off.** The owner reads DPIA.md §6 and records the decision below.

## Sign-off

Approved by the owner on 2026-12-23: go with the conditions of DPIA.md §6. The gate closes once the items above are
done.

## After the gate

Each task of a later phase adds its section to RISK_MAP.md, and, if it processes personal data, its DPIA section and
its record, before it closes; a task with a high-risk code adds its section to the technical file (X1-FILE). The full
conformity file follows in X1-CONF before 2 December 2027.
