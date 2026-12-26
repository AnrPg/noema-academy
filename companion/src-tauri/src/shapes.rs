//! The local API's shapes (plan §1e), mirrored from src/contracts/companion.ts (`companionSchema()` $defs: hello, pairStart,
//! pairStarted, pairFinish, paired, program, addin, grant, grantRequest, observe, observed, file, open, event, error).
//! schema.rs emits their JSON schema from these types, and companion/tests/schema.test.mjs compares it with the contract's:
//! the same objects, fields, required fields and enums. Unknown fields are refused. Field names are camelCase on the wire.
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Os {
    Windows,
    Mac,
    Linux,
}

impl Os {
    pub fn this() -> Os {
        if cfg!(target_os = "windows") {
            Os::Windows
        } else if cfg!(target_os = "macos") {
            Os::Mac
        } else {
            Os::Linux
        }
    }
}

/// `GET /v1/hello?accountTag=` (no token; no user data, no paths).
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Hello {
    /// always "noema-companion"
    pub app: String,
    /// the API's version (1)
    pub api: u32,
    /// the Companion's version
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub os: Option<Os>,
    /// paired with this origin and the query's tokenCheck (else its account tag, or the call's token)
    pub paired: bool,
    /// the Companion's Ed25519 public key, base64url (identity.rs; review C4)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    /// the key's signature of `companionHelloMessage` (origin, port, the query's nonce, the fields above), base64url; only
    /// when the query has a nonce
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sig: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HelloQuery {
    /// paired with this origin and account (any of its browsers), when the page holds no token
    pub account_tag: Option<String>,
    /// the page's own pairing (review 1 C18): `token::token_check` of its token, 64 hex; `paired` then says whether THIS
    /// browser's pairing is kept (not another browser's of the same account). Never the token itself: a hello goes to a
    /// port before its signature is checked.
    pub token_check: Option<String>,
    /// the page's fresh nonce (32 hex): the answer is signed over it
    pub nonce: Option<String>,
}

/// `POST /v1/pair/start`
#[derive(Debug, Clone, Default, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PairStart {
    /// the browser's own name for this device, shown in the Companion (≤ 64 characters)
    pub device_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PairStarted {
    pub pairing_id: String,
    /// when the code stops working (epoch ms); always sent
    pub expires_at: Option<u64>,
}

/// `POST /v1/pair/finish`
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PairFinish {
    pub pairing_id: String,
    /// the 6 digits the Companion shows
    pub code: String,
    /// companionAccountTag: a hash of the account and the origin (64 hex), never an e-mail
    pub account_tag: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Paired {
    /// 32 random bytes, base64url: shown once; the Companion keeps only its SHA-256
    pub token: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ProgramId {
    Fusion,
    Blender,
}

impl ProgramId {
    pub fn as_str(self) -> &'static str {
        match self {
            ProgramId::Fusion => "fusion",
            ProgramId::Blender => "blender",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum BridgeState {
    /// the add-in is running in Fusion and has dialled the Companion
    Connected,
    /// installed (this version), not connected: Fusion is closed, or must be restarted once
    Installed,
    /// not installed
    Absent,
    /// an older add-in is installed
    Outdated,
}

/// One program the Companion knows (`GET /v1/programs` answers a list of these).
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalProgram {
    pub id: ProgramId,
    /// found on this computer (Fusion: never on Linux)
    pub found: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// a label for the learner ("Blender 4.2"), never a full path
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    /// Fusion only: our add-in
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bridge: Option<BridgeState>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum AddinState {
    /// the learner is asked in the Companion; the answer comes as a `consent` event
    Pending,
    /// nothing to ask: this version is installed
    Installed,
}

/// `POST /v1/programs/fusion/addin`
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Addin {
    pub state: AddinState,
}

/// A folder the learner picked in the Companion's native dialog (its full path stays on the computer).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Grant {
    pub id: String,
    /// why it was asked (the page's words, ≤ 64 characters)
    pub purpose: String,
    /// "~/Noema", or the folder's name when it is not under the home folder
    pub label: String,
}

/// `POST /v1/grants` (answers `{state: "pending"}`; the learner's answer comes as a `consent` event)
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GrantRequest {
    pub purpose: String,
    /// a folder name to suggest under the home folder ("Noema")
    pub suggest: Option<String>,
}

/// `POST /v1/observe`: run the program's fixed probe; the answer is its `NOEMA-PROBE <nonce> <json>` line, unparsed.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Observe {
    pub program: ProgramId,
    /// 32 hex (learn.tool_nonce, or the page's own)
    pub nonce: String,
    /// the snapshot's parts the checks read (none: all); Fusion's add-in reads only these
    pub parts: Option<Vec<String>>,
    /// Blender: the .blend files, relative to the task folder (≤ 8)
    pub targets: Option<Vec<String>>,
    /// Blender: the grant the task folder is in
    pub grant: Option<String>,
    /// Blender: the task folder inside the grant ("<subject>/<activity>")
    pub folder: Option<String>,
    /// how long it may take (ms; capped by the program's: Fusion 8 s, Blender 30 s)
    pub ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Observed {
    /// `NOEMA-PROBE <nonce> <json>` (≤ 1 MB)
    pub line: String,
}

/// `POST /v1/files`: a published starting file from the packs host, hash-checked, written into `<grant>/<folder>/<path>`.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FileFetch {
    pub grant: String,
    pub folder: String,
    pub path: String,
    /// the publisher's id (a UUID)
    pub publisher: String,
    /// the pack's id
    pub subject: String,
    pub sha256: String,
    pub bytes: u64,
    /// overwrite a different file that is there (default: refuse)
    pub replace: Option<bool>,
}

/// `POST /v1/open`: open a file of the task folder in the program (Blender; Fusion in 6b).
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OpenFile {
    pub program: ProgramId,
    pub grant: String,
    pub folder: String,
    pub path: String,
}

#[derive(Debug, Clone, Default, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EventsQuery {
    pub after: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum EventKind {
    Consent,
    Bridge,
    Unpaired,
    Update,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum ConsentAbout {
    Addin,
    Grant,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Allowed,
    Denied,
    // the learner allowed it, and it could not be done (the add-in's folder is held open by Fusion): try again
    Failed,
}

/// What happened, for the page that polls `GET /v1/events?after=` (a list of these, `seq` growing by one): the learner's
/// answer in the Companion (consent: install the add-in, pick a folder), an add-in that connected or left, this pairing
/// ended, an update ready. One flat object, as the contract's `event`; `EventBody` builds the valid ones.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Event {
    pub seq: u64,
    pub at: u64,
    pub kind: EventKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub about: Option<ConsentAbout>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<Outcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant: Option<Grant>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub program: Option<ProgramId>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<BridgeState>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

/// The events there are (each becomes one `Event`).
#[derive(Debug, Clone, PartialEq)]
pub enum EventBody {
    Consent { about: ConsentAbout, outcome: Outcome, grant: Option<Grant> },
    Bridge { program: ProgramId, state: BridgeState },
    Unpaired,
    Update { version: String },
}

impl EventBody {
    pub fn event(self, seq: u64, at: u64) -> Event {
        let e = Event {
            seq,
            at,
            kind: EventKind::Unpaired,
            about: None,
            outcome: None,
            grant: None,
            program: None,
            state: None,
            version: None,
        };
        match self {
            EventBody::Consent { about, outcome, grant } => {
                Event { kind: EventKind::Consent, about: Some(about), outcome: Some(outcome), grant, ..e }
            }
            EventBody::Bridge { program, state } => {
                Event { kind: EventKind::Bridge, program: Some(program), state: Some(state), ..e }
            }
            EventBody::Unpaired => e,
            EventBody::Update { version } => Event { kind: EventKind::Update, version: Some(version), ..e },
        }
    }
}

/// Every refusal: `{ "error": { "code", "message", "left"? } }`
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ErrorBody {
    pub error: ErrorDetail,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ErrorDetail {
    /// error.rs WIRE (the contract's COMPANION_WIRE_ERRORS)
    #[schemars(schema_with = "wire_codes")]
    pub code: String,
    pub message: String,
    /// pair_code: the tries left
    pub left: Option<u32>,
}

fn wire_codes(_: &mut schemars::SchemaGenerator) -> schemars::Schema {
    let codes: Vec<&str> = crate::error::WIRE.iter().map(|(c, _)| *c).collect();
    schemars::json_schema!({ "type": "string", "enum": codes })
}
