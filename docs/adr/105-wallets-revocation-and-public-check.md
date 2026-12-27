# ADR 105 · Wallet offers over OID4VCI, revocation with a Bitstring Status List, and the public check page

* **Status:** accepted (2026-12-26); plan task C1-CRED of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, codes Η4–Η7; the
  design rows: a revocation visible within 5 minutes, the public page shows no personal data beyond what is necessary,
  an OID4VCI adapter); the owner's choices (mockups/phase5/CHOICES.md: the public check answer first, also "check any
  credential"; revoke from the credential, with a reason).
* **See:** ADR 102 (the Signer, the check address), 104 (the credentials).

## Decision

### Revocation: a Bitstring Status List

- **W3C Bitstring Status List v1.0** (Recommendation, 15 May 2025). Every credential has a `BitstringStatusListEntry`
  (`statusPurpose` revocation, `statusListIndex`, `statusListCredential`
  `NOEMA_API_PUBLIC_URL/cred/v1/status/<tenant>/<list>`). A list has 131,072 places (the spec's minimum, 16 KB); a place
  is drawn at random (the spec's advice against correlation) and never given twice (unique in the database), a new list
  opens when one is three quarters full. The place is taken by `inst.cred_take_place` in the issuing transaction: it
  counts every credential and transcript of the institution whoever asks (row-level security would hide another unit's,
  so a unit's office could not see a list was full). The drawn place is held by an advisory lock of that one place to
  the end of the transaction: another issue that draws it before this one is saved skips it, and once saved the row is
  seen, so two issues at once never take one place (phase-5 review S1-14), and no issue waits for another (review 2
  S1-R2-12: a sweep signing and printing a page of credentials no longer holds up every issue of the institution, as a
  lock of the whole institution did). Transcripts take their places from the same lists
  (ADR 102, review S1-09), and a list's bits are the credentials' and the transcripts'.
- GET of the list answers a `BitstringStatusListCredential` (`encodedList`: multibase base64url `u` of the GZIP of the
  bits, index 0 the left-most bit), secured with eddsa-jcs-2022 by the institution's key. It is made at most once a
  minute: `validFrom` the minute, `validUntil` five minutes later, `ttl` 60,000 ms, `Cache-Control: public, max-age=60`
  and CORS for every origin — so a revocation is everywhere within five minutes, and a cached list is never trusted
  longer than that.
- cred.revoke (the office; human oversight `approve` for agents) sets the bit for good, with a reason (issued in error,
  misconduct, replaced, withdrawn, other) and a note; a revocation is final (the database refuses another change of a
  revoked credential: only the revocation's columns are granted to the app, and a trigger refuses once revoked). The
  holder is told (`cred.revoked`). Event CredentialRevoked.

### Wallets: OID4VCI 1.0, pre-authorized code

- **OpenID for Verifiable Credential Issuance 1.0** (Final, 16 September 2025), pre-authorized code flow, without an
  authorisation server of its own: the issuer's metadata at
  `/.well-known/openid-credential-issuer/cred/v1/issuers/<tenant>` (credential and nonce endpoints, configurations
  `OpenBadgeCredential_ldp_vc` and `OpenBadgeCredential_jwt_vc_json`, proofs `jwt` with EdDSA or ES256, binding
  `did:jwk` and `did:key`), the authorisation server's metadata at `/.well-known/oauth-authorization-server/…` with
  `pre-authorized_grant_anonymous_access_supported`.
- cred.offer_to_wallet (the holder, or the office for them) makes an offer: a pre-authorized code (256 random bits) and
  a six-digit transaction code (each digit uniform: a random byte of 250 or more is drawn again, review S1-24), both
  kept only as their SHA-256, good for ten minutes; the app shows
  `openid-credential-offer://?credential_offer_uri=…/offers/<code>` as a QR code and the transaction code. The wallet
  fetches the Credential Offer, exchanges the code (with the transaction code; five wrong ones end the offer) at the
  token endpoint for an access token (five minutes), asks the nonce endpoint for a `c_nonce` (five minutes), and sends
  the credential request with a `jwt` proof (`typ` openid4vci-proof+jwt, its key in `jwk` or a `did:jwk`/`did:key` kid,
  `aud` the issuer, `iat`, the `nonce`). The credential endpoint answers `{credentials: [{credential}]}`: a copy bound
  to the proof's key (`credentialSubject.id` its DID), its own id, the same status entry, signed again. The code and the
  offer are used once (database state offered → token → issued); a code is taken only at the token endpoint of the
  institution whose offer it is (a code sent to another issuer's endpoint is neither used up nor counted, review S1-16),
  and an offer is only ever for its credential's holder (a trigger, review S1-18). The access token and the c_nonce are
  JWS of the tenant's key (no table); both name the issuer (`aud`) and are checked against it, so a nonce or a token of
  one institution is no good at another's even where institutions share the deployment-wide key `*` — tenants on that
  key are cryptographically alike, and the issuer URL in what is signed is what binds them (review S1-25);
  `invalid_proof`, `invalid_nonce`, `invalid_token`, `invalid_grant` as the spec names them. Events
  CredentialOfferedToWallet; cred.get_credential_offer shows where an offer stands.
- An offer is kept 30 days after it was redeemed or ran out (retention category `wallet_offers`, a tenant sets 1 to 365
  days; phase-5 review S1-19): it holds the wallet's key once taken, a DID that would recognise the wallet across
  issuers, and is needed only while a failed transfer may be looked into. The credential itself stays.

### The public check

- cred.public_verify needs no sign-in (an anonymous operation, a stranger's 1 MiB body): by the code (the QR), by the
  PDF (its code read from the file, and whether the file is the one issued), or by the credential's file (its JSON or
  VC-JWT: the issuer and status entry read from it). It also checks a transcript's code (`tr_…`, ADR 102): revoked, with
  the code of the transcript that replaces it, if one was named (`supersededBy`).
- The answer first: `valid`, `revoked` (when, why), `expired`, `not_found` or `invalid` (a signature that does not hold
  under the institution's published key, checked again each time). Then the institution, what it is for, the day issued
  and its validity — and of the holder only their **initials**; given a name, whether it matches. Nothing else of the
  learner; strangers read through 066's security-definer functions only.

## Consequences

- The public endpoints live in noema-api beside the LTI endpoints (`/cred/v1/…`, the two well-known prefixes); none
  reads the tenant's switch, so whatever was issued stays checkable when the switch is off.
- A wallet that knows only the authorization code flow cannot take an offer yet; a wallet that cannot use a transaction
  code gets an offer without one when the holder asks.
