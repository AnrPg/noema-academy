# ADR 097 · A school's learning record store and its wellbeing alerts

* **Status:** accepted (2026-12-26); plan task S1-LRS of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Λ3, Μ5); the owner's
  decisions for phase 4 (wellbeing alerts are read by two roles only — the school counsellor and a role only for them, the
  wellbeing alert reviewer; their signals are explainable patterns that are not sensitive in themselves, such as a sudden
  drop of activity or attendance or many late nights of work; no inference of emotion, no camera or voice, no reading of
  private messages; an alert never reaches the learner, the family or the teachers without a person's review; strict
  access, an audit, a short retention by default; an agent may compute the signals, but what it makes is always a draft)
  and the owner's choice for the screen "Exports and learning record store" (A: two cards, exports and the LRS; B and C are
  also served by the same queries and commands).
* **See:** ADR 010 (contexts: C20 integrations, C16 learning agents), 016 and 039 (the switches), 019 and 024 (L2-AGT: codes
  with params, human oversight), 034 (webhooks: the worker's send queue and its address checks), 075 (S1-HIER: the tree and
  the unit roles), 077 (S1-ENR: guardian links), 079 (S1-SSO: sealed secrets, roster ids), 081 (S1-CLS: attendance),
  091 (S1-GRD: early warnings, the pattern followed here), 095 (S1-REP: reports and exports), TH1-NOT (notifications).

## Decision

### The learning record store (Λ3)

- `inst.lrs_configs` keeps one LRS per school: its xAPI base address (https, a public name: the webhooks' address check, and
  the worker's pinned fetch refuses a name that resolves to a private or cluster address), the version (`1.0.3` or
  `2.0.0`, sent as `X-Experience-API-Version`), what is sent (`LRS_KINDS`: hand-ins, attendance, grades; by default
  hand-ins and attendance), how a learner is named (`LRS_ACTORS`) and on what basis (`LRS_BASES`), sending or paused.
- The key and secret of the LRS are sealed by the server's secret box (`NOEMA_SECRETS_KEY`, as the roster sources' and SSO
  secrets) and kept with a key of the school's pseudonyms (32 random bytes, sealed too). The API's role may write these
  two columns and never read them (column grants of 060); the card shows the first characters of the key only. Without the
  server's key nothing is configured (`no_secrets`).
- Data minimisation: a learner is, by default, a pseudonym of the school — the HMAC-SHA-256 of their id under the school's
  key, made by the worker when it sends, never stored — as the account name of an xAPI Agent whose homePage is the
  school's (default `https://noema-academy.com/xapi/<tenant>`). A school may choose the roster's id instead (a learner
  without one is not sent: `no_roster_id`). integ.configure_lrs with `rotatePseudonyms` makes a new key: the learners
  become new pseudonyms. With the basis `consent` only learners whose `learning_data` consent is given are sent; a learner
  an erasure is under way for never is. A statement says what happened by ids: the verb, the activity (assignment, lesson
  or grade under the school's homePage), the class as grouping, a scaled score for a grade, the time. Never a name, a
  piece of work, a note.
- The send queue: the worker subscribes to `SubmissionReceived`, `AttendanceRecorded` and `GradeRecorded` (queue
  `integrations_lrs`); inst.lrs_enqueue turns each into the statements of a school whose LRS is active, switched on and
  wants the kind (attendance: one per learner present or late). A statement's id is a UUID of version 8 over what it says
  (`uuidOfHash`), so an event consumed again, or an LRS that has it already, keeps it once. inst.lrs_claim claims what is
  due with the sealed secrets; the worker posts batches of 50; inst.lrs_finish records what became of each try: sent; again
  on 408, 429, 5xx or no answer, on `LRS_RETRY_MS`'s schedule, until `LRS_MAX_ATTEMPTS`; else failed for good. A stopped
  worker's claim is taken over after 10 minutes and its late word changes nothing.
- The record: what was sent, waiting, failed or cancelled, with the last HTTP status — never the statement itself. The
  card counts it (the last 30 days) and keeps the last success and failure. integ.set_lrs_sending pauses (nothing is added
  or sent; what waits stays waiting) and resumes; integ.retry_lrs_statements puts failed (and cancelled) statements back;
  integ.remove_lrs deletes the configuration with its secrets and cancels what waits, the record stays for its retention.
- The managers alone (an owner or admin of the tenant) configure and read it, as people (an agent or a service is refused:
  `person_acts`). Operations: integ.configure_lrs, integ.get_lrs_status, integ.set_lrs_sending, integ.remove_lrs,
  integ.list_lrs_statements, integ.retry_lrs_statements.
- The screen "Exports and learning record store" (UI-4): A, two cards — S1-REP's exports (ADR 095) and the LRS
  (integ.get_lrs_status; its actions the commands above); B and C read the same. The mapping of a learning event to a
  statement is one pure function (`statementOf` in src/features/integrations/domain/lrs/statements.ts) that an xAPI export
  of S1-REP may use as it is.
- **The credentials go only where they went** (phase-4 review S1-04): `integ.configure_lrs` with an endpoint on another
  origin is refused (`credentials_needed`) unless the key and secret are given again, which replaces the sealed pair; the
  trigger `inst.lrs_credentials_stay_put` (`060_lrs_wellbeing.sql`) refuses the same in the database.
- Wired at the merge of phase 4: integ.export_xapi (a manager, a person, behind `report_exports` and `lrs`, with an LRS
  connected) exports a class's learning over a term as the statements `statementOf` makes, with the queue's ids and the
  school's actor (its pseudonym key opened by the API for this only, read through inst.lrs_export, never the credentials;
  a learner without a roster id is left out and counted), the kinds chosen, no learner under erasure and, on the basis of
  consent, only learners who gave it; S1-REP's `keepExport` keeps its receipt and `regenerate` makes it again.
