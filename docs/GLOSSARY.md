# Glossary, acronym appendix, term drills and the ontology map

Every pack (every Roadmap step) has a **glossary** of the terms its lessons use and a separate **acronym appendix** in which
every acronym is expanded and each of its parts explained, and a **map of its field** (the ontology) that places every term
among the broader ideas of the field. They matter most where the vocabulary is the subject: chemistry, biology, genetics,
physics, medicine, economics, mathematics. The rule is `pack.glossary`, quality rule **Q11** of `tools/CONTENT_SPEC.md`.

The case it was made for: a Roadmap step on DNA replication named **CMG** in its first node and later said it comes from
**Cdc45–MCM–GINS**, explaining none of them. Under Q11 the pack has a card for CMG with its expansion and every part, and
Cdc45, MCM and GINS each have their own card, linked from CMG's parts.

## 1. The files

A subject folder has two more files, next to `subject.json`:

```
glossary.json                          → pack.glossary   (src/contracts/schemas/noema.glossary.v1.schema.json)
ontology.json                          → pack.ontology   ($defs/ontology of the same schema)
translations/<locale>/glossary.json    → the translation file's "glossary" (same ids and order, the words only)
```

**Two steps, two models (docs/PIPELINES.md §3b).** The pipeline makes them in two steps: `ontology` (Opus) writes the
term list — one entry per idea, with `id`, `kind`, `term`, `aliases`, `concepts`, the acronyms' `expansion` and `parts` —
and the whole `ontology.json`; its check (`pipeline.py check work/<id> ontology`) holds the list and the map to
`[glossary.present|coverage|merge|acronyms]` and `[ontology.*]` and does not yet ask for the words. `glossary` (Sonnet)
then researches and writes each card's words and the drill kit, and its check holds every rule of this page.

`tools/new_subject.py` and the skill's `start_subject.py` start them empty; `tools/build.py` (library packs), the skill's
`make_pack.py` and `unpack.py` carry them into the pack, its version hash and each translation file, and back out.

### A card (`glossary.json` → `entries[]`)

```json
{ "id": "cmg", "kind": "acronym", "term": "CMG", "aliases": ["CMG helicase"],
  "expansion": "Cdc45–MCM–GINS",
  "parts": [ { "part": "C", "stands": "Cdc45", "what": "…", "ref": "cdc45" },
             { "part": "M", "stands": "MCM", "ref": "mcm" },
             { "part": "G", "stands": "GINS", "ref": "gins" } ],
  "short": "The replicative helicase of eukaryotes: Cdc45, the MCM2–7 ring and GINS, assembled at origins in S phase.",
  "explain": "≥ 60 words of Markdown: what it is, why it matters, how it works, real sizes or an example, what it is confused with",
  "category": "Replisome", "concepts": ["cmg"], "related": ["origin"],
  "confusedWith": [ { "id": "mcm", "why": "MCM alone is loaded in G1 but does not unwind; CMG is the active helicase" } ],
  "mnemonic": "…",
  "drills": [ { "q": "…", "a": "…", "options": ["…"], "why": "…" } ],
  "refs": [ { "title": "Bell & Labib, Chromosome duplication in S. cerevisiae (Genetics, 2016)", "url": "https://…" },
            { "title": "Gene Ontology: CMG complex (GO:0071162)", "url": "https://…" } ] }
```

