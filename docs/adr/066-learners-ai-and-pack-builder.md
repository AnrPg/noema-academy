# ADR 066 · The learner's own AI and the pack builder behind ports (engine/llm.js, claude.js, react.js retired)

* **Status:** accepted (2026-12-23); phase P4 of "finish the redesign" (TD-13).
* **See:** ADR 002 (hexagonal), ADR 004 (Result and error reporting), ADR 006 (anti-corruption layers for Claude and
  Gemini), docs/CLAUDE_CONNECTOR.md §A, docs/UI_MAP.md (reactions).

## Context

Three old engine scripts held the app's use of the learner's own AI keys and the character's reactions:

- `engine/llm.js` (NoemaLLM): which keys this device has, one JSON answer checked against a schema and repaired by the
  model, a research brief with Google Search, the language the AI writes to the learner in; with its own copies of the
  Claude and Gemini request formats;
- `engine/claude.js` (NoemaClaude): the learner's Claude key, "Create with Claude" — the skill in the key's workspace, the
  Files API, a many-turn conversation in the code-execution container with the app's picture tools, the jobs in IndexedDB;
- `engine/react.js` (NoemaReact): the reactions' rules and their stage, drawn by hand.

ADR 006 put the vendors' chat formats in `src/adapters/claude` and `src/adapters/gemini`, but these scripts kept their own.

## Decision

- **`src/features/ai`**: the domain (the schema checker, a JSON in a model's text, the provider and default model, the
  prices, the reply language and its prompt rules) and the application `createAiService` over the AI port: the keys (the
  Claude key in this tab's session store or remembered on this device, the Gemini key), the Claude model, `json()` (a
  forced tool call; a model that refuses it is asked with tool choice auto, one without tools with the schema in the
  prompt, remembered per model — the adapter reports the refusal as `ai.unsupported` with `params.feature`), `research()`.
  The AI port gained `webSearch` and the answer's `sources` (Gemini: Google Search grounding; Claude: its web search tool).
- **A code-agent port** (`src/ports/code-agent.ts`) for an AI that works many turns in its vendor's sandbox, implemented by
  `src/adapters/claude/agent.ts`. The conversation of a job is the vendor's own transcript, **opaque** outside the adapter
  (the application stores and hands back its messages; the adapter makes and reads them), so a job keeps the format it had
  in IndexedDB and resumes; everything else crosses the port in its own words (first message, tool results, steps, stop
  reason, usage, the refusals the application works around). The shared HTTP part of the Claude adapters is
  `src/adapters/claude/http.ts`.
- **`src/features/pack-builder`**: the job record, the prompts (word for word as before), the progress lines and the job
  loop, over the code agent, a **job-store port** (`src/ports/job-store.ts`, IndexedDB `noema-claude`/`jobs` with in-line
  keys) and a **web-pictures port** (`src/ports/web-pictures.ts`; the canvas and the picture service in
  `src/adapters/browser/web-pictures.ts`). Its code is the lazy piece `build/pack-builder.js`.
- **The providers' adapters are a lazy piece too** (P4 review 1 R5, 2026-12-24): `src/adapters/claude` and
  `src/adapters/gemini` are `build/ai.js` (`src/composition/ai-piece.ts`). The root's AI factory (`src/composition/ai-door.ts`)
  hands out an AI at once (its provider is known) and loads the piece on its first `chat` or `models`; a piece that does not
  load answers `piece.unavailable` (the learner reads `loader.piece.unavailable`, in every UI language: P4 review 2 S4), and
  the next call tries again. The tutor of an open subject (`build/study.js`) makes its
  own Gemini and Claude AIs with its options (one try, a default model), so it bundles the adapters itself.
- **The reactions**: their rules in `src/features/shell/domain/reactions.ts`, their stage and props in Lit (light DOM, the
  same classes and SVG) in `src/features/shell/ui/`, in `build/ui.js`.
- **The old globals stay as a bridge** while older scripts call them: `NoemaCore.ai.llm` / `.claude` (src/composition/ai.ts),
  published as `window.NoemaLLM` and `window.NoemaClaude` with the old API (exceptions with `.code`, `.params`, `.kind`), and
  `window.NoemaReact` (src/composition/ui.ts). The connector gives the old Roadmap files a key-less `NoemaLLM` built on the
  same domain (`src/connector/engine/index.ts` `connectorLlm`).

## Consequences

- The vendors' formats live only in the adapters again; the error words and codes are one copy (the codes
  `ai.unauthorized_short`, `ai.no_credit_short` and `ai.api_claude` of the old llm.js are no longer raised: a Claude error
  says the same as everywhere else).
- A new vendor for "Create with …" is a new code-agent adapter; the job loop does not change.
- When the last older caller of NoemaLLM, NoemaClaude or NoemaReact is ported, its global goes (grep engine/ src/ tests/).

## Alternatives

- **A neutral transcript format** in the domain, mapped by the adapter on every turn: it would need an opaque part for the
  server tools' blocks anyway, and the jobs already stored would not resume.
- **Everything in build/app.js**: about 38 KB more on the start path for a feature most visits never open.
