# Tutor mode — a demanding tutor in the learner's own LLM chat

**What it is for.** A learner who has never written a prompt opens the chat app they already use (Claude, and any LLM app
that speaks MCP), adds the noema-lite connector, gives it their sources, and says "teach me this". The connector's
`noema_tutor_*` tools and the skill **noema-tutor** turn that generic assistant into a tutor that:

1. asks a **mandatory opening questionnaire** on how the learner wants to be taught (§2);
2. builds a concept map of what is to be learnt, grounded in the learner's sources (the index of sources, docs/RAG.md);
3. teaches as the learner chose (Socratic or direct, focused or deep, depth-first or breadth-first, in their language);
4. ends **every teaching reply with at least 3 hard critical-thinking exercises**, checked by the server before the reply
   is sent (§3), with hidden model solutions and rubrics kept on the server for honest grading;
5. remembers everything across a long chat and across days: mastery per concept, misconceptions, spaced review (§4).

The learner never leaves their chat app; noema-lite provides the tools and the rules (and charges for them, §5).

## 1. The pieces

| | |
|---|---|
| `skill/noema-tutor/SKILL.md` | **The tutor's rules** — the seven rules, the questionnaire protocol, the loop of every reply, the craft of exercises, long sessions, style. The one file the tuning rounds edit (§6). Bundled into the connector (`docs.tutor`), so the tools hand the same rules to any LLM that has no skill installed. Also a standalone skill (`/downloads/noema-tutor.zip`) and part of the plugins. |
| `src/connector/services/tutor.ts` | Pure rules: the questionnaire (`QUESTIONS`), the answers → the profile's rules (`profileRules`), the concept map check, **the turn check** (`checkTurn`), how a turn changes the session (`applyTurn`) and the next directive (`directive`). `TUTOR_VERSION` stamps every profile and session. |
| `src/connector/services/tutorstore.ts` | The rows in the learner's `noema_kv` (§4). |
| `src/connector/services/tutorplan.ts` | Who may use it (§5). |
| `noema_tutor_start` | Step 0: access, the questionnaire (with last time's answers), past sessions, indexed sources. |
| `noema_tutor_profile` | The answers → refused until every mandatory one is there; → the learner's rules + the tutor's rules. |
| `noema_tutor_session` | `start` (topic, concept map, sources) · `resume` (rules + state, after a long chat or days later) · `list` · `exercises` (the open ones WITH their hidden solutions, for grading) · `plan_add` · `end`. |
| `noema_tutor_turn` | **The gate**: every teaching reply's grades and new exercises, before it is sent. |
| prompt `tutor` | claude.ai: **+ → noema-lite → Tutor me**. |
| `INSTRUCTIONS` (protocol.ts) | Tells every client, first, that a learner who wants to learn in the chat gets tutor mode. |

## 2. The opening questionnaire (mandatory)

Sixteen questions in four blocks, each with a one-line *why it matters*, lettered options with a one-line hint each and a
⭐ recommended option, so a learner with no idea can still choose knowingly. Asked one block per message; compact answers
("1 English, 2b, 3d") and "recommended" for a block are accepted, as explicit choices. `noema_tutor_profile` refuses an
incomplete set and names the questions still to ask. A returning learner confirms or changes last time's answers block by
block.

| Block | Questions (id) |
|---|---|
| You and your goal | language · goal (exam / understanding / project / curiosity) · level (none / basics / solid / unsure → diagnosis) · session length |
| How I teach | method (Socratic / explain first / mixed) · depth (focused / deep) · path (depth-first / breadth-first / balanced) · examples (concrete / abstract first) · interests (optional) · tone (warm / neutral / coach) |
| Exercises and feedback | exercises per reply (3–6, never under 3) · kinds wanted (≥ 2 of: explain why, problems, proofs, find the error, real cases, critique, design) · feedback (hint first / full solution) |
| Sources and extras | scope (only my sources / sources + knowledge, marked / open) · links (none / videos / videos, articles and tools — each opened first) · formulas (LaTeX / plain) |

Each answer becomes one imperative rule (`profileRules`), returned with the core rules and again on every `resume`.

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
* every grade names an open exercise; a `wrong` or `partial` grade names its **misconception**.

A turn sent twice (a retry after a timeout) is recognised by its hash and not applied twice.

## 4. The session and its memory

Rows in the learner's `noema_kv`, remote-only (engine/cloud.js does not mirror `a:tutor:*` to devices):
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
Cloudflare Workers — both fit servers without their own accounts; noema-lite already has accounts, OAuth and RLS, so the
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

### Open questions for round 1

* Socratic mode with **three new exercises after every reply**: does a reply that only asks one guiding question also end
  with three exercises (today: yes, every teaching reply), or do the exercises come once the guided step closes?
* With **many exercises open**, should a turn that mostly grades still add the full number of new ones (today: yes), or
  may it re-present unanswered ones?
* Is the questionnaire's length right for a first-timer (16 questions, 4 messages), and should a returning learner
  re-confirm every block every session (today: yes)?
