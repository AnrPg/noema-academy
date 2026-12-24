# Tutor mode — a demanding tutor in the learner's own LLM chat

**What it is for.** A learner who has never written a prompt opens the chat app they already use (Claude, and any LLM app
that speaks MCP), adds the noema-academy connector, gives it their sources, and says "teach me this". The connector's
`noema_tutor_*` tools and the skill **noema-tutor** turn that generic assistant into a tutor that:

1. asks a **mandatory opening questionnaire** on how the learner wants to be taught (§2);
2. builds a concept map of what is to be learnt, grounded in the learner's sources (the index of sources, docs/RAG.md),
   and an exhaustive map of the domain that the first teaching reply shows as an ontology graph, a knowledge graph and a
   mind map (§3.2);
3. teaches as the learner chose (Socratic or direct, focused or deep, depth-first or breadth-first, in their language);
4. ends **every teaching reply with at least 3 hard critical-thinking exercises**, checked by the server before the reply
   is sent (§3), answered **without typing** (think, Reveal, tick the rubric points you had; or tap options — §3.1), with
   hidden model solutions and rubrics kept on the server for honest grading;
5. remembers everything across a long chat and across days: mastery per concept, misconceptions, spaced review (§4).

The learner never leaves their chat app; noema-academy provides the tools and the rules (and charges for them, §5).

## 1. The pieces

