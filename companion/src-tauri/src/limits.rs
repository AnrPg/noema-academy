//! The Companion's fixed numbers (plan phase 6 §1a, §1d, §1e). `src/contracts/companion.ts` holds the same values; the
//! generated schema (`schema.rs`, `companion/schema/companion-api.v1.json`) is what CI compares (§1e).

/// The local API's version (`GET /v1/hello` → `api`).
pub const API_VERSION: u32 = 1;
/// The app's name in `hello` (the page checks it before anything else).
pub const APP_NAME: &str = "noema-companion";

/// The HTTP API's ports, in the order the page tries them: the first free one is taken.
pub const PORTS: [u16; 4] = [47613, 47614, 47615, 47616];
/// Where the bridge listener goes when every port of `PORTS` but the API's own is taken.
pub const BRIDGE_FALLBACK_PORTS: [u16; 4] = [47617, 47618, 47619, 47620];

/// The origins that may use the API (exact match). Debug builds add `--test-origin` values.
pub const ORIGINS: [&str; 2] = ["https://noema.anr.4kq.net", "https://noema-staging.anr.4kq.net"];

/// A request body (JSON), at most.
pub const BODY_BYTES: usize = 64 * 1024;
/// A probe's line (Fusion's add-in, or Blender's probe): at most 1 MB (phase 5 cap for Blender, §1d for Fusion).
pub const PROBE_BYTES: usize = 1024 * 1024;
/// A published starting file (`WORKSPACE_LIM.blobBytes`).
pub const BLOB_BYTES: u64 = 32 * 1024 * 1024;
/// A blob download, at most (ms).
pub const BLOB_MS: u64 = 60_000;

/// Calls per minute per token.
pub const CALLS_PER_MINUTE: u32 = 60;
/// Unauthenticated calls (`hello`, preflights not counted) per minute per origin.
pub const HELLO_PER_MINUTE: u32 = 120;
/// `POST /v1/pair/start` per hour per origin.
pub const PAIR_STARTS_PER_HOUR: u32 = 10;
/// Wrong codes before a pairing is locked.
pub const PAIR_TRIES: u32 = 5;
/// A pairing's life (ms).
pub const PAIR_MS: u64 = 120_000;
/// Pairings waiting at once, in all.
pub const PAIR_PENDING: usize = 4;
/// Pairings waiting at once for one origin (two tabs may pair at the same time; a third replaces the oldest).
pub const PAIR_PENDING_PER_ORIGIN: usize = 2;
/// The token: random bytes (base64url without padding: 43 characters).
pub const TOKEN_BYTES: usize = 32;

/// Pairings kept, at most (several browsers of one account pair on their own).
pub const PAIRS_MAX: usize = 32;
/// Pairings of one origin and account (its browsers and profiles), at most: past it, the one used least recently goes.
pub const PAIRS_PER_ACCOUNT: usize = 4;
/// The sha256 of downloaded starting files remembered (files.rs: only these may be replaced).
pub const DOWNLOADS_KEPT: usize = 512;
/// Folder grants per account, at most (COMPANION_LIM.grants).
pub const GRANTS_MAX: usize = 32;
/// Events kept (a ring; `GET /v1/events?after=` reads what is newer).
pub const EVENTS_KEPT: usize = 256;
/// Events in one answer, at most.
pub const EVENTS_PAGE: usize = 100;
/// Consent and grant requests waiting at once.
pub const REQUESTS_PENDING: usize = 8;
/// A consent or folder request waits this long for the learner (ms), then it is denied.
pub const REQUEST_MS: u64 = 10 * 60_000;

/// A Blender probe's time, at most (ms).
pub const BLENDER_MS: u64 = 30_000;
/// A Blender probe's own fallback window (the wrapper's FALLBACK_S): files are retried alone while within it (ms).
pub const BLENDER_FALLBACK_MS: u64 = 20_000;
/// `blender --version`, at most (ms).
pub const BLENDER_VERSION_MS: u64 = 10_000;
/// The oldest Blender the probe supports locally (O6 default: 4.2 LTS).
pub const BLENDER_MIN: (u32, u32) = (4, 2);
/// Probe targets read (the probe's MAX_FILES).
pub const PROBE_TARGETS: usize = 8;
/// A Fusion snapshot's time, at most (ms; §3b).
pub const FUSION_MS: u64 = 8_000;
/// A probe's time, at least (ms): what the page asks is clamped to PROBE_MIN_MS..=the program's (COMPANION_LIM.probeMinMs).
pub const PROBE_MIN_MS: u64 = 1_000;
/// How much longer than the add-in's time box (`until`, a budget in ms) the Companion waits for its answer
/// (COMPANION_LIM.bridgeSlackMs; companion/BRIDGE.md).
pub const BRIDGE_SLACK_MS: u64 = 1_500;

/// The digits of a pairing code.
pub const PAIR_CODE_DIGITS: usize = 6;
/// A relative path (`WORKSPACE_LIM.pathChars`).
pub const PATH_CHARS: usize = 200;
/// The device label the page may give.
pub const LABEL_CHARS: usize = 64;
/// A grant's purpose (shown to the learner).
pub const PURPOSE_CHARS: usize = 64;
/// The purposes a page asks a folder for that the Helper's windows say in their own words (helper.grant.purpose.<p>);
/// any other is shown as the page sent it. COMPANION_GRANT_PURPOSES of src/contracts/companion.ts (`x-grant-purposes`).
pub const GRANT_PURPOSES: &[&str] = &["blender-tasks"];
/// A label (a program's, a grant's; a folder name to suggest).
pub const LABEL_MAX: usize = 200;
/// The parts one observation may name.
pub const PARTS_MAX: usize = 16;

/// The bridge: a line before the add-in is authenticated, at most.
pub const BRIDGE_HELLO_BYTES: usize = 4 * 1024;
/// The bridge: the hello must come within (ms). The add-in answers in milliseconds; a short wait keeps idle connections
/// from holding the handshake slots (review D10).
pub const BRIDGE_HELLO_MS: u64 = 1_000;
/// The bridge protocol's version (2: proofs bound to both challenges and the port: companion/BRIDGE.md).
pub const BRIDGE_VERSION: u32 = 2;
/// The bridge: connections waiting to authenticate at once, at most (a new one closes the oldest waiting one).
pub const BRIDGE_PENDING: usize = 4;
