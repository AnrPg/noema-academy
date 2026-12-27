# ADR 079 · A school's single sign-on, children's cards and rosters that keep in sync

* **Status:** accepted (2026-12-26); plan task S1-SSO of phase 4 (docs/plan/INSTITUTIONS_PLAN.md).
* **See:** ADR 006 (Supabase behind ports), 014 (tenants and row-level security), 015 (authorisation), 016 and 039 (feature
  switches per tenant), 021 (an anti-corruption layer per outside standard), 023 (the audit log), 031 (sign in with
  Google), 075 (a school's units: new classes go into its tree), 076 (an own domain proved by a DNS record).
* **The owner's decisions (2026-12-25):** every sign-in kind and every roster source now — Google, Microsoft (Entra ID),
  SAML 2.0, OpenID Connect, SCIM 2.0 provisioning; a picture code and a printable QR card per child; a school's own CSV,
  OneRoster 1.2 as CSV files and over REST, Google Classroom, Microsoft School Data Sync, as sources that keep in sync.
  The screens come with UI-4.

## Context

A school does not type its learners in one by one, and its staff sign in with the school's own accounts. Young children
have no e-mail address and cannot keep a password. Phase 2 gave a tenant memberships, invitations and Supabase Auth
(GoTrue) for every sign-in, with Google as its one outside provider (ADR 031). An import must be safe to run again and
again: a school exports its roster every night, and the same file must change nothing the second time.

## Decision

### Sign-in connections (C1)

- A school keeps up to 10 **connections** (`iam.configure_sso`): `google`, `microsoft`, `saml` (its metadata address or
  document) or `oidc` (issuer, client id, and a client secret **sealed** with AES-GCM under `NOEMA_SECRETS_KEY`, never
  shown again). Each names up to 20 **e-mail domains** the school owns — never a public mail service — and the role a
  person it brings gets (learner, teacher or staff; never owner or admin).
- **A sealed secret goes only where it went** (phase-4 review S1-04). An OIDC connection given a new issuer drops its
  client secret unless one is given with it. A roster source whose OneRoster base or token address moves to another origin,
  or whose Microsoft directory changes, is refused (`secret_missing`) unless its secret is given again. The trigger
  `inst.secret_stays_put` (`045_sso_roster.sql`) refuses the same in the database.
- A domain is the school's once it is **proved**: the connection shows a DNS TXT record (`_noema-verify.<domain>`,
  `noema-verify=<token>`, as ADR 076's own domain), and `iam.test_sso` finds it. A proved domain belongs to one connection
  of all tenants (`inst.sso_domains`); another school that adds the same domain cannot prove it (rule `domain_taken`).
- `iam.test_sso` also checks that Supabase Auth has the provider switched on (`/settings`), reads SAML metadata (entity,
  an https sign-in address, the signing certificate and when it ends) or the OIDC discovery document (issuer, https
  endpoints), and registers a passed SAML connection with Supabase Auth's SSO admin API. Its checks are kept on the
  connection and named in the screens (`inst.sso.check.<code>`).
- **Before anyone signs in** the app asks `iam.find_sso` with the address typed: a proved domain of an active connection
  of a tenant whose switch `sso` is on names the provider (`google`, `azure`, `sso`, `oidc`); the app then goes to Supabase
  Auth as for Google (ADR 031). The sign-in itself is Supabase Auth's; Noema never sees a password or a provider's token.
- Supabase Auth's providers are the **operator's** to switch on (docs/API_SERVER.md): Google and Azure as external
  providers, SAML with `GOTRUE_SAML_ENABLED`, OpenID Connect as a custom provider named `oidc`. Until then `iam.test_sso`
  fails its check `provider_on` and says so; the school asks its IT or the Noema Academy team.

### SCIM 2.0 provisioning

- `iam.configure_sso` with `scim: issue` gives a **token once** (`nscim_…`; only its SHA-256 is kept, at most 2 live per
  connection) and makes the connection's roster source of kind `scim`; `scim: revoke` ends them.
- The identity provider calls `/scim/v2` (Users, Groups, ServiceProviderConfig, ResourceTypes, Schemas; filters
  `attribute eq "value"`; RFC 7643/7644) with the token. It is a **transport of its own**, not an operation of the
  registry: each change becomes a run of the source, planned and applied at once like any import (below) by the manager
  who issued the token; `active: false` or DELETE removes the person. A Group is a class.
- **One change after the other** (phase-4 review S1-05, S1-09, S1-10). A request's change is worked out on the map in
  force inside the unit of work that applies it, holding the source (`RosterStore.lockSource`: a transaction-level
  advisory lock), so requests an identity provider sends together go one after the other and none undoes another. The
  accounts it needs are made first, outside any unit of work. A change that met another one's (`plan_changed`, a stale
  revision) is answered 503 with Retry-After, which identity providers retry, never a 400 they would take as final. The run
  keeps the changes and not the roster (it is applied at once), only the entries a change touched are written, and a
  request that changes nothing leaves no run. A body is read within the API's budget of bytes and at most 1 MiB
  (`SCIM_MAX_BODY`, 413 past it). Each request is a server span of the transport `scim`; an answer of 500 or more is
  logged, and while the API drains SCIM takes no change (503 with Retry-After).