- `inst.lrs_export` answers nothing while the tenant's switch `lrs` is off, as the queue does, so the database backs the
  handler's refusal (phase-4 review S1-17). A paused LRS still exports: pausing stops the sending, not the school's own
  file.

### Wellbeing alerts (Μ5)

- Two built-in unit roles, given in a unit (ADR 075) and reaching the learners enrolled now at or below it: `counsellor`
  (the school counsellor: reviews alerts and decides whether and whom to invite to talk) and `wellbeing_reviewer` (the
  wellbeing alert reviewer: reviews alerts and hands them to a counsellor). Their actions, `wellbeing.review` and
  `wellbeing.counsel`, are held by nobody else: not a tenant's owner or admin (`authorize`), not a unit's admin role, never a
  role the tenant defines (iam.define_role refuses: `wellbeing_roles`; the database too). A manager gives and takes the two
  roles without holding them.
- Nobody gives themselves either wellbeing role, a tenant's owner or admin included (phase-4 review S1-01): iam.assign_role
  refuses it (`wellbeing_self`, audited as a refusal) and so does the database (the trigger
  inst.unit_role_not_self_wellbeing of 060). Giving or ending a wellbeing role tells the school's other counsellors (the
  active members holding `counsellor` in any unit), or its owners when it has none, never the person who acted
  (notification `wellbeing.role`: what happened, the role, the person and the unit; e-mail by default); whom to tell is
  answered by inst.wellbeing_role_watchers, only to whom may give roles in the unit, and the audit entry counts them.
- Strict access in the database: `inst.wellbeing_alerts` and `inst.wellbeing_reviews` are read and written only when
  inst.person_wellbeing_for_learner holds (row rule `wellbeingFor`); to anyone else an alert does not exist. An invitation
  to talk is a counsellor's alone (the row rule of `wellbeing_reviews`).
- Signals (src/features/agents/domain/wellbeing/signals.ts), worked out only from the times of hand-ins and the marks of
  attendance (inst.wellbeing_facts: no piece of work, note or message is read), over the school's window (28 days by
  default), comparing its earlier and recent halves: a sudden drop of hand-ins, a sudden drop of attendance (excused
  absences do not count), many hand-ins late at night in the school's time zone. Each signal is a code with its words' key
  (`inst.wellbeing.signal.<kind>`), what was measured, the threshold and the records it rests on. The thresholds are the
  school's (`inst.wellbeing_rules`): set by a manager or the counsellor of the root unit, read by any member (they say
  nothing about anyone).
- agents.scan_wellbeing (a counsellor or a reviewer, or an agent for one of them: L2-AGT, marked `agent`) raises a draft
  alert per learner with signals within the role's reach, or updates the open one; it never raises again what a person
  dismissed within the window. A draft is `new` until a person reviews it.
