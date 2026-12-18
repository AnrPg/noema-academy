# Handoff: upgrade of the Roadmap "DNA Replication (advanced)", nodes P1 and P2

Paused on 2026-12-16 at the user's request. This file explains the task so that another agent can continue it
without any earlier context.

## 1. The task

The user (owner of a noema-lite account, Greek-speaking, time zone Europe/Athens) asked for these things:

1. Bring the existing Roadmap **"DNA Replication (advanced)"** (curriculum id `cdquo24il`), its lessons and its
   materials.
2. Search the three attached books with the index of sources (RAG: chunking and search) and use them to enrich the
   lessons and the curriculum:
   - Lehninger 4e (source id `26a68cae-80c4-4321-adaf-7da4a20139f8`)
   - Thompson & Thompson 9e (`4fcaab35-7fe1-4d55-a417-49fe175942ff`)
   - Essential Cell Biology, Greek edition (`65686ac7-0bc1-415e-b9cf-295e204f544f`)

   All three are indexed, with visibility "private".
3. Rethink the order of the Roadmap's steps, which was too linear. **Done** (R12).
4. Decisions the user made on cards:
   - **"Greek only"**: the Roadmap has no translations. Call `noema_set_roadmap_languages` with
     `{"translations": []}`.
   - **"Upgrade prepared lessons"**: improve the packs that already exist, additively.
5. "After you upgrade node 1 and 2, pause." So the scope is **P1, then P2, then pause and wait for the user**.
6. Quality bar: **every** rule of the pack builder must be met. That includes exercise variety, at most 3 new
   concepts per section, a knowledge map before every lesson, and deep explanations.
7. Later instructions:
   - "Treat warnings as errors. Especially in quality checks." The goal is **0 errors and 0 warnings** from
     `make_pack.py` and `audit.py`, every leak bot in band **low**, and the form classifier too if possible.
   - "Include medical-level parts in the lessons, if any." Use the clinical chapters of Thompson (diseases, drug
     targets) where they touch P1 and P2 topics.

Rules:
- Never change or delete existing ids. Learner progress is keyed by them.
- Edit text in place, and add new items through `patches/*.json` (`appendBlocks`, `appendExercises`,
  `appendFlashcards`) with fresh id ranges.
- The user's email and personal details stay private.

## 2. Where the work lives

Everything is in the project's shared folder `handoff/dna-replication/`:

| File | What it is |
|---|---|
| `R12-book-sources-report.md` | The report of the book search for the Roadmap restructure (done) |
| `work/r12-work.tgz` | Work folder of the restructure (done) |
| `work/p1-work.tgz` | P1 work folder as uploaded (`cur-dquo24-p1-nucleotide-chemistry-nucleic-acid-1c6v`) |
| `work/p2-work.tgz` | P2 work folder, early backup (before the leak fixes) |
| `work/p2-work-paused.tgz` | **P2 work folder at the pause: the current state** (`cur-dquo24-p2-protein-enzyme-mechanics-dna-phys-1q2n`) |
| `work/p2-original-download.json` | P2 pack exactly as downloaded from the account (the base for patches and assembly) |
| `work/helper-scripts.tgz` | The helper scripts (see section 5), the rewrite files `p2rw/*.txt`, and the patched `core2/noema_core.py` |

To restore:

```bash
mkdir -p /tmp/w /tmp/work /tmp/dl
tar xzf handoff/dna-replication/p2-work-paused.tgz -C /tmp/w
tar xzf handoff/dna-replication/helper-scripts.tgz -C /tmp/work
cp handoff/dna-replication/p2-original-download.json /tmp/dl/p2.json
```

The toolkit (`make_pack.py`, `audit.py`, `activity_new.py`, `activity_test.py`, `unpack.py`, `noema-tools.cjs`,
`noema_core.py`) comes from the noema-pack-builder skill or from `noema_get_toolkit`. It was kept in
`/tmp/kit/scripts`. Run it from the toolkit folder:

```bash
python3 scripts/make_pack.py /tmp/w/<id>
python3 scripts/audit.py /tmp/w/<id>
```

`/tmp/work/core2/` held a copy of `noema-tools.cjs` patched to expose per-item bot and classifier results. Recreate
it from the toolkit's `noema-tools.cjs` with these changes:
- `so()` returns `all:[id,got,chance]`.
- The combined bot carries ids.
- `E8`, `O8` and `I8` are exported to `globalThis`.
- In `Yge`, `u.push({...})` also records `id`, and the return value gets
  `wins: u.filter(x=>x.got>0).map(x=>[x.id,x.got])`.

## 3. Done

- **R12, the Roadmap restructure.** The step order is no longer linear (prerequisite links were added). The book
  sources report is written.
- **P1 "Nucleotide chemistry & nucleic acids"** was upgraded with book material and uploaded.
  - Audit at upload: 100/100, 0 errors, **130 warnings** (to be cleared, see pending).
- **P2 "Protein & enzyme mechanics, DNA physics"**: 14 chapters, 1,270 exercises, 680 option items, 13 activities
  (all on `formula@1`).
  - Downloaded and unpacked. 12 term-order (Q0) errors are fixed.
  - **Answer-leak bots: every bot is in band low** (Longest was 76 % at the start). Rewrite files in `p2rw/`:
    `ch01–ch14.txt`, `tb1`, `deabs1`, `m1`, `greedy`, `ab2`, `bal1`, `lw1`, `lw2`, `deabs2`.
  - 9 true/false statements were flipped from true to false (`p2rw/tfflip.json`): ch04-e004, ch04-e013, ch06-e002,
    ch07-e016, ch07-e038, ch09-e034, ch12-e050, ch12-e049, ch11-e024.
  - Fixed: concept errors (CTP, KW/KC, AAAA), figure explanations in ch03 (s03, s04), and ch14-e066.
    - ch14-e066 was changed from `img_sequence` to `img_hotspot` with masked labels, because its diagram's arrows
      already showed the order.
    - It also had a "Ερώτηση 17" prefix that pointed at the source; that prefix was removed.
  - Per-question leak warnings went from 168 to about 0. The last batch (`lw2.txt`, plus the ch04-e012 edit) was
    applied but **not re-audited yet**.

