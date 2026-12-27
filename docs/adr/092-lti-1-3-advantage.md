# ADR 092 · LTI 1.3 Advantage: launches, deep linking, grades and rosters from learning platforms

* **Status:** accepted (2026-12-26); plan task U1-LTI of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, code Λ1).
* **See:** ADR 010 (contexts: C20 integrations), 013 (outbox), 014 (row-level security, migrations), 016 and 039 (the
  switch `lti`), 021 (integrations through adapters), 045 (the gradebook), 073 (words per kind of institution), 079
  (S1-SSO: accounts through Supabase Auth's admin API, verified domains, a transport beside HTTP and MCP), 085 (a public
  endpoint of noema-api with its own words).
* **Specifications** (1EdTech, read on 1edtech.org / imsglobal.org on 2026-12-26): Learning Tools Interoperability Core
  Specification **1.3** (final); 1EdTech **Security Framework 1.0** (OIDC third-party initiated login, id_token, the
  client-credentials grant with a JWT bearer assertion, RFC 7523); LTI **Deep Linking 2.0**; LTI **Assignment and Grade
  Services 2.0**; LTI **Names and Role Provisioning Services 2.0**; the **LTI 1.3 Advantage certification guide** (the
  tool's tests: known bad payloads, valid launches, deep linking, AGS, NRPS). RFC 7517 (JWK), RFC 7519 (JWT), RFC 8288
  (Link).

## Decision

### Noema Academy is an LTI 1.3 tool; a tenant's owner registers each platform

- `integ.register_lti_platform` (an owner — changed by phase-5 review S1-13, 2026-12-27, from any manager; a person,
  never an agent or a service): the platform's issuer, our client id
  there, its OIDC authorisation endpoint, its OAuth 2.0 token endpoint (and the token audience when the platform names
  one), its JWKS, the deployment ids the tenant answers for (`inst.lti_platforms`, `inst.lti_deployments`;
  056_lti.sql). Every address is https. **One platform per issuer and client id across all tenants**
  (`issuer_taken`): a launch must find exactly one tenant. The answer carries what the platform's administrator types in:
  the login URL, the launch (= redirect = deep-linking) URL and the tool's JWKS URL, and whether the keys are set.
- **Only an owner, and the other owners are told** (phase-5 review S1-13). A platform's issuer and JWKS are whatever the
  registering person typed, and its launches sign people in, so an admin who is not an owner registers none
  (`auth.forbidden`, reason `not_owner`; the row rules of `lti_platforms` and `lti_deployments` say the same), and every
  other active owner of the tenant gets a notification of the new kind `integ.lti_platform` (by e-mail by default:
  params `platformId`, `change` registered or changed; it opens the institution's learning platforms).
- **The registering manager is the one the launches act for.** The tool's work in the tenant — links of platform users to
  people, the course's class, enrolments — is done in their name, under the database's rules, as a roster sync acts for
  the manager who connected it (ADR 079). A platform whose manager no longer manages the tenant takes no launch
  (`registrar_gone`) until an owner registers it again; a registrar who stops being an owner stops its launches.

### The tool's keys

- `NOEMA_LTI_KEYS` (a secret, never in the repo): `kid:base64,…` of PKCS #8 RSA keys of at least 2048 bits
  (`node tools/lti-key.mjs [kid]` makes one). The first key signs; every key is published at `/lti/v1/jwks`. Rotation:
  add the new key second, wait until the platforms have read the JWKS again, move it first, drop the old one later.
- They sign three things: the login's **state**, the **deep-linking response**, the **client assertions** of the token
  grant. RS256 only, WebCrypto, no dependency.
- Unset: a production server takes no launch (`keys_unset`, the warning `lti_keys_unset`); a development server makes a
  key for the process at first use (`lti_keys_ephemeral`); the worker sends no score until it has them.

### The wire: login, launch, JWKS, deep-link return (noema-api, beside HTTP and MCP)

Like SCIM and the calendar feeds, a platform and a browser speak LTI, not the registry's envelope: `/lti/v1/*` on
noema-api (src/features/integrations/application/lti/endpoints.ts).

- **Login** (`GET|POST /lti/v1/login`, Security Framework §5.1.1): `iss`, `login_hint`, `target_link_uri` required;
  `client_id` optional (then the issuer's only active platform); a named `lti_deployment_id` must be one of the tenant's;
  `target_link_uri` must be our launch URL. The browser goes on (302) to the platform's authorisation endpoint with
  `scope=openid`, `response_type=id_token`, `response_mode=form_post`, `prompt=none`, `client_id`, `redirect_uri`,
  `login_hint`, `lti_message_hint`, `state` and a fresh `nonce`. The logins are counted per registered platform, never
  per address (3,000 a minute per process; past it the launch page `busy`, 429), so a lecture hall behind one campus
  address gets in (phase-5 review 2 S1-R2-02, docs/adr/029 "Public endpoints").
- **Stateless state, bound to the browser.** Nothing is stored at login: the state is a JWT signed by the tool's key
  (the platform, its issuer and client id, the nonce, the SHA-256 of a cookie value, 10 minutes). The cookie
  `noema_lti_<id>` (HttpOnly, Secure, SameSite=None, Path=/lti/v1/launch, 10 minutes) carries the value: a launch posted
  from another browser is refused (`browser`), which defeats login CSRF.
  **Third-party cookies blocked (phase-5 review S1-04, 2026-12-27):** the cookie is `Partitioned` (CHIPS): the login
  and the launch both run under the platform's site, so it comes back in the platform's iframe in Chrome, Edge and
  Firefox. Where it still does not (Safari), the tool speaks LTI's **client-side OIDC login** (1EdTech "LTI OIDC Login
  with LTI Client Side postMessages" 1.0): a login with `lti_storage_target` answers a small page (CSP nonce) that puts
  the cookie's value into the platform's storage frame (`lti.put_data`, addressed only to the origin of the platform's
  OIDC authorisation endpoint, whose answers alone are read), then goes on to the platform; the state notes the frame.
  A launch whose cookie did not come back answers a page that reads the value (`lti.get_data`) and posts the launch again
  to our launch URL with it (`lti_storage_value`, CSP `form-action` our origin); its SHA-256 must equal the state's
  binding as the cookie's would. An empty or wrong value is refused (`browser`), never asked for again.
- **Launch** (`POST /lti/v1/launch`): the state checked (signature, time, cookie); the id_token's header (RS256 only, a
  `kid` required) and signature against the platform's JWKS (cached 10 minutes; read again on an unknown kid at most every
  30 s); then its claims (src/features/integrations/domain/lti/launch.ts): `iss` the platform's, `aud` holding our client
  id, `azp` ours when several audiences or present, `exp` not past and `iat` neither in the future nor older than
  10 minutes (60 s leeway), the `nonce` the state's, `message_type` LtiResourceLinkRequest or LtiDeepLinkingRequest,
  `version` 1.3.0, a `deployment_id` the tenant answers for, `roles` a list (it may be empty), `sub`, a resource link id
  for a resource link launch, `target_link_uri`, and for deep linking an https `deep_link_return_url` and
  `accept_types`. Each broken rule is refused on a page in the person's language (`inst.lti.launch.<rule>`), one rule for
  each known bad payload of the certification. The launch is then kept (`inst.lti_launches`, unique per platform and
  nonce: **a replay is refused**) for 10 minutes with the canonical `LaunchFacts`, never the token.
- **Who the person is (S1-SSO).** The platform's user (`sub`) is linked once to a person (`inst.lti_users`). The first
  time, an account is made through Supabase Auth's admin API: with the token's address **only when its domain is one the
  tenant proved** (`tx.sso.routeDomain`), so the account is the one the school's sign-in uses; otherwise with an address
  of its own, `lti-<sha256(platform|sub)>@no-mail.noema.invalid` — a platform can never take over an account elsewhere by
  naming its address.
- **Account linking trust (changed by phase-5 review S1-13, 2026-12-27).** A platform is whatever its owner typed, so a
  token's address on the proved domain stands for an existing account only when that account is no one else's to
  protect: one made by this launch, one an LTI launch of this tenant made before (Supabase's `app_metadata.noema_origin`
  = `lti:<tenant>`, set when the account is made), or one whose every identity is the tenant's own SSO for that domain
  (`sso:<provider id>` of its SAML connection, `google` or `azure` of its Google or Microsoft connection). An account with
  a password or another sign-in (a person's own account on the institution's address) is never handed to a platform: the
  person gets the tenant's own account for that platform and subject (the `no-mail` address above), and the two accounts
  stay apart (linking them by the person's own sign-in is left to a later screen). `AuthAdmin.ensureAccount` takes the
  origin and answers the account's origin and identities' providers. **An account a launch made stays linkable only
  while it signs in no other way** (phase-5 review 2 S1-R2-10): its origin `lti:<tenant>` and every identity either the
  address it was made with (`email`) or the tenant's own SSO; once its person adds a sign-in of their own (Supabase links
  a Google or Microsoft identity of that verified address to it), it is theirs, and a platform's later subject with that
  address gets the tenant's own `no-mail` account instead. A password set on the `email` identity cannot be told apart
  through GoTrue's admin API; the address is on a domain the tenant proved (it receives that address's mail), so this
  gives a platform no more than the tenant's mail already does. The person becomes a member with the role the launch's roles map to (within the tenant's member
  limit, `too_many_members`).