* `kind`: `term`, `acronym` or `symbol`. `short` is the summary the drills test (30–320 characters); `explain` the whole
  card. An acronym has its `expansion` and **every part** (`part`, `stands`, `what` — or `ref`, the part's own card). A part
  that is itself an acronym or a term needs its own card.
* **One card per idea** (user rule 2026-12-17): an acronym and its spelled-out name (ORC and *origin recognition complex*),
  a singular and its plural, two words for one concept of the maps are **one** card — the other words its `aliases`, every
  concept id in its `concepts`. A plain DNA / RNA sequence (`TTAGGG`, `GATC`, `5′-ATG-3′`: four or more of A, C, G, T, U and
  N, or a span between its 5′ and 3′ ends) is a string of the field, not an acronym: neither Q0 nor this rule asks a card for
  it (`SEQUENCE`, `withoutSequences`, `termmatch.ts`). A real acronym made of those letters may still have a card.
* `drills`: at least 6 questions of the card's own, **built by code from the card's kit** (below, *The drill kit*), that test the card **independently of the lesson** (never the answer
  inside the question; a choice question has its answer among its options), mostly tapped — see *Quality of the drills*.
  The app makes many more from the cards.
* `concepts`: the ids of `map.concepts` / `map.known` the card stands for (else it is matched by its words).
* `domain: true` marks a card that is a broader idea of the field rather than a term of the lessons.
* `refs`: where the author **researched the term beyond the pack's sources** (≥ 1 that is not one of them) — see *Research*.

### Research: every card teaches the idea on its own

A card and a broader idea of the map **teach the concept whatever the lesson or the sources say of it**: a lesson may only
name a term, a source may define it in passing, the card still explains it in full, as a good encyclopedia or textbook
would. So the author (Claude with the skill or the connector, any sub-agent) **looks every term up online**, independently of
the sources and of the lesson — textbooks, review articles, encyclopedias, standards, the field's reference ontology and
its definitions — and writes the card from that research, checked against the sources (where they disagree, the card says
so). The card lists where it was read in `refs` (`[{title, url}]`). A card never speaks of "this lesson" or "this chapter",
and names the term as the learner reads it: a whole word, never a stem of the knowledge map (`πουριν*` belongs in
`map.concepts`; the card says *πουρίνη*).

### The ontology (`ontology.json`)

```json
{ "root": "molecular-biology",
  "nodes": [ { "id": "molecular-biology", "label": "Molecular biology", "kind": "science",
               "def": "The branch of biology that studies the molecules of the cell and how they carry, copy and express genetic information." },
             { "id": "protein-complex", "label": "Protein complex", "def": "A stable assembly of two or more proteins that works as one machine." },
             { "id": "helicase", "label": "Helicase", "def": "A protein complex that unwinds a nucleic-acid double helix using the energy of ATP." },
             { "id": "replisome", "label": "Replisome", "def": "A protein complex that copies DNA at a replication fork." },
             { "id": "dna-replication", "label": "DNA replication", "kind": "process",
               "def": "A biological process that makes two copies of a DNA molecule from one." } ],
  "relations": [ { "from": "protein-complex", "rel": "part_of", "to": "molecular-biology" },
                 { "from": "helicase", "rel": "is_a", "to": "protein-complex" },
                 { "from": "replisome", "rel": "is_a", "to": "protein-complex" },
                 { "from": "cmg", "rel": "is_a", "to": "helicase" },
                 { "from": "cmg", "rel": "part_of", "to": "replisome" },
                 { "from": "mcm", "rel": "part_of", "to": "cmg" },
                 { "from": "replisome", "rel": "participates_in", "to": "dna-replication" },
                 { "from": "dna-replication", "rel": "has_input", "to": "dna" },
                 { "from": "cmg", "rel": "binds", "to": "dna" } ] }
```

Every card is a node by its own id; `nodes` holds the broader ideas of the field — the science, its branches, the classes
its terms are kinds or parts of, the processes they take part in — each with its definition `def` (genus and differentia:
"a *broader class* that *what sets it apart*", ≥ 8 words) and `synonyms` where the field has them. The map may be broader
than the pack, but stays focused on what the pack teaches.

**How the map is built — the style of real ontologies.** The map is a classification of **the field as its experts make
it**, never of the pack: chapters, units, lessons and weeks are how the pack *teaches*, not how the field is organised, so
none of them is ever a node (the per-chapter view of the app shows each chapter's cards inside the field's own hierarchy).
Before writing it, the author looks for the reference ontology or classification of the domain and follows its classes,
relations and definitions — or designs one in that style where none fits:

| Field | Reference to follow |
|---|---|
| biology (genes, cells, anatomy, chemistry of life) | the OBO Foundry ontologies — Gene Ontology, Cell Ontology, Uberon, ChEBI, PRO — and their Relation Ontology |
| medicine, nursing, pharmacology | SNOMED CT, ICD-11, MeSH, ATC |
| chemistry | ChEBI, IUPAC nomenclature and the Gold Book |
| physics, engineering, units | QUDT, the SI brochure, IEC / ISO vocabularies |
| mathematics | the Mathematics Subject Classification (MSC), OntoMathPRO |
| computing | ACM Computing Classification System, standards (IEEE, W3C, ISO) |
| economics, finance, law | JEL, FIBO, LKIF |
| languages and linguistics | WordNet (hypernyms, meronyms), GOLD, the Universal Dependencies |
| history, art, culture | CIDOC CRM, the Getty vocabularies (AAT, TGN) |
| any other field | BFO (continuants and occurrents), SKOS broader / narrower for a thesaurus |

The rules the checks hold every map to (`[ontology.hierarchy]`, `[ontology.domain]`, `[ontology.relations]`):

* **A real hierarchy**: a `root` (the science or discipline); every card under the class it is a kind of (`is_a`), the whole
  it is part of (`part_of`), or what it is an example or member of (`instance_of`, `member_of`), up to the root; at least
  **3 levels** below the root (root → branches → classes → terms, and subclasses where the field has them); at most **12**
  children directly under one class (more: group them under intermediate classes, as the field does); no `is_a` circle. A
  term may have more than one parent (the map is a graph, like the Gene Ontology), the outline then shows it under each.
* **Defined classes**: every broader idea has its `def`, like the textual definition of every class of an OBO ontology.
* **Interconnected**: at least **5 kinds of relation** in all, and relations beyond the hierarchy for at least **half** the
  cards — what each takes part in, takes in and gives, needs, regulates, binds, implies, is confused with.

Relation kinds (`RELATIONS`, `src/features/content/domain/glossary_model.ts`), in seven families the app filters by:

| Family | Kinds |
|---|---|
| hierarchy (the outline's tree) | `is_a`, `part_of`, `instance_of`, `member_of` |
| place | `located_in`, `occurs_in`, `adjacent_to` |
| process | `precedes`, `participates_in`, `has_input`, `has_output`, `causes`, `produces`, `consumes`, `requires`, `enables`, `catalyzes`, `derives_from`, `develops_from`, `transforms_into`, `transports`, `encodes`, `uses`, `implies` |
| regulation | `regulates`, `positively_regulates`, `negatively_regulates`, `activates`, `inhibits`, `influences` |
| interaction | `binds`, `loads` |
| property | `capable_of`, `has_role`, `property_of`, `measures`, `unit_of`, `applies_to`, `created_by` |
| comparison | `contrasts_with`, `opposite_of`, `equivalent_to`, `synonym_of`, `related_to` |

Most follow the OBO Relation Ontology (each kind's RO id is in `RELATIONS`). A part is written from the part (`part_of`,
never `has_part`); `related_to` is the last resort. Every card is in at least one relation and the map is one connected
piece. A translation's `glossary.json` may carry `nodes` (`[{id, label, def, synonyms}]`): the broader ideas in its language.

## 2. The rule (`pack.glossary`, Q11)

> **Enforced again since 2026-12-20, at the owner's request** (`RULE_SWITCHES.glossary: true` in
> `src/features/content/domain/switches.ts`; paused from 2026-12-17 to 2026-12-20). Set to `false`, every error of this rule —
> the cards, the ontology, the cards' drills, the translated cards — is reported as a `[paused]` warning, and pipeline.py's
> `glossary` step passes; `switches.test.ts` asserts the switch's value.

`checkGlossary` (`src/features/content/domain/glossary.ts`) runs inside `checkPack` for packs with `authoring.rules ≥ 2`.
Each message starts with its check:

| Check | What it asks |
|---|---|
| `[glossary.present]` | the pack has its glossary and its ontology |
| `[glossary.cards]` | unique ids, a kind, a term, `short` 30–320 characters, `explain` ≥ 60 words, links that exist |
| `[glossary.coverage]` | a card for every `map.concepts` entry, every `map.known` one from an earlier step (`@id`), every terms-block term, every acronym the text uses (found like Q0's `concept.undeclared`) and every `subject.authoring.known` term the chapters use |
| `[glossary.acronyms]` | an acronym's expansion and parts; an acronym inside the expansion or a part (MCM, GINS) has its own card |
| `[glossary.drills]` | ≥ 3 drills of its own, each with a question and an answer, none with its answer in the question, a choice's answer among its options |
| `[glossary.drillForm]` | ≥ 6 drills, at least half of them choices, a choice with ≥ 3 options (as written), a typed answer of ≤ 3 words — errors for packs built since `QUALITY.glossary.drillsSince` (2026-12-17 12:00 UTC) |
| `[ontology.map]` | every card in a relation, known relation kinds, ends that exist, ≥ 2 broader ideas, one connected map |
| `[ontology.hierarchy]` | a root; every card under a class up to the root; ≥ 3 levels; ≤ 12 children per class; no `is_a` circle |
| `[ontology.domain]` | no chapter, unit or lesson as a node (nor the chapters' titles as its classes); every broader idea has a `def` of ≥ 8 words |
| `[ontology.relations]` | ≥ 5 kinds of relation; relations beyond the hierarchy for ≥ ½ of the cards |
| `[glossary.research]` | ≥ 1 `refs` per card that is not one of the pack's sources; never "this lesson"; whole words, never a stem |
| `[glossary.merge]` | one card per idea: no word (term, alias, expansion) of one card is a word or plural of another's, no two cards stand for one concept — errors for packs built since `QUALITY.glossary.mergeSince` (2026-12-18 00:00 UTC) |
| `[glossary.notword]` | no card, term or alias for what is not a word to learn — the EXAMPLE sequences a text shows, so no credits go into researching them; coverage asks no card for them either: a DNA / RNA sequence (`GATC`, `CGCG`, `5′-ATG-3′`), a peptide in three-letter code (`Gly-Ala`, `Gly-Ala-Ser`), a bare number (`42`, `−40`; a sign alone is a symbol) — an acronym whose letters happen to be base letters keeps its card when its expansion says what they stand for and names no bases (`TCGA`, The Cancer Genome Atlas); a site or motif named after its sequence gets its card under that name (CpG island, TATA box), the sequence in its explanation; the app never shows such a card (nor any reference to it), even in an older pack or a translation (user rule 2026-12-18; errors since `mergeSince`) |

**Quality of the drills** (user rule 2026-12-17). A card's own drills follow the rules of a lesson's exercises:
`leaks.ts` reads each card as a small chapter of its own (`glossaryChapters`: its drills with options as choices, its
summary and explanation as the theory) and runs the same deterministic answer-leak checks (docs/ANSWER_LEAKS.md: no
option twice, no "all of the above", the right option not the longest, the only careful one or a copy of the card, one
drill's answer not in another's question…), at the same levels and behind the same gate, in the pack's language and in
every translation's. The answer is found among the options the way the drill grades it (accents, case and punctuation do
not count). `[glossary.drillForm]` asks many drills per card, mostly tapped: ≥ 6, at least half choices with ≥ 3 options,
a typed answer of at most 3 words (`QUALITY.glossary.drillsNew`, `drillOptions`, `drillWords`).

### The drill kit (user rule 2026-12-17)

The author (Claude, a sub-agent) writes only what needs research and judgement; code writes the drills. Per card, beside
`short`, `explain` and `refs` in `glossary.json`, a **kit** in `glossary.kit.json` (an authoring file next to it, never put
in the pack):

```json
{ "format": "noema.glossary-kit/v1", "cards": { "cmg": {
    "gist": "The active eukaryotic helicase built from three parts at the start of S phase",
    "wrongGists": ["The primase that lays short RNA starters on the lagging strand template", "…", "…"],
    "does": "It unwinds the parental duplex ahead of the fork, on the leading template",
    "wrongDoes": ["It joins Okazaki fragments into one continuous lagging strand", "…", "…"],
    "example": "Budding-yeast replisomes moving along a chromosome arm",
    "wrongExamples": ["Bacterial DnaB rings loaded by DnaC at oriC", "…"],
    "nearTerms": ["MCM double hexamer", "DNA polymerase epsilon", "PCNA"],
    "cue": "the eukaryotic replicative helicase, active only after origin firing",
    "wrongExpansions": ["Cdt1–MCM–ORC", "Cdc6–ORC–GINS"] } } }
```

`python3 scripts/glossary_drills.py <dir> --write` (`buildDrills`, `src/features/content/domain/glossary_drills.ts`, through
`noema-tools.cjs` op `glossary.drills`) writes ≥ 6 drills per card: *what is it* (gist among the wrong gists), *what does it
do* (does among the wrong ones), *which term does this describe* (the card's own summary with its term masked, among the near
terms), *which is an example*, *what is it a kind / part of* (the class the ontology puts it under, among the other classes),
an acronym's expansion and two of its letters, and one typed answer of ≤ 3 words from the cue. The questions are in the
pack's language (English, Greek, German, French, Russian; another language gets English and a note). The wrong options are
the ones closest in length to the right one (and with a number where it has one); the right option stands at a stable
place (the app shuffles them again); no question carries another drill's answer. Then it runs the answer-leak checks on them
and prints a `NOTE` for each kit field to rewrite (a gist that names the term or copies the card, a wrong option far
shorter, a number only the right option has, a missing field) and a `LEAK` for each finding; it exits 1 until there is none.
A translation has its own kit (`translations/<locale>/glossary.kit.json`, same ids) and `--locale <locale>`.

`checkTrGlossary` (`[glossary.translated]`) asks every card in each translation (short and explain at least, the same parts
and drills).

The last four checks (user rule 2026-12-17) bind packs built since `QUALITY.glossary.ontologySince` (2026-12-17 12:00
UTC) — warnings before, so a step built earlier is upgraded by repairing it (§3) and uploading it again.

**Errors** for packs built since `QUALITY.glossary.since` (2026-12-16 14:00 UTC) through the connector (`requireQuality`:
`noema_finish_upload`, `noema_check_pack`, a lesson update) or made by Claude or Gemini; **warnings** for older packs and
learner-made ones. `make_pack.py` lists them as `UPLOAD WILL REFUSE` (like every pack rule but the answer leaks, which stop it), the
pipeline's `glossary` step fails on them, and the upload refuses the pack; `tools/build.py` makes them errors once a
library subject has its `glossary.json` (warnings before). The pipeline has a step `glossary` (after `review`, before
`translate`; `pipeline.py check <dir> glossary`), and `translate` asks `translations/<locale>/glossary.json` too.

Acronym detection skips roman numerals with `ROMAN = /^X{0,3}(?:IX|IV|V?I{0,3})$/` (`termmatch.ts`). The older filter
`^[IVXLCDM]+$` silently skipped real acronyms such as MCM, CD, DC, MD and CV; Q0 and the glossary share the new one.

## 3. Upgrading an older pack's glossary and map

A step built before these rules (no glossary, or a flat map: every term straight under a chapter, `requires` only) is
repaired, never rebuilt: `noema_get_pack_url` → curl → `unpack.py PACK.json work --repair`, then rewrite
`work/<id>/glossary.json` (research every term, `refs`) and `work/<id>/ontology.json` (the field's classification, as
above), their translations (`translations/<locale>/glossary.json`, nodes included), `pipeline.py check work/<id> glossary`,
`make_pack.py` and upload again with the same id. `noema_quality_audit` names the packs and the checks that fail.

## 3b. The app's glossary

The app keeps a glossary of its own, behind the scenes: every glossary card any pack brings goes into it, and before a new
pack writes a card it looks the term up there and takes the card that already exists. So the glossary grows with every pack
anyone saves (crowdsourced), and a term needs its researched card once. The learner never sees it as such: a copied card is
a card of the pack like any other. Each pack stays whole on its own (it opens, imports and exports alone, with every card);
the copy's link says which cards of different packs are one idea (one memory, in a later change). That change is made:
one memory for every copy (§5 "Term drills").

* **One entry per meaning, not per word.** A word can mean different things: an acronym above all (*ORC* = origin
  recognition complex in biology, *ORC* = Optimal Reactive Control in control theory), a symbol (*P* = power, pressure,
  probability), a term across fields (*cell* in biology, in electrochemistry). The meaning is found in two tiers:
  1. **By its Wikidata item** (`wikidata: "Q…"` on the card) — the cheap way, and a hint, never the only one. An item is the
     same meaning in every language and spelling. Before a card goes in, the connector checks the item against Wikidata (a
     label or an alias, in any language, must be the card's term, an alias or its expansion, folded); a mismatch is not
     stored (the card goes in by its word, and the save answer says what the item names). The refused item is not in the
     card the glossary keeps either, in any language; the saved pack is not changed. A lookup that sends a term with
     its item gets that entry back as THE match and reads nothing else.
  2. **By its word otherwise — the agent decides.** A term without an item (or whose item is not in the glossary yet) gets
     every meaning its word has, one compact line each: the entry id, its expansion, its field, a short definition
     (≤ 110 characters) and how many packs use it. The agent reads them in the context of its pack and picks one or none
     (and then writes its own card, which joins the glossary when the pack is saved). A word with ONE meaning in the pack's
     field is marked *likely*; the whole entries stay in the downloaded file, never in the chat. Never when the lookup was
     cut by its limit: then nothing is likely, and the agent looks the rest up in smaller batches.
* **Acronyms need nothing more**: the word finds every meaning; the item or the agent picks. (An expansion sent with the
  acronym marks the likely meaning by it.)
* **Without an item, an entry is provisional**, stored under its text sense: `a:<acronym>|<expansion>`,
  `s:<symbol>|<what it stands for>|<field>`, `t:<term>|<field>` — the field an id of the vault's field graph
  (`noema_vault_fields`, docs/VAULT.md §1b), never free text: the subject's `field` (subject.json, found with
  `noema_vault_fields_find`), else the one accepted field named like the root of the pack's ontology. That field is found by its name in
  any UI locale, or an alias, case aside. A card with neither an
  item nor a field is left out (the save answer says so). When a card later brings the item of a provisional entry, the
  entry takes it (*linked*), or joins the entry that already has it; `noema_glossary_aliases` keeps its old sense and old id,
  so every pack's link (`shared.id`) and every later card still find it.
* **First card wins.** The first card of a meaning makes the entry; its author may still refresh it while no other pack
  uses it; later cards keep it as it is, except that the words of a locale it lacks join (`i18n`, existing locales win).
  Every save rewrites the pack's uses (`noema_glossary_uses`: learner × pack × card → entry); a lookup ranks the meanings
  by them.
* **Storage** — `cloud/supabase.sql` §21: `noema_glossary` (sense, qid, kind, term, expansion, field, lang, keys, card,
  i18n, onto, hash), `noema_glossary_aliases`, `noema_glossary_uses`. Study content only: who wrote an entry is never
  returned; the tables are read and written only through `noema_glossary_contribute` and `noema_glossary_find`.
* **Keys** (`src/features/content/domain/glossary_share.ts`): `q:<item>`; `x:<exact>` for an acronym, a symbol or a word of
  one or two characters (ORC is not *orc*; *K* is not *k*); `w:<folded>` for the rest (no accents, lower case, dashes and
  spaces as one space; a Latin word's plural *s* dropped as a second key). A card is found by its term, every alias and its
  expansion; a lookup also tries every word exactly as written (*mRNA*, *m/s*). It is found by the words of every
  translation the pack has too (a Greek lookup of *ελικάση* finds the English entry). An entry's `i18n` holds the card in each language that
  brought it, the pack's own included, so an entry written in English still gives a Greek pack its Greek card.
* **When cards go in** — every upload (`noema_finish_upload`, `noema_save_pack`, saga step `glossary`) and every saved
  translation (`noema_save_translation`: its words join). `noema_glossary_lookup` action `backfill` puts the packs saved
  before §21 in, a few a call, with a cursor.
* **The link** — `shared: {id, hash}` on the copied card (`noema.glossary.v1` schema; `[glossary.cards]` checks that `id`
  is an entry id and `hash` 6–64 characters). The hash is the entry's content hash (its words and drills, never its id or
  its link) when it was copied: a different hash later means one of the two changed.
* **In the pipeline** — step `glossary`, before writing any card: `noema_glossary_lookup` with `items` = every term,
  acronym and symbol of the term list, each `{term, qid}` with its Wikidata item when known, and the pack's `subject_id` →
  `curl` the file to `work/<id>/glossary.lookup.json` → `python3 scripts/glossary_shared.py work/<id>` (a dry run: what it
  would copy) → `--write`. It copies the item's entry, the entry copied before, and the *likely* meaning; any other word
  with meanings needs `--pick TERM=<entry id>` (8 characters are enough) or `--skip TERM` (this pack writes its own). A
  copy is in the pack's language (the entry's card, or its words in that language; else it is not copied), keeps this
  pack's `id` and its own `concepts` (never the source's), gets the link and the entry's item, keeps `related`,
  `confusedWith` and `parts[].ref` only where they name a card of this pack, and brings its words in every other language
  the entry has (`translations/<locale>/glossary.json`, in the pack's order). Cards that already have their own words are
  filled only with `--replace`. The entry's place in its own map is printed, as a hint for this pack's ontology (which the
  script never changes). Then the cards still empty are written as usual — with their Wikidata item when known — and every
  rule of this page holds for the copies too (they are checked like any card: research, drills, leaks).
* **Safe to install late** — nothing depends on the tables: a database without §21 saves packs as before (the upload says
  so), and the lookup says how to install it (run `cloud/supabase.sql` again: every statement is idempotent).

## 4. Where Claude is told

The connector's instructions (`src/connector/protocol.ts`), the tool texts of `noema_glossary_lookup`, `noema_authoring_guide`, `noema_tutor_session`,
`noema_curriculum_task`, `noema_finish_upload`, `noema_lesson_update_task` and `noema_lesson_update_submit` (mirrored in
`src/contracts/schemas/noema.mcp-tools.v1.schema.json`), the pipeline step `glossary` (`tools/pipelines/steps.json`), the
skill's step 4c (`skill/noema-pack-builder/SKILL.md`), CONTENT_SPEC Q11 and this file (the skill's `references/GLOSSARY.md`).