- The human oversight of an agent's scan (AI Act art. 14) is that review, by a counsellor or a wellbeing alert reviewer:
  the scan's descriptor asks for no item in the managers' oversight queue (`humanOversight: none`), since the managers
  are those this ADR keeps out of wellbeing data (phase-4 review S1-14).
- agents.review_wellbeing_alert: acknowledge, dismiss or add a note (a person; an agent never). agents.route_wellbeing_alert:
  hand the alert to the counsellors (escalate: they are told, `wellbeing.escalated`, with the alert's id only), or — a
  counsellor alone, after a person's review, with the reason written down — invite the learner, their guardians with
  parental responsibility or the teachers of their classes to talk (`wellbeing.contact`: who would like to talk and about
  whom; never a signal, a note or the word alert). Nothing else ever leaves the two roles.
- agents.list_wellbeing_alerts and agents.get_wellbeing_alert give the review cards (screen A): the signals, the thresholds,
  the explanation (`inst.wellbeing.explain`, `inst.wellbeing.explain_not`), the history and what the reader may do.
- Classed as high-risk under the AI Act's Annex III (education: it monitors learners, minors among them) though no model
  is used: the conservative reading, as the early warnings of ADR 091. docs/compliance: RISK_MAP S1-LRS, DPIA §6,
  record P36, TECHNICAL_FILE and INSTRUCTIONS_FOR_USE (Μ5).

### Data, audit, retention, erasure

- Events carry ids and codes only: LrsConfigured, LrsSendingSet, LrsRemoved, LrsStatementsRetried, WellbeingRulesSet,
  WellbeingScanned, WellbeingAlertReviewed, WellbeingAlertRouted. The audit keeps codes, never a note, an address's secret
  or a signal's numbers.
- Retention categories (src/contracts/retention.ts): `wellbeing_alerts`, 90 days from an alert's last change by default
  (14–365), its history with it; `lrs_statements`, 30 days by default (7–365), what no longer waits.
- An erasure deletes the alerts about the learner with their history and the statements about them; the person's name on
  a configuration, rules, alerts and reviews that stay is anonymised. Alerts and their history are the staff's working
  record, not part of the learner's export (as ADR 091's reviews of warnings); the statements are in the LRS of the school,
  which is its own controller's.
- Switches per tenant: `lrs` and `wellbeing_alerts` (the latter also needs `school`: the roles are the units').
- Webhooks (ADR 034) are default-deny since phase 4's review (S1-02): an event leaves the tenant only when a reviewer has
  marked its catalogue entry `webhook: true` (src/contracts/events/catalog.json), never one of the agents' context C16 (the
  wellbeing alerts, their review and routing, early warnings) nor one that names a learner or a child with their needs,
  presence, answers or marks (`WEBHOOK_NEVER` in src/contracts/webhooks.ts: AccommodationApplied, AbsenceExcused,
  ChildSignedIn and the children's cards, AppealFiled, live answers, criterion marks, orals, approved diagnoses, course
  evaluations, conversation reads, office-hour bookings, student records, a learner's what-if); a test fails when a marked
  event breaks these rules.

## Consequences

- 060_lrs_wellbeing.sql: the five tables and their policies (090), the two roles in `unit_roles`, the trigger that keeps
  wellbeing actions out of defined roles, the security-definer answers, the worker's functions, the queue
  `integrations_lrs`, the lists of features, notification kinds and unit actions; 006 and 031 sweep and erase.
- noema-worker runs a loop that sends what is due (needs `NOEMA_SECRETS_KEY`; without it nothing is sent).
- The screens are UI-4's.

## Phase-4 review, round 2 (2026-12-27)

- **A wellbeing role is never given or ended silently (review S1-R2-07).** With no counsellor in the school, the owners
  were the only ones told, and the one who acted never is: a sole owner who gave `counsellor` to a second account of
  their own told nobody. Now, with no other counsellor, the tenant's admins are told as well as its owners
  (`inst.wellbeing_role_watchers`), and when nobody but the one who acted would be told, the person the role is about is
  told (notification `wellbeing.role`, with who gave or ended it). A second manager's approval of a first counsellor is
  not required; the list of the school's wellbeing role holders, with who gave each, is for UI-4's wellbeing screen.

### Screens of review round 2 (integration)

- Each notification `wellbeing.role` names the screen its reader opens (`opens`): a manager the unit's roles in the
  school's structure, a counsellor the wellbeing alerts, the person given the role the wellbeing alerts, and the person
  whose role ended nothing (the inbox).