- **Roles** (changed by phase-5 review S1-02, 2026-12-27). Instructor of the context and its sub-roles
  (TeachingAssistant among them; also their short names) teach; Learner of the context learns, and so do an unknown role,
  no role and an institution role. **Mentor** (LIS v2's role for someone who follows a learner: a parent or guardian, an
  advisor, an auditor; Canvas sends its *Observer* enrolment as `membership#Mentor`), **ContentDeveloper** and
  **Administrator** of the context have **no place in the class**: the launch is refused (`role_not_in_class`, a page
  that sends a parent to the family area) and the class-list sync never joins them (a listed mentor who was given a
  role before leaves; `integ.lti_members` shows their role as `none`). A guardian follows a child only through the
  tenant's own guardian relation (`guardian_of`), never as the class's staff. When the roles conflict the least
  privileged reading wins: Learner over Instructor (Learner + Mentor learns). **Nobody becomes a manager through LTI.**
- **A role lowered on the platform is lowered here** (phase-5 review 2 S1-R2-09). The class-list sync ends an
  enrolment of a person the platform lists as Active with another role (a teaching assistant made a learner leaves as a
  teacher and joins as a learner; the plan shows both, and its digest covers them), and a learner's launch ends that
  person's running teacher enrolment in the class (their signed launch is the platform's word); both with the line of
  history `roster_sync` sealed with the records' key (no key: `no_key`). The tenant membership's roles are not
  narrowed (they are the tenant's, not the course's); what a teacher reads and grades follows the class enrolment.
