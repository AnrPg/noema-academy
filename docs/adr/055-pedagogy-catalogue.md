# ADR 055 · The pedagogy catalogue: 20 axes, terms that dimensionalise items, immutable releases imported through an ACL

* **Status:** accepted (2026-12-23); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan PD1-CAT (context C17).
* **See:** ADR 021 (standards and sources behind anti-corruption layers), 027 (pedagogy at run time: bindings, a policy),
  013 (the outbox), 011 (the operation registry); docs/PEDAGOGY.md

## Context

Phase 3 lets a teacher name the pedagogy of a lesson, and the run-time policy (ADR 027) needs terms to bind rules to.
noema-academy has no vocabulary for that. Little Kenling (the sibling repository `lil_greekling`) has a reviewed one: 20 axes
in four families of terms (its ADRs 0017, 0019, 0020), about 590 terms in Greek, English and Russian, 64 teaching
templates, a subject tree and learning pages. Its shapes (relations between terms, merged legacy ids, rule maps keyed
by axis, Greek-only ideas) are its own and must not become noema-academy's. The owner decided (locked):

- exactly **20 axes**, no 21st; the objective taxonomies (revised Bloom, SOLO, Webb's DOK, Fink, Marzano) are a
  **sub-axis `objective-taxonomy` inside the planning-model axis**; axis texts may be copied word for word;
- **no fixed item facets**: each term declares the `itemDimensions` it needs from every item (values, required, a
  coverage rule), so the chosen terms produce the item schema; difficulty is measured by the engine, never declared;
- terms to add: cognitive conflict (with the predict–observe–explain technique), Robinson's task complexity, 4C/ID, DeFT;
- **no knowledge graph and no strategy loadouts**; noema-academy's own names everywhere, the source only behind the ACL;
- releases are versioned and **immutable**; importing the same release is idempotent (same content hash: no change, no
  event); a new release emits `PedagogyCatalogReleased`; corrections are proposals (`CorrectionProposed`) a person
  approves, never applied silently.

## Decision

- **Contract** (`src/contracts/pedagogy.ts`): a release (`noema.pedagogy-catalog/1`, a semantic version) holds fields
  (the subject tree), the 20 axes (with sub-axes), dimensions (ordered or not, ≥ 2 values, never difficulty), terms (one
  axis each, optionally a sub-axis, names with English always, aliases, field, evidence, the item dimensions they need),
  templates (a list of rules: an axis, `locked` or `restricted`, its terms; other axes open) and bindings (a term → the
  run-time policy's rule codes, ADR 027). No relations between terms. Its hash is sha256 of its canonical JSON.
- **Domain** (`src/features/pedagogy/domain/catalog.ts`, pure): the release's checks (the 20 axes in order, the sub-axis
  inside the planning model, unique ids, every reference resolved, coverage rules well formed, no rule on a myth, no
  binding of a myth), version order, an index (an axis with its terms, a term with the templates that use it, search in
  every language with accents and case ignored), and `itemSchema(release, terms)`: required when any chosen term
  requires it, the values all of them allow, every term's coverage rule kept (`every_item`, `each_value`, `any_item`).
  Checking items against the schema is PD2's (`plan.check_dimensions`).
- **ACL and importer** (`tools/pedagogy_import`): `read_source.mts` is the only code that knows where Little Kenling keeps
  things (its TypeScript catalogue bundled with esbuild and evaluated; its learning units' summaries; its map's axis
  units). `acl.mts` maps that snapshot to a release: noema-academy's ids (a slug of the English name; kept for good in
  `idmap.json`, so a renamed source term keeps its id), fields from scopes, rule lists from rule maps; relations, merged
  ids, levels and notes are left out; term summaries are the units' English summaries (the release must fit the API's
  1 MB body; Greek and Russian names and the axes' summaries in three languages come along). noema-academy's own part is
  data in `noema.json`: the sub-axis, the four objective taxonomies Little Kenling lacks, the added terms, 18 dimensions,
  which terms need which dimensions, and which catalogue term each policy term binds (rules read from
  `src/features/agents/domain/policy.ts`). `corrections.json` holds approved corrections, applied after the ACL.
  `import.mts` writes `library/pedagogy/<version>.json`, deterministically, and refuses to rewrite a version. Each
  release records the source commit it was read from (`tools/pedagogy_import/sources.json`; only a clean checkout makes
  a release), and the gate (`tests/pedagogy_import.js`) imports afresh from that commit, not from the checkout's
  current state, so the source moving on never breaks it (decided 2026-12-24, phase 3 integration: 1.0.0 had no
  recorded commit and the gate failed once Little Kenling made its axes optional; its commit was found by reproducing
  it, release 1.0.0 itself is unchanged).
