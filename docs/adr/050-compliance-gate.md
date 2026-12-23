# ADR 050 · The compliance gate before the first institution: a risk map, the DPIA, the DPA, records and instructions, checked

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan X1-GATE.
* **See:** ADR 018 (share contract), 023 (retention, erasure, audit, consent), 024 (AI Act records and oversight),
  docs/compliance/GATE.md

## Context

Phase 2 brings institutions: schools and tutors who are controllers of their learners' data, children among them, and
functions that evaluate learning outcomes (AI Act Annex III point 3). Before the first institution is turned on, the
provider must know the risk of every function, have a DPIA, a data processing agreement for the owner of each tenant to
sign (`audit.sign_dpa`, ADR 023), records of processing, and instructions for use for deployers, with human oversight
and record-keeping in force. These documents rot unless something checks them as the code grows.

## Decision

- **The documents** live in `docs/compliance/`, in English, beside the technical file of X1-FILE:
  `RISK_MAP.md` (one section per task: AI Act class, personal data, risk, oversight, records), `DPIA.md` (the template
  §1–5 and the provider's assessment of phase 2 in §6, one section per task with personal data, each with a decision),
  `DPA.md` (version `dpa@2026-12-23`, the text the owner signs; 48 hours to notify a breach, 30 days' notice of a new
  sub-processor, deletion within 30 days of the end and backups within 35 more), `RECORDS_OF_PROCESSING.md` (GDPR art.
  30: as controller C1–C4, as processor for each institution P1–P15), `INSTRUCTIONS_FOR_USE.md` (AI Act art. 13, 14,
  26) and `GATE.md`.
- **Classification:** every task of phase 2 is `high-risk`, `not high-risk` or `no AI system`. The class picture and
  teachers' observations (Ξ22, Ξ23, LX-CLASS) evaluate learning outcomes and steer teaching: they join `high_risk.json`
  and get sections in the technical file. Assignments with Claude's draft and the content-quality statistics are AI
  outside Annex III (the draft is published by a person; the statistics judge items, not learners). The gradebook,
  dashboards, tutoring and the platform are no AI system.
- **The gate** is a line in `GATE.md`, `open` or `closed`, with items G1–G10. No institution is turned on in production
  while it is open; the owner closes it by ticking every item and recording the sign-off. Staging may hold test tenants.
- **The check:** `tests/compliance_file.py` (docs CI) proves that every task of phase 2, and every later task once
  started, is in the risk map; that a task with a high-risk code, and only such a task, is classed high-risk; that every
  task with personal data has its records and its DPIA section with a decision; that the records name every retention
  category and consent purpose of the code; that the instructions name every high-risk code; and that a closed gate has
  every item ticked and every task it depends on done.

## Consequences

- A later task adds its row and section to the risk map, and its DPIA section and record if it processes personal data,
  in the same change; a new retention category or consent purpose fails the check until the records name it.
- The review found work for other tasks, listed as gate items: admitting learners must require the current DPA version
  (G6), grades, class posts and tutors' ledgers need retention rules (G7), backups (P0-DEP) need their period and
  re-running erasures after a restore (G8), and the consent texts and oversight screens belong to UI-2 (G4, G5).
- The gate is a document and a rule, not a switch in the code: production is released only at the owner's word, and the
  owner does not create an institution there before closing it. A per-tenant flag can enforce it later if needed.
- The documents are a working text for the owner and their lawyer; the provider's particulars (G9) are filled in before
  the gate closes.
