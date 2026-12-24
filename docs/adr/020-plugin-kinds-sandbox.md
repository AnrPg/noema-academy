# ADR 020 · Plugin kinds and their sandbox

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §11.3, C §4, src/plugins/

## Context

The microkernel already loads engines, runtimes, exercise types, themes and mascots from manifests (src/plugins/). The
learning loops add signal detectors and agents; institutions add scales, variants, exports and providers. Code from third
parties must never reach data it was not given.

## Decision

- New plugin kinds: `scale`, `signal-detector`, `agent`, `variant`, `export`, `provider` (next to the existing ones).
- A manifest declares, besides its id, version, needs, provides and locales: **permissions** (the contexts it may read, as
  `read:<context>`, and write, as `propose:<context>`) and its **origin** (`first-party` or `third-party`).
- A plugin reaches data only through the **plugin context** the host builds from its manifest: reading a context it was not
  granted is refused (`plugin.permission`). A third-party plugin with code must declare a sandbox (`worker` or `iframe`),
  with no network, like the `html-app` and `py-module` runtimes.
- Plugins are enabled per scope with `platform.enable_plugin` (event `PluginEnabled`).

## Consequences

- The plugin registry checks the new fields with the manifest; old manifests keep working (permissions default to none).
- Phase 3 (ADR 061): a further kind, `simulation` — a teaching simulation engine (`src/engines/teaching`), pure code
  that folds a run from its scenario, seed and actions; first-party, with no permissions and no data of its own.
