# ADR 054 · The institution screens: one area behind a flag, a typed client of noema-api, a registry of screens

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan UI-2 (PR 19, part 1: the foundation).
* **Superseded in part by:** ADR 073 (the spaces: the tab Institutions, the area's own bar and its bar at the foot).
* **See:** ADR 017 (the API in the cluster), 029 (noema-api), 011 (the operation registry and its SDK), 014–016 (tenancy,
  authorisation, the settings registry), 026 (error codes) and every ADR from 033 to 051 whose screens "come in UI-2";
  docs/handoff/ui2-screens.md (how a screen is added), docs/UI_MAP.md "Institutions area".

## Context

Phase 2 built the institutions on the server: tenants and memberships, classes, assignments and feedback, tutoring, the
gradebook, the pending-work board, dashboards, the class picture, content quality, organisation settings — each an
operation of the registry served by noema-api (`GET /v1/<area>/<verb>?input=…` for a query, `POST` for a command, signed
with the Supabase session). The owner decided (Δ9) that **all** their screens come in UI-2, behind the setting
`institutions.enabled`, served with the app from the owner's cluster (staging API `https://api-staging.noema-academy.com`).
Five areas of screens are to be written in parallel, so the area itself, the way it calls the server and the way a screen
joins it must be fixed first, with as little shared code to edit as possible. The start path has no room: `build/app.js`
is at its 640 KB budget and `build/ui.js` within 3 KB of its 472 KB.

## Decision

- **The client.** The app calls noema-api through the generated SDK (`createClient(transport)`: one typed method per
  operation, ADR 011). `npm run contracts` (tools/contracts.mjs, so before every typecheck, lint, unit test and build)
  also writes it into `src/contracts/generated/ops-sdk.ts` (git-ignored, tools/gen/sdk-src.mjs) with `OPERATION_KINDS`
  (query, command or job per operation), so `src/` can import it.
- **The transport** is an adapter, `src/adapters/http-ops/transport.ts` (it imports no feature): a query is a GET with its
  input, kept in memory with its ETag per token (`If-None-Match`, a 304 answers from the copy); a command or a job is a
  POST with an `Idempotency-Key` — the caller's, or a new UUID kept for every retry of that call, so it runs once;
  no answer, 429, 502, 503 and 504 are retried twice (Retry-After or a short back-off); every call carries
  `Authorization: Bearer <the Supabase access token>` (`NoemaCloud.token()`, refreshed when it is about to expire) and
  `Accept-Language`; a problem (RFC 9457) becomes a `NoemaError` with the server's code and params (`fromProblem`), no
  answer `dependency.unavailable`. The screens show an error with `errorText()`: the area's own words for the server's
  codes (`inst.err.<code>`), then the app's (`err.<code>`, docs/i18n.md §6), then a general sentence — never the
  server's English. No new error code.
- **The base URL** is runtime configuration, like `siteUrl`: `apiUrl` in config.js, which noema-web writes into
  /config.js from `NOEMA_API_URL` (src/composition/web-node.ts), so one image serves staging and production.
- **The flag.** `institutions.enabled` is in the settings registry (levels platform and tenant, default off). Its platform
  value is the site's `institutions` in config.js (noema-web: `NOEMA_INSTITUTIONS=on`); its tenant value is the tenant's
  own `enabled` switch (ADR 014). The app reads it in one place, the door `src/composition/inst-door.ts` in build/ui.js.
  Off: no tab, no page (an address `#/inst…` opens Today), the area's code is never loaded — no trace of it.
- **The area** lives at `#/inst` and below (`#/inst/<area>/…`), a page of the frame (NoemaShell.registerPage) with a tab
  of its own before Progress (line icon `school`, NoemaShell.registerTab). Its code is the lazy piece **build/inst.js**
  (tools/esbuild.mjs, kind `lazy` on build/ui.js's Lit and kit, budget 256 KB), loaded the first time the page opens;
  build/ui.js holds only the door (about 2 KB). The kit's components are shared with it (src/composition/ui-shared.ts).
- **Tenant and roles.** The area reads the person's memberships (`iam.list_my_memberships`), shows a switcher when there
  are several, and picks the tenant this account chose last on this device (localStorage `noema-inst:tenant:<person>`),
  else the server's active one, else the first. A switch is remembered, told to the server (`iam.switch_membership`) and
  gives every screen a new context, so their data loads again. What a screen and a nav entry show is decided by the
  person's roles in that tenant; the server still checks every operation (ADR 015).
- **The registry.** A screen is an entry `InstScreenDef` (src/ui/screens/inst/registry.ts): id `<area>.<name>`, area, a
  path under `#/inst/` (`:param`, `:optional?`, `*rest`), a custom element `noema-inst-…` (an `InstScreen`: light DOM,
  with `ctx` — the typed client, the tenant and roles, the person, the route's params and query, `can()`, `href()`,
  `go()`, `toast()`), the i18n key of its title, the roles that see it, an optional nav entry (label key, line icon,
  order, one-line `sub`) and an optional parent (crumbs, ←). Each area has **one module of its own** that exports its
  list — `src/features/tutoring/ui/inst.ts` (tutor), `classroom` (class), `assignments` (assign), `gradebook` (grades),
  `org` (admin) — and `src/composition/inst-screens.ts` lists the six modules once (the home is the area's own). A new
  screen edits only its area's module: no shared file.
- **Words.** The area's frame speaks through the i18n component `inst` (`inst.*`); each area has its own component,
  `inst-tutor`, `inst-class`, `inst-assign`, `inst-grades`, `inst-admin` (key prefixes `inst.tutor.` … `inst.admin.`),
  so parallel work never edits one catalog. English is `en.arb`; Claude's drafts for el, ru, de and fr are
  `drafts/<locale>.arb` (docs/i18n.md §5.1), every key in all five.
- **Shared states.** `src/ui/screens/inst/kit.ts`: `InstScreen`, `InstLoad` (a screen's data from its context: loading,
  error with Try again, empty, ready; again on another tenant), `instLoading`, `instError`, `instEmpty`, `errorText`, and
  the area's common classes (`INST_CSS`: pale, tokens only, everything wraps, 44 px targets).
- **Without a server.** `src/composition/inst-fake.ts` runs noema-api itself in the process (createApi with the memory
  adapters, the real bus and handlers) behind the app's real HTTP transport, and `seedDemoSchool()` builds one demo every
  screen test starts from (an owner, a teacher, six learners in a class, a guardian, a published assignment with two
  hand-ins, a gradebook with grades, and the teacher's own tutoring practice with a client and a booking). Unit tests
  mount a screen with `mountInstScreen()` (src/composition/inst-test-kit.ts); browser tests route the page's calls to the
  fake (tests/inst_harness.js). The gate is tests/inst_shell.js.

## Consequences

- The five areas' screens are written in parallel, each in its own module, catalog and tests; none edits the area, the
  registry list, the door or another area's catalog.
- The app's calls and the published contract cannot drift: the client is generated from the same registry as the
  server's routes, and the tests run the real server behind the real transport.
- Nothing of the institutions reaches a learner whose site has the flag off, and no byte of it is on the start path.
- The ETag copies are in memory only (no personal data kept on the device beyond the remembered tenant id).
- When the app becomes an ES module (phase 3), build/inst.js becomes a real chunk without a change in src/.
- A sixth area, `notify` (`src/features/communication/ui/inst.ts`, `i18n/inst-notify`, nav order 60–69), joined in UI-2:
  `INST_AREAS` names it. A nav entry may carry a badge (`InstNavBadge`: a count read when the tenant is chosen and again
  when a screen dispatches `noema-inst-badges`, hidden at 0, with words for screen readers); the notifications use it
  for the number unread.
- The screens show and sign the DPA version the server names (`audit.get_dpa` `currentVersion`, the version in force of
  src/contracts/consent.ts and docs/compliance/DPA.md); the consent texts they show carry the same date
  (`<purpose>@<date>`, src/features/org/ui/inst-consent.ts), so a new compliance text needs no change in the screens'
  code and the demo school signs what the server admits.
- build/inst.js is built with its Lit templates' white space collapsed (tools/esbuild.mjs `collapseTemplates`, the
  entry's `templates: 'collapse'`): in the static text of every `html`, `svg` and `css` tagged template, a run of spaces
  becomes one and a run with line breaks keeps only its line breaks, except in a template that holds `<pre>` or
  `<textarea>`. With all six areas the piece went from 280 KB to 248 KB and stays within its 256 KB budget.
- Since the phase-2 review (S3), each area's elements are a lazy piece of their own, build/inst-<area>.js (64 KB each,
  `src/composition/inst-<area>-piece.ts`), built on build/inst.js's frame and kit, which it shares through
  `src/composition/inst-shared.ts` (`globalThis.__noemaInstShared`) as build/ui.js shares Lit; build/inst.js keeps the
  frame, the client, the transport and every area's list of screens, and its budget is 96 KB. An area's piece is loaded
  the first time one of its screens opens (`InstAreaDeps.loadArea`). A quoted string of a `css` template keeps its white
  space when the templates are collapsed.
- The nav has one entry per area (its only screen's label, else the area's name, `inst.area.<area>`) and the area's
  screens as a second row under it; under 600 px the first row folds into a menu button, and a skip link leads past it.
  A screen may name the kinds of tenant it is for (`kinds`: the tutor's screens in a practice or a centre); a screen
  marked `open` (joining a class with a code) is shown to a person with no membership yet, with a context of no tenant.
- Every screen names people by their name in the tenant (`iam.get_people`, read by 200 and kept per person and tenant in
  `ctx.people`; `personName()` says "you" or "no name yet", never an id), and a picker of people lists the tenant's
  members by name (`iam.list_members`, `peopleSelect`). A person sets the name the others see when they join
  (`enrol.accept_invitation` `displayName`) and on My data (`iam.set_display_name`); the demo school's ids are UUIDs and
  its people have names, so the tests show an id that leaks.
- A screen runs its commands through `InstCommand` (or its area's wrapper of it): one at a time, the idempotency key kept
  per action and input until it succeeds, the failure shown under the form in the person's language, with the words of
  the rule the server names (`inst.err.input.constraint.<rule>`) when there are any.
- The area shows its own messages in a status line (`ctx.toast`), puts every screen in a new element when the address,
  the tenant or the person changes (no state of one account or tenant reaches the next), switches the tenant only after
  the server has, and after a move sets the document's title (screen · tenant) and focuses the screen's heading.
- A grade on a dashboard is written in its class's scale, as the gradebook writes it; a percent is shown only for a share.
  A learner and a guardian read their work in their own words ("waiting for a grade", "not handed in"), and a tile out of
  nothing (0 of 0) is left out.
- Before a photo or a recording is handed in, the screen asks for the media consent (`media@<date of the DPA>`), and says
  that a photo's location data is removed.
- A push subscription is given to one account on a device: the device keeps a note of the account and the endpoint,
  another account reads "off" and gets a subscription of its own, and signing out drops the subscription and the
  account's unsent hand-ins on that device (`noema:signout`). A press on a notification moves an open tab by its hash.

### Second review of phase 2 (S3, round 2)

- After a move the frame waits for the screen's heading (up to four seconds, while the data loads) and focuses it, unless
  the person has put the focus in a field meanwhile; the area's first screen leaves the focus where it was. The page's
  title takes the heading's words (screen · tenant). An address that does not open here is a page of its own, with a
  heading, a title and the focus. Escape closes the folded menu and gives the focus back to its button.
  A screen that cannot be read, or names nothing the person may open, keeps the screen's name (the registry's `title`,
  `InstContext.title`) as its h1 above the error, and that heading takes the focus as after any move (phase-3 review
  S3R3-08). A change of the address's query alone (`?tab=`, `?whose=all`) is no move: the focus stays where it was, is
  given back to the element that had it when the move took it away, or else goes to the heading (S3R3-17).
- A one-tutor practice (kind `tutor`) shows assignments and grades, and classes to its learners and guardians, only once
  it has a class; its admin area is called "My practice". "Get started" leaves the nav once every setup step is done.
- People's names are read by 50 ids at most; a batch that fails is said once above the screen, with Try again. A member
  list is read with a search (`q`), a role and pages of 50; only a refusal reads as no members, and a cut list says so.
- The transport keys its kept answers by person and address, asks once more without a validator when a 304 finds no kept
  copy, returns each call's envelope with it, and never sends a call unsigned: a token that cannot be refreshed for now is
  retried like a lost answer and then said as `dependency.unavailable`.
- Every area runs its commands through `InstCommand`.
- A notification names what it is about (`subject`) and opens the item itself (`link`, else a screen found from its kind
  and ids); opening it marks it read.
- The audit log is shown in words: the action, the person by name, the class by title, other records as "a record" with
  their code to copy; the integrity check runs once at a time, with "Checking…".
- Whether this device's push subscription is on for this account is asked of the server (`comm.get_push_state`), read
  only; renewing it is a separate, best-effort step. Signing out drops only that account's unsent hand-ins after a
  warning that counts them, and tells the server to drop that account's subscription.
- Until the server answers the contracts agreed in the review (list_members `q`, comm.get_push_state, a notification's
  subject, the private tutor's name in iam.get_people, `excused` in the submissions), the fake API answers them
  (`src/composition/inst-fake-contracts.ts`, the client side in `src/composition/inst-agreed.ts`); each shim steps aside
  once the operation's own contract has it.
- An amount is read as the person typed it: with two marks the last one is the decimal mark; a repeated mark groups
  digits by three; a lone mark is the locale's decimal mark, or a group mark before three digits. The screen echoes the
  amount it read.
- Opening hours that cannot be read show an error and no form; the defaults come from the server's answer.
- A learner's or a guardian's lessons are named by their tutor ("Lessons with …").
- A consent asked on a screen records the version of the text the screen shows, from one place for every screen
  (`src/ui/screens/inst/consent-text.ts`); the media card shows the consent text itself, with more in an ⓘ, and after
  the consent sends again only the files that waited for it.
- The class picture names an item and an option by the server's `title` and `label` when it gives them, and a tag of the
  packs in words; a grade's outcomes already used in the class are ticked, not typed again; a shared Roadmap is attached
  by pasting its share link (the code in it is taken).
- A learner excused from an assignment reads "Excused" on the hand-ins and the board, and is not counted as missing.

### The owner's chosen layouts (phase 2 screens, 2026-12-24)

- The frame (choice C, "Four tabs at the bottom"): the title row names the tenant, leads to the overview and holds the
  switcher, a ⋮ menu of the person's tenants with the one chosen marked. On a phone (under 760 px, where the app has its
  own tab bar) the sections are a bar of four slots fixed at the foot of the screen, above the app's tab bar and down with
  it when it hides; with more than four sections the first three in the nav's order keep their slot and the rest go under
  More, which is marked when the screen open is one of them and shows the sum of their badges. On a desktop (760 px and
  wider, where the app has its side rail) every section is one tab in a row under the title, and there is no More. An
  area's own entries stay a row of pills under the title. The page of the area enters with a fade only, so the fixed bar
  does not move with it.
- The overview (choice B, "What waits, as tiles"): the tenant's name with its kind and the person's roles, then one tile
  per thing that waits (the next private lesson, hand-ins to grade, work to do, late work, the nav's badges such as unread
  notifications, and the assistant's actions to approve for the people who decide them), each opening its list; a tile of
  nothing is left out, and every section the person sees is folded below ("All sections"). A badge may name the words of
  its tile (`InstNavBadge.tile`).
- The notifications inbox (choice B, "Grouped by day, compact"): the notifications in one compact list per day (Today,
  Yesterday, then the date), a dot for an unread one, the time and what it is about on one line, what became of its
  e-mail or push in an ⓘ; opening one marks it read, a ✓ marks it read without opening it, and Mark all read, Unread
  only and Settings are under the ⋮.
- The kit has an ⓘ (`instTip`: a detail shown below its words on a press) and a ⋮ menu (`instMenu`: Escape, a choice or
  leaving it closes it and gives the focus back to its button) for every area.

### The owner's chosen designs: tutoring

- Your clients is a list of cards: each client's money owed (or "in credit"), next lesson and lessons left in their
  packages. The next lessons come from one `tutor.list_bookings` read of the coming 61 days; the balances from
  `tutor.get_balance` per client, six at a time, each card drawn as its balance arrives, until the server lists the
  clients with their balance. "Add a client" opens the form above the list; the calendar and the weekly hours are under
  the page's ⋮.
- A client's page has a summary strip (next lesson, owed or credit per currency, lessons left; a tile out of nothing is
  left out) and the tabs Lessons, Money, Notes (the tutor's only) and Reports, `?tab=` opening one; the ledger, a new
  report and the calendar file are under the page's ⋮. The Money tab's Payment received and Charge open the ledger's
  form of that kind (`?new=`).
- The calendar is a week grid of seven columns when the page is at least 700 px wide (a container query), and a row of
  days with one day below on a narrower page; a lesson pressed in the grid shows under it with Move and Cancel, a free
  time pressed opens the booking form with its time; Book a lesson, the weekly hours and the calendar file are under the
  page's ⋮.

#### The class screens as the owner chose them (phase 2 screen choices)

- A class's page shows Stream, Material and People as tabs (the kit's `noema-tabs`; People only to its teachers and the
  tenant's managers); "Write to the class…" unfolds the writing box and "Attach a Roadmap" the attach form only when
  pressed, and Invite people and Class picture sit under the title's ⋮ menu (`noema-menu`).
- Opening the invitations of a class shows a learner invitation ready to share: the newest open one this device made for
  the class, else one made at once (up to 30 people, for 14 days), at most once per visit; "Change" unfolds who joins, how
  many and for how long and makes another, and the open invitations fold below with Copy link and Withdraw.
- What I share is one card per sharing agreement with what the class sees; its switch starts sharing only after the terms
  are shown (Agree and share, Decline or Not now) and stops it only after "Stop sharing?"; Details opens the agreement's
  own page, which keeps its terms, what the class has seen and the latest shared activities.
- The class picture is one table of exercises (each exercise once: the insight's knows, stuck and reteach rows and the
  misconception map's items), where it gets stuck first: the share right as a bar with its range where the server gives
  one (a dash otherwise, never a share computed on the device), the wrong options with the most given first, and Plan a
  lesson where the class gets stuck or a group still gives one wrong option; on a phone each row is a card. Who may need
  help, the courses, the misconceptions, the kinds of mistake and the planned lessons fold below, and the filter unfolds
  from the title's row.

- The teacher's assignments are one table of every class (filter by class, `?class=`), each row with its phase, due time
  and hand-in progress (a bar and "handed in / of those it is for", excused learners not counted), read per published
  assignment from `assign.list_submissions` six at a time until `assign.list_for_class` gives the counts; on a phone each
  row becomes a card with its labels. New goes to the class filtered, else asks which class.
- One assignment shows Publish on top and its parts as tabs (Details · Rubric · Rules · Hand-ins, `noema-tabs`): Rules
  holds the late policy, groups and peer review (on a draft, peer review says it comes after publishing), and Hand-ins
  counts them and opens the list and grading.

### The owner's chosen designs: admin (phase 2 screens)

- Settings are read-only rows, each with its value in words; Edit opens that row alone, whose Save sends only that
  setting at the revision read (a newer revision reads again). Defaults never saved are kept with one press, which
  marks the setup's first step done.
- Consent & DPA has two tabs, Agreement and Learners. The learners are a table with a mark per purpose (given, waits for
  a guardian, withdrawn, none), a card per learner on a phone; their consents are read 50 learners at a time (one
  `iam.get_consents` each, six at once) until the server lists them in one call. A learner's name opens their consents
  and the request to a guardian below the table.
- Retention is one table (what · days · usual, the bounds in an ⓘ) with one Save; the erasure of a member is folded on its
  own and confirmed by typing a word in the interface language, with the receipt's lookup beside it.
- The audit log is a timeline by local day, in the order the server pages it; each entry reads time · who · what → about
  what, with its codes in an ⓘ. The outcome is a row of chips; person and operation are in a fold. The integrity check's
  result is a pill beside the heading, its details in an ⓘ and said once to a screen reader. A person's name and an
  action are laid side by side, not joined into a sentence, because a past tense in Greek and Russian agrees with a
  gender the app does not know.
- Oversight shows a review card per item: what will happen in words (`inst.admin.oversight.op.<operation>`, else "an
  assistant's action"), for whom it was asked and when, what an approval changes (folded), and Approve / Reject; the
  operation's code is in an ⓘ.

### Phase 3: the Teaching page (choice C "One Teaching page", 2026-12-24; the Teaching section's Overview since ADR 073)

- Lesson plans, the pedagogy catalogue and teacher training have one nav entry, **Teaching** (`#/inst/teaching`, area
  `teach`, order 45: after Grades). In the Γ shell (ADR 073) it is the first sub-tab, **Overview**, of the workspace's
  **Teaching** section, whose other sub-tabs are Lesson plans, Pedagogy catalogue and Training (`SECTIONS` in
  src/ui/screens/inst/spaces.ts); the nav entry's `tab` gives it that word among the sub-tabs, so the section's name, the
  sub-tab and the page's heading do not all say "Teaching". Every screen of the three areas keeps the section selected:
  the rail on a computer, the bar at the foot on a phone (where, past five sections, "More" takes the section's icon and
  name while it is open: ADR 073 §Phones), with the sub-tabs on top. Its page shows tiles, each a count of what waits
  that opens its screen, as the overview's do: a section's way in stays at 0 (`always`, with its icon instead of a 0),
  any other tile of nothing is left out.
- A tile's number is big and its words below do not repeat it ("1 / draft by Claude to review", phase-3 review S3-11);
  a count is of what the screen it opens shows: the lesson plans' tiles count the person's own plans, as the list opens
  on them (S3-08); the outcomes tile counts the tenant's outcomes not covered and opens on "All outcomes"
  (`?framework=`); training's leaves out the suggestions put off with "Not now" on this device.
- The three are areas of their own (`teach`, `catalog`, `training`), each with its lazy piece (build/inst-<area>.js),
  but only `teach` has a nav entry: the screens of the catalogue (`#/inst/teaching/catalog…`) and of training
  (`#/inst/teaching/training…`) name `teach.home` as their parent, and the section names their homes as its sub-tabs.
  Outcomes and coverage (`teaching/outcomes`) sits under the Lesson plans sub-tab (its parent is `teach.plans`): it opens
  from the plans list and the editor.
- A feature adds its tiles in its own module (`TeachingTile`, src/ui/screens/inst/teaching.ts; lesson plans 10–19, the
  catalogue 20–29, training 30–39); the page's list (src/features/planning/ui/inst-teaching-tiles.ts) names each module
  once. The page's words are i18n/inst-teach.

### Phase 3: lesson planning (2026-12-24)

Seven screens in area `teach` (src/features/planning/ui), for those who plan (owner, admin, teacher), each a child of
the Teaching page; the words are i18n/inst-plan (the rules' names i18n/inst-pedagogy `inst.pedagogy.rule.*`, with the
code as words when a rule has no name yet). Each follows the owner's choice:

- **My lesson plans** (`teaching/plans`, A): one list with a status pill (Draft, Claude's draft, Published), filters
  All / Draft / To review / Published (`?show=`), New plan (title, class, minutes) that opens the editor. A plan shows
  class · minutes · its last change: a plan has no date of its own. The list opens on the person's own plans (**Mine**,
  phase-3 review S3-08); an owner or admin can show **All in the school** (the word by the institution's kind: centre,
  university, a tutor's team), a teacher the plans of their classes by others (**All in my classes**, shown only when
  there are some); `?whose=all` opens on all. A plan someone else wrote names its author: their display name
  (`iam.get_people`, as every screen reads names), else "by another teacher"; `plan.list_lesson_plans` already answers
  `madeBy`, so its result did not change.
- **The editor** (`teaching/plans/:planId`, B): tabs Phases, Outcomes, Pedagogy, Check (`?tab=`), one row at 320 px (each
  tab keeps its name, smaller, under its icon: `noema-tabs compact stacked`, phase-3 review S3R3-13); Publish (Approve and publish for Claude's draft, once
  its review was done: ADR 061) only when the check lets it and nothing is unsaved, and it asks first who will see the
  plan and that publishing is final. Another teacher's draft by Claude has no Approve and publish for a manager who
  neither wrote it nor teaches its class: a line says that only its author or a teacher of its class publishes it
  (ADR 061, S3-08). Unsaved phases are never dropped (phase-3 review S3-02): a line above the tabs says
  so with Save and Discard; an outcome change or a check's fix saves them with it, a change of the pedagogy keeps them,
  they are kept for the browser tab when the person goes elsewhere and brought back, and the browser asks before the
  page is closed with them. The kept phases are two records, each `{ revision, phases }` (`kept-phases.ts`, review rounds
  3 and 4, S3R3-02 and R4-02): the live one, removed on a successful save and on Discard; and the phases set aside,
  edited on an older revision than the plan read (it was saved elsewhere since) or on a plan no longer a draft. A live
  record of the revision read comes back as unsaved; any other moves aside. Set-aside phases are offered once — Keep
  mine, Copy, Take the saved ones — and removed after the choice; edits made meanwhile are live ones and never
  overwrite them, and Keep mine waits until those edits are saved or discarded. Minutes are whole numbers from 1 to 600, checked with their own message (S3-15). An
  exercise is picked by name among those the other phases, the person's other plans (of the plan's subject) and the
  class picture know, or given by hand with its name (S3-03); a ⋮ menu to the draft review,
  the predictions (a plan of a class), the policy and the outcomes. The check (A) shows each finding to fix as a card
  with its fix in place — open the tab, take a term out, drop a value, mark items, serve an outcome in a phase — and
  folds the notes.
- **Choosing the pedagogy** (`…/pedagogy`, C): three numbered steps, any one at any time — a template (never applied
  by moving on: picking another one shows the terms it adds and takes out, and only "Use this template" applies it;
  S3-10), what it fixes (read only, with Declare a variant and its reason), your terms (the
  class's suggestions first, then the axes the template does not fix).
- **Outcomes and coverage** (`teaching/outcomes`, B): framework first (the newest, or All outcomes; owners and admins
  import CASE 1.1 or a short JSON), covered or not yet per outcome, and on one that is not: map an exercise, or add it to
  a draft. The new query `plan.list_frameworks` lists the frameworks (ADR 060).
- **Claude's draft beside your plan** (`…/draft`, B): part by part — title, minutes, each phase, outcomes, each axis —
  your plan (the newest plan of the same class by default, any other by choice) beside Claude's, with Take or Keep
  mine (Add Claude's or Leave out where you have nothing; a part where Claude proposes nothing keeps yours and is not
  shown), and Take all / Keep all mine (S3-07); Save, once every part is decided, writes the result into the draft, which keeps Claude's mark; nothing reaches
  learners until a person publishes it from the editor, which is the approval (ADR 061).
- **Predict and compare** (`…/predict`, B with C): one table, a row per exercise of the plan — your share, the class's,
  the gap — as cards on a phone; and one question at a time for a set of three or five. A set is one call of
  `plan.record_class_prediction` (one to five questions of one lesson, each predicted once; ADR 064), the list reads one
  lesson (`lessonRef`); the calibration of all compared predictions below. Only the teacher sees them.
- **Pedagogy policy** (`…/policy`, A, as the learner's "Why this?"): the moves `pedagogy.preview_plan` makes of the
  plan's choices (the template's locked and restricted axes unless a variant replaced them, the teacher's terms as
  open), each with a "Why this?" link whose lines come from `pedagogy.explain_decision` about its term — who chose
  it, the rule, its level of the seven (ⓘ lists them) —, a card for each choice of the teacher a default would have
  changed, and a fold "What each term makes the app do" (`pedagogy.get_coverage`). The learner's "Why this?" on Today
  stays as it is: it explains the session's decision records (ADR 025), which are not a plan's.
- Their piece build/inst-teach.js has the budget 80 KB (74.7 KB built), the other areas 64.
- The tests: src/composition/inst-plan.test.ts (happy-dom) and tests/inst_phase3_plan.js (320 and 1280 px, axe, five
  languages) over the demo src/composition/inst-plan-seed.ts, which imports the pedagogy catalogue as the platform's
  service (`importPedagogy`).