- **Signed in.** The browser goes on (303) to `<NOEMA_SITE_URL>/#/lti?tenant=…&launch=…&access_token=…&refresh_token=…&
  expires_at=…&token_type=bearer`, a Supabase session of that person made by the admin API (as children's cards are,
  ADR 079). The tokens travel in the fragment, never sent to a server; the app (UI-5) stores them and calls
  `integ.lti_launch`.
- **JWKS** (`GET /lti/v1/jwks`): the public keys only (kty, kid, alg RS256, use sig, n, e).
- **Deep-link return** (`POST /lti/v1/deep-link-return`): the app posts the signed response here; the page posts it on
  (auto-submitted form, field `JWT`, CSP `form-action` that origin only) to the `deep_link_return_url` the **signed
  response itself** names (our claim `https://noema-academy.com/lti/deep_link_return_url`), never to an address the
  caller gives. A JWT the tool did not sign, or that expired, goes nowhere.

### The operations (registry, context C20; the person's own)

- `integ.lti_launch` — the signed-in person takes their launch, once and within 10 minutes (`launch_used`,
  `launch_expired`): the course (`context`) is linked to a class of the tenant (`inst.lti_contexts`), made the first time
  with the course's title as a roster's class is; the person is enrolled with the mapped role; the course's NRPS and AGS
  endpoints are noted; a launch of our deep-linked assignment (`custom.noema_target = assignment:<id>`, a published
  assignment of that class) opens it and keeps the platform's line item for it. The answer says where to go (`class`,
  `assignment` or `home` when there is no context), the deep-linking settings and the platform's return URL.
  **Concurrency (phase-5 review S1-03, 2026-12-27):** the launch is taken (compare-and-swap) before anything is written,
  so a second take writes nothing; a course's launches and class-list syncs wait for each other on a transaction-scoped
  advisory lock of the course (`lockContext`), and the course's link is the arbiter (`insert … on conflict do nothing`):
  only the launch that links a new course makes its class, the others use that class, and one person is enrolled once
  however many launches they fire. A launch changes only the course's services (`updateContext`, the fields it names),
  never its class, its sync setting or its log; the sync setting has its own update and each sync's log entry is put
  first in one statement (`logRoster`), so neither is lost beside a launch. Tested on PostgreSQL in
  `tests/lti_conformance.js` (nine launches at once into a new course).
