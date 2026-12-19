# noema-pack-builder — bridges

## Language help — 文A bridges: every pair of en, el, ru, de, fr → en, el, ru, ar, de, fr (flow step `bridges`, after `translate`)
A bridge is one pair: the language the learner READS → their native language. The learner may read the pack's own
language or one of its translations, so every new pack gets **every pair**: from its own language into each of en, el, ru,
ar, de, fr other than it, AND from each translation into each of en, el, ru, ar, de, fr other than that translation's language
(an English pack: en→el/ru/ar/de/fr, el→en/ru/ar/de/fr, ru→en/el/ar/de/fr, de→en/el/ru/ar/fr, fr→en/el/ru/ar/de: 25 pairs), **everyday words included** (≥ 90 % of the content
words and ≥ 80 % of the everyday ones; `python3 scripts/bridge.py require <pack>` checks every pair). A translation's
bridges are made from **the translation's words**, so after it: the same steps with `--from <locale>` (files in
`bridges/from-<locale>/`; the translation is `translations/<locale>/` or `build/<id>.tr.<locale>.json` beside the pack, or
`--translation FILE`), saved with `noema_save_bridge(subject_id, native, source: "<locale>")`. Other languages when the
user asks.
For a learner who studies the pack in a language that is not their own ("my student is Russian, the pack is Greek"): a
**bridge** gives the pack's words, in the meaning they have IN the pack, in the learner's language. It is a sidecar; the
pack is not changed. Contract and rules: `references/BRIDGE.md` (or `noema_bridge_guide`).
1. Get the pack (`noema_get_pack_url`, or your own `work/<id>/build/<id>.json`) and make `bridges/` beside it.
2. `python3 scripts/bridge.py todo <pack.json> --chapters ch01` → the content words to cover, most frequent first.
3. Write `bridges/core.json`: content words only (never articles, prepositions, conjunctions, pronouns, auxiliaries),
   their forms, part of speech, band (1 everyday · 2 academic · 3 the field's term), senses as used in this pack (a
   `gloss` each), `keep` for names, `sections` key words. Per source language (BRIDGE.md §2.2): Greek and Russian — the
   lemma plus every inflected form the pack uses; Arabic — the word without clitics or article (`سلسلة`, never
   `السلسلة`; و ف ب ل ك ال are recognised by themselves), broken plurals as forms; German — the lemma (nouns capitalised as written) plus every form the pack uses, a
   compound as one entry (`Replikationsursprung`, form `Replikationsursprüngen`); French — the word without its elision
   (`hélicase`, never `l'hélicase`; l' d' qu' … are recognised by themselves), plurals and feminines as forms. Any pair
   works (en, el, ru, ar, de, fr into each other are tested).
3b. A word with two meanings in the pack: two senses, each with `cues` (words of the sentence that mean it), then
   `python3 scripts/bridge.py senses <pack.json> --word order` (every place and its sense) and
   `python3 scripts/bridge.py anchor <pack.json>` (anchors from the cues; write an anchor by hand where cues cannot tell).
3c. `python3 scripts/bridge.py terms <pack.json>` → the key words of every section ("Before you read") from the text;
   replace a list by hand where it misses what the section is about (yours are kept on the next run).
4. Write `bridges/<native>.json`: one translation per sense (the term the learner's own lectures would use, a plain
   explanation in brackets when needed), a 2–4 sentence preview per section, `"status": "draft"`.
5. `python3 scripts/bridge.py check <pack.json>` (0 errors) and `coverage`; chapter by chapter, complete each.
6. `python3 scripts/bridge.py build <pack.json> --native ru` (writes `bridges/<id>.ru.bridge.json` — one file per pair, so
   nothing is overwritten while the uploads wait for the end) → save it with
   `noema_save_bridge` (if the pack's upload is waiting, at the end with it, §6):
   call it with `subject_id` + `native` only, run the `curl` upload it returns (it names that file), then call it again
   (never paste a bridge into the call: they are 50–150 KB). Or the learner imports the file with 📥. Learners' *Report a mistake* notes come back in `noema_bridge_guide`.
7. Then each translation: steps 2–6 with `--from el` (`bridge.py todo <pack.json> --from el` …, `build … --from el --native
   ru` → `bridges/from-el/<id>.el.ru.bridge.json`, `noema_save_bridge` with `source` "el"). `bridge.py require <pack>` passes once every pair is in.
   The connector's prompt `language_help` runs these steps.
