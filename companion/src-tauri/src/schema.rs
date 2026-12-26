//! The local API's schema (plan §1e, §8), generated from the Rust side: the bodies' JSON schemas come from the very types
//! serde reads and writes (schemars), the constants from limits.rs, error.rs and the checks. It has the layout of
//! `companionSchema()` in src/contracts/companion.ts (`x-app`, `x-api`, `x-ports`, `x-origins`, `x-limits`, `x-errors`,
//! `$defs` with the same names), plus `x-patterns` and `x-routes`.
//! `noema-companion --print-schema` prints it; companion/schema/companion-api.v1.json is the repository's copy (a test keeps
//! it current), and companion/tests/schema.test.mjs compares it with the contract's.
use schemars::generate::SchemaSettings;
use schemars::JsonSchema;
use serde_json::{json, Map, Value};

use crate::limits::*;
use crate::shapes::*;

fn def<T: JsonSchema>() -> Value {
    let g = SchemaSettings::draft2020_12().with(|s| s.inline_subschemas = true).into_generator();
    let mut v = g.into_root_schema_for::<T>().to_value();
    if let Value::Object(m) = &mut v {
        m.remove("$schema");
        m.remove("title");
    }
    v
}

pub fn schema() -> Value {
    let defs: Map<String, Value> = [
        ("hello", def::<Hello>()),
        ("pairStart", def::<PairStart>()),
        ("pairStarted", def::<PairStarted>()),
        ("pairFinish", def::<PairFinish>()),
        ("paired", def::<Paired>()),
        ("program", def::<LocalProgram>()),
        ("addin", def::<Addin>()),
        ("grant", def::<Grant>()),
        ("grantRequest", def::<GrantRequest>()),
        ("observe", def::<Observe>()),
        ("observed", def::<Observed>()),
        ("file", def::<FileFetch>()),
        ("open", def::<OpenFile>()),
        ("event", def::<Event>()),
        ("error", def::<ErrorBody>()),
        ("helloQuery", def::<HelloQuery>()),
        ("eventsQuery", def::<EventsQuery>()),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v))
    .collect();
    let route = |method: &str, path: &str, token: &str, request: Option<&str>, response: &str| json!({ "method": method, "path": path, "token": token, "request": request, "response": response });
    let wire: Map<String, Value> = crate::error::WIRE.iter().map(|(c, s)| (c.to_string(), json!(s))).collect();
    json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$id": "https://noema-academy.com/schemas/companion/v1.rust.json",
        "title": "The Noema Companion local API v1, as the Companion (Rust) reads and writes it",
        "x-app": APP_NAME,
        "x-api": API_VERSION,
        "x-ports": PORTS,
        "x-origins": ORIGINS,
        // the names of COMPANION_LIM
        "x-limits": {
            "bodyBytes": BODY_BYTES,
            "lineBytes": PROBE_BYTES,
            "blenderLineBytes": PROBE_BYTES,
            "fusionMs": FUSION_MS,
            "blenderMs": BLENDER_MS,
            "probeMinMs": PROBE_MIN_MS,
            "bridgeSlackMs": BRIDGE_SLACK_MS,
            "pairCodeDigits": PAIR_CODE_DIGITS,
            "pairTries": PAIR_TRIES,
            "pairMs": PAIR_MS,
            "callsPerMinute": CALLS_PER_MINUTE,
            "pairsPerHour": PAIR_STARTS_PER_HOUR,
            "tokenBytes": TOKEN_BYTES,
            "deviceLabel": LABEL_CHARS,
            "purpose": PURPOSE_CHARS,
            "label": LABEL_MAX,
            "grants": GRANTS_MAX,
            "events": EVENTS_PAGE,
            "targets": PROBE_TARGETS,
            "pathChars": PATH_CHARS,
            "blobBytes": BLOB_BYTES,
        },
        "x-errors": wire,
        // what the Rust checks accept (the contract's regular expressions, by their names there)
        "x-patterns": {
            "LOCAL_NONCE_RE": "^[0-9a-f]{32}$",
            "ACCOUNT_TAG_RE": "^[0-9a-f]{64}$",
            "COMPANION_TOKEN_RE": "^[A-Za-z0-9_-]{43}$",
            "PAIR_CODE_RE": "^[0-9]{6}$",
            "COMPANION_KEY_RE": "^[A-Za-z0-9_-]{43}$",
            "COMPANION_SIG_RE": "^[A-Za-z0-9_-]{86}$",
        },
        // what /v1/files writes (COMPANION_FILE_EXTS)
        "x-file-exts": crate::files::FILE_EXTS,
        // the folder purposes the Helper's windows translate (COMPANION_GRANT_PURPOSES)
        "x-grant-purposes": GRANT_PURPOSES,
        // the text a hello's signature covers starts with this line (companionHelloMessage; identity.rs)
        "x-hello-domain": crate::identity::HELLO_DOMAIN,
        // the text a hello's tokenCheck hashes starts with this line (companionTokenCheck; token.rs)
        "x-token-check-domain": crate::token::TOKEN_CHECK_DOMAIN,
        "x-scheme": "noema-companion",
        "x-routes": [
            route("GET", "/v1/hello", "no", None, "hello"),
            route("POST", "/v1/pair/start", "no", Some("pairStart"), "pairStarted"),
            route("POST", "/v1/pair/finish", "code", Some("pairFinish"), "paired"),
            route("DELETE", "/v1/pair", "yes", None, "none (204)"),
            route("GET", "/v1/programs", "yes", None, "a list of program"),
            route("POST", "/v1/programs/fusion/addin", "yes", None, "addin"),
            route("GET", "/v1/grants", "yes", None, "a list of grant"),
            route("POST", "/v1/grants", "yes", Some("grantRequest"), "addin (state: pending)"),
            route("POST", "/v1/observe", "yes", Some("observe"), "observed"),
            route("POST", "/v1/files", "yes", Some("file"), "{}"),
            route("POST", "/v1/open", "yes", Some("open"), "{}"),
            route("GET", "/v1/events", "yes", None, "a list of event"),
        ],
        "$defs": defs,
    })
}

/// The schema as the repository keeps it (pretty, with a final newline).
pub fn pretty() -> String {
    let mut s = serde_json::to_string_pretty(&schema()).expect("json");
    s.push('\n');
    s
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_repository_copy_is_current() {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/companion-api.v1.json");
        let now = super::pretty();
        if std::env::var_os("NOEMA_WRITE_SCHEMA").is_some() {
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, &now).unwrap();
        }
        // a Windows checkout may turn the file's line ends into CRLF
        let kept = std::fs::read_to_string(&p).unwrap_or_default().replace("\r\n", "\n");
        assert!(
            kept == now,
            "companion/schema/companion-api.v1.json is not the generated schema: run `NOEMA_WRITE_SCHEMA=1 cargo test schema` in companion/src-tauri"
        );
    }

    #[test]
    fn bodies_are_closed_objects() {
        let s = super::schema();
        for (k, d) in s["$defs"].as_object().unwrap() {
            assert_eq!(d["type"], "object", "{k}");
            assert_eq!(d["additionalProperties"], false, "{k}");
        }
    }
}