- **A service the platform no longer offers goes** (phase-5 review 2 S1-R2-14). A teacher's launch carries every
  service the platform offers the course, so it sets the course's class-list URL, line-items URL and AGS scopes to what
  it carries, clearing one that is absent (`updateContext` with `null` / no scopes; a field left out stays); the
  class-list sync and the score passback then stop calling a service that is gone. A learner's launch only adds or
  updates (a platform may give learners fewer services).
- `integ.lti_deep_link` — a teacher answers an LtiDeepLinkingRequest (`not_deep_linking`, `not_instructor`,
  `already_answered`) within an hour with the class or published assignments of the launch's class (`not_in_class`),
  each an `ltiResourceLink` to our launch URL with `custom.noema_target`; an assignment may ask the platform for a
  gradebook column (`lineItem`: scoreMaximum = its points, resourceId = its id, tag `noema`). The response JWT
  (Deep Linking 2.0 §4.5): `iss` our client id, `aud` the platform, `iat`, `exp` (+5 min), `nonce`, `azp`,
  `message_type` LtiDeepLinkingResponse, `version`, `deployment_id`, `content_items`, the request's `data` echoed.
- `integ.lti_post_score` — a class's teacher or a manager queues an assignment's **released grades**: each learner's
  latest gradebook entry for it (corrections replace), only for learners linked to the course's platform (`no_grades`);
  the class must be linked to a course (`not_linked`); the line item is the platform's from the resource link, else one
  the worker finds by resource id or makes through the course's line items service (`no_line_item_service`). **Scores
  leave only on this explicit request**, never by themselves.
- `integ.lti_members` — a class's teacher or a manager reads the course's roster on the platform (NRPS 2.0) page after
  page (Link rel="next", same origin only, at most 20 pages, 5000 members), with who is linked and enrolled here.
- Every command emits its event (`LtiPlatformRegistered`, `LtiLaunched`, `LtiDeepLinkCreated`, `ScorePosted`; ids and
  counts only) and is audited; an agent or a service is refused (`not_a_person`); the tenant's switch `lti` (settings
  `lti.enabled`) governs the operations, the login, the launch and the worker; off, the data stays.

### The platform's services: an anti-corruption layer and an Abstract Factory

