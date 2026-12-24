You are auditing the repository AnrPg/noema-academy for one thing: places where an LLM agent (Claude in a chat, in
Claude Code or in a sandbox, following our skills and the noema-academy connector) spends more input or output tokens than
the task needs, because data is shared with the model that a script, a file or a smaller answer could carry instead.

Before you start, read CLAUDE.md, README.md, docs/CLAUDE_CONNECTOR.md, docs/PIPELINES.md and the handoff
docs/handoff/shared-glossary.md (branch claude/shared-glossary-cards) for the rules of this repository: warnings are
errors; Copilot findings are inspected and implemented when they improve the app; sources are always indexed as shared;
read docs/LANGUAGE_RULES.md before you touch anything about languages.

## The problem, as the owner found it (start with this; it is the first finding to verify and fix)

The owner asked whether every doc in the skill is read on every turn of a connector session. The answer found so far, verbatim apart from its first sentence: nothing is reread on every turn, but the instructions that are loaded are too big, and the skill tells the agent to read far more than any one step needs.

**What is read, and when**
- **Always in context, every turn (about 22k tokens).** Our 55 connector tools carry 37k characters of descriptions and 34k of input schemas, plus 15k characters of server instructions. Claude Desktop and claude.ai may defer some of these.
- **Once per session, when the skill triggers (about 20k tokens).** The whole `SKILL.md` for the pack builder is 80k characters.
- **When the agent reads them (about 170k tokens for the contract files alone).** `SKILL.md` line 28 says "Read both files before writing any content". The two named there are `CONTENT_SPEC.md` (81k characters) and `VISUAL.md`. Line 190 also says to read the full engine list, and `LIBRARY_ENGINES.md` alone is 670k characters. The whole `references/` folder is more than 1 MB.

**What is per step.** The pipeline already has a good mechanism for this. Each step has its own short instruction (about 15k characters in total across all 38 steps) and names its own doc. But the skill never tells the agent to load only that doc for the current step, so in practice agents read everything up front.

**Proposed fix.** Cut `SKILL.md` down to the flow and move the rest into per-step docs, so each step loads only its own doc.

## Hard rule for the docs (owner's instruction, added 2026-12-18): NO DIRECTIVE MAY BE LOST — and you stop for approval before you change any doc

