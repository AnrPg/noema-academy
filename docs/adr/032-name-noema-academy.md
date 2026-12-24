# ADR 032 · The app is called Noema Academy (the identifiers followed in ADR 059)

* **Status:** accepted (2026-12-22); the owner asked for the rename (2026-12-22, 20:27 UTC).
* **See:** ADR 059 (replaces the second point: the identifiers are renamed too), docs/i18n.md (the glossary), ADR 031 (Google's consent screen shows the app name)

## Context

The product was called `noema-lite` everywhere: in what learners read and in the identifiers of code, data and
infrastructure. The owner renamed the product to **Noema Academy**, the name on Google's sign-in screen too.

## Decision

- **What people read is Noema Academy:** every UI text in every language (the catalogs in `i18n/`, and the glossary entry
  that tells translators to keep it in Latin letters, with both capitals and the space), the e-mails (`cloud/email/`, generated
  from the catalogs), the page title, the PWA name (`manifest.webmanifest`, short name "Noema"), `appName` in `config.js`
  (shown in titles and exports), the connector's displayed title (`serverInfo.title`) and the plugins' author and README.
  In a compound word the name keeps its hyphen to the next word (German `Noema-Academy-Konto`).
- **What machines read stays `noema-lite`:** the repositories, the npm package, the domains and addresses, the JSON Schema
  `$id`s, the connector's server name and its `noema_*` tools, the plugin ids and their zip names, the storage names
  (IndexedDB, folders such as `noema-lite/accounts/`, `noema-lite/data`), the formats (`noema-lite-backup`) and the
  telemetry scope. Renaming them would break installed connectors and plugins, saved data and the cluster, for no reader.
- The prompts the app writes for Claude (English, docs/i18n.md §5.2) keep naming the "noema-lite connector": that is the
  name the connector is installed under.

## Consequences

- A learner sees Noema Academy from this version on; nothing they saved or installed changes.
- New UI text says Noema Academy. A test or check that looks for the identifier keeps finding it where it belongs.
- Renaming an identifier later (e.g. the repositories) is a separate decision, with the cluster's image addresses.
