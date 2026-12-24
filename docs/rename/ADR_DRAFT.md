# ADR NNN · The identifiers are renamed noema-academy, the addresses move to noema-academy.com

* **Status:** accepted (RELEASE_DATE); the owner asked for the full rename (2026-12-22, 20:28 UTC: repositories, images,
  gitops, addresses, right before the production release) and bought noema-academy.com (2026-12-23).
* **See:** ADR 032 (the displayed name; its second point is replaced by this one), docs/rename/NOEMA_ACADEMY.md (the
  whole plan: the cluster, e-mail, Google), tools/rename/academy.py (the rename, run once)

## Context

ADR 032 renamed what people read to Noema Academy and kept every identifier `noema-lite`, so that nothing installed or
saved broke. Before the production release nothing is installed by anyone but the owner, the old site (Netlify) is gone,
and the owner has a domain of their own: the last moment the identifiers can change without breaking strangers.

## Decision

- **Every identifier is `noema-academy`:** the repository, the npm package, the connector's server name and the plugin
  ids (Claude Code's role subagents become `noema-academy:<role>`; the tools keep their `noema_*` names), the plugin
  zips, the Weblate projects, the formats (`noema-academy-backup`), the telemetry scope, the folders of the guides.
- **The addresses are on noema-academy.com:** the app and the connector `https://noema-academy.com` (`/mcp`), the
  institutions API `https://api.noema-academy.com`, the Supabase gateway (sign-in, data, storage)
  `https://auth.noema-academy.com`; staging `https://staging.noema-academy.com` and `https://api-staging.noema-academy.com`.
  The JSON Schema `$id`s, xAPI IRIs and problem types follow (`https://noema-academy.com/schemas/…`); the generated
  contract types are regenerated from them.
- **What stays, read as old data:** the browser databases already on devices (IndexedDB `noema-lite` and
  `noema-lite-search`: renaming them would copy every device's data for no reader) and the backup format
  `noema-lite-backup`, read as an old format next to `learning-quest-backup` (`OLD_FORMATS`, `tools/db_sync.py`).
- **E-mail:** `no-reply@noema-academy.com` sends (Brevo, domain authenticated; Supabase Auth through Brevo's SMTP relay,
  the worker through Brevo's API); `support@` and `privacy@` are forwarded by Cloudflare Email Routing to the owner.
- **The rename is one pass of tools/rename/academy.py**, in the release pull request; it lists every sentence of the
  agent docs that changed only by the name as merged (CLAUDE.md, docs/audits/directives_review.json).

## Consequences

- The connector and the plugins are installed again from the new address (the old address no longer answers); a skill
  or a chat that names `noema-lite:` subagents uses the new names.
- The old hosts (`noema-api.4kq.net`, `noema-staging.anr.4kq.net`) stay as aliases for a while, so a session signed in
  before the switch is not cut; removing them is a later step of docs/rename/NOEMA_ACADEMY.md.
- A backup made before the release is still restored; nothing on a learner's device moves.
