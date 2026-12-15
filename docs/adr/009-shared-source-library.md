# ADR 009 · The shared library of indexed sources

* **Status:** accepted (2026-12-15).
* **See:** ADR 007, docs/RAG.md §7, the app's 📚 Indexed sources page (`#/indexed-sources`), `/policy` and `/terms`.

## Context

Indexing a book costs an extraction run, an upload and embedding calls. The learner wants every source that was indexed
once to stay on the server for good and to be usable by every account — a library that grows with use (crowdsourcing) —
with a page in the app that lists what is already supported, a connector tool that lists it, and a skill that tells
agents to look there first. The owner of this deployment decided (2026-12-15) that sources are shared by default: the
app is a personal project with one user. The policy and the terms say so plainly.

## Decision

1. **Shared by default.** A new indexed source has `visibility = 'shared'`: every signed-in account can find it
   (`noema_sources_indexed`, the app's page), search it and read it. Its owner can switch it to `private` (only their
   account), or delete it, on the page or through the connector (`noema_source_index` with `visibility`).
2. **One copy per file.** A shared source is unique by SHA-256; a private one is unique per owner and SHA-256. Indexing a
   file that is already shared answers "ready" at once.
3. **Only the index is shared**: the text of the chunks (needed to search and read) and the description (title, authors,
   language, pages, licence, the extraction report). The original file stays in its owner's private storage.
4. **Licence and notice.** Each source records the licence the uploader states (`unknown` by default). `/terms` says that
   indexed sources are kept and shared with every account and that the uploader is responsible for the right to share;
   `/policy` says what is stored, for how long (until the owner deletes it) and who sees it. Any account can report a
   source with the app's ⚑ button; its owner (or an admin) removes it.
5. **Row-level security** enforces it: read = shared or mine; write = mine (the connector acts with the learner's own
   token, ADR 002/006 — it still holds no Supabase secret).

## Consequences

* The second learner (or the second session) that uses a book gets it instantly.
* Sharing copyrighted text with other accounts is a legal risk if the app ever has other users. The owner accepted it
  for this deployment; the switch to `private` per source exists, and changing the default is one line
  (`noema_rag_sources.visibility` default, and the default of the tool argument).

## Alternatives

* **Private by default, shared only when the licence allows.** The safer default for an app with many users; recorded
  here as the first change to make if that ever happens.
* **A library only of public-domain books, curated by admins.** Too small to matter for a learner's own course material.