- **Translations the source lacks** (decided 2026-12-24, review S2-06): release 1.0.0 had term names in en, el and ru
  only, 201 term summaries in Greek only and its 18 dimensions and 69 values in English only, so check messages put
  English names into Greek, Russian, German and French sentences. `tools/pedagogy_import/translations.json` holds, by id,
  the texts in the languages the source lacks: de and fr names of fields, axes (and their questions), templates and
  terms; el, ru, de and fr names of dimensions and values (`dimension.value`); en, ru, de and fr summaries of the terms
  whose only summary is the source's one-line Greek idea. The ACL (`translate`) fills only a language a text lacks, so
  the source's wording always stays, and notes an id the release does not have; approved corrections still come after.
  The file names the first release it belongs to (`from`): an older release is made without it, so 1.0.0 stays byte
  for byte and the gate re-imports every release, not only the newest. Release 1.1.0 is 1.0.0's source commit with
  these translations: every name in the five languages and an English summary for every term (593 KB as one API body).
  The 397 long English summaries of the learning units are not translated into ru, de and fr: they would pass the
  1 MB body; a reader in those languages gets the English one. `releaseWarnings` (catalogue domain, `release-warnings.ts`) lists what a sound
  release still lacks (a name without one of the five languages, a term without an English summary); the importer
  prints it as notes, and the gate requires none for the newest release. A screen that shows a fallback language should
  mark it (`lang`); that is a screen change, left for the screens' own round.
- **Operations** (`src/contracts/operations/catalog/pedagogy.ts`, on noema-api): `pedagogy.get_axis`,
  `pedagogy.get_term`, `pedagogy.search_terms` (scope `pedagogy:read`, every signed-in person), `pedagogy.propose_correction`
  (scope `pedagogy:write`, every signed-in person; at most 20 open each; the event carries ids only) and
  `pedagogy.import_release` (scope `pedagogy:import`, which no person's token carries: only a service-role token, the
  platform operator). Reading uses the newest version unless one is named; each release is indexed once per process.
- **Idempotent import**: the event of a release is named by its version and hash; the same release again answers
  `unchanged` with that event's id, writes nothing and announces nothing (the outbox keeps an event id once). Other
  content under a kept version is refused (`input.constraint`, rule `version_taken`): a change is a new version.
- **Storage** (`src/ports/pedagogy.ts`, memory and Postgres adapters, `cloud/sql/institutions/027_pedagogy.sql`): a static
  release shipped with the API would be enough for reading, but proposals must outlive a restart until a person decides,
  and "imported once, announced once" must hold across restarts and replicas; so the server keeps both. Two platform
  tables like `inst.jobs`, without a tenant and without row-level security (the catalogue is the same for everyone;
  the operations decide who may do what): `inst.pedagogy_releases` (a trigger refuses any update or delete) and
  `inst.pedagogy_corrections`. A release and its event, a proposal and its event, commit in one transaction.
- **Approval** is a person's: they copy an approved proposal into `corrections.json`, run the importer with a new
  version and import it. A later operation may mark proposals approved or rejected (the column `status` is there).

## Consequences

- The catalogue is reference data, not a tenant's feature: nothing of an existing flow changes; until a release is
  imported, the reads answer `state.not_found`. The per-tenant switch of the plan belongs to the screens that use it
  (PD2), which read the catalogue only where the tenant has them on.
- A proposal names its author (a person id) and their text; it is not shown to others by these operations. Erasure of
  a person's proposals joins the erasure saga when the review screen comes (it is listed as open in docs/PEDAGOGY.md).