A **lesson update** (docs/LESSON_UPDATES.md) that brings a new term brings its card: the op
`{"op": "glossary", "entries": [cards], "nodes": [...], "relations": [...], "i18n": {"<locale>": [cards translated]}}` adds
new cards only, grows the pack's glossary and ontology and each translation's glossary, and is listed in the review.

Tutor mode (docs/TUTOR_MODE.md) holds the map of its first reply to the same shape: `checkDomainMap`
(`src/connector/services/tutor.ts`) refuses an ontology that is not a deep, branched classification of the domain with
several kinds of relation.

## 5. In the app

* **📖 terms button** at the start of every lesson and chapter: a sheet of the cards it uses, acronyms first, each opening
  to its whole card; *Drill these terms* starts a drill of them.
* **First use, linked**: the first occurrence of each card's term (or alias) in a lesson is a link to its card; hovering or
  focusing it shows the card in a scrollable popover; on a touch screen the first tap shows it, a second opens the card.
  Code, formulas and headings are never linked.
* **Glossary** (`#/glossary[/<id>]`): the acronym appendix and the terms, searchable, by chapter, and *To drill* with four
  toggles: all, due today, never drilled, seen before (drilled at least once). *Choose cards to study* shows a checkbox on
  every card and the quick actions (pick the cards shown, clear, drill them). The picks are kept across tabs, searches and
  chapters, but the dock counts, clears and drills only the picked cards the current view shows (the others stay picked for the
  views that show them); a view with no cards has no dock. On a small screen the dock's count takes its own line rather than
  breaking into syllables, and the dock stays above the bottom tabs and clear of the tutor's corner (tests/glossary_dock.js).
  Each card shows its five mastery dots.