- `LtiAdvantage.forPlatform(p)` (src/adapters/lti/advantage.ts) gives one platform's services: its launches' id_token
  check, its OAuth 2.0 tokens (client_credentials + JWT bearer assertion signed by the tool: `iss` = `sub` = client id,
  `aud` the token endpoint or the platform's token audience, `jti`, 5 minutes; tokens kept per platform, revision and
  scopes until a minute before they end; a 401 drops them and tries once more), AGS (line items GET/POST with their media
  types, scores POSTed to `<lineitem>/scores` as `application/vnd.ims.lis.v1.score+json` with `activityProgress`
  Completed and `gradingProgress` FullyGraded) and NRPS (`application/vnd.ims.lti-nrps.v2.membershipcontainer+json`).
  Platform JSON never reaches a domain: the domain turns claims into `LaunchFacts`, the adapter answers in the port's
  shapes. All of it over the server's pinned fetch (public addresses only).
- **An outbox of grades with retry** (`inst.lti_scores`): the worker (`noema.worker.lti_scores`, every minute) claims due
  scores (`inst.lti_score_claim`, security definer, the worker's alone), sends each and notes what became of it
  (`inst.lti_score_finish`): sent; pending again after 1, 5, 15, 60 minutes, 3, 6, 12 hours when the platform does not
  answer (5xx, 408, 429, no answer), failed for good after 8 tries or at once when it refuses (another 4xx), with the
  HTTP status kept. A score is the grade's fraction × the line item's maximum.
- A score sent or failed is kept a year (retention category `lti_scores`, a tenant sets 30 days to 5 years; phase-5
  review S1-19), while a teacher may check it arrived; the grade itself stays in the gradebook.
- One slow platform holds up no other (phase-5 review S1-12): a run claims at most 10 scores of one platform
  (`LTI_LIMITS.scoresPerPlatform`; a score takes up to four calls of 15 s, so a platform's share ends well inside the
  10 minutes after which a claim is taken again, and a platform's backlog does not fill the run), sends each platform's
  share apart (2 at a time, 8 platforms at a time), and a platform that does not answer opens its breaker for the run:
  its scores not tried yet go back untried (`inst.lti_score_release`: pending again a minute later, the try not
  counted, so a stalled platform does not use up a score's 8 tries).
- A platform that answers is not held to one share a run (phase-5 review 2 S1-R2-08: one share of 10 a minute held a
  university's one LMS to 600 grades an hour, and a release to 1,500 students took 2.5 hours to reach its gradebook):
  after each share it is claimed again (`inst.lti_score_claim(…, p_platform)`, that platform's only), share after
  share, until none is due or the run has gone on 45 s (`LTI_LIMITS.scoreRunMs`); a share claimed by then ends long
  before the 10 minutes after which a claim is taken again. The breaker, the per-platform concurrency and the bounded
  first claim stay.

### Storage and rules

- 056_lti.sql: the seven tables with row-level security (TABLE_POLICIES): platforms are read by the tenant's staff and
  kept by its managers in their own name; deployments, links, contexts and launches are the managers' (a person reads
  their own link and launch; a class's teachers read its course link and line items and queue its scores); nobody yet
  finds an active platform by issuer and client id only through `inst.lti_platform_find`.
- Erasure: a person's links, launches and queued scores are deleted; their name as the one who registered a platform or
  queued a score is anonymised. Export: their platform links (`lti_accounts`).

## Consequences

- A school's LMS launches Noema Academy into a class with the right people in it, a teacher places classes and
  assignments in the LMS through deep linking, grades go back to the LMS gradebook when the teacher says so, and the
  course roster can be compared — all through the 1EdTech wire formats, checked against a fake platform by
  tests/lti_conformance.js (the certification's bad payloads, valid launches, deep linking, AGS, NRPS).
- Launches in an iframe need the platform's browser to send back the partitioned cookie, or the platform to offer its
  client-side storage (`lti_storage_target`: Moodle 4.x, Canvas); a browser that blocks both on a platform that offers
  no storage is refused with a page that says to open the link in a new window (review S1-04).
- The app's route `#/lti` (UI-5) takes the session and the launch from the fragment; until then a launch ends signed in
  on the app's home.
- Scores carry no comment and no per-question results; a learner's grade goes to the platform only for a learner who
  came from it.
