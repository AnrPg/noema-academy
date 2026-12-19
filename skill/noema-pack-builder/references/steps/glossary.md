# noema-pack-builder — ontology, glossary

## 4c. Glossary, acronym appendix and ontology map — mandatory (flow step `glossary`; references/GLOSSARY.md, CONTENT_SPEC Q11)
After the chapters and their review, before the translations, write `work/<id>/glossary.json` and `work/<id>/ontology.json`.
**Fewer, better cards** (user rule 2026-12-17): one card per idea — an acronym and its spelled-out name, a singular and a
plural, two words for one concept are ONE card (the other words its `aliases`, every concept id in its `concepts`;
`[glossary.merge]` refuses two). **Not every capitalised string is a card** (user rule 2026-12-18, `[glossary.notword]`): the EXAMPLE sequences a text
shows (`GATC`, `CGCG`, `TTAGGG`, `GGGTTAGGGTTAGGG`, `5′-ATG-3′`, `Gly-Ala-Ser`) and bare numbers never go into the term list,
the maps' concepts or a terms block, and get no card and no research — that only spends credits. A sequence that has a NAME
and a use of its own gets its card under that name (TATA box, Shine-Dalgarno sequence, Kozak sequence, CpG island,
telomeric repeat), the sequence in its explanation; so does a specific gene or protein (`BRCA1`, `p53`: kind `term`).
Kind `acronym` only when the letters stand for words — say what each letter stands for; if none does, it is not one.
A **chemical compound** gets its card under the compound's NAME (sodium chloride, carbon dioxide), kind `term`, its formula
(`NaCl`, `CO2`) an alias, and the card teaches the compound: what it is, its structure, and a table of its key values
(molar mass, melting and boiling point, density, solubility…) from a reference (Wikipedia's chemical infobox, PubChem) in
its `refs`. A unit or a constant is a `symbol`; a Roman numeral (complex IV) or a code is no acronym.
**You write what needs research; a script writes the drills**: per card `short`, `explain`, `refs` in glossary.json and its
kit in `work/<id>/glossary.kit.json` (gist, wrongGists, does, wrongDoes, example, wrongExamples, nearTerms, cue, and for an
acronym wrongExpansions — `python3 scripts/glossary_drills.py --help`); then `python3 scripts/glossary_drills.py work/<id>
--write` builds ≥ 6 balanced drills per card and runs the leak checks; rewrite the kit field each NOTE or LEAK names and run
it again until it prints none (never hand-edit the drills). A translation: `translations/<locale>/glossary.kit.json` and
`--locale <locale>`. Then:
- **Two steps, two models.** Flow step `ontology` (Opus): the term list — one entry per idea with `id`, `kind`, `term`,
  `aliases`, `concepts`, the acronyms' `expansion` and `parts` — and the whole `ontology.json`; check it with
  `pipeline.py check work/<id> ontology`. Then (after the model handoff stop) flow step `glossary` (Sonnet): research and
  write every card's words and drills by the rules below; `pipeline.py check work/<id> glossary`.
- **a card for EVERY term, acronym and symbol the lessons use**: every `map.concepts` entry, every `map.known` one from an
  earlier step (`@id`), every terms-block term, every acronym of the text, every `subject.authoring.known` term the chapters
  use. Each card: `id`, `kind` (term · acronym · symbol), `term` (the whole word the learner reads — never a stem such as
  `πουριν*`), `aliases`, `short` (30–320 characters: what the drills test), `explain` (≥ 60 words: what it is, why it
  matters, how it works, real sizes or an example, what it is confused with), `category`, `concepts` (the map ids it stands
  for), `related`, `confusedWith [{id, why}]`, a `mnemonic` where one helps, **≥ 6 drills of its own** `[{q, a, options?,
  why}]` (built by `glossary_drills.py` from the kit) that test the card independently of the lesson — **at least half of them choices** with ≥ 3 options (the answer
  and plausible wrong ones), a typed answer of **at most 3 words**, each asking something different, and none that gives
  its answer away (the answer-leak checks of the lessons' exercises apply to them: never the answer in the question, no
  option twice, no "all of the above", the right option never the longest, the only careful one or a copy of the card) —
  and `refs [{title, url}]`;
- **reuse the cards the app's own glossary already has — FIRST, before writing any card** (references/GLOSSARY.md §3b):
  set subject.json `field` to the pack's field (an id from `noema_vault_fields_find`), then call `noema_glossary_lookup`
  with `items` = every term, acronym and symbol of the term list, each `{term, qid}` with the Wikidata item of its meaning
  when you know it (an item found is THE match: nothing else to read), and `subject_id`. A term without an item gets every
  meaning its word has, one line each (entry id, expansion, [field], short definition, uses), the one in this pack's field
  marked *likely*: read them for this pack and decide. Run the `curl` it gives (→ `work/<id>/glossary.lookup.json`), then
  `python3 scripts/glossary_shared.py work/<id>` (what it would copy) and `--write`: it takes the item's entry, the entry
  copied before and the likely meaning; any other word with meanings needs `--pick TERM=<entry id>` or `--skip TERM` (this
  pack writes its own card, which joins the glossary when the pack is saved; `--skip` a likely one that is another idea).
  Each copy is in this pack's language, keeps this pack's id and concepts, and gets a link `shared: {id, hash}` (the app
  keeps one memory per idea). Adapt a copy's words where this pack needs, keep the link; write only the cards still empty,
  each with its `wikidata` item when you know it. If the lookup finds nothing although older packs use these terms, call it
  with `action: "backfill"` (again with the cursor it gives, until done) and look up again;
- **research every term yourself, online — not only from the sources or the lesson.** A card TEACHES the concept whatever
  the lesson says of it (a lesson that only names a term still gets a card that explains it in full, like a good
  encyclopedia). Look each term up (web search: textbooks, review articles, encyclopedias, standards, the field's reference
  ontology and its definitions), write the card from that research, check it against the sources (say so where they
  disagree), and list where you read it in `refs` (≥ 1 that is not one of the pack's sources). Never "in this lesson" or
  "this chapter" in a card. With sub-agents, give each a batch of terms and this instruction;
- **every acronym expanded part by part**: `expansion` and `parts [{part, stands, what, ref}]` for every part; a part that is
  itself an acronym or a term gets its own card, linked with `ref` (CMG = Cdc45–MCM–GINS → cards for CMG, Cdc45, MCM, GINS);
- **ontology.json — a classification of the FIELD as its experts make it, never of the pack.** Chapters, units and lessons
  are how the pack teaches, not how the field is organised: none of them is ever a node (the app's per-chapter view shows
  each chapter's cards inside the field's own hierarchy). First find the reference ontology or classification of the domain
  and follow its classes, relations and definitions — OBO Foundry / Gene Ontology / Cell Ontology / ChEBI for biology,
  SNOMED CT or MeSH for medicine, ChEBI and IUPAC for chemistry, MSC for mathematics, ACM CCS for computing, FIBO or JEL
  for economics and finance, WordNet for language, CIDOC CRM or the Getty vocabularies for history and art, BFO / SKOS for
  anything else — or design one in that style where none fits (references/GLOSSARY.md §1). Then:
  - a `root` (the science or discipline) and the broader ideas as `nodes`, each with a genus–differentia `def`
    ("a *broader class* that *what sets it apart*", ≥ 8 words) and `synonyms` where the field has them;
  - **a branched hierarchy**: every card under the class it is a kind of (`is_a`), the whole it is part of (`part_of`), or
    what it is an example or member of (`instance_of`, `member_of`), up to the root; **≥ 3 levels** below the root
    (root → branches → classes → terms, subclasses where the field has them); **≤ 12 children** directly under one class
    (more: add the intermediate classes the field uses); no `is_a` circle; a term may have two parents;
  - **interconnected**: **≥ 5 kinds of relation** and cross-links beyond the hierarchy for **≥ half the cards** — `occurs_in`,
    `located_in`, `participates_in`, `has_input`, `has_output`, `precedes`, `requires`, `produces`, `catalyzes`,
    `regulates` / `positively_regulates` / `negatively_regulates`, `activates`, `inhibits`, `binds`, `implies`,
    `contrasts_with`… (the kinds this field needs; `related_to` only as a last resort; a part written from the part);
- then translate the cards with the chapters: `translations/<locale>/glossary.json` (same ids and order, the words only;
  `nodes [{id, label, def}]` for the broader ideas in that language).
`python3 scripts/pipeline.py check work/<id> glossary` lists every term without a card and every rule of the map's shape
(`[ontology.hierarchy|domain|relations]`, `[glossary.research]`), and fails while one stands; `make_pack.py` lists the same
lines as `UPLOAD WILL REFUSE`, and the upload refuses the pack until they are fixed.
- **An older step** (no glossary — the app then shows "no glossary yet" and derived cards — or a flat map whose terms sit
  under chapters): repair it like any refused pack (below: `noema_get_pack_url` → `unpack.py … --repair`), rewrite its
  `glossary.json` and `ontology.json` by these rules, translate them, `make_pack.py`, and upload it again with the same id.
