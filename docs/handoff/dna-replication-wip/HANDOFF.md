# START HERE: where everything is and what you need

1. **Repo and branch:** `https://github.com/anrpg/noema-lite`, branch `claude/project-thread-zxq9zq`, folder `docs/handoff/dna-replication-wip/`.
   ```bash
   git clone --branch claude/project-thread-zxq9zq --single-branch https://github.com/anrpg/noema-lite.git
   cd noema-lite/docs/handoff/dna-replication-wip
   ```
   (Or download single files: `https://raw.githubusercontent.com/anrpg/noema-lite/claude/project-thread-zxq9zq/docs/handoff/dna-replication-wip/bundle/<file>`.)
2. **Files you need, all in `bundle/`:** `work-folders.tgz` (P1 and P2 work folders), `glossary-builder-and-scripts.tgz`,
   `p2-scratch-with-new-glossary.tgz`, `p2-glossary-uploaded.json`, `book-excerpts.tgz.enc` (encrypted; ask the owner for the passphrase),
   plus the older `p1-work.tgz`, `helper-scripts.tgz`, `p2-original-download.json`, `R12-book-sources-report.md`, `ORIGINAL-HANDOFF-2026-12-16.md`.
   Restore commands are in section 2 below (replace `<bundle>` with the `bundle/` folder).
3. **Access you need:** the noema-lite connector signed in to the **owner's** account (check with `noema_whoami`; the owner's account, not another one),
   Python 3, and `noema_get_toolkit` for the newest pack builder. Without the connector you can still build and check locally but cannot upload.
4. **Do not use paths starting with `/mnt/project-files`**: they exist only in the previous environment.
5. **Ask the owner for:** the book-excerpts passphrase, and a yes before every upload.

# Handoff 2026-12-18: finish P2 of "DNA Replication (advanced)" (P1 is skipped by the owner's decision)

Read this first. It replaces the "what to do next" part of `../HANDOFF.md` (that file still explains the original
task, the rules and the helper scripts; read its sections 1, 2 and 5 too).

## 0. Facts and standing rules

- Owner: Konstantinos (GitHub `AnrPg`), Greek-speaking, Europe/Athens. Keep the owner's email and personal details
  out of anything sent to outside services. **Credit-efficiency matters to the owner: do not rewrite or re-run
  things needlessly; ask before large new work.**
- Roadmap: "DNA Replication (advanced)", curriculum id `cdquo24il`, in the owner's noema-lite account.
  P2 = subject `cur-dquo24-p2-protein-enzyme-mechanics-dna-phys-1q2n`. P1 = `cur-dquo24-p1-nucleotide-chemistry-nucleic-acid-1c6v`.
- Greek only. Additive upgrades only. Never change or delete ids.
- Warnings are errors, except translation-review warnings (draft translations in i18n).
- Index books and study sources as **shared**, never private.
- Ask the owner before each upload to their account (the owner approved the upload of 2026-12-18; later uploads need
  a new yes).
- If asked to remember something: memory is off in this project.
- **Right now the server has the glossary/ontology rule (pack.glossary) and the minigame rules (pack.games, pack.engines)
  PAUSED** (shown as "[paused]" warnings). They will come back, so the work below is still needed. Take the latest
  toolkit with `noema_get_toolkit`; the one used so far is `/mnt/project-files/release/2026-12-17-0e56547/noema-lite-claude-plugin.zip`.

## 1. State at handoff

**Uploaded to the app (2026-12-18 ~14:07 Athens):** P2 with 14 chapters, 100 sections, 1270 exercises, 41 pictures,
13 think-first reveals, 14 animations, 10 YouTube videos plus `map.mediaSearch` in all chapters, and a **partial
glossary of 177 cards**. The owner is auditing it in the app. **Wait for the owner's feedback before more work.**

