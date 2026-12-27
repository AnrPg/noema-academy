# ADR 104 · Verifiable credentials: Open Badges 3.0, signing keys, micro-credentials and the EDC mapping

* **Status:** accepted (2026-12-26); plan task C1-CRED of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, codes Η4–Η7; the
  design rows: the certificate's PDF with a QR code that opens a public page, verifiable credentials with per-tenant
  keys, micro-credentials per Roadmap or module with criteria from learning outcomes); the owner's choices for the
  screens (mockups/phase5/CHOICES.md, "Certificates & credentials"); the owner's decision that secrets and keys are never
  in the repository.
* **See:** ADR 002 (hexagonal architecture), 016 (feature switches), 045 (the gradebook), 060 (learning outcomes), 090
  (exam diagnosis), 093 (programmes), 101 (the degree audit), 102 (transcripts, the Signer and the PDF writer), 105
  (wallets, revocation and the public check).

## Context

An institution issues certificates for a course, a programme or a named achievement, and micro-credentials whose
criteria are learning outcomes or modules. A certificate must be printable, checkable by anyone from its QR code, and
portable to the learner's digital wallet as a standard verifiable credential that any verifier can check without us.

## Decision

### The standards (checked on 2026-12-26)

- **Open Badges 3.0** (1EdTech, Final, document version 1.4.5): the credential is an `OpenBadgeCredential` with
  `@context` [`https://www.w3.org/ns/credentials/v2`, `https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json`], its
  issuer a `Profile`, its `credentialSubject` an `AchievementSubject` naming the holder by an `IdentityObject` (the name,
  `hashed: false`) and the `Achievement` (name, description, `criteria.narrative`, `achievementType`, `inLanguage`,
  `creator`, `creditsAvailable` for ECTS, an `alignment` per learning outcome with `targetType` `ceterms:Competency`),
  `credentialSchema` the OB 3.0 JSON schema (`1EdTechJsonSchemaValidator2019`).
- **W3C Verifiable Credentials Data Model 2.0** (Recommendation, 15 May 2025): `validFrom`, `validUntil`, a
  `credentialStatus` (ADR 105).
- **Securing, twice, with the same key** (OB 3.0 §8): an embedded proof by **VC Data Integrity EdDSA Cryptosuites v1.0**
  (Recommendation, 15 May 2025), cryptosuite **eddsa-jcs-2022** (RFC 8785 JCS: the proof options carry the document's
  `@context`; hashData = SHA-256(JCS(proof options)) ‖ SHA-256(JCS(document)); `proofValue` base58btc with `z`); and the
  same credential as a **VC-JWT** (OB 3.0 §8.2; RFC 7515/7519; header `alg` EdDSA, `kid`, `typ` JWT; claims `iss`,
  `jti`, `nbf`, `sub`, `exp` beside the credential). OB 3.0 names RS256 as the minimum for VC-JWT and permits others; we
  sign EdDSA only, with one Ed25519 key per tenant (open question in the report: an RSA key for verifiers that know only
  RS256).
- **The issuer's keys** (OB 3.0 §8.5: dereferenceable by HTTP): the issuer's id is
  `NOEMA_API_PUBLIC_URL/cred/v1/issuers/<tenant>`, which serves the `Profile` and the controlled-identifier document of
  its keys (W3C Controlled Identifiers v1.0): a `Multikey` (`z6Mk…`, prefix 0xed01) and a `JsonWebKey` per key
  (`#<kid>` and `#<kid>-jwk`), both in `assertionMethod`; `/jwks` lists the JWKs. It answers only for an institution
  that has issued a credential (no list of institutions).
- **The European Learning Model 3** (EDC generic profile): every credential can carry an unsigned mapping to a
  `EuropeanDigitalCredential` (credentialSubject with a `LearningAchievement` awarded by an `AwardingProcess`,
  `displayParameter`, `credentialProfiles`, `credentialSchema` with `ShaclValidator2017`); sealing it with a qualified
  e-seal is the EDC issuer's (Europass) and is not done here.

