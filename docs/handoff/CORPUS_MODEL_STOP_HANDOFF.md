# Handoff: make the corpus flow's model stops a server check, and make the skill say why it stopped

Written on 2026-12-22 for the agent who maintains noema-lite. It is self-contained: everything it names is in this repository (`main`, after
pull request #139, "Corpus → one Roadmap with proven coverage"). "The owner" is the person who owns the repository and asked for this;
"the learner" is whoever runs the flow. Read `README.md`, `CLAUDE.md`, `docs/PIPELINES.md` §3b, `docs/CLAUDE_CONNECTOR.md`, and
`docs/handoff/CORPUS_ROADMAP_HANDOFF.md` (the first handoff, which flow 10 and `noema_corpus` came from) first.

## 1. What the owner asked for

The owner asked whether flow 10 (corpus → one Roadmap) stops at each model change in Claude Desktop and in the iPhone app (the app runs the
same claude.ai chats). They were told: the skill says to stop, but the stop is an instruction the agent follows; nothing makes the server
refuse a step run on the wrong model. Their answer, verbatim in substance:

1. Make the handoff stop part of the server check.
2. Make sure the skill says the agent must tell the learner **which model to choose** and **explain why it stopped**.

## 2. What exists (verified in the code)

- `src/connector/services/handoff.ts`: the stop mechanism of the older flows. The server cannot see the model, so it hands out a segment's
  steps only to a chat that SAYS which model it runs (`tierOfModel`, `MODEL_NAME`, `MODEL_ID`), records every stop and resume, and writes the
  learner-facing stop text ("⏸ You need to change the model. Suggested model: …", the planned-stop explanation, the prompt to paste).
- `src/connector/tools/pipeline.ts` `handoff` and `resume` implement it for flows with a work folder and a snapshot (`pipeline.py`).
- Flow 10 is different: `corpusNext` (pipeline.ts, "action next (flow 10)") and `flowChecks` (`services/corpus.ts`) check what is STORED
  (scope, digests, synthesis, plan, coverage, approval), not which model runs. It prints the step's tier in its answer (`[Opus · role]`)
  but never asks the chat which model it is, so an Opus step can be run on Sonnet, or the other way, without any refusal.
- The skill `skill/noema-corpus-roadmap/SKILL.md` says "stop at each change of model (`noema_pipeline` action `handoff` with `corpus_id`;
  the learner opens a new chat and you call `resume` there)" but does not tell the agent what to say to the learner.

## 3. To build

**A. A model check on flow 10.** Reuse `tierOfModel`/`MODEL_NAME`/`MODEL_ID`; do not write a second copy.

1. `noema_pipeline` `next` (and `detect`/`resume` for a corpus) takes `model`: the model the chat says it is, as its system prompt names it.
   Without it the answer asks for it and hands out nothing.
2. If the step's tier (from `tools/pipelines/steps.json` through `ctx.env.docs.pipelineSteps`) differs from the declared model's tier,
   refuse the step and return the stop text of `handoff.ts` for this corpus: the model to pick and its id, one plain sentence on why the stop
   is planned (which steps need which model and why, from the steps' own descriptions), and the prompt the learner pastes into the new chat,
   which names the corpus id and calls `resume`. A step with no tier runs on any model.
3. The same check guards the tools that do a step's work, so a chat cannot skip `next`: `noema_corpus` actions `digest_save`
   (survey, Sonnet), `synthesis_save`, `plan` or the draft-map call, `coverage` and `report` (Opus) take the same `model` and refuse on a
   mismatch with the same text. Keep the tool answers compact.
4. Record each stop and resume on the corpus record (who, which segment, which model was declared, when) as `handoff.ts` does for runs, and
   show them in `noema_corpus` `status` and in the final `report`, so the learner can see that the stops happened.
5. State plainly in the code comment, the docs and the refusal text what this is and is not: the server cannot see the model; the check
   stops a chat that tells the truth about its model, and makes a false statement a deliberate act that is recorded. It is not proof.
6. Claude Code and subagents: when the flow runs with the plugin's pinned subagents (`corpus-surveyor` and the others), the model is fixed by
   the agent definition; do not stop there. Reuse the existing `handoff` mode (`stops`, `subagents`, `off`) for the corpus record.

**B. The skill.** In `skill/noema-corpus-roadmap/SKILL.md` and its reference section for model changes, say in the skill's own short style
(no repetition of rules, no topic or source names) that at every stop the agent must:

1. stop all work, make no further tool call for the flow, and say it is a planned stop and not an error;
2. tell the learner which model to choose (name and id as the refusal gives them) and where (the model menu; a new chat; in Claude Code
   `/model`), and why: which steps come next and why that model suits them (judgement and planning on the larger model, bulk reading and
   writing on the smaller one);
3. give the learner the exact prompt to paste into the new chat;
4. never continue on the current model "just this once", and never claim the model the learner did not pick.
Keep `SKILL.md` a router: put the wording in the reference section and one line in `SKILL.md`. Apply the repo's rule for agent docs (no
sentence lost; `python3 tools/doc_directives.py --check`, then refresh the register).

**C. Tests.** Each of these must fail before the change and pass after: a step run with the wrong declared model is refused with the stop
text; with the right model it runs; with no `model` it asks for it; each guarded `noema_corpus` action refuses on a mismatch; a stop and its
resume are recorded and appear in `status`; a step with no tier runs on any model; `subagents` mode never stops.

**D. Docs.** `docs/PIPELINES.md` §3b (flow 10 now stops by the same rules), `docs/CLAUDE_CONNECTOR.md`, and the flow-10 section of
`docs/CORPUS_ROADMAP.md` if it exists (or the doc the previous change created).

## 4. Constraints

- Keep tool answers small and descriptions short; the new `model` argument goes in the tool schema in one line, and the how-to in the
  answer's `after` text (docs/audits/token-usage-2026-12.md).
- The scope question still comes first and is unaffected: while the scope is unset, every tool returns only that question, before any model check.
- Do not touch language-course files.

## 5. Delivery

One pull request into `main`. Say in it what the owner must do to get the change (connector deployment, rebuilding the plugin and skill
zips). The owner has no access to your environment, so list every command you ran and its result in the PR.