* **Term drills** (`#/termdrill`): the cards picked, again and again until each is known — what a term is, which term a
  summary describes, how it is spelt, what an acronym and each of its letters stand for, where it sits in the field,
  its category, the term it is confused with, and the card's own drills; recognising first, harder questions as a card's
  streak grows, almost all tapped: a letter of an acronym is a choice among the other letters' meanings, and only an answer
  of at most 3 words is typed (a longer one is revealed and judged) (`src/features/study/domain/termdrill.ts`). A card is
  known after `need` right answers in a row (2 at first); a miss sets the streak to 0, asks one more (≤ 4) and
  brings the card back 2–3 questions later. ⏱️ timed mode: 20 s a question. At the end each card's result goes to its
  long-term memory (FSRS, key `gl:<id>`, event `card.reviewed`: 4 right every time, 3 right after extra questions, 2 one
  miss, 1 two or more), so the glossary shows when it is due again. **A card copied from the app's glossary (§3b) has ONE
  memory for every pack's copy**: key `gs:<shared.id>` in the account's subject `app:glossary` (never a pack: a pack id has
  no colon), so drilling *helicase* in one pack makes it known in every pack that has it (`StudyApp.termPlace`). A memory
  from before the card was shared is kept: until the shared memory exists, the pack's own `gl:<id>` is the one shown, and
  the first drill moves it over (`card.imported`, then the review). Only a shared memory that does not exist yet is
  imported, so every projection of the log (the app's, the study read models) takes it the same way.
* **Ontology map** (`#/ontology[/<id>][?view=…]`) in four views: **outline** (the tree of kinds, parts, examples and
  members, the other relations beside each), **graph** (a force layout: zoom, pan, select a node to see its card or its
  definition and neighbourhood, focus on it; a **type of node in the legend shows that type alone**, a second tap shows all;
  a family of relations can be hidden), **relations** (every relation grouped by kind, **filtered** by family, by kind, by
  type of node and by chapter) and **by chapter** (each chapter's cards **in the same classification of the field**: the
  broader ideas above them shown greyed, only to place them). Relation names, their families and the headings are in the
  interface's language (`engine.onto.rel.*`, `engine.onto.relb.*`, `engine.onto.fam.*`).
* Each card shows its `refs` (*Read more*).
* A pack **without** a glossary (every pack made before the rule, Gemini-made packs) gets one derived in the app from its
  knowledge maps (`deriveGlossary`: `map.concepts` with their definitions, `map.known` that is not everyday life, terms
  blocks), so every feature above works on older packs too — marked as derived on the map and on each card. A stem of a
  map (`πουριν*`) is shown as the first whole word the lessons write (*πουρίνες*; the stem and "…" if they write none) and
  kept only to find the term. The derived map holds only what each concept builds on (`requires`) under the subject's
  name: it never makes the chapters classes of the field. The real map comes with the pack's own glossary (§3).
* A translation's `glossary` is shown when the app reads that language.

Code: `src/features/content/domain/{glossary,glossary_model,termmatch}.ts` (the rule and the model),
`src/features/study/domain/{termdrill,ontology-layout}.ts`, `src/features/study/ui/glossary.ts` and
`ui/screens/{glossary,termdrill,ontology}.ts`, styles `engine/src/38_glossary.css`. Tests: `glossary.test.ts`,
`termdrill.test.ts`, `src/features/lesson-updates/application/update.test.ts`, `tests/a11y.js` (the glossary and the four
views of the map on `tests/fixtures/demo-physics`, which has a glossary of its own).

The glossary's sheet is now `src/features/study/ui/css/glossary.css` (P4, 2026-12-24), at the same place in `engine/engine.css`.
