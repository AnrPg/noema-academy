# Data processing agreement (GDPR art. 28)

**Version:** `dpa@2026-12-23`

The text an institution's owner signs in the app before its first learner is admitted (`audit.sign_dpa` with this
version; `audit.get_dpa` shows every member whether it is signed; ADR 023). A new version gets a new date: the owner
signs it again, and the old signature stays on record. The provider's particulars (a natural person's name and postal
address) are kept out of this public repository: they appear on the copy the institution signs and in the app's text
of the DPA. The owner's lawyer reviewed and approved this text (2026-12-23).

## Parties

- **The controller:** the institution (school, university, tutoring business or tutor) named on its tenant in the app,
  represented by its owner who signs.
- **The processor:** the provider of Noema Academy, a natural person established in Greece (particulars on the signed
  copy).

## 1. Subject matter, duration, nature and purpose

The processor runs Noema Academy for the controller: accounts and memberships, classes, sharing of learning data,
assignments, grades, tutoring, notifications and the functions listed in Annex 1, for the purpose of teaching and
learning organised by the controller. The agreement lasts as long as the controller's tenant exists.

## 2. Types of personal data and categories of data subjects

As in Annex 1: the controller's staff, learners (children among them) and guardians; identity and contact data,
memberships, consents, learning data a learner chose to share, work, grades, comments, tutoring and payment records,
audit entries. No special categories (art. 9) are asked for; a learner's work may reveal them by accident, and the
controller tells learners not to include them where they are not needed.

## 3. Obligations of the processor (art. 28(3))

1. **Instructions.** It processes the data only on the controller's documented instructions: this agreement, the
   settings the controller's managers choose in the app (retention periods, roles, share contracts' terms) and their
   requests. It tells the controller if an instruction would infringe the law.
2. **Confidentiality.** Everyone who can reach the data is bound to confidentiality; production access is limited to the
   provider's operators, and every action through the app is in the audit log.
3. **Security (art. 32).** It applies the measures of Annex 2 and keeps them up to date.
4. **Sub-processors.** It uses those of Annex 3. It tells the controller at least 30 days before adding or replacing
   one, and the controller may object; if the objection cannot be met, the controller may end the agreement. Each
   sub-processor is bound by the same obligations.
5. **Rights of data subjects.** The app answers access and portability (`audit.request_export`,
   `enrol.export_my_learning`), erasure (`audit.request_erasure`), rectification by the people and managers who own the
   data, and withdrawal of consent (`iam.withdraw_consent`). The processor helps with any request the app does not
   answer.
6. **Assistance.** It helps the controller with security, breach notification, DPIAs (it provides [DPIA.md](DPIA.md) and
   the [risk map](RISK_MAP.md)) and prior consultation (art. 32–36), and with the AI Act's duties of a deployer (it
   provides the [instructions for use](INSTRUCTIONS_FOR_USE.md) and the [technical file](TECHNICAL_FILE.md)).
7. **Personal data breaches.** It notifies the controller without undue delay and at most 48 hours after becoming aware
   of a breach of the controller's data, with what is known (nature, categories and approximate numbers, likely
   consequences, measures), and completes the information as it learns more.
8. **End of the service.** At the end the controller's managers may export the data first; within 30 days the processor
   deletes the tenant's data (the erasure of ADR 023 for every member, then the tenant), except what the law requires it
   to keep. Backups expire on their own cycle, at most 35 days later, and are not restored except to recover the
   service.
9. **Audits.** It makes available what shows compliance: this folder, the audit log of the tenant
   (`audit.search`, `audit.verify_chain`) and answers to the controller's questions; it allows an audit by the controller
   or an auditor it mandates, at reasonable notice and at most once a year unless a breach or an authority asks for more.
10. **Transfers.** It makes no transfer outside the EU/EEA. A sub-processor that would need one is added only with
    standard contractual clauses or an adequacy decision, and the controller is told as in point 4.

## 4. Obligations of the controller

- It has a lawful basis for each processing and, where it relies on consent, uses the consents of the app per purpose
  (`learning_data`, `ai_features`, `communications`, `media`, `research`), a guardian's for a learner under the age of
  consent of its country.
- It marks learners under the age of consent, names their guardians, and keeps its roles and relations right.
- It informs learners and guardians (art. 13–14), and, for the functions of the AI Act's Annex III, follows the
  instructions for use (human oversight by trained staff, logs, informing the people concerned).
- It does not ask the service to process special categories of data.

## Annex 1 · Details of the processing

The categories of processing in part B of [RECORDS_OF_PROCESSING.md](RECORDS_OF_PROCESSING.md) (P1–P15), with their
subjects, data and retention. The retention periods are the defaults; the controller's managers set them within the
ranges the law allows (`audit.set_retention`).

## Annex 2 · Technical and organisational measures

- **Isolation of tenants:** every table carries `tenant_id`; row-level security generated from one table of policies
  (ADR 015); every call passes `authorize()` (roles, relations, attributes); tests prove one tenant cannot read another
  (`tests/rls_isolation.py`, `tests/authz_matrix.js`).
- **Access:** sign-in through Supabase Auth (OAuth with PKCE); least privilege for the API's database role (no blanket
  grants); service principals have sponsors and can be disabled.
- **Records:** an append-only audit log per tenant with a hash chain (`audit.verify_chain`); entries hold ids and reason
  codes, never names or free text.
- **Human oversight:** operations that an agent may not do alone wait for a person (`approve`) or for a person's look
  before a learner sees the result (`review`); only a person decides (ADR 024).
- **Minimisation:** no birth dates (an under-age mark instead); events, notifications, webhooks and telemetry carry ids,
  never content; learning data reach the institution only through a share contract the learner accepted, filtered on
  the device and checked again on the server (ADR 018).
- **Encryption:** TLS for every connection; Web Push payloads encrypted for the device; database volumes and backups
  encrypted at rest (confirmed in G8).
- **Files:** submissions in a private bucket, read only through links signed for 10 minutes.
- **Retention and erasure:** periods per category with a sweep that runs hourly by the database's clock; an erasure saga
  over every context with a receipt (ADR 023).
- **Availability:** backups with point-in-time recovery in the EU, kept at most 35 days, restore tested (P0-DEP; G8).
- **Development:** every change through a pull request with tests and review; compliance documents checked by
  `tests/compliance_file.py`.

## Annex 3 · Sub-processors

| Sub-processor | What | Where |
|---|---|---|
| Hetzner Online GmbH | servers of the cluster that runs the database, file storage, noema-api and noema-worker | Falkenstein, Germany |
| Brevo (Sendinblue SAS) | sending e-mail notifications (address, no content) | EU |
| Grafana Labs (Grafana Cloud) | telemetry without personal data (ADR 022) | an EU zone (G8) |

Not sub-processors: Google, when a person chooses to sign in with Google (they are its own controller), the browsers'
push services a person's device registers with, the endpoints of a tenant's webhooks (chosen by the controller), and an
AI provider whose key a person puts in their own Settings.