- An import's apply that a rule refuses half-way, or whose source moved on meanwhile (its revision), keeps nothing of the
  change: the unit of work rolls back (S1-05).

### Children's cards

- `iam.issue_child_credentials` gives the learners of a class (a teacher of the class or a manager) a **picture code** (4
  of 16 pictures in order by default, 3 to 6) and a **QR card** (a 128-bit secret) each, and the class a **sign-in page**
  with an 8-character code for its poster. Learners who have a card keep it. The name on a card is a first name and an
  initial: given, from the roster's names (`inst.roster_card_names`, the class's teacher or a manager), or the member's
  name. `iam.print_login_cards` gives them to print (the read is audited); `iam.reset_child_credential` rotates the
  pictures, the QR card or both (the version grows by one, the lock is lifted).
- The class's page (`iam.child_sign_in_page`, before anyone signs in) shows the names on the cards with a reference that
  changes with the version — never a person's id. `iam.child_sign_in` takes the card and the pictures, or the QR secret.
- **Rate limits:** five wrong codes in a row lock a card for 15 minutes, doubling each time up to a day; thirty wrong
  tries on a class's page within ten minutes pause the page for ten minutes. The check, the lock and the pause are one
  statement of the database (`inst.child_sign_in`), so no race lets a guess through.
- **Per client (phase-4 review S1-19):** each client's wrong tries are counted on their own as well, by a hash of the
  address they come from (`inst.child_sign_in_clients`, behind the trusted proxies of `NOEMA_PROXY_HOPS`). Within ten
  minutes one client may make four wrong codes on one card and 29 wrong tries on the page; then that client alone waits
  ten minutes, so one client never locks a card or pauses the class, and a classroom's other devices are not held by
  another address's guesses. Many addresses together still reach the card's lock and the page's pause: a teacher of the
  class or a manager lifts them in one action, `iam.reset_child_credential` with `what: unlock` (the same codes, the
  version unchanged, every client's count on the card cleared, the class's page resumed; `inst.child_sign_in_unlock`).
  A rotation does the same. A client's counts are swept once their window and wait are over (`sign_in_clients`). We do
  not require the QR card from outside a school's network: the server does not know a school's addresses.
- A sign-in that passes is answered with a **Supabase Auth session** for the child, made with the admin API (a one-time
  link redeemed at once): the session GoTrue itself issues and refreshes. A child without an address has an account
  under `<hash>@no-mail.noema.invalid` (a reserved name that receives no mail).

### Rosters (C20)

