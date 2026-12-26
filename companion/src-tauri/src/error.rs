//! The API's refusals: `{ "error": { "code", "message", "left"? } }` with an HTTP status. The codes and statuses are
//! `COMPANION_WIRE_ERRORS` of src/contracts/companion.ts (the page maps them with `companionWireError`); `WIRE` mirrors that
//! table, and the schema (schema.rs, `x-errors`) carries it so CI compares the two. `EXTRA` lists the Companion's codes the
//! contract does not have yet (the page reads them as "the Companion answered <status>").
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::{json, Value};

/// COMPANION_WIRE_ERRORS: code → status.
pub const WIRE: &[(&str, u16)] = &[
    ("origin", 403),
    ("host", 421),
    ("unpaired", 401),
    ("pair_code", 400),
    ("pair_expired", 410),
    ("rate", 429),
    ("too_large", 413),
    ("bad_request", 400),
    ("denied", 403),
    ("outside_grant", 403),
    ("no_grant", 404),
    ("program_missing", 404),
    ("bridge_missing", 409),
    ("busy", 409),
    ("timeout", 504),
    ("sha256", 422),
    ("exists", 409),
    ("probe", 502),
];

/// The Companion's codes beyond the contract's (open item for src/contracts/companion.ts).
pub const EXTRA: &[(&str, u16)] = &[
    // a build without the packs host; opening a file in Fusion (phase 6b)
    ("unsupported", 501),
    // the packs host did not give the file (network, HTTP status)
    ("unavailable", 502),
    // anything else that went wrong inside the Companion
    ("internal", 500),
];

#[derive(Debug, Clone, PartialEq)]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
    /// pair_code: the tries left
    pub left: Option<u32>,
    /// rate: when to try again (the Retry-After header)
    pub retry_after_s: Option<u64>,
}

pub fn status_of(code: &str) -> StatusCode {
    let n = WIRE.iter().chain(EXTRA.iter()).find(|(c, _)| *c == code).map(|(_, s)| *s).unwrap_or(500);
    StatusCode::from_u16(n).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR)
}

impl ApiError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        debug_assert!(WIRE.iter().chain(EXTRA.iter()).any(|(c, _)| *c == code), "unknown code {code}");
        Self { code, message: message.into(), left: None, retry_after_s: None }
    }
    pub fn status(&self) -> StatusCode {
        status_of(self.code)
    }
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new("bad_request", message)
    }
    pub fn too_large(what: &str, max: usize) -> Self {
        Self::new("too_large", format!("{what} is over {max} bytes"))
    }
    pub fn unpaired() -> Self {
        Self::new("unpaired", "not paired with this site and account")
    }
    pub fn forbidden_origin() -> Self {
        Self::new("origin", "this site may not use the Companion")
    }
    pub fn rate_limited(retry_s: u64) -> Self {
        Self { retry_after_s: Some(retry_s), ..Self::new("rate", "too many calls") }
    }
    pub fn unsupported(message: impl Into<String>) -> Self {
        Self::new("unsupported", message)
    }
    pub fn busy() -> Self {
        Self::new("busy", "a check of this program is already running")
    }
    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("internal", message)
    }
    pub fn timeout() -> Self {
        Self::new("timeout", "the program did not answer in time")
    }
    pub fn outside_grant() -> Self {
        Self::new("outside_grant", "the path is not inside a folder the learner allowed")
    }
    pub fn grant_missing() -> Self {
        Self::new("no_grant", "no such folder for this site and account")
    }
    pub fn program_missing(message: impl Into<String>) -> Self {
        Self::new("program_missing", message)
    }
    pub fn not_found(what: &str) -> Self {
        Self::new("bad_request", format!("{what} is not there"))
    }
    pub fn body(&self) -> Value {
        let mut e = json!({ "code": self.code, "message": self.message });
        if let Some(l) = self.left {
            e["left"] = l.into();
        }
        json!({ "error": e })
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}
impl std::error::Error for ApiError {}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let mut r = (self.status(), axum::Json(self.body())).into_response();
        if let Some(s) = self.retry_after_s {
            if let Ok(v) = s.to_string().parse() {
                r.headers_mut().insert(axum::http::header::RETRY_AFTER, v);
            }
        }
        r
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