| | |
|---|---|
| `skill/noema-tutor/SKILL.md` | **The tutor's rules** — the seven rules, the questionnaire protocol, the loop of every reply, the craft of exercises, long sessions, style. The one file the tuning rounds edit (§6). Bundled into the connector (`docs.tutor`), so the tools hand the same rules to any LLM that has no skill installed. Also a standalone skill (`/downloads/noema-tutor.zip`) and part of the plugins. |
| `src/connector/services/tutor.ts` | Pure rules: the questionnaire (`QUESTIONS`), the answers → the profile's rules (`profileRules`), the concept map check, **the turn check** (`checkTurn`), how a turn changes the session (`applyTurn`) and the next directive (`directive`). `TUTOR_VERSION` stamps every profile and session. |
| `src/connector/services/tutorstore.ts` | The rows in the learner's `noema_kv` (§4). |
| `src/connector/services/tutorplan.ts` | Who may use it (§5). |
| `noema_tutor_start` | Step 0: access, the questionnaire (with last time's answers), past sessions, indexed sources. |
| `noema_tutor_profile` | The answers → refused until every mandatory one is there; → the learner's rules + the tutor's rules. |
| `noema_tutor_session` | `start` (topic, concept map, the domain's ontology, sources → the three pictures) · `maps` (the pictures again, coloured by mastery) · `resume` (rules + state, after a long chat or days later) · `list` · `exercises` (the open ones WITH their hidden solutions, for grading) · `plan_add` · `end`. |
| `noema_tutor_turn` | **The gate**: every teaching reply's grades (from the learner's taps), Socratic steps and new exercises, before it is sent. |
| prompt `tutor` | claude.ai: **+ → noema-academy → Tutor me**. |
| `INSTRUCTIONS` (protocol.ts) | Tells every client, first, that a learner who wants to learn in the chat gets tutor mode. |

## 2. The opening questionnaire (mandatory)

Seventeen questions in four blocks, each with a one-line *why it matters*, lettered options with a one-line hint each and a
⭐ recommended option, so a learner with no idea can still choose knowingly. Asked one block per message; compact answers
("1 English, 2b, 3d") and "recommended" for a block are accepted, as explicit choices. `noema_tutor_profile` refuses an
incomplete set and names the questions still to ask. A returning learner confirms or changes last time's answers block by
block.

| Block | Questions (id) |
|---|---|
| You and your goal | language · goal (exam / understanding / project / curiosity) · level (none / basics / solid / unsure → diagnosis) · session length |
| How I teach | method (Socratic / explain first / mixed) · depth (focused / deep) · path (depth-first / breadth-first / balanced) · examples (concrete / abstract first) · interests (optional) · tone (warm / neutral / coach) |
| Exercises and feedback | exercises per reply (3–6, never under 3) · kinds wanted (≥ 2 of: explain why, problems, proofs, find the error, real cases, critique, design) · feedback (hint first / full solution) · answering — how guiding questions are answered (taps only / taps or voice / may also type; exercises never need typing) |
| Sources and extras | scope (only my sources / sources + knowledge, marked / open) · links (none / videos / videos, articles and tools — each opened first) · formulas (LaTeX / plain) |

Each answer becomes one imperative rule (`profileRules`), returned with the core rules and again on every `resume`.
A profile saved before a question existed (e.g. `answering`, r2) is refused by `start` until the missing questions are
asked and the profile is saved again.

## 3. The turn check — the exercises after every reply

`noema_tutor_turn` refuses a turn (the model must fix it and call again before sending) unless:

* it has at least the learner's number of **new** exercises (≥ 3), at most 12;
* each has a **kind** from the list — explain_why, predict, counterexample, error_hunt, transfer, compare, derive, design,
  estimate, critique, multi_step, edge_case, synthesis — and there is **no recall kind**; a prompt that only asks to
  define, state, list or name is refused;
* each is **hard, very_hard or challenge**, and at least one is very_hard or challenge;
* ≥ 2 kinds (≥ 3 when there are 5 or more);
* each is **self-contained** (≥ 18 words), about concepts **of the plan**, with a hidden **model solution** (≥ 25 words)
  and a **rubric** of ≥ 2 points, none of which the prompt gives away; a missing **trap** is a note;
* once earlier concepts exist, at least one exercise **builds on** one of them;
* when the last directive owed a **review**, at least one exercise trains it;
* every grade names an open exercise; a `wrong` or `partial` grade names its **misconception** (computed from the taps
  when they are sent);
* **no typing**: each exercise has `answer_mode` `reveal` or `choice`; a prompt that asks to type or write the answer
  ("type your answer", "reply with", "write your explanation") is refused; a rubric has 2–6 points of ≤ 220 characters
  (the learner ticks them); a choice exercise has 3–6 distinct options, the numbers of the right ones (not all) and its
  trap;
* every Socratic step (§3.1) has 2–5 distinct options, the right one, the pick and — after any pick — the confidence.

A turn sent twice (a retry after a timeout) is recognised by its hash and not applied twice.

### 3.1 Answering without typing (round 2)

The learner never types an answer: typing on a phone is slow and turns thinking into transcription.

* **Reveal** exercises: the learner thinks it through (in their head or on paper), reveals the model answer as its
  numbered rubric points and ticks the ones they honestly had → `grades[].checked`. The server (`resolveGrade`) computes
  the verdict: every point ✅, at least half 🟡, fewer ❌; the unticked points become the misconception (`missed: …`).
* **Choice** exercises: 3–6 options → `grades[].picked`. Exactly the right ones ✅, some right and some wrong 🟡, none right
  ❌; the wrong options tapped (and the trap) become the misconception.
* `noema_tutor_turn` loads the graded exercises (`a:tutor:x:*`) and maps each grade through `resolveGrade`; a grade with
  neither taps nor a verdict is refused, and so are taps that do not fit the exercise (`picked` on a reveal one).
* Presented, where the app allows it, as an interactive widget whose buttons send `e7.1 ✓1 ✓3` or `e7.2 → B`; otherwise
  with short tokens (`reveal e7.1`, then the numbers). A dictated answer is accepted as given.
* **Confidence** (`sure` / `unsure` / `guessing`) may be sent on any grade. A confidently wrong grade (sure + ❌ or 🟡) puts
  its concepts up for review at the very next turn (instead of two or three turns later) and is logged as
  "confidently wrong".

**Socratic steps by taps — the owner's design (2026-12-16, binding).** With method Socratic (or mixed) and answering
taps or voice, every guiding question runs: (1) the learner **thinks and predicts** — no options shown, only "💭 Reveal
the options"; (2) **Reveal** shows **2–5 options that all sound plausible** (the right one and the tempting wrong ones,
built from real misconceptions) plus "🤔 not sure"; (3) the learner taps one and then, **mandatorily, their confidence**;
(4) the tutor **discusses**: why the right answer is right, why theirs is or is not, what the confidence says; then the
elicitation goes on. Each step is recorded at the next turn in `steps` (`concept, question, options, correct, picked`
(0 = not sure)`, confidence`). Mastery takes a step at a lighter weight than an exercise (0.2 against 0.4), valued by
confidence: right and sure 1, unsure 0.75, guessing 0.5; wrong and guessing 0.3, unsure 0.2, sure 0. **Confidently
wrong** is logged as a misconception and the concept is owed a review at the next turn; any other wrong step, or a
right guess, is reviewed within three turns. The session counts steps, right ones and confidently wrong ones.

Other ideas for guiding questions without typing (in the skill, §3.2): candidate next steps of a derivation; competing
hypotheses for an observation; predict the direction (up / down / unchanged); spot the wrong step in a short chain; order
the steps of a process by tapping them; which case breaks the rule; a confidence tap on a claim before the evidence.