### Keys

- The Signer port of ADR 102 signs credentials too (`NOEMA_SIGNING_KEYS`, a tenant's own keys before the deployment's
  `*`; `tools/signing-key.mjs` makes one). No new secret. Every key in the ring stays published, so what an old key
  signed still verifies after a rotation. Without a key a production server issues nothing (`dependency.unavailable`,
  params.rule `no_signing_key`).
- The VC crypto that the Signer does not do — GZIP of a status list, checking a JOSE signature by a wallet's key (EdDSA,
  ES256) — is the port `VcCrypto` (src/ports/vc.ts) with a Node adapter (node:zlib, WebCrypto). No new dependency.

### Certificates and credentials

- A credential (`cr_` + 128 random bits, `inst.credentials`, cloud/sql/institutions/066_credentials.sql) is issued once
  and never changes but for its revocation (ADR 105): the achievement as it was, the holder's name, the language, the
  formats (`ob3` always; `pdf`, `edc` when asked), its place in the status list, the secured credential and its VC-JWT,
  the EDC mapping, the printed words and the PDF's SHA-256. The PDF is not stored: it is made again, byte for byte.
- The certificate's PDF (A4, src/features/credentials/domain/vc/certificate.ts) prints the institution, the holder, what
  it is for, ECTS and EQF level, the outcomes, the signature's key and value, the code and a **QR code** of its check
  address `NOEMA_SITE_URL/#/check/<code>` (ADR 102's address), drawn by our own encoder (byte mode, versions 1–10,
  levels L–H; src/features/credentials/domain/vc/qr.ts: no dependency) as filled boxes (a new `box` item of the
  PrintDocument). Its metadata name the credential (`NoemaCredential`), so the public check reads the code from the file.
- cred.issue_certificate issues the PDF and the digital credential together, to one learner or up to 100: for a course
  completed (U1-PROG), a programme whose degree audit is met (ADR 101, read with the caller's rights), a micro-credential
  met, or a named achievement with its criteria. A learner who does not qualify is skipped with the reason.
  cred.issue_vc issues the digital credential only. cred.verify_certificate reads one in full (the PDF again and whether
  it was reproduced, the credential, its JWT and EDC, whether its signature holds), a learner's (`mine`: every
  institution's, also after leaving — "in My learning, for life"), the office's lists, or previews a draft (a PDF marked
  as a preview; nothing written).

### Micro-credentials

- A micro-credential (`mc_…`, `inst.micro_credentials`) has criteria: learning outcomes (mastered, or at least
  developing) and courses (completed, with a minimum grade on a scale); its source says where they came from — chosen
  outcomes, a module (a course and its outcomes) or a Roadmap's subjects (their outcomes); cred.list_micro suggests the
  criteria of a module or of subjects. ECTS, EQF level, language and formats are the definition's.
- The evidence is read with the caller's rights: the gradebook entries tagged with an outcome (their mean against the
  class's mastery threshold; developing from 50 %), the approved exam diagnoses (ADR 090), the courses completed and
  their final grade. Grades are read by the gradebook's readers (ADR 045: a manager reads every grade), so the candidates
  and the awards are the office's managers' (or a unit role that reads them). An officer who may manage the unit but
  does not read the learner's grades (neither the learner, their guardian, a manager, nor a teacher of each of the
  learner's classes) is not given a verdict computed from an empty gradebook: the learner is `grades_unreadable` (a
  candidate not weighed, an award or a certificate skipped), never "not met"; a programme's degree audit the officer may
  not run is the same (phase-5 review S1-11). "The learner's classes" are every class they are or were enrolled in as a
  learner (their grades there still count), read for a whole page of learners at once
  (`inst.cred_learner_classes`, ids only, for any member; review 2 S1-R2-11: no longer two reads per learner, one of
  them the whole programme progress). Criteria of a course completed without a minimum grade read no grade. The
  degree audit itself (ADR 101) is run only by the learner, their guardian or a manager, who all read the grades.
