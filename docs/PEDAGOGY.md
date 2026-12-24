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
| `pedagogy.get_axis` | signed in | an axis, its sub-axes and its terms (optionally one sub-axis) |
| `pedagogy.get_term` | signed in | a term, the dimensions it needs, its binding, the templates that use it |
| `pedagogy.search_terms` | signed in | terms by name or alias in any language; by axis or field |
| `pedagogy.propose_correction` | signed in | a proposal; emits `CorrectionProposed` (ids only) |
| `pedagogy.list_my_corrections` | signed in | the person's own proposals, newest first, with where each stands |
| `pedagogy.import_release` | platform operator | a release; emits `PedagogyCatalogReleased` once |

The gate is `tests/pedagogy_import.js`.