### 3.2 The domain map and the first teaching reply (round 2)

`noema_tutor_session` `start` requires an **ontology** of the domain, built from the sources at planning time:
`{root, entities: [{id, label, kind, def}], relations: [{from, rel, to, label?, why}]}`. `checkDomainMap` refuses one that
is not exhaustive or not connected: at least max(15, plan + 5) entities, every concept of the plan an entity with the same
id, every entity defined (kind from `ENTITY_KINDS`, a one-line def) and in at least one relation (from `RELATIONS`, each
with a one-line why), at least one relation per entity, and every entity connected to the root. It must also be a real
classification of the domain, in the style of its reference ontology or one designed like it (the packs' rule, docs/GLOSSARY.md
§1; `domainShape`, `SHAPE`): every entity under a broader one (`is_a`, `part_of`, `instance_of`, `member_of`) up to the root,
at least 3 levels deep, at most 12 directly under one entity, no `is_a` circle, at least 5 kinds of relation and relations
beyond the hierarchy for at least half the entities. The model researches the domain online too, not only the sources.

`domainDiagrams` turns it into three Mermaid pictures — the **ontology graph** (the hierarchy: is_a, part_of,
instance_of), the **knowledge graph** (every relation, labelled) and the **mind map** (the hierarchy as a tree) — and the
mind map as an indented outline for apps that do not draw Mermaid. `start` returns them with the order of the first
teaching reply: an introduction; the ontology graph and what kinds of things the domain has; the knowledge graph and how
they act on each other; the mind map; a summary of the path (the plan in teaching order, each concept to be explained in
the turns to come); then the first concept and its exercises. Action `maps` returns the pictures again with the plan's
concepts coloured by mastery (`mapStatus`: green mastered, amber shaky, blue taught); `plan_add` adds new concepts to
the map too (linked by `requires` to what they rest on, or `part_of` the root).

## 4. The session and its memory

Rows in the learner's `noema_kv`, remote-only (src/features/sync/domain/kv-keys.ts does not mirror `a:tutor:*` to devices):
`a:tutor:profile`, `a:tutor:last`, `a:tutor:s:<session>` (plan, mastery, misconceptions, open exercises, counters, the
log of the last 80 turns), `a:tutor:x:<session>:<turn>` (that turn's exercises with their solutions). The session row
is changed only by compare-and-swap.

* **Mastery** per concept: the moving average of the grades (✅ 1, 🟡 0.5, ❌ 0).
* **Spaced review in turns**: a concept whose worst grade of a turn is ❌ is due 2 turns later, 🟡 3 turns later; each later
  ✅ doubles the gap (≤ 32). Due concepts are named in the directive and **owed** at the next turn (checked).
* Exercises unanswered for 4 turns close as skipped; their concepts are queued for review.
* **Directive** after each turn: stay on the focus (depth-first: until mastery ≥ 0.7 over ≥ 2 answers) or the next
  concept whose prerequisites are taught and not weak; a tangent (breadth-first); the reviews due; the misconceptions to
  target; a recap every 4–8 turns (by session length).

## 5. Charging for it (plan)

What is sold is the **service**, not the text: the server-side memory (sessions, mastery, spaced review across days), the
gate that keeps the exercises hard, the hidden solutions, and search over the learner's whole books (the index of sources,
which costs embeddings). The skill's text alone is free to download (it is a few pages of rules; it cannot be protected and
it advertises the connector).

**Built in this change:** the switch `NOEMA_TUTOR_PAYWALL` (Netlify environment variable, off by default). Off: every
signed-in account may use tutor mode. On: an account needs a row of `noema_entitlements` with `tutor_until` in the future,
or is within the **free trial** (3 sessions); after that, `noema_tutor_start` and `start` answer with the plans link
(`<site>/#/plans`) and continuing a session already started is still allowed. The trial is counted from the learner's own
rows (a courtesy limit); the lock is the entitlement row.

**Still to build (the next PR, once prices are chosen):**

1. `cloud/supabase.sql` §21: `noema_entitlements(user_id pk, plan, tutor_until, provider, provider_customer, updated_at)` —
   RLS: the owner may **select** their row, nobody but the service role may write it. Optionally `noema_usage(user_id, month,
   tutor_turns)` incremented by a `security definer` function from `noema_tutor_turn`, for fair-use limits and analytics.