**P1:** untouched since the pause (skipped on the owner's instruction). Its state is as in `../HANDOFF.md`
(about 130 warnings, no animations, no glossary).

**Not done in P2:**
1. Glossary: 33 coverage gaps remain: ch10 (αναγνώριση ισορροπίας, επιδιόρθωση αναντιστοιχιών), ch12 (Lk, Tw, Wr, ΔLk,
   πυκνότητα υπερέλιξης, τοπολογικά κλειστή, σταθερά άκρα, κατενάνια, δίδυμων τομέων, στρεπτική αντίσταση, αριθμός
   σύνδεσης), ch13 (νουκλεόσωμα, οκταμερές ιστονών, χρωματίνη, μήκος επανάληψης, συνδετική ιστόνη, συνδετικό DNA,
   δομημένο σύμπλοκο, ηλεκτροστατική καρούλα, ακετυλίωση, κώδικας ιστονών, ανακύκλωση γονικών ιστονών, εναπόθεση νέων
   ιστονών, κατάσταση χρωμοσώματος, H2A, H2B), ch14 (τέσσερις ερευνητικές ιδέες, φερμουάρ λευκίνης, N-γλυκοζυλίωση,
   PKU, BCAA, PNAS-style items, φαινυλαλανίνη υδροξυλάση, fMet). Run `./chk.sh …` (section 3) to get the live list.
2. Server merge warnings: cards `eq-limit`, `delayed-intermediate`, `triple-tradeoff`, `ec-ew` overlap (they share
   concept ids and the symbol EC∗/EC). Merge them into one or two cards, with the others as aliases, and `palindromes`
   with `gatc` (shared GAATTC). Do it in `p2_ch10.py` / `p2_ch11.py`.
3. `ontology.json`: not written. Needed: root, ≥3 levels, ≤12 children per class, ≥5 relation kinds, non-hierarchy
   relations for ≥ half of the cards, defs ≥8 words, no chapter or unit nodes, one connected piece, every card in a
   relation. Format `{"root","nodes":[{id,label,kind?,def,synonyms?}],"relations":[{from,rel,to}]}`.
4. Minigames: one `html-app@1` per chapter with a `game` declaration (≥2 activities per chapter); engines: ≥5 kinds, none
   over 35 %, ≥4 in effect (now formula@1 ×47 = 100 %). P1's `activities/` is the model. Run `activity_lint.py`, `activity_test.py`.
5. Form classifier: +9.9 pp, target ≤ +3 pp (honest edits only).
6. m1 source warning: `sources/20261007-1-Teach DNA Biology-ChatGPT.md` is not in the folder (kept from the previous
   version); the owner has the original.
7. **Book excerpts (new):** `../books/README.md`, `../books/p2/ch01–ch14.md`, `../books/index.json`. Enrich job for P2
   is closed (`5db21a9c-ada7-4dae-afa1-8e19f84832da`: 80 used, 1 rejected); every "used" target section id must still
   exist in the pack. The owner wants **breadth-first, tangential extras** as optional "explore further" asides (the
   "tangent" excerpts: P2 ch11-s03 chunk 2984, ch10-s05 chunk 2909). Turn the excerpts into patches (`appendBlocks`,
   `appendExercises`, `appendFlashcards`, fresh id ranges), following Q0 (nothing used before it is taught; terms and
   acronyms declared in `map.concepts` or `map.known`), then a source ledger. Book pages are ~3000-character
   page-equivalents, not printed pages; figures survive only as captions.
8. Blind-solve new and changed exercises; write `review/chNN.json`.
9. Final: `make_pack.py` and `audit.py` at 0 errors / 0 warnings (translation-review excepted), then ask the owner,
   then upload: `noema_start_upload` → curl PUT → `noema_finish_upload` (it asks twice: the first call only checks).

## 2. The bundle

**Everything is in this repo, folder `docs/handoff/dna-replication-wip/bundle/` (branch `claude/project-thread-zxq9zq`).** The shared
project folder `/mnt/project-files` is NOT reachable from another account; ignore paths starting with it. The original handoff of
2026-12-16 is `bundle/ORIGINAL-HANDOFF-2026-12-16.md` (its `p2-work-paused.tgz` is superseded by `work-folders.tgz`;
`p1-work.tgz`, `helper-scripts.tgz`, `p2-original-download.json`, `R12-book-sources-report.md` are in `bundle/`).
**The repo is public, so the copyrighted book excerpts are encrypted:** `bundle/book-excerpts.tgz.enc`. Decrypt with the passphrase the
owner gives you: `openssl enc -d -aes-256-cbc -pbkdf2 -in book-excerpts.tgz.enc -pass pass:<PASSPHRASE> | tar xz` (gives `books/`).
Do not commit the decrypted excerpts anywhere. The toolkit is not in the bundle: use `noema_get_toolkit`.

(The table below lists the same files under their names in the older shared folder.)

| File | Content |
|---|---|
| `work-folders.tgz` | `/tmp/w/` both work folders (P1 and P2) without `build/`. P2's `glossary.json` here is the uploaded one. |
| `glossary-builder-and-scripts.tgz` | `/tmp/work/`: the glossary builder `gl/` plus `anim_p2.py`, `media_p2.py`, `reveals.py`, `sync.sh`, `yt*.py`, `shot.js` |
| `p2-scratch-with-new-glossary.tgz` | the scratch copy used to build the glossary (never copy scratch back over the real folder) |
| `book-excerpts.tgz` | `books/`: README, `index.json`, `p1/ch01–10.md`, `p2/ch01–14.md`, ledgers. Includes the 6 "tangent" excerpts added at 12:44 on 2026-12-18. Extract next to the other handoff files (`tar xzf book-excerpts.tgz`). Book text is not in the repo (copyright). |
| `p2-glossary-uploaded.json` | exactly the glossary that is in the app |

Restore:
```bash
mkdir -p /tmp && cd /tmp
tar xzf <bundle>/work-folders.tgz            # -> /tmp/w/
tar xzf <bundle>/glossary-builder-and-scripts.tgz   # -> /tmp/work/
tar xzf <bundle>/p2-scratch-with-new-glossary.tgz   # -> /tmp/scratch/
# toolkit
mkdir -p /tmp/rel && unzip -q /mnt/project-files/release/2026-12-17-0e56547/noema-lite-claude-plugin.zip -d /tmp/rel
cd /tmp/rel/noema-lite/skills/noema-pack-builder && python3 scripts/make_pack.py /tmp/w/cur-dquo24-p2-protein-enzyme-mechanics-dna-phys-1q2n
```
(Better: get the newest toolkit with `noema_get_toolkit`.) The same files, except the tarballs, are in the repo branch
`claude/project-thread-zxq9zq` under `docs/handoff/dna-replication-wip/`. If the other environment has no
`/mnt/project-files`, download the bundle from the thread's attachments.

## 3. How the glossary builder works (`/tmp/work/gl/`)

- `glb.py` is a small DSL. `C(id, kind, term, short, explain, cat, drills, refs, aliases=, concepts=, related=,
  confused=, expansion=, parts=, mnemonic=)`. Drills: `('c', question, right, [wrong, wrong], why)` for choices,
  `('t', question, answer, why)` for typed answers (≤3 words). `W('Wikipedia_Title')` makes a verified-style English
  Wikipedia ref. `fix(card_id, question_substring, wrong=, right=, q=)` patches a drill at build time (last wins).
  Acronym parts: `(letter, stands, what ≥4 words, ref_card_id)`.
- `python3 run.py <scratch_dir> mod1 mod2 …` builds `glossary.json` into the scratch folder.
- `./chk.sh <modules…>` builds, runs `make_pack.py` on the scratch folder and prints glossary/ontology lines and
  "remaining coverage gaps: N". Current full command:
  `./chk.sh p2_ch01 p2_ch02 p2_ch02b p2_ch02c p2_common p2_fix1 p2_ch03 p2_fix3 p2_ch04 p2_ch05 p2_fix4 p2_ch06 p2_fix6 p2_ch07 p2_fix7 p2_ch08 p2_fix8 p2_ch09 p2_fix9 p2_ch10 p2_fix10 p2_ch11 p2_fix11 | grep -v "not a card"`
- After the final build: copy `<scratch>/glossary.json` to the real folder, then prune `related`/`confusedWith` ids that are not
  cards (entries are dicts or strings), and rebuild.
- Gotchas: no apostrophe `'` inside a single-quoted Python string (write γι αυτό); no `*` stems in terms or aliases;
  an acronym-like term must be kind `acronym` with expansion and parts (sequences such as GATC, CGCG are acronyms to the
  checker: give them an acronym card, or alias them to one); an expansion must not itself contain acronym-like tokens
  (write words, not `G-A-T-C`); the answer must not appear in any question of the same card.
- Leak rules for choices (write the cards right the first time): comparable option lengths; no digit/parenthesis/"π.χ."
  only in the right option; do not copy 6+ words from the card text into the right option; no "συνήθως/μπορεί" only in
  the key; options must differ in idea, not by a word; balance technical terms across options.

## 4. Suggested order (cheapest first)

1. Wait for the owner's audit; apply their feedback.
2. Write the ontology programmatically from the cards plus a hand-made class tree (cheap).
3. Finish the 33 glossary gaps (ch12–14) and the merge fixes.
4. Book patches for P2 (use `../books/p2/*.md`).
5. Minigames and engine variety (largest cost; do it last, one chapter at a time, reuse P1's activity patterns).
6. Form classifier, blind solve, final audit, ask, upload.
