# ADR 108 · A compact connector endpoint for clients that cap tool definitions (OpenAI Codex)

* **Status:** accepted (2027-01-02)
* **See:** docs/CLAUDE_CONNECTOR.md "The compact endpoint", docs/audits/token-usage-2026-12.md (finding 4), `src/connector/listing.ts`.

## Context

In OpenAI Codex the Noema Academy plugin did not offer `noema_start_upload` or `noema_save_roadmap_translation`, so Codex
imported a pack by hand and could not save a Roadmap's Greek title, goals and chapters. The server lists both tools to every
client. Codex hides an Agent Plugin's MCP tools, without a warning, once their definitions pass a byte budget: 8,000 bytes
per tool and 64,000 bytes for all plugins together (openai/codex issue 44308). The connector's 59 definitions took about
80,000 bytes, so whatever Codex counted last was left out.

## Decision

- `POST /mcp/compact` is the same connector (same sign-in, same tools, same answers) with a **compact tool list**: each
  description cut to its opening sentences (160 characters), each argument's description kept only when its first sentence
  fits in 40 characters. The whole list is about 31,000 bytes; `listing.test.ts` holds it under 38,000 and every tool under
  8,000.
- **Nothing is lost.** The source keeps every sentence (`tools/doc_directives.py` still finds each one). The text the compact
  list leaves out comes back, word for word, as a second content item of every answer of that tool ("About this tool: …",
  arguments included) and with a refusal of its arguments. A JSON answer stays parseable (its first item is unchanged).
- The endpoint has its own protected-resource metadata (`/.well-known/oauth-protected-resource/mcp/compact`).
- The Codex plugin and the `codex mcp add` line of `tools/plugins.py` use `/mcp/compact` (plugin 1.7.0). Claude keeps `/mcp`
  and its full texts.

## Consequences

- A Codex user reinstalls the plugin (or changes its URL to `…/mcp/compact`) and signs in again.
- Tool texts are still written once, in each tool's module; the compact list is derived at start-up.
- If Codex raises or scopes its budget, the plugin can go back to `/mcp` with no server change.