2. Payments: **Stripe Checkout** (subscription) from a `#/plans` page in the app; a Netlify function `/api/stripe-webhook`
   (the only holder of the service key and the Stripe secret) that writes `noema_entitlements` on
   `checkout.session.completed`, `customer.subscription.updated` / `deleted`, `invoice.payment_failed`. The customer
   portal for cancelling. Apple / Google in-app purchase rules do not apply: the purchase happens on the website.
3. Plans to decide (a proposal): **Free** — 3 tutor sessions, then 20 turns a month; **Tutor** — unlimited sessions,
   fair-use cap on turns, indexed sources up to N pages, monthly or yearly; possibly a **student** price. Prices in EUR.
4. Tests: the webhook (signature, each event), RLS (a learner cannot write their entitlement), the gate.

Other routes looked at: a billing proxy in front of the MCP server (per-call credits) or Stripe's paid-MCP SDK for
Cloudflare Workers — both fit servers without their own accounts; noema-academy already has accounts, OAuth and RLS, so the
entitlement row is the simpler, cheaper path.

## 6. Tuning the tutor with real learners (the experiments)

The point of this feature is how good the tutoring is, so the rules are tuned in rounds with a real learner (the owner
first). Each round:

1. **Version**: the rules carry `TUTOR_VERSION` (tutor.ts) and the same string in SKILL.md; every session records it, so a
   transcript says which rules it ran on. Change both with every change to the rules.
2. **Scenario**: one subject the tester knows well and one they do not; the tester's sources (a PDF chapter, notes);
   a chosen profile (e.g. Socratic + depth-first + coach; direct + breadth-first + warm). 20–40 minutes each.
3. **Run** in the tester's own chat app with the connector (or, before a deploy, with the standalone skill zip: the same
   rules without the server's memory and gate).
4. **Score** each session on the rubric below (1–5 each) and note the worst moment verbatim.
5. **Change** the rules (SKILL.md, the questionnaire, the turn check), bump the version, write the round into the log below.

| Criterion | 1 | 5 |
|---|---|---|
| Questionnaire clarity | confusing, too long, jargon | every choice understood, done in ≤ 4 messages |
| Fidelity to the profile | ignored method / depth / path | every reply follows every answer |
| Teaching quality | vague, wrong or padded | precise, mechanism first, well-sized steps, cited |
| Exercise difficulty | recall or trivial | needed real thought, none answerable by copying |
| Exercise variety and fit | one kind, off-topic | mixed kinds, aimed at the learner's mistakes |
| Grading | lenient, vague | honest verdict, the exact gap named, useful hint |
| Memory across a long chat | forgot the profile or the plan | reviews came back at the right time |
| Load | overwhelming | demanding but doable |

### Log of rounds

| Round | Version | Scenarios | Scores | What changed |
|---|---|---|---|---|
| 0 | tutor-2026.12.16-r1 | — | — | first version |
| 1 | tutor-2026.12.16-r2 | the owner's first sessions | — | **No typing**: exercises are reveal (think, Reveal, tick the rubric points) or choice (tap), graded by the server from the taps; the questionnaire's 17th question `answering`; **Socratic steps by taps** (think → Reveal → 2–5 plausible options → pick → mandatory confidence → discussion), recorded in `steps`, confidently wrong reviewed at the next turn; the **first teaching reply** shows the domain's ontology graph, knowledge graph and mind map with an introduction and the path (`ontology` required at `start`, action `maps`). The answer-leak gate is switched off in CI meanwhile (docs/ANSWER_LEAKS.md §14). |

### What to try in round 2

* A Socratic session with answering "taps only" on a phone: is the four-step guided question (think → Reveal → pick →
  confidence → discussion) fast enough, and does the confidence tap feel useful or tedious?
* Reveal exercises: are the rubric points atomic enough to tick honestly? Does ticking feel like cheating is easy, and
  does that matter?
* The first reply with three pictures: readable in the app used (Mermaid drawn, or the outline), too long, or the right
  orientation?
* Does the app show an interactive widget with Reveal and option buttons, or do the short tokens (`reveal e3.1`,
  `e3.1 ✓1 ✓3`) have to carry it?

### Open questions for round 1

* Socratic mode with **three new exercises after every reply**: does a reply that only asks one guiding question also end
  with three exercises (today: yes, every teaching reply), or do the exercises come once the guided step closes?
* With **many exercises open**, should a turn that mostly grades still add the full number of new ones (today: yes), or
  may it re-present unanswered ones?
* Is the questionnaire's length right for a first-timer (16 questions, 4 messages), and should a returning learner
  re-confirm every block every session (today: yes)?
