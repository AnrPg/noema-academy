# ADR 102 · Transcripts: a signed snapshot printed as PDF

* **Status:** accepted (2026-12-26); plan task U1-GRAD of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, codes Η1–Η3; the
  design rows: the transcript as a document template, a signed PDF); the owner's decision that secrets and keys are never
  in the repository (their names are documented in docs/API_SERVER.md and the deploy notes, like NOEMA_RECORD_KEYS).
* **See:** ADR 002 (hexagonal architecture), 045 (the gradebook), 093 (programmes and progress), 101 (graduation rules
  and the audit).

## Decision

### The snapshot

- A transcript (`tr_…`, `inst.transcripts`) is a snapshot of a learner's record in one programme, taken when it is
  issued (`TranscriptSnapshot`, format 1): the institution, the learner's name, the programme, the intake year, the
  language, one line per completed course (code, title, term, ECTS, the final grade as its class's scale writes it, the
  day completed), the totals (ECTS, the ECTS-weighted average on a scale: the one the rule's average names, or the one
  asked, else percent), whether the rule's version is met, the day issued, the printed words in the language chosen and
  its status entry (`status`: `statusListCredential` and `statusListIndex`, ADR 105; null in a preview).
- Its digest is the sha-256 of its canonical JSON. The Signer signs `noema-transcript-v1:<digest>`; the transcript keeps
  the snapshot, its digest, the signature (alg, kid, value) and the sha-256 of the PDF printed.

### The signature

- Port `Signer` (src/ports/signer.ts): sign and verify for a tenant, and the public keys (JWK) for a check page. The
  adapter (src/adapters/signer/ed25519.ts) signs with Ed25519 (WebCrypto, no dependency); Ed25519 signatures are
  deterministic, so the same snapshot signed by the same key gives the same signature.
- The keys come from the secret NOEMA_SIGNING_KEYS: `scope:kid:base64` of PKCS #8 Ed25519 keys, scope `*` or a tenant's id;
  a tenant's own keys sign before `*`, every key in the ring verifies (tools/signing-key.mjs makes one; rotation: the new
  key first, the old one kept while what it signed is checked). Unset: a production server issues no transcript
  (`dependency.unavailable`, params.rule `no_signing_key`); a development server signs with a key of its process.

### The PDF

- Port `DocumentPrinter` (src/ports/printer.ts) prints a `PrintDocument` (src/contracts/print.ts: pages of positioned
  text and rules, metadata). The layout of a transcript (`transcriptDocument`, pure) is A4, the table across pages with
  its header repeated, the totals, the audit's sentence, the signature's lines, "page n / N" and the address where it is
  checked; the PDF's metadata carry the digest and the signature.
- The adapter (src/adapters/pdf/pdf.ts) writes PDF 1.7 itself (no dependency; streams deflated with node:zlib). With a
  TrueType font (NOEMA_PDF_FONT, e.g. Liberation Sans or DejaVu Sans) it embeds the font (CIDFontType2, Identity-H, with
  a ToUnicode map), so Greek, Cyrillic and every script of the font print and can be copied as text; without one it uses
  the standard Helvetica (Latin only: other letters print as "?"). The whole font is embedded (no subsetting): a
  transcript is about 200 KB with Liberation Sans.
- The PDF is deterministic: no dates of its own, no random ids. The same snapshot, digest and signature print the same
  bytes, so an issued transcript is not stored as a file: cred.preview_transcript prints it again from what was kept and
  says whether it was reproduced (the PDF's sha-256 and the snapshot's digest as kept) and whether the signature verifies.

### Operations and who

- cred.preview_transcript: the learner's own record now as a transcript (a preview, unsigned, optionally its PDF), the
  transcripts issued to a learner, an issued one again by id, the person's own (`mine`, see "For life in My
  credentials" below), or (`batch`) the office's list of a programme's learners with
  whether they met the rule, the ECTS earned and left and the last issued. cred.issue_transcript issues to up to 100
  learners at once (only those who met the rule, if asked; the others are listed as skipped with the reason), in one of
  the five languages; event TranscriptIssued (ids only). Nobody ready: nothing is issued and no event is emitted.
- A learner previews and reads their own; a guardian reads their child's issued ones; the office (owner, admin and its
  staff: `TRANSCRIPT_OFFICE`) previews any learner's, issues and lists (see "The office's staff issue" below).
