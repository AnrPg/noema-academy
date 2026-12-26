# The pedagogy catalogue

The vocabulary every lesson plan, pedagogy policy and item of noema-academy uses to name its pedagogy (plan PD1-CAT,
decision: [ADR 055](adr/055-pedagogy-catalogue.md)). It is imported from Little Kenling's pedagogy ontology through an
anti-corruption layer, and kept as versioned releases that never change.

## What a release holds

- **20 axes** in four families: foundations (learning theory, theory of the subject, principle, learner factor, myth),
  stance and design (approach, planning model, reference framework, syllabus type, lesson framework, delivery mode,
  teacher role), teacher moves (instructional strategy, technique, assessment type) and the learner side (activity type,
  interaction pattern, learner strategy, engagement element, material type). There is no 21st axis. Items, materials and
  homework are not terms: they point to terms.
- **Sub-axes** group terms inside one axis: the objective taxonomies (revised Bloom, SOLO, Webb's depth of knowledge,
  Fink's significant learning, Marzano's new taxonomy) are the sub-axis `objective-taxonomy` of the planning model.
- **Terms**: one axis each, names (English always; Greek and Russian from the source; German and French when written),
  search aliases, the field of teaching they serve (`general`, `languages`, `sciences/physics` …), evidence, and the
  **item dimensions** they need from every item.
- **Item dimensions** replace fixed facets of an item. A term says which dimension it needs, which values it allows,
  whether it is required, and its coverage rule: `every_item` (each item gives a value), `each_value` (each allowed
  value is carried by at least `min` items) or `any_item` (at least `min` items give one). Revised Bloom needs a
  cognitive process on every item; predict–observe–explain needs each of its three phases; Robinson's task complexity
  needs the number of elements, here-and-now and reasoning demands on every item; 4C/ID needs each of its four
  components; DeFT needs the forms of representation and what they are for. The terms a lesson chooses produce its
  item schema (`itemSchema` in `src/features/pedagogy/domain/catalog.ts`). Difficulty is never a dimension: the engine
  measures it from the answers.
- **Templates** (models of teaching and language-teaching methods): a rule for some axes (`locked`: these terms;
  `restricted`: one of these), every other axis open.
- **Bindings**: what a term makes the app do — the rule codes of the run-time policy (ADR 027), for example retrieval
  practice → question before reveal, hints after thinking time.

There are no relations between terms (no knowledge graph) and no ready-made bundles of strategies.

## Making a release

```sh
node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --version 1.2.0
node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --version 1.3.0
node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --version 1.0.0 --check
node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --source ../lil_greekling --version 1.0.0 --check
```

- The catalogue is a one-off copy of Little Kenling's pedagogy (the owner, 2026-12-24): `source-snapshot.json` holds what
  `read_source.mts` read from Little Kenling at one commit, and every release is made and checked from it, without a
  checkout. CI has no checkout of Little Kenling and needs no token for it.
- `read_source.mts` reads a checkout of Little Kenling (read-only): its ontology code and its learning units' summaries.
  Only `--write-snapshot` (and a local `--source` check) uses it.
- `acl.mts` maps it to a release; only it knows the source's shapes. noema-academy's ids are slugs of the English names,
  kept for good in `idmap.json`.
- `noema.json` is noema-academy's own part: the sub-axis, the added terms, the dimensions, which term needs which
  dimension, and which catalogue term each policy term binds.
- `corrections.json` lists approved corrections, applied after the ACL; each names the first release it belongs to
  (`from`), so an older release is made without it.
  Release 1.3.0's corrections rewrite the en and el summaries of the terms written for a Greek tutor of Russian speakers
  (phase-3 review S2-3-06, -07) and rename the field `humanities` (S2-3-13, a correction whose target is `field`).
  Review round 4 (R4-03 to R4-06) extends them to every en and el text of 1.3.0: term and template names, axis and
  template summaries, advice right for one language pair only, the plural address in Greek and the source's lesson format;
  a correction may also move a template to another field and remove a field nothing uses (`field` `remove`).
- `translations.json` holds the texts the source lacks, in layers, each from the release it first belongs to: 1.1.0 the
  de and fr names and the summaries of the Greek-only terms, 1.2.0 the el, ru, de and fr summaries of the 397 terms whose
  summary was English only, and corrections of earlier wording (phase-3 review round 2, S2-R2-03, -08, -09).
