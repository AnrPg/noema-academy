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
node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --source ../lil_greekling --version 1.1.0
node --experimental-strip-types --no-warnings tools/pedagogy_import/import.mts --source ../lil_greekling --version 1.0.0 --check
```

- `read_source.mts` reads a checkout of Little Kenling (read-only): its ontology code and its learning units' summaries.
- `acl.mts` maps it to a release; only it knows the source's shapes. noema-academy's ids are slugs of the English names,
  kept for good in `idmap.json`.
- `noema.json` is noema-academy's own part: the sub-axis, the added terms, the dimensions, which term needs which
  dimension, and which catalogue term each policy term binds.
- `corrections.json` lists approved corrections, applied after the ACL.
- The release goes to `library/pedagogy/<version>.json`. A version is never rewritten: a change is a new version.
- A release is made from a clean checkout, and the commit it was read from is recorded in `sources.json` (version →
  commit). `--check` imports afresh from that commit (a `git archive` of the checkout's history into a temporary
  folder) and compares the bytes, so the check holds however far Little Kenling has moved on; a checkout that lacks
  the commit is fetched first (`git -C ../lil_greekling fetch`). Release 1.0.0 was made before commits were recorded:
  its commit is the newest one of Little Kenling's main whose fresh import gives it byte for byte.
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