- **A person's proposals in their export and their erasure (phase-3 review S1-16).** The export job
  (`audit.request_export`, `exportJob` in `src/features/compliance/application/retention.ts`) adds the subject's own
  proposals as the part `pedagogy_corrections`, read from the catalogue's store after the tenant's unit of work allowed
  the export (the store is the platform's, not the tenant's, so `inst.export_parts` does not hold it). When the person's
  last membership goes (`006_retention.sql`, context identity), an open proposal is deleted; a decided one stays for the
  release that carries its decision, its author anonymised, its reason blanked (`-`), and a rejected one's text too
  (an approved one's text is in the release). The memory catalogue is not reached by the memory erasure step (it is a
  separate store); the Postgres function is the one that runs in production.
- Little Kenling's later changes reach noema-academy only through a new import and a new version; the gate
  (`tests/pedagogy_import.js`) re-imports from a checkout when one is there.
- **The gate runs in CI (phase-3 review S1-15; changed by the owner on 2026-12-24).** The catalogue is a one-off copy
  of Little Kenling's pedagogy, so CI neither checks Little Kenling out nor needs a token for it (the secret
  `PEDAGOGY_SOURCE_TOKEN` and the checkout step are gone from `.github/workflows/ci.yml`). What the ACL reads from the
  source is committed once, `tools/pedagogy_import/source-snapshot.json` (the commit and the snapshot), and the gate makes
  every release of that commit again from it and compares the bytes; `tools/pedagogy_import/sources.json` records each
  release's commit and sha256, and the gate checks every release's soundness and hash. Only a local checkout (local
  development) adds the fresh import from each recorded commit and the check that the snapshot is what the source gives;
  its absence never fails a run. We chose a committed snapshot over the checkout because the source is copied once and a
  private repository's token in CI is a secret to keep for nothing. The importer records only a commit that is on a
  remote branch (so a check elsewhere can fetch it), and leaves no temporary folder behind when the archive of a commit
  fails.
- **Release 1.2.0 (phase-3 review round 2, 2026-12-24).** From the same source commit as 1.1.0, through a new layer of
  `translations.json`: the summaries of the 397 terms that had English only, in Greek (the owner asked for Greek first)
  and in Russian, German and French (written in the same pass, kept because they are complete; docs/TECH_DEBT.md asks a
  native reviewer to read them), and corrected wording (S2-R2-08: French questions, the POE phase, cognitive
  apprenticeship, humanities, several values and terms; S2-R2-09: `assessment-for-learning` is "Évaluation formative" in
  French). A later layer's text replaces an earlier one's from its release on; 1.0.0 and 1.1.0 stay byte for byte. Its
  warnings (`releaseWarnings`) now count a missing summary per language; 1.2.0 has none. Corrections name the first
  release they belong to (`from`), so a correction never changes an older release. The demo seeds import 1.2.0.
