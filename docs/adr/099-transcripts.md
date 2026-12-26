# ADR 099 · Transcripts: a signed snapshot printed as PDF

* **Status:** accepted (2026-12-26); plan task U1-GRAD of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, codes Η1–Η3; the
  design rows: the transcript as a document template, a signed PDF); the owner's decision that secrets and keys are never
  in the repository (their names are documented in docs/API_SERVER.md and the deploy notes, like NOEMA_RECORD_KEYS).
* **See:** ADR 002 (hexagonal architecture), 045 (the gradebook), 093 (programmes and progress), 098 (graduation rules
  and the audit).

## Decision

### The snapshot

- A transcript (`tr_…`, `inst.transcripts`) is a snapshot of a learner's record in one programme, taken when it is
  issued (`TranscriptSnapshot`, format 1): the institution, the learner's name, the programme, the intake year, the
  language, one line per completed course (code, title, term, ECTS, the final grade as its class's scale writes it, the
  day completed), the totals (ECTS, the ECTS-weighted average on a scale: the one the rule's average names, or the one
  asked, else percent), whether the rule's version is met, the day issued and the printed words in the language chosen.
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
  transcripts issued to a learner, an issued one again by id, or (`batch`) the office's list of a programme's learners with
  whether they met the rule, the ECTS earned and left and the last issued. cred.issue_transcript issues to up to 100
  learners at once (only those who met the rule, if asked; the others are listed as skipped with the reason), in one of
  the five languages; event TranscriptIssued (ids only). Nobody ready: nothing is issued and no event is emitted.
- A learner previews and reads their own; a guardian reads their child's issued ones; a manager (owner, admin) previews,
  issues and lists. A transcript shows grades, so the office's staff without a manager's role do not issue (ADR 098).
- The printed words are the reviewed catalogue's (i18n/inst-cred, `inst.cred.transcript.<word>`); a language whose
  catalogue is still a draft prints English until it is reviewed. The snapshot keeps the words it printed, so a later
  change of words does not change an issued transcript.
- Erasure: the transcripts issued to a person go with their data (export: part of their export); the name of whoever
  issued stays, anonymised.

## Consequences

- No QR code yet: the PDF prints the address where it is checked (NOEMA_SITE_URL + `/#/check/<id>`); the public check
  page and the QR code come with the certificates (C1-CRED), which can verify with the Signer's public keys.
- A deployment that issues transcripts in Greek or Russian sets NOEMA_PDF_FONT to a TrueType font on the server (the
  image may install fonts-liberation or fonts-dejavu).