- How it is awarded (`awardMode`): manual (a person awards learners who meet the criteria), review (a sweep holds who
  meets them for a person to confirm or decline), auto (the sweep issues). cred.award_micro awards, sweeps, confirms and
  declines; each award is kept (`inst.credential_awards`: held, issued, declined, with the criteria's results) and
  emits MicroCredentialAwarded; an issued one emits CredentialIssued. One open award per learner and micro-credential.
  An award is claimed before its credential is made: the award is written first (the database's unique open award
  decides between two officers at once; a confirmation or a decline is written at the revision read), and only the
  winner issues the credential and records it on the award in the same transaction; the loser's learner is skipped
  (`already_awarded`, `award_decided`) and nothing is issued for them (phase-5 review S1-07).
  The sweep runs on its own (the owner's "Automatic, with review"; phase-5 review S1-05): the worker sweeps every active
  micro-credential of an active tenant whose mode is review or auto once a day (`inst.micro_credentials.swept_at`,
  claimed by one replica with `inst.cred_sweep_claim`, checked hourly), and at once for the learners an event names — a
  grade recorded (GradeRecorded), an exam's diagnoses approved (ExamDiagnosisApproved), a course completed
  (StudentGraduated) — over the tenant's automatic ones (`inst.cred_sweep_micros`). Each sweep is cred.award_micro
  (action sweep) called as the person who defined the micro-credential last, so every rule of the operation holds (their
  membership and office, the switch, the grades they read, one open award); someone who may no longer award it sweeps
  nothing, and the refusal is in the audit log. The worker sweeps only with the API's signing keys
  (NOEMA_SIGNING_KEYS); without them it sweeps nothing and says so. The office may still sweep by hand.
- A school's learners are read a page at a time (phase-5 review S1-10): cred.list_micro's candidates and a sweep go
  through 100 learners per call, in the order they joined, and answer `next`, the cursor of the following page
  (`after`); the worker follows the pages. The counts of the list (issued, held for review) are counted by the store
  (`CredentialStore.microCounts`), not by reading every credential.

### Who and where

- The office (or a role that manages enrolments in the unit, as ADR 101) defines, awards, issues and revokes; a
  micro-credential moved to another unit needs the office of both (phase-5 review S1-15); every
  member reads the definitions; a holder, their guardian and the office read a holder's credentials (row-level security,
  TABLE_POLICIES). Words: i18n/inst-cred (`inst.cred.problem.<rule>`, `inst.cred.certificate.<word>`).
- The tenant's switch `credentials` (setting `credentials.enabled`) governs the nine signed-in operations; the public
  check and the public endpoints never read it.
- For life (phase-5 review S1-06): a holder's own credentials need neither a membership nor the switch. Row-level
  security alone (the holder's own rows) decides cred.verify_certificate `mine` (also one credential in full with
  `credentialId`: its signed credential, VC-JWT, EDC and the PDF made again), cred.offer_to_wallet for their own
  credential (the institution taken from the credential) and cred.get_credential_offer for their own offers; the day a
  PDF prints is the institution's, read from its public facts (`inst.cred_issuer`: name, time zone, country) when the
  holder can no longer read its settings. The office's actions stay behind the membership and the switch.
- Notifications `cred.issued` and `cred.revoked` tell the holder (e-mail by default), linking to
  `#/inst/grades/credentials/<id>`.
- Erasure: a holder's offers and awards go; a credential keeps its place in the status list, revoked (`withdrawn`) and
  emptied of the name and documents, so no copy stays valid and the place is never given again. Export: the person's
  credentials (without the JWT) and awards.

## Consequences

- Any verifier that implements eddsa-jcs-2022 or EdDSA VC-JWT checks our credentials with only the issuer's public
  document; tests/vc_verify.js does so with a verifier written from the specifications alone.
- RDF canonicalisation (eddsa-rdfc-2022) is not offered: JCS needs no JSON-LD processor; a verifier that wants RDFC
  gets the VC-JWT.