- **Release 1.3.0 (phase-3 review round 3, S2-3-06, S2-3-07, S2-3-13; the owner's decision of 2026-12-24, "Rewrite
  them, el and en only").** From the same source commit as 1.2.0. The source wrote many summaries for its own setting, a
  Greek tutor of Russian-speaking adults ("for Russian speakers: …", Greek examples, the app's own name); noema-academy
  teaches any subject to learners of any language, so 1.3.0 rewrites the en and el summaries of the 268 terms that named
  that setting (found by the words Russian, Russia, Greek, Greece, Cyrillic and the app's name, and by Greek or Cyrillic
  script in an English summary) in general wording, in the informal register (en "you", el εσύ), and keeps an example
  from language teaching only where the term is about language teaching, in the language of the text. The two terms about
  the Greek certificate itself (`certificate-of-attainment-in-greek`, `mock-greek-certificate-exam`) still name Greek.
  The ru, de and fr summaries keep 1.2.0's drafts (docs/TECH_DEBT.md TD-16). The rewrites are approved corrections in
  `corrections.json` (`field` `summary`, `from` 1.3.0), because they replace wording the source has, which a layer of
  `translations.json` never does. The field `humanities` (history and literature sit under it) is named "Humanities",
  «Ανθρωπιστικές επιστήμες» and «Гуманитарные науки» from 1.3.0 on, through a correction whose target is `field` (the
  importer's own target: a person's proposal still names an axis, a term, a template or a dimension). The gate requires
  that no en or el summary of 1.3.0 names the setting and that ru, de and fr are 1.2.0's; 1.0.0, 1.1.0 and 1.2.0 stay
  byte for byte. The demo seeds, the screens' fake server and their tests import 1.3.0. The training scenarios
  (`src/features/teacher-dev/domain/scenarios.json`) address the teacher in the informal Greek register too, each with
  a new patch version, since a scenario's version names its content.
  Review round 4 (R4-03 to R4-06; 1.3.0 was not yet imported anywhere, so it was made again from the same inputs with
  more corrections, and sources.json records its new sha256) found the setting outside the term summaries, and the
  corrections of 1.3.0 now also cover it: the en and el names of 13 terms and of the template
  `contrastive-l1-informed-teaching-ru-el` («Γέφυρα από τα ρωσικά» is «Γέφυρα από την πρώτη γλώσσα», "Translation into
  Greek" is "Translation into the target language"; ids never change), the en and el summaries of 19 axes and the el
  summaries of the templates, and summaries that spoke of the app itself (its student area, its profile). The 12 terms
  and the template of the field `languages/greek/ru-speakers`, and `film-scene`, move to `languages` (a correction with
  `field` `field`, which the importer now applies to a template too), and the empty field leaves the tree (a correction
  whose target is `field` and whose `field` is `remove`, refused while a term, a template or a field still uses it).
  `languages/greek` stays, named "Greek as a foreign language": it is the subject of the two certificate terms.
  Generalised advice that was right for one language pair only is made accurate (R4-04: "clear unstressed vowels" as a
  usual target becomes the sounds and stress patterns that most often block understanding, "capitals without accents"
  becomes unfamiliar spellings, capitals and diacritics, the aorist in examples becomes a past tense, "its traps" names the
  first language's false friends). The el summaries outside the first rewrite that still addressed the reader in the
  plural are in εσύ (R4-05), and summaries that kept the source's lesson format (1:1, online, adults; the "tutor") are
  general, or name both the class and the one-to-one case where the advice differs (R4-06); research findings about
  adults, the online case of an online technique and terms about age keep their words.
  The gate checks every en and el text of 1.3.0 (names, questions and summaries of fields, axes, sub-axes, dimensions,
  values, templates and terms) for the setting's words, the pair written RU or EL included, with only the two
  certificate terms and the field `languages/greek` allowed to name Greek; it checks every el summary for the plural
  address by the verb's ending and σας, εσείς, εσάς, outside quotations and apart from a listed plural that means the
  teacher and the learners together; and it checks that the pair-only advice and the source's lesson format are gone.
- **Known: scaffolding's axis (S2-R2-06).** `scaffolding` (Wood, Bruner & Ross 1976) is an instructional strategy, and
  the zone of proximal development the theory; the release keeps it on `learning-theory`, as Little Kenling has it. The
  importer can move a term's axis (`corrections.json`, field `axis`), but three templates (`cognitive-apprenticeship`,
  `genre-based-approach`, `guided-discovery`) lock it on `learning-theory`, so moving it means deciding how each template
  binds it on `instructional-strategy` (locked beside the template's own strategy, or restricted). That is the owner's
  call; until then it stays where it is.
- Five policy terms (wellbeing, hyper-correction, mastery learning, gradual introduction, quality) and two questionnaire
  answers have no catalogue term yet; they stay bound in the policy only, listed by the importer's notes.

## Alternatives considered

- **Ship the release in the image and read it from disk.** Rejected: proposals need storage anyway, and an import
  announced at each start would break "announced once".
- **Keep Little Kenling's ids.** Rejected by the owner's rule (its ids never pass the importer); `idmap.json` keeps
  noema-academy's ids stable instead.
- **Fixed item facets (a Bloom level on every item).** Rejected by the owner: the chosen terms decide what items carry.
- **Import the relations between terms.** Rejected: no knowledge graph.
- The operation registry that build/learner.js carries grew with the five pedagogy operations; its budget moved from
  336 to 344 KB (tools/esbuild.mjs).
- Phase 2 review, round 1: a proposal's author reads their own proposals back with `pedagogy.list_my_corrections`
  (`pedagogy:read`; nobody reads another person's there). A proposal is decided by the import that carries it:
  `pedagogy.import_release` takes `decisions` (approved: the release's corrections name their proposals; rejected: the
  operator lists them in `tools/pedagogy_import/corrections.json`), sets each proposal still proposed once, with who
  and when (`decided_by`, `decided_at`), and counts them in `decided`. No separate decide operation: deciding stays
  with the platform operator's scope `pedagogy:import`, and the same release imported again with its decisions is the
  way to reject a proposal without a new version.
- The operations and fields the phase 2 review added (tutoring's reads of the learner's side and the tutor's own
  lessons, the proposals read back, an import's decisions, an excused learner, a ward's class titles) grew the
  registry build/learner.js carries again; its budget moved from 344 to 352 KB (tools/esbuild.mjs).

### The catalogue's screens (UI-3, phase 3 choices "Catalogue", 2026-12-24)

- The screens are the area `catalog` of the institutions area (docs/adr/054), under the Teaching page
  (`#/inst/teaching/catalog`, `…/axis/<axis>`, `…/term/<term>`, `…/search`; ids `catalog.*`, words `inst.pedagogy.cat.*`
  in i18n/inst-pedagogy, elements in build/inst-catalog.js), with a tile on the Teaching page (the number of terms). Since
  everyone signed in may read the catalogue and propose a correction, the screens are for every member; only the Teaching
  page's people see the tile. Names and summaries are the release's, in the person's language when the release has it,
  else English (marked with its language).
- The owner's layouts: the home is a heading per family with a row per axis (A); an axis is cards with a summary line
  and chips for its sub-axes and "Needs item data" (C); a term is tabs Summary · Needs · Used by · Names with Suggest a
  correction and Copy link under the ⋮ (B); the correction folds open under the term with "My proposals" below it (A);
  search is one combobox with suggestions as the person types, Enter for every match grouped by axis, and filters
  (family, axis, evidence, field) folded below — the owner's note "with filters as well".
- For them the server gained `pedagogy.list_axes` (the release, its counts, the axes with their numbers of terms, the
  fields), and `pedagogy.search_terms` filters by family and evidence (`unrated`: none rated), answers `total`, and lists by
  filters alone without `q` (in the axes' order); `pedagogy.get_axis` gives each term `line` (the first sentence of its
  summary per language, at most 200 characters) and `needs` (how many item dimensions it asks for). All read the
  release in memory: no new port method, no SQL.
- Summaries carry light markdown (`**strong**`, `*emphasis*`): the term's Summary draws it (never as HTML), the line
  strips it (src/features/pedagogy/domain/summary-text.ts). The line is the first sentence: it ends at . ! ? … (and the
  Greek question mark ; in Greek) only when no quotation or bracket is open and the next word starts with a capital, a
  digit or a quotation, never after an abbreviation or an initial; a ; is only a soft break of a sentence longer than the
  line (past 60 characters), and a cut never splits a quotation. A unit test holds every term of the newest release to it.
- What a person chose on a screen is in its address, replacing the history entry (no new one): the search's words and
  filters (`?q=&family=&axis=&evidence=&field=`), the term's tab (`?tab=`), the axis's chip (`?sub=`); Back from a term,
  Forward and a shared link open the same view. A text shown in another language than the person's carries its `lang`,
  and the page says once, quietly, which languages stand in. A read that fails says what happened — not in the catalogue
  (an unknown or malformed id), not reachable (5xx, the network), else the general words — with Try again on every one.
- The terms a person opened lately are offered by the search; they are kept in the tab's session storage (ids and names of
  the public catalogue, per account), gone when the tab closes — nothing personal stays on the device.
- The fake server of the screens' tests imports library/pedagogy/1.0.0.json as the operator does
  (src/composition/inst-pedagogy-seed.ts, idempotent like every import). It imports the newest release, 1.3.0, since
  that release (see above).