- The release goes to `library/pedagogy/<version>.json`. A version is never rewritten: a change is a new version.
- `sources.json` records, for each version, the commit its source was read at and the release's sha256. `--check`
  makes the release again from the committed snapshot and compares the bytes and the hash; the gate
  (`tests/pedagogy_import.js`) does it for every release in CI. With a local checkout (`--source`, or the gate finding
  `../lil_greekling` or `PEDAGOGY_SOURCE`), `--check` imports afresh from the recorded commit (a `git archive` of the
  checkout's history into a temporary folder), so the check holds however far Little Kenling has moved on; a checkout
  that lacks the commit is fetched first (`git -C ../lil_greekling fetch`). Without a checkout that part is skipped and
  never fails a run. Release 1.0.0 was made before commits were recorded:
  its commit is the newest one of Little Kenling's main whose fresh import gives it byte for byte.
- A release from a newer Little Kenling commit is made from a clean checkout (`--source ../lil_greekling --version
  <new>`), then `--source ../lil_greekling --write-snapshot` writes the snapshot of that commit (the newest recorded); the
  gate then makes again from the snapshot only the releases of its commit, and checks the others by their hash.
  The platform operator then imports it on the server (`pedagogy.import_release`, docs/API_SERVER.md); importing the
  same release again changes nothing and announces nothing.

## Corrections

Anyone signed in can propose a correction (`pedagogy.propose_correction`: a name, a summary, the axis a term belongs
to …, with the reason; at most 20 open each). A proposal changes nothing. A person who approves it copies it into
`tools/pedagogy_import/corrections.json` and makes and imports a new release; readers then see the newest release (an
older one can still be named).

Open: an operation to list, approve and reject proposals (with a review screen), and the erasure of a person's
proposals in the erasure saga.

Since the phase 2 review: an author reads their own proposals back, with where each stands
(`pedagogy.list_my_corrections`). Each correction in `corrections.json` names the proposal it came from (`proposal`),
and a rejected proposal's id goes under `rejected`; `import.mts --decisions` prints the decisions, and
`pedagogy.import_release` carries them, so the proposals are approved or rejected in the import's transaction, once.
A review screen for operators is still open.

## Operations

| Operation | Who | What |
| --- | --- | --- |
| `pedagogy.list_axes` | signed in | the release, its counts, the 20 axes with how many terms each, the fields of teaching |
| `pedagogy.get_axis` | signed in | an axis, its sub-axes and its terms (optionally one sub-axis) |
| `pedagogy.get_term` | signed in | a term, the dimensions it needs, its binding, the templates that use it |
| `pedagogy.search_terms` | signed in | terms by name or alias in any language; by axis or field |
| `pedagogy.propose_correction` | signed in | a proposal; emits `CorrectionProposed` (ids only) |
| `pedagogy.list_my_corrections` | signed in | the person's own proposals, newest first, with where each stands |
| `pedagogy.import_release` | platform operator | a release; emits `PedagogyCatalogReleased` once |

`pedagogy.search_terms` also filters by family of axes and by evidence (`unrated`: none rated), answers how many terms
matched in all (`total`), and without `q` lists every term the filters let through, in the axes' order; `pedagogy.get_axis`
gives each term the first sentence of its summary (`line`) and how many item dimensions it needs (`needs`), for the
catalogue's screens (docs/adr/055, UI-3).

The gate is `tests/pedagogy_import.js`.

## At run time with the teacher

A tenant runs on the catalogue's bindings with the priorities of «noema self-study» until its owner or admins bind terms
of their own; publishing freezes them as a policy `name@version`. Every term has a standing: it changes what the app
does (executable, constraint), only explains (rationale), shows what a thing is not (counterexample), is pending (with
its reason), is only a design label (no binding) or is a myth (never bound, never chosen). The automatic selector
previews a plan's pedagogy over seven priority levels — law, accommodation, locked, assessment, restricted, policy,
learner preference — keeps every choice of the teacher and gives every rejection a reason code (docs/adr/064).

| Operation | Who | What |
| --- | --- | --- |
| `pedagogy.list_bindings` | members | the draft (defaults and the tenant's own) or a published policy; the published ones |
| `pedagogy.get_coverage` | members | the standing of every term, counts, and whether coverage is complete |
| `pedagogy.save_binding` | owner, admins | one binding of the draft; emits `PedagogyBindingSaved` (ids only) |
| `pedagogy.publish_policy` | owner, admins | the draft as `name@version`; emits `PedagogyPolicyPublished` |
| `pedagogy.preview_plan` | teachers, managers | the selector's terms, moves and rejections for a plan's choices |
| `pedagogy.explain_decision` | members | why one term or move was applied or rejected |
| `plan.record_class_prediction` | the class's teachers | a prediction before a lesson; emits `ClassPredictionRecorded` |
| `plan.list_class_predictions` | the teacher who predicted | their predictions compared with the class's shared answers |

The gates are `tests/pedagogy_policy.js` and `tests/teacher_prediction.js`.