## 4. Pending, in order

1. **Re-run `audit.py` on P2** and clear any leak warning that remains.
2. **Form classifier**: at the pause it was +8.0 pp, band "review"; the target is low (≤ +3 pp).
   - It leans on stem overlap (keys repeat fewer of the question's words), numbers (keys have more) and absolutes
     (distractors have more).
   - Fix honestly: let keys echo the question's words, take the absolute from distractors whose error does not
     depend on it, and put plausible numbers in distractors.
   - Do **not** swap absolutes for synonyms that are not on the list; that keeps the cue for a human reader.
   - Check with `scripts/clf.py p2_cur.json` (after `scripts/cycle.sh`); it writes `clf_wins.json`.
3. **Depth**: the audit asks for one more "question before the answer" (a `reveal` or `ask` block) in these sections:
   ch02-s02, ch03-s01, ch03-s04, ch03-s06, ch04-s04, ch04-s05, ch05-s01, ch05-s03, ch05-s04, ch08-s06, ch09-s03,
   ch09-s05, ch09-s06.
4. **Minigames and engine mix (the 2 errors the upload refuses).**
   - Every chapter needs an `html-app@1` minigame with a `game` declaration, at least 2 activities, and one activity
     per 3 sections.
   - Across the pack: at least 5 engine kinds (aim for 8), none over 35 % of the uses, and at least 4 kinds in effect.
   - P1's games (in `p1-work.tgz`, `activities/`) are the model.
   - Engines that fit: `ode` (kinetics, binding over time), `prob` (Boltzmann populations, processivity), `seq`
     (sequences), `graph` (pathways and flux), `geom` (helix geometry), `des` (fork events), `agents`, and `clinic`
     or `med` for the clinical parts.
   - Run `activity_lint.py` and `activity_test.py`.
5. **Books for P2.**
   - Start a `noema_source_job` with mode `enrich`, `subject_id` = the P2 id, and the three books.
   - Search for: protein structure and folding, enzyme kinetics, allostery, ATP and motors, proofreading, B/A/Z DNA,
     topology and topoisomerases, chromatin.
   - Include **clinical passages** (Thompson: protein-folding and enzyme diseases, topoisomerase drugs such as
     quinolones and etoposide, chromatin disorders).
   - Write a patch with exercises, cards and reveals, all following Q0 (`map.concepts` and `map.known`).
   - Fill the ledger (`used` / `rejected`), close the job, and keep the report for the user.
6. **Blind solve** of every new or changed exercise, including the 9 flipped true/false statements. Add review
   entries in `review/chNN.json`.
7. `make_pack.py` and `audit.py` with **0 errors and 0 warnings**. Then back up to
   `handoff/dna-replication/`.
8. **Upload P2**:
   - `noema_start_upload`, then `curl`, then `noema_finish_upload`.
   - Copy in the leh, ecb and tt sources as in P1, and run every command that `finish_upload` returns.
   - Set the Roadmap to Greek only: `noema_set_roadmap_languages {"translations": []}`.
9. **P1**: restore `p1-work.tgz`, clear its 130 warnings with the same method, rebuild, audit, and upload again
   (same id).
10. **Pause** and report to the user. Do not start P3.

## 5. Helper scripts (`helper-scripts.tgz`, folder `scripts/`)

| Script | What it does |
|---|---|
| `items.py` | Lists every option item of a chapter (mcq, the steps of a scenario, the nodes of a tree, case parts, debate sides, flaw reasons) with ids such as `ch04-e045#step2` |
| `apply_rw.py W file` | Applies lines `iid\|idx\|full new text` to the options |
| `apply_sub.py W file` | Like `apply_rw.py`, and also accepts `iid\|idx\|~old>>>new` for an in-text substitution |
| `assemble.py orig W out` | Builds the current pack JSON (`p2_cur.json`) from the download and the work folder |
| `cycle.sh` | `assemble.py`, then `items_cur.json`, then `bots2.py`; prints only the bots that are not low |
| `bots2.py`, `clf.py` | The leak bots and the form classifier, using `core2` |
| `feat.js`, `multi.py`, `show.js`, `wins_dump.py`, `deabs.py`, `setex.py` | Inspect what a bot wins and edit exercise fields |

## 6. Communication

The user reads progress in the thread "Enrich DNA Replication (advanced) pack". Last checklist state:

- ✓ R12 + Roadmap
- ✓ P1 upgraded and uploaded
- ✓ P2 downloaded, term-order errors fixed
- ✓ P2 answer-leak bots all low
- ✱ P2 leak warnings (168 → about 0)
- ○ P2 minigames + engine mix
- ○ P2 books with clinical parts
- ○ P2 blind solve, audit with 0 warnings, upload, report
- ○ P1 clear 130 warnings, re-upload
- ○ Pause

## 7. In this repository

Everything listed above is in `handoff/dna-replication/` on branch `claude/project-thread-hs6nd0`, plus
`toolkit.tgz` (the pack-builder scripts used: extract it, then `/tmp/kit/scripts`). Restore with the commands in
section 2, using `handoff/dna-replication/` instead of `/mnt/project-files/dna-replication/work/`.
The book PDFs are not here; they are indexed in the noema-lite account (ids in section 1).