- A **source** (`integ.connect_roster_source`, up to 20): a school's own CSV, OneRoster 1.2 CSV files, OneRoster 1.2 REST
  (OAuth 2 client credentials), Google Classroom (a service account's key with domain-wide delegation), Microsoft School
  Data Sync (read through Microsoft Graph's education API with an Entra app). A remote source's secret is sealed; it may
  keep in sync every 1 to 168 hours, and apply by itself (`autoApply`). New classes go under a unit of the school's tree
  (ADR 075). Each standard has its **anti-corruption layer** in `src/adapters/roster/` (ADR 021): nothing of a format
  passes it; every source becomes the same canonical `Roster` (people, classes, enrolments, guardians, problems).
- **Preview → apply.** `integ.preview_roster_import` cleans the roster (one record per id, links only between records it
  has; a bad address, an unknown role, a dangling link are problems, not changes) and plans it against the
  **ExternalIdMap** (`inst.external_ids`: per source, kind and external id, our id and the values last applied). The plan
  — add, update (fields from → to), remove, restore — is kept as a **run** with its digest, and shown before anything
  changes. `integ.apply_roster_import` applies exactly the plan seen: it plans again and refuses when the digest differs
  (`plan_changed`), when the run is closed or older than a week, before the school signed its DPA (`no_dpa`), or past the
  tenant's members.
- **Idempotent.** Applying writes the map; the same roster planned again plans nothing, so a second import of the same
  data changes nothing (the gate `tests/roster_import.js`). A person is matched by the source's id, never by name;
  accounts are made (or found by address) through Supabase Auth's admin API before the unit of work, the memberships,
  classes, enrolments (with no invitation) and guardian relations in one unit of work with the map. A removal ends only
  what the source made (a membership it created, never the owner's), and a person back is restored.
- **Sync.** `integ.sync_roster` (and the worker every quarter of an hour for the sources due, as the manager who
  connected each) reads a remote source and plans it; a plan that would remove more than a tenth of what the source
  brought (or more than 50) is **held** for a person (`heldFor: removes_too_much`), whatever `autoApply` says.
  `integ.sync_oneroster` does the same with OneRoster CSV files uploaded. A source that does not answer keeps its last
  error; `integ.get_sync_status` shows each source, its last run, what waits and the next sync; `integ.get_import_report`
  a run's changes a page at a time.
- **A source that keeps failing does not hold up the others** (phase-4 review S1-03). `inst.roster_due` takes only the
  sources whose tenant has the switch `sso` on, whose connecting manager is still an active owner or admin and which no
  erasure is running on, the longest waiting first. Every failed sync is recorded by `inst.roster_failed` (callable only by
  the worker): its time and error, and one more failure in a row (`failures`); after `ROSTER_LIMITS.maxSyncFailures` (5)
  in a row the source pauses until a person syncs or connects it again, and a sync that succeeds sets the count back to 0.
- **A person the school took out stays out** (phase-4 review S1-06). When a person's data in the tenant is erased, or a
  manager ends their membership by hand (`iam.remove_member`), every source of the tenant forgets them: their entries
  go (the person, their enrolments, and their guardian links either way), and each person entry leaves a **suppressed**
  entry in its place, which holds `|` and the SHA-256 of the external id and nothing else (no internal id, person,
  values or label). A source that still lists them plans a **held** change (`action: held`, counted in `counts.held`)
  for the person, their enrolments and their guardian links instead of an add; a held change is never carried out, by an
  apply, a sync or a SCIM push, and SCIM answers 403. A manager readmits the person with
  `integ.readmit_roster_person` (the source and the external id the report shows), which drops the suppressed entry and
  emits `RosterPersonReadmitted`; the next import, sync or push of that source adds them like anyone new. A membership a
  source ends (a person it no longer lists) leaves no suppressed entry: the source brings them back when it lists them
  again. This replaces the rule that a source brings an erased person back as new at its next import.

### Everywhere

- The tenant's switch **`sso`** (default on; `sso.enabled` per platform and tenant, off only) governs all of it: off, the
  operations are refused with `switched_off`, a domain routes nowhere, a class's page is not found, SCIM answers 401; the
  data stays.
- Every command emits its event (`SsoConfigured`, `SsoTested`, `ChildCredentialsIssued`, `ChildCredentialReset`,
  `ChildSignedIn`, `RosterSourceConnected`, `RosterPreviewed`, `RosterImported`, `RosterSynced`, `OneRosterSynced`) with
  ids and counts only — never a name, an address or a secret — and is audited.
- Row-level security from `TABLE_POLICIES`: connections, tokens, sources, runs, changes and the map are the managers'; a
  class's cards its teachers' and the managers'; the questions asked before anyone signs in are `security definer`
  functions that answer only what the page needs.
- **Erasure and export:** a person's cards, the map's entries and planned changes about them go, open previews of the
  tenant are discarded (they hold a whole roster); what they made stays, anonymised. Their cards (without the code or the
  secret) and what the sources said about them are part of their export. A source that still lists an erased person
  brings them back as new at its next import: the school removes them at the source.
- **Retention** (phase-4 review S1-08). A preview past its week (`ROSTER_LIMITS.previewMs`) is discarded and keeps no
  roster; a run that no longer waits goes with its changes, and a map entry the source removed goes, after the retention
  category `roster_runs` (default 90 days, 30 to 365); a suppressed entry stays, since it holds nothing but a hash. A
  child's sign-in card goes 30 days after its membership ended.

## Consequences

- No screen yet: UI-4 draws the setup (two tabs, with the children's cards as a class's grid), the import with its preview
  and sources that keep in sync, from these operations.
- A roster-imported person's display name stays theirs to set (028's rule): the names a source gives live in the map, for
  the cards and the reports.
- A class's title is not renamed when its source renames it (the map records the new title).
- The SCIM endpoint and the children's sign-in are open to callers with no token; the token, the page's limits and the
  card's lock guard them, and the server's anonymous body limit applies.

## Phase-4 review, round 2 (2026-12-27)

- **A card and a class's page are held for everyone only by several clients (review S1-R2-03).** One client's tries were
  still enough, at about one try per lock: once its own wait ended, a single wrong code was the card's fifth in a row.
  Now each client keeps its own budget (4 wrong codes on a card, 29 wrong tries on the page, then it alone waits ten
  minutes and its tries stop counting), a card locks for everyone only when 3 different clients got its code wrong within
  ten minutes, and the page pauses for everyone only after 30 wrong tries in ten minutes from at least 5 different
  clients. A lock lasts 15 minutes, twice as long with each lock in a row, up to a day; a sign-in or a teacher's unlock
  starts the count again (`child_credentials.failures` now counts the card's locks in a row). The rate limits above
  ("five wrong codes in a row lock a card", "thirty wrong tries … pause the page") are replaced by these.
- When a card locks or the page pauses for everyone, the class's teachers are told (notification `sso.sign_in_held`,
  in the app only by default), so they can let the child in at once with `what: unlock`.
- A client is the address the API sees (docs/API_SERVER.md, `NOEMA_PROXY_HOPS`), an IPv6 address counted by its /64, so
  a device cannot step through the addresses of its own network to get a fresh budget.
- **A roster source never stalls or pauses silently (review S1-R2-04).** A scheduled source whose manager is no longer
  an active manager (or is being erased) is marked `manager_left` once, the tenant's managers are told (notification
  `roster.attention`, reason `manager_left`) and the screen shows no next sync; any manager's change makes it theirs and
  clears the mark. A failed try is kept as `lastTriedAt`, apart from `lastSyncAt` (the last sync that went through). Each
  failure in a row doubles the wait before the next try, up to a day (never less than the source's own period), so a
  passing outage of an identity provider costs a few tries, not the source; at five failures in a row it pauses with
  `pausedBy: failures`, apart from a manager's pause (`pausedBy: manager`). The managers are told at the first failure in
  a row (`failing`) and at the pause (`paused`).
- **A person the school took out stays out of every source, and not for ever (review S1-R2-06).** The suppressed
  entries above were per source and kept for ever: a source connected after the erasure or the removal (a school moving
  from CSV to OneRoster or SCIM) had none and planned an add, and the account came back by its address; and the entry was
  an unsalted SHA-256 of an often guessable student number, so pseudonymous data, not "nothing but a hash". Now the
  sources keep nothing of such a person: the tenant keeps a **suppression list** (`inst.roster_suppressions`), whose keys
  are HMAC-SHA-256 under the tenant's own random 32-byte salt (`inst.roster_salts`, read by definer functions alone):
  `e:` of each address a source or their account gave them (lower-case, trimmed), `s:` of each source's id for them
  (`<source id>|<external id>`), all of one person under one random subject. Every source's plan asks the list
  (`RosterStore.held`, `inst.roster_held`, as a manager) for the people it brings, by its own id or their address, so a
  source connected later holds them as well; the source's id then joins their subject, and readmitting them by it (the id
  the report shows) takes the whole subject off the list. A person found stays on the list
  `ROSTER_LIMITS.suppressionDays` (180) more; a key no source met for that long goes with the retention sweep
  (`roster_suppressions`). A person with no address whom only a source's own ids named (a young child) is held by those
  sources alone: another source's records cannot be told to be theirs. The suppressed map entry (`state: suppressed`)
  is gone; the sentences above about it, and "a suppressed entry stays, since it holds nothing but a hash", are replaced
  by this.
- **The secrets' key has a ring (review S1-R2-09).** `NOEMA_SECRETS_KEY` was one key: a leak could only be met by every
  school entering its credentials again, and the LRS's pseudonym key not at all without changing every learner's
  pseudonym. Now it is a ring like `NOEMA_RECORD_KEYS` (`id:base64,…`; one plain key is the key `v1`): the first key
  seals (`v2.<id>.…`, or `v1.…` when it is `v1`), every key opens what it sealed, and `tools/reseal_records.mjs` seals
  again, with the first key, roster sources' secrets, OIDC client secrets (`settings.secretSealed`), LRS credentials and
  pseudonym keys (their value unchanged), counting what each key id seals; a key leaves the ring once it seals nothing.
  `roster_sources.secret_sealed` takes `v1.` and `v2.` values.
- **A SCIM change plans on what it touches (review S1-R2-12, S1-09).** Each request read the whole map, built the whole
  roster from it and planned it, twice (once for the accounts, once holding the source): a request's work grew with the
  school, not with the change. Now a request names what it can touch (`namedBy`: a User's ids, userName and addresses; a
  Group's id and every member its body names), and `RosterStore.mapSlice` gives the part of the map they touch, closed:
  those people with every enrolment and guardian link of theirs, those classes with every enrolment of theirs, and the
  entries of the classes and people these name. The change, its plan and the map after it cover that part only, so an
  entry outside it is never removed; an address or an id another user has is still found (409). The whole map's size
  still keeps `ROSTER_LIMITS` (`RosterStore.mapSize`, read only when the change adds). Indexes on a person's address and
  on an enrolment's and a link's two sides (045) serve the query. One resource read (GET by id) reads its part too;
  a list still reads the whole map. A file or OneRoster source keeps the whole-roster plan: it sends the whole roster.
  A run's `unchanged` count is then of that part.

### Screens of review round 2 (integration)

- **The import says what a source needs.** The import screen (`#/inst/school/import`) shows, on each source, the state the
  notification `roster.attention` tells: no manager (the one who connected it left), paused after failures, paused by a
  manager, or failing (the failures in a row and the next try), each in plain words instead of a bare failure. A source
  without a manager has "Take it over" and a paused one "Resume": both send `integ.connect_roster_source` with its
  revision and `status: active`, which makes the caller its manager and counts failures from zero.
- **A teacher reaches the children's cards.** The sign-in screen (`#/inst/school/sign-in`) opens to teachers with the
  children's cards tab alone (single sign-on stays the managers'); `?tab=cards&class=…` opens a class's cards, and the
  notification `sso.sign_in_held` links there, so the teacher told of a locked card can let the child in again.