- The printed words are the reviewed catalogue's (i18n/inst-cred, `inst.cred.transcript.<word>`); a language whose
  catalogue is still a draft prints English until it is reviewed. The snapshot keeps the words it printed, so a later
  change of words does not change an issued transcript.
- Erasure: a transcript issued to a person keeps its place in the status list, revoked (`withdrawn`, unless it was
  revoked before) and emptied of everything about them (its snapshot; the learner's id anonymised), so a copy they handed
  on is answered revoked and the place is never given again (export: part of their export); the name of whoever issued
  or revoked it stays, anonymised. A transcript emptied so is no one's to read.

### Revocation (phase-5 review S1-09, 2026-12-27)

- A transcript is revocable as a credential is (ADR 105). When it is issued it takes a place in the institution's status
  lists, the same lists as the credentials (`inst.cred_take_place`: the first list under three quarters full or a new
  one, the index at random, that one place locked to the end of the transaction so no two issues take it while others
  go on (ADR 105, review 2 S1-R2-12), counted over credentials and transcripts whoever asks); the place is signed in its
  snapshot. A database that ran the first form of 064, with no place on its transcripts, gets one for each, oldest
  first, before the places are required (review 2 S1-R2-01, ADR 014 §Migrations).
- cred.revoke_transcript (a manager, owner or admin: the staff who issue do not revoke; human oversight `approve` for agents): for good, with a reason
  (issued in error, misconduct, replaced, withdrawn, other), a note and, when it is replaced, the later transcript of the
  same learner and programme in force that replaces it (`supersede_unknown` otherwise). Only the revocation's columns
  (and `superseded_by`) are granted to the app, and a trigger refuses a change once revoked; row-level security: the
  office or the programme unit's managers, in their own name. The learner is told (`cred.revoked`, with the transcript's
  id); event TranscriptRevoked (ids only). The public check answers `revoked`, when, why, and the replacement's code;
  the status list's bit is set.

### The office's staff issue (review 2, 2026-12-27; decided by the owner 2026-12-27: yes)

- The owner was asked whether the registrar (the office's staff, role `staff`) may issue transcripts, and chose yes
  ("Ναι, και η γραμματεία"). As built: the staff preview any learner's record as a transcript, get the batch list and issue;
  revoking stays a manager's. This replaces the first rule (a manager only, as ADR 101 keeps for grades), which left the
  office that issues transcripts in a school without them.
- A transcript is made from the learner's grades, which the staff do not read in the gradebook (`grade_entries`: the
  learner, their guardian, the class's teachers and the managers). The record's grades are read through
  `inst.record_grades(tenant, learner, classes)` (GradebookStore.recordEntries, rule `RECORD_GRADE_READERS` in
  src/contracts/authz.ts): the learner, their guardian and the office, its staff included, the completed classes only.
  The degree audit and the transcript read the grades so, whoever asks.
- Had the owner said no, the change would have been reverted: `TRANSCRIPT_OFFICE` back to owner and admin, and the
  staff out of `inst.record_grades` and `RECORD_GRADE_READERS` (the commit "Review 2 (owner question)").

### For life in My credentials (the owner's decision, 2026-12-27)

- The owner chose that a learner's transcripts are also listed in My credentials (#/credentials, ADR 103, 105), beside
  their certificates and micro-credentials, each institution's under its name, and kept after the learner leaves.
- cred.preview_transcript with `mine` (or without a tenant): the person's own issued transcripts of every institution,
  also one they left and whatever its switch, read by row-level security only (`transcripts` select: `self person_id`,
  no membership); each with its institution and programme as the snapshot says them (`tenantId`, `institution`,
  `programmeName`). With `transcriptId`, one of them with its signed PDF made again, as for an institution's call. A
  guardian, the office and anyone else get none of another's through `mine`. Port: `GraduationStore.mineTranscripts`
  (memory and postgres, contract test).
- The page shows each transcript's programme and the day it was signed; while it holds, its PDF and Share (the public
  check address); once revoked, its status and no actions. A preview of the record now stays in the institution's space
  (Grades › My transcript), which needs a membership.

## Consequences

- No QR code yet: the PDF prints the address where it is checked (NOEMA_SITE_URL + `/#/check/<id>`); the public check
  page and the QR code come with the certificates (C1-CRED), which can verify with the Signer's public keys.
- A deployment that issues transcripts in Greek or Russian sets NOEMA_PDF_FONT to a TrueType font on the server (the
  image may install fonts-liberation or fonts-dejavu).