The skill and connector docs (SKILL.md files, references/*.md, tools/CONTENT_SPEC.md, docs/*.md, tools/pipelines/steps.json,
src/connector/protocol.ts and the tool descriptions) hold MANY directives and nuanced rules, some of them one sentence
long. The owner fears they will be missed, lost or skipped when the docs are reworded or cut. Today they also do not
stand out inside the huge text, so agents miss them already. Therefore:

**Phase 1 — inventory and plan, no doc changes. STOP and show the owner before Phase 2.**
1. Build a **table of contents** of every doc in scope (file, size in characters and estimated tokens, who loads it and
   when: always / when the skill triggers / when the agent chooses to read it / per pipeline step).
2. Build the **topics** list, and a **register of every rule and directive**, WITHOUT retyping the docs: the register is
   produced BY A SCRIPT that reads the docs and writes the file (e.g. docs/audits/directives.json) — you never write the
   sentences yourself, so the register costs no output tokens whatever its size. Each entry holds a stable id, the source
   file and line range, a hash of the sentence, the first ~12 words (to find it), and the topic / step / rule id (Q0…Q11,
   D1–D29, R1–R3, user rules with dates). The sentence itself stays in the doc, where the script can always find it;
   the loss test (Phase 2) checks by hash against the real files. Split the docs into sentences / list items with the
   script, and mark as a directive each one with a directive word ("never", "always", "must", "only", "first", "before",
   "refused", "refuse", "not", a rule id, a date of a user rule). Then review the script's output by reading the docs ONCE
   completely and giving the script only corrections (ids to add or drop, topic labels), never the text. Count the
   directives, and say how you made sure none was skipped. Show the owner only the counts, the topics, and the
   ~30 riskiest examples (one-sentence rules in the middle of long passages), not the register.
3. Write a plain-words **explanation for the owner** of what you intend to do with each doc and why, and which directives
   are the risky ones to move or shorten.
4. Present the **options and recommend the best one**. At least these, and any others you find: 
   a. **Split** each large doc into separate, smaller files by topic and by pipeline step, with an index (a table of
      contents file) and a mechanism that makes the agent load only the file it needs each time (the pipeline step names
      its docs; `noema_pipeline next` returns the file list for the step; a connector tool or a skill instruction to read
      a named section; short `SKILL.md` as a router) — directives are MOVED verbatim, not reworded, so no text is lost;
   b. **Reword/condense** the big files (the riskiest for lost nuance: only with the register as the checklist);
   c. **A rules card per step**: a short, generated file with the step's directives quoted verbatim from the register
      (single source of truth: the text lives once, in its doc, and a script assembles the card per step, so nobody retypes it);
   d. **Load on demand from the connector** (a tool that returns one section by id) instead of files in the skill;
   e. a **hybrid** of the above. Say which is best for correctness first, tokens second, and why.
5. Say how each option makes important directives **stand out** (a short "must / never" list at the top of each file
   and per step, stable rule ids, a checklist at the end of a step) instead of being buried in long text.

**Phase 2 — only after the owner approves the plan.** Implement the chosen option with a **loss test**: a script
(tests/ or tools/) that proves every directive of the register still exists verbatim in the new files (or is listed as
deliberately merged, with the owner's approval), and that every doc a pipeline step names exists; it runs in CI. Keep
the old text in git history; move before you edit; one PR per doc family so each can be reviewed; never delete a rule
to save tokens. A rewording of any directive needs the owner's approval, listed in the PR.

## Where to look

1. **Connector tool answers** (src/connector/tools/*.ts, src/connector/services/*.ts, src/connector/protocol.ts): every
   text a tool returns goes into the model's context. Look for answers that inline whole packs, chapters, cards,
   glossaries, ontologies, source chunks, roadmaps, reports, lists without a limit, JSON pretty-printed for nobody,
   repeated boilerplate or instructions repeated on every call, and long guides returned when the agent asked a small
   question.
2. **Tool inputs** (inputSchema of each tool, the skills' instructions on how to call them): places where the agent must
   WRITE large content into a tool call (whole files, whole packs, whole translations) when it could upload a file
   (start_upload / finish_upload, signed URLs) or pass an id.
3. **Skills and their scripts** (skill/*/SKILL.md, skill/*/references/*.md, skill/*/scripts/*.py, tools/pipelines/*.json,
   tools/pipeline.py): steps that tell the agent to read, print or `cat` big files, to re-read the same reference every
   step, to paste script output back, to write by hand what a script could generate (drills, ids, hashes, indexes,
   translations of fixed strings), or to research things that need no research (example sequences, numbers, items
   already in the app's glossary or the index of sources). Check how long each SKILL.md and reference file is and
   whether the agent must load all of it for every task.
4. **Checks that talk too much**: validators, `noema_check_pack`, quality audits, pipeline `next`/`check` output that
   print hundreds of lines (every warning, every passing item) when the agent needs the first N errors and a count.
5. **Loops**: places where the agent is told to call a tool once per item (per card, per chapter, per chunk) where a
   batch call or a script would do, and retries that resend the whole payload.
6. **Model choice**: work that the pipeline sends to the expensive model (Opus) that a cheaper one or a script could do
   (tools/pipelines/steps.json tier/role).

## For every finding

Write: the file and line, what the agent currently reads or writes (estimate the tokens: characters / 4), how often
(per call, per chapter, per pack), the cheaper pattern (a file the sandbox downloads and a script consumes; a summary
line plus a link; a limit with a count of the rest; an id instead of content; a batch; a script that generates it),
and the estimated saving. Rank the findings by tokens saved per typical pack (a pack of ~10 chapters, ~150 glossary
cards, 2 translations).

## What to deliver

0. Everything about the docs follows the hard rule above (Phase 1 first, stop for the owner's approval).
1. A report (docs/audits/token-usage-2026-12.md) with the ranked findings.
2. Fixes, one branch and one PR per coherent group, starting with the biggest savings. Each fix keeps behaviour and
   checks the same for the agent's result; only what passes through the model changes. Add or update tests (unit tests
   for tool answers' size and content, tests/pipelines.py for scripts). Update the skill text and docs in the same PR.
3. Run every check before you push: `npx tsc --noEmit -p .`, `npm run lint` (0 warnings), `npx prettier --check src`,
   `npm run build` (budgets), `node --test --experimental-strip-types --no-warnings "src/**/*.test.ts"`,
   `python3 tools/build.py site bundle skill`, `timeout 900 python3 tests/pipelines.py`, `python3 tests/lang_rules.py`,
   and the affected e2e suites (`ONLY=<suite> bash tests/run_e2e.sh`). Assign PRs to AnrPg, handle Copilot's review,
   and merge when CI is green.

Do not shorten anything the learner sees, do not drop checks, and do not trade correctness for tokens: when a
saving would cost quality, list it in the report as a proposal instead of doing it.
