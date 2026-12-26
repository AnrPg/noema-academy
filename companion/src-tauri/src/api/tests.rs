//! The API's security and flows, through the real router (plan §9 "Rust": origin allow-list, Host check, preflight, token,
//! pairing lockout, size caps, rate limits, grants and symlink escapes, unpair).
use std::sync::{Arc, Mutex};

use axum::body::Body as AxBody;
use axum::http::{Request, StatusCode};
use serde_json::{json, Value};
use tower::ServiceExt;

use crate::core::{Attention, Config, Core};

const O: &str = "https://noema.anr.4kq.net";
const PORT: u16 = 47613;
const TAG: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const TAG2: &str = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const NONCE: &str = "0123456789abcdef0123456789abcdef";

struct T {
    core: Arc<Core>,
    seen: Arc<Mutex<Vec<Attention>>>,
}

fn setup(cfg: Config) -> T {
    let core = Core::new(cfg).unwrap();
    core.port.store(PORT, std::sync::atomic::Ordering::Relaxed);
    let seen: Arc<Mutex<Vec<Attention>>> = Arc::default();
    let s2 = seen.clone();
    core.set_sink(Arc::new(move |a| s2.lock().unwrap().push(a)));
    T { core, seen }
}

struct Resp {
    status: StatusCode,
    headers: axum::http::HeaderMap,
    body: Value,
}

impl T {
    async fn call(&self, method: &str, path: &str, headers: &[(&str, &str)], body: Option<Value>) -> Resp {
        let mut b = Request::builder().method(method).uri(path);
        let mut has_host = false;
        for (k, v) in headers {
            has_host |= k.eq_ignore_ascii_case("host");
            b = b.header(*k, *v);
        }
        if !has_host {
            b = b.header("host", format!("127.0.0.1:{PORT}"));
        }
        let req = match body {
            Some(v) => b.header("content-type", "application/json").body(AxBody::from(v.to_string())).unwrap(),
            None => b.body(AxBody::empty()).unwrap(),
        };
        let r = crate::api::router(self.core.clone()).oneshot(req).await.unwrap();
        let status = r.status();
        let headers = r.headers().clone();
        let bytes = axum::body::to_bytes(r.into_body(), 4 << 20).await.unwrap();
        let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        Resp { status, headers, body }
    }

    async fn get(&self, path: &str, token: Option<&str>) -> Resp {
        let auth = token.map(|t| format!("Bearer {t}"));
        let mut h = vec![("origin", O)];
        if let Some(a) = &auth {
            h.push(("authorization", a.as_str()));
        }
        self.call("GET", path, &h, None).await
    }

    async fn post(&self, path: &str, token: Option<&str>, body: Value) -> Resp {
        let auth = token.map(|t| format!("Bearer {t}"));
        let mut h = vec![("origin", O)];
        if let Some(a) = &auth {
            h.push(("authorization", a.as_str()));
        }
        self.call("POST", path, &h, Some(body)).await
    }

    fn last_code(&self) -> (String, String) {
        self.seen
            .lock()
            .unwrap()
            .iter()
            .rev()
            .find_map(|a| match a {
                Attention::Pair(p) => Some((p.id.clone(), p.code.clone())),
                _ => None,
            })
            .expect("a pairing was shown")
    }

    async fn pair(&self) -> String {
        let r = self.post("/v1/pair/start", None, json!({"deviceLabel": "Chrome on this Mac"})).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        let (id, code) = self.last_code();
        assert_eq!(r.body["pairingId"], id);
        let r = self.post("/v1/pair/finish", None, json!({"pairingId": id, "code": code, "accountTag": TAG})).await;
        assert_eq!(r.status, StatusCode::OK, "{}", r.body);
        r.body["token"].as_str().unwrap().to_string()
    }
}

fn code_of(r: &Resp) -> &str {
    r.body["error"]["code"].as_str().unwrap_or("")
}

#[tokio::test]
async fn host_header_must_be_loopback_and_our_port() {
    let t = setup(Config::default());
    for host in ["evil.example:47613", "127.0.0.1:1", "192.168.1.2:47613"] {
        let r = t.call("GET", "/v1/hello", &[("origin", O), ("host", host)], None).await;
        assert_eq!(r.status, StatusCode::MISDIRECTED_REQUEST, "{host}");
        assert!(r.headers.get("access-control-allow-origin").is_none());
    }
    let r = t.call("GET", "/v1/hello", &[("origin", O), ("host", "localhost:47613")], None).await;
    assert_eq!(r.status, StatusCode::OK);
}

#[tokio::test]
async fn only_allowed_origins_get_an_answer() {
    let t = setup(Config::default());
    for o in [None, Some("https://evil.example"), Some("http://noema.anr.4kq.net"), Some("null")] {
        let h: Vec<(&str, &str)> = o.map(|o| vec![("origin", o)]).unwrap_or_default();
        let r = t.call("GET", "/v1/hello", &h, None).await;
        assert_eq!(r.status, StatusCode::FORBIDDEN, "{o:?}");
        assert!(r.headers.get("access-control-allow-origin").is_none(), "no CORS for {o:?}");
        let r = t.call("OPTIONS", "/v1/observe", &h, None).await;
        assert_eq!(r.status, StatusCode::FORBIDDEN);
        assert!(r.headers.get("access-control-allow-origin").is_none());
    }
    let r = t.call("GET", "/v1/hello", &[("origin", "https://evil.example")], None).await;
    assert_eq!(code_of(&r), "origin");
    let r = t.get("/v1/hello", None).await;
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(r.headers["access-control-allow-origin"], O);
    assert_eq!(r.headers["vary"], "Origin");
    assert_eq!(r.body["app"], "noema-companion");
    assert_eq!(r.body["api"], 1);
    assert_eq!(r.body["paired"], false);
    assert_eq!(r.body.as_object().unwrap().len(), 6, "no user data, no paths (the public key only): {}", r.body);
    assert!(r.body.get("sig").is_none(), "nothing to sign without a nonce");
    // signed over the page's nonce, this origin and this port (identity.rs)
    let r = t.get(&format!("/v1/hello?nonce={NONCE}"), None).await;
    let key = r.body["key"].as_str().unwrap();
    let sig = r.body["sig"].as_str().unwrap();
    use base64::Engine;
    let b = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s).unwrap();
    let h: crate::shapes::Hello = serde_json::from_value(r.body.clone()).unwrap();
    let pk = aws_lc_rs::signature::UnparsedPublicKey::new(&aws_lc_rs::signature::ED25519, b(key));
    assert!(pk.verify(crate::identity::hello_message(&h, O, PORT, NONCE).as_bytes(), &b(sig)).is_ok());
    assert!(pk.verify(crate::identity::hello_message(&h, O, PORT + 1, NONCE).as_bytes(), &b(sig)).is_err());
    let r = t.get("/v1/hello?nonce=nothex", None).await;
    assert_eq!(code_of(&r), "bad_request");
}

#[tokio::test]
async fn preflight() {
    let t = setup(Config::default());
    let r = t
        .call(
            "OPTIONS",
            "/v1/observe",
            &[("origin", O), ("access-control-request-method", "POST"), ("access-control-request-private-network", "true")],
            None,
        )
        .await;
    assert_eq!(r.status, StatusCode::NO_CONTENT);
    assert_eq!(r.headers["access-control-allow-origin"], O);
    assert_eq!(r.headers["access-control-allow-private-network"], "true");
    assert!(r.headers["access-control-allow-headers"].to_str().unwrap().contains("authorization"));
}

#[tokio::test]
async fn bodies_must_be_small_json_with_known_fields() {
    let t = setup(Config::default());
    let r = t.call("POST", "/v1/pair/start", &[("origin", O), ("content-type", "text/plain")], None).await;
    assert_eq!(code_of(&r), "bad_request", "a POST that needed no preflight is refused");
    let big = json!({"deviceLabel": "x".repeat(70_000)});
    let r = t.post("/v1/pair/start", None, big).await;
    assert_eq!(r.status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(code_of(&r), "too_large");
    let r = t.post("/v1/pair/start", None, json!({"surprise": 1})).await;
    assert_eq!(code_of(&r), "bad_request");
    let r = t.post("/v1/pair/start", None, json!({"deviceLabel": "y".repeat(65)})).await;
    assert_eq!(code_of(&r), "bad_request");
}

#[tokio::test]
async fn pairing_then_token_calls() {
    let t = setup(Config::default());
    let r = t.get("/v1/programs", None).await;
    assert_eq!(r.status, StatusCode::UNAUTHORIZED);
    assert_eq!(code_of(&r), "unpaired");
    assert_eq!(r.headers["access-control-allow-origin"], O, "the page can read the error");

    t.post("/v1/pair/start", None, json!({})).await;
    let (id, code) = t.last_code();
    let wrong = if code == "000000" { "000001" } else { "000000" };
    let r = t.post("/v1/pair/finish", None, json!({"pairingId": id, "code": wrong, "accountTag": TAG})).await;
    assert_eq!(code_of(&r), "pair_code");
    assert_eq!(r.body["error"]["left"], 4);
    assert!(t.seen.lock().unwrap().iter().any(|a| matches!(a, Attention::WrongCode { tries_left: 4, .. })));
    let r = t.post("/v1/pair/finish", None, json!({"pairingId": id, "code": code, "accountTag": "me@example.com"})).await;
    assert_eq!(code_of(&r), "bad_request", "an e-mail is not an account tag");

    let token = t.pair().await;
    assert_eq!(token.len(), 43);
    let stored = t.core.store.read(|d| d.pairs[0].token_sha256.clone());
    assert_ne!(stored, token, "only the hash is kept");
    assert_eq!(stored, crate::token::hash_hex(&token));

    let r = t.get(&format!("/v1/hello?accountTag={TAG}"), None).await;
    assert_eq!(r.body["paired"], true);
    let r = t.get(&format!("/v1/hello?accountTag={TAG2}"), None).await;
    assert_eq!(r.body["paired"], false);
    // this browser's own pairing (review 1 C18): its token's check, not another browser's of the account
    let mine = crate::token::token_check_of(&crate::token::hash_hex(&token));
    let r = t.get(&format!("/v1/hello?accountTag={TAG}&tokenCheck={mine}"), None).await;
    assert_eq!(r.body["paired"], true);
    let other = crate::token::token_check_of(&crate::token::hash_hex(&crate::token::new_token()));
    let r = t.get(&format!("/v1/hello?accountTag={TAG}&tokenCheck={other}"), None).await;
    assert_eq!(r.body["paired"], false, "another browser of the account is paired, this one is not");
    let r = t.get("/v1/hello?tokenCheck=nothex", None).await;
    assert_eq!(code_of(&r), "bad_request");
    let r = t.get("/v1/programs", Some(&token)).await;
    assert_eq!(r.status, StatusCode::OK, "{}", r.body);
    let ids: Vec<&str> = r.body.as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["fusion", "blender"]);

    // the token is the origin's: from another allowed origin it is no one's
    let auth = format!("Bearer {token}");
    let r =
        t.call("GET", "/v1/programs", &[("origin", "https://noema-staging.anr.4kq.net"), ("authorization", &auth)], None).await;
    assert_eq!(code_of(&r), "unpaired");

    // unpair forgets it
    let r = t.call("DELETE", "/v1/pair", &[("origin", O), ("authorization", &auth)], None).await;
    assert_eq!(r.status, StatusCode::NO_CONTENT);
    let r = t.get("/v1/programs", Some(&token)).await;
    assert_eq!(code_of(&r), "unpaired");
    assert!(t.core.store.read(|d| d.pairs.is_empty()));
}

#[tokio::test]
async fn pairing_locks_after_five_wrong_codes() {
    let t = setup(Config::default());
    t.post("/v1/pair/start", None, json!({})).await;
    let (id, code) = t.last_code();
    let wrong = if code == "000000" { "000001" } else { "000000" };
    for _ in 0..4 {
        let r = t.post("/v1/pair/finish", None, json!({"pairingId": id, "code": wrong, "accountTag": TAG})).await;
        assert_eq!(code_of(&r), "pair_code");
    }
    let r = t.post("/v1/pair/finish", None, json!({"pairingId": id, "code": wrong, "accountTag": TAG})).await;
    assert_eq!(r.status, StatusCode::GONE);
    assert_eq!(code_of(&r), "pair_expired");
    let r = t.post("/v1/pair/finish", None, json!({"pairingId": id, "code": code, "accountTag": TAG})).await;
    assert_eq!(code_of(&r), "pair_expired");
}

#[tokio::test]
async fn rate_limits() {
    let t = setup(Config::default());
    let token = t.pair().await;
    for _ in 0..crate::limits::CALLS_PER_MINUTE {
        assert_eq!(t.get("/v1/grants", Some(&token)).await.status, StatusCode::OK);
    }
    let r = t.get("/v1/grants", Some(&token)).await;
    assert_eq!(r.status, StatusCode::TOO_MANY_REQUESTS);
    assert!(r.headers.get("retry-after").is_some());

    let t = setup(Config::default());
    for _ in 0..crate::limits::PAIR_STARTS_PER_HOUR {
        assert_eq!(t.post("/v1/pair/start", None, json!({})).await.status, StatusCode::OK);
    }
    assert_eq!(code_of(&t.post("/v1/pair/start", None, json!({})).await), "rate");
}

impl T {
    /// The id of the request waiting (the window would show it).
    fn waiting(&self) -> String {
        self.core.requests().last().expect("a request waits").id.clone()
    }
}

#[tokio::test]
async fn grants_observe_and_symlink_escape() {
    let base = grant_base();
    let grant = base.path().join("Noema");
    std::fs::create_dir_all(grant.join("mug/first")).unwrap();
    let t = setup(Config::default());
    let token = t.pair().await;
    let r = t.post("/v1/grants", Some(&token), json!({"purpose": "Your Blender tasks", "suggest": "~/Noema"})).await;
    assert_eq!(r.body, json!({"state": "pending"}));
    assert!(t.core.answer_grant(&t.waiting(), Some(grant.clone())));
    let ev = t.get("/v1/events?after=0", Some(&token)).await;
    let e = &ev.body[0];
    assert_eq!(
        (e["kind"].as_str(), e["about"].as_str(), e["outcome"].as_str()),
        (Some("consent"), Some("grant"), Some("allowed"))
    );
    let gid = e["grant"]["id"].as_str().unwrap().to_string();
    assert!(!e["grant"].to_string().contains(base.path().to_str().unwrap()), "no full path to the page");
    let r = t.get("/v1/grants", Some(&token)).await;
    assert_eq!(r.body[0]["id"], gid);
    assert_eq!(r.body[0]["purpose"], "Your Blender tasks");

    // a refused request
    let r = t.post("/v1/grants", Some(&token), json!({"purpose": "again"})).await;
    assert_eq!(r.body["state"], "pending");
    assert!(t.core.answer_grant(&t.waiting(), None));
    let seq = ev.body[0]["seq"].as_u64().unwrap();
    let ev2 = t.get(&format!("/v1/events?after={seq}"), Some(&token)).await;
    assert_eq!(ev2.body[0]["outcome"], "denied");
    assert_eq!(ev2.body[0]["seq"].as_u64().unwrap(), seq + 1);

    // observe: a missing Blender is said first (the contract), so these checks run with a fake Blender 4.2 the learner
    // "located"
    let r = t.post("/v1/observe", Some(&token), json!({"program": "blender", "nonce": NONCE, "ms": 1000})).await;
    assert_eq!(code_of(&r), "program_missing", "before the request's own fields");
    let bin = base.path().join(if cfg!(windows) { "bin/blender.bat" } else { "bin/blender" });
    std::fs::create_dir_all(bin.parent().unwrap()).unwrap();
    std::fs::write(&bin, if cfg!(windows) { "@echo Blender 4.2.0\r\n" } else { "#!/bin/sh\necho 'Blender 4.2.0'\n" }).unwrap();
    #[cfg(unix)]
    std::fs::set_permissions(&bin, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    t.core.store.update(|d| d.settings.blender_path = Some(bin));
    t.core.blender_changed();
    // observe: bad nonce, unknown grant, a folder that leaves the grant, Blender without a folder
    let ob = |nonce: &str, grant: &str, folder: &str, targets: Vec<&str>| json!({"program": "blender", "nonce": nonce, "grant": grant, "folder": folder, "targets": targets, "ms": 30000});
    let r = t.post("/v1/observe", Some(&token), ob("not-hex", &gid, "mug/first", vec![])).await;
    assert_eq!(code_of(&r), "bad_request");
    let r = t.post("/v1/observe", Some(&token), ob(NONCE, "nope", "mug/first", vec![])).await;
    assert_eq!(code_of(&r), "no_grant");
    let r = t.post("/v1/observe", Some(&token), ob(NONCE, &gid, "../..", vec![])).await;
    assert_eq!(code_of(&r), "bad_request");
    let r = t.post("/v1/observe", Some(&token), json!({"program": "blender", "nonce": NONCE, "grant": gid, "ms": 1000})).await;
    assert_eq!(code_of(&r), "bad_request", "Blender needs the task folder");
    let r =
        t.post("/v1/observe", Some(&token), json!({"program": "blender", "nonce": NONCE, "ms": 1000, "parts": ["a b"]})).await;
    assert_eq!(code_of(&r), "bad_request", "a part is a snapshot key");
    #[cfg(unix)]
    {
        let outside = base.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("x.blend"), b"x").unwrap();
        std::os::unix::fs::symlink(&outside, grant.join("mug/first/esc")).unwrap();
        std::os::unix::fs::symlink(&outside, grant.join("escdir")).unwrap();
        let r = t.post("/v1/observe", Some(&token), ob(NONCE, &gid, "mug/first", vec!["esc/x.blend"])).await;
        assert_eq!(code_of(&r), "outside_grant");
        let r = t.post("/v1/observe", Some(&token), ob(NONCE, &gid, "escdir", vec![])).await;
        assert_eq!(code_of(&r), "outside_grant");
        let r = t
            .post("/v1/open", Some(&token), json!({"program": "blender", "grant": gid, "folder": "escdir", "path": "x.blend"}))
            .await;
        assert_eq!(code_of(&r), "outside_grant");
        let r = t
            .post(
                "/v1/open",
                Some(&token),
                json!({"program": "blender", "grant": gid, "folder": "mug/first", "path": "esc/x.blend"}),
            )
            .await;
        assert_eq!(code_of(&r), "outside_grant");
    }
    // another account's grant is not this one's
    let t2_token = {
        t.post("/v1/pair/start", None, json!({})).await;
        let (id, code) = t.last_code();
        let r = t.post("/v1/pair/finish", None, json!({"pairingId": id, "code": code, "accountTag": TAG2})).await;
        r.body["token"].as_str().unwrap().to_string()
    };
    let r = t.post("/v1/observe", Some(&t2_token), ob(NONCE, &gid, "mug/first", vec![])).await;
    assert_eq!(code_of(&r), "no_grant");
    assert!(t.get("/v1/events?after=0", Some(&t2_token)).await.body.as_array().unwrap().is_empty());

    // unpair drops the account's grants too
    let auth = format!("Bearer {token}");
    t.call("DELETE", "/v1/pair", &[("origin", O), ("authorization", &auth)], None).await;
    assert!(t.core.store.read(|d| d.grants.is_empty()));
}

#[tokio::test]
async fn grants_refuse_the_home_folder_itself() {
    let t = setup(Config::default());
    let token = t.pair().await;
    t.post("/v1/grants", Some(&token), json!({"purpose": "p"})).await;
    t.core.answer_grant(&t.waiting(), dirs::home_dir());
    let ev = t.get("/v1/events?after=0", Some(&token)).await;
    assert_eq!(ev.body[0]["outcome"], "denied");
    let r = t.post("/v1/grants", Some(&token), json!({"purpose": "x".repeat(65)})).await;
    assert_eq!(code_of(&r), "bad_request", "purpose ≤ 64");
    let r = t.post("/v1/grants", Some(&token), json!({"purpose": "p", "suggest": "/etc"})).await;
    assert_eq!(code_of(&r), "bad_request", "a suggestion is under the home folder");
}

#[tokio::test]
async fn fusion_needs_its_os_and_its_bridge() {
    let t = setup(Config::default());
    let token = t.pair().await;
    let body = json!({"program": "fusion", "nonce": NONCE, "parts": ["parameters"], "ms": 8000});
    let r = t.post("/v1/observe", Some(&token), body.clone()).await;
    if cfg!(any(target_os = "windows", target_os = "macos")) {
        assert_eq!(code_of(&r), "bridge_missing");
    } else {
        assert_eq!(code_of(&r), "program_missing");
        let t = setup(Config { test_fusion: true, ..Config::default() });
        let token = t.pair().await;
        let r = t.post("/v1/observe", Some(&token), body).await;
        assert_eq!(code_of(&r), "bridge_missing");
    }
    let r =
        t.post("/v1/observe", Some(&token), json!({"program": "fusion", "nonce": NONCE, "ms": 8000, "targets": ["a.f3d"]})).await;
    assert_eq!(code_of(&r), "bad_request", "Fusion reads the open design only");
}

#[tokio::test]
async fn addin_consent_installs_only_after_yes() {
    let base = grant_base();
    std::fs::create_dir_all(base.path().join("Autodesk/Autodesk Fusion 360/API")).unwrap();
    let t = setup(Config { test_fusion: true, test_addin_base: Some(base.path().to_path_buf()), ..Config::default() });
    let token = t.pair().await;
    // no bridge port this run: an add-in told port 0 could never dial, so nothing is asked (review C11)
    let r = t.post("/v1/programs/fusion/addin", Some(&token), json!({})).await;
    assert_eq!(code_of(&r), "internal");
    t.core.bridge_port.store(47614, std::sync::atomic::Ordering::Relaxed);
    let r = t.post("/v1/programs/fusion/addin", Some(&token), json!({})).await;
    assert!(!crate::programs::fusion::ADDIN_FILES.is_empty(), "the add-in is bundled");
    assert_eq!(r.body, json!({"state": "pending"}));
    let addin = base.path().join("Autodesk/Autodesk Fusion 360/API/AddIns/NoemaBridge");
    assert!(!addin.exists(), "nothing before the learner says yes");
    assert!(t.core.answer_addin(&t.waiting(), false));
    assert!(!addin.exists());
    t.post("/v1/programs/fusion/addin", Some(&token), json!({})).await;
    assert!(t.core.answer_addin(&t.waiting(), true));
    assert!(addin.join("bridge.json").exists());
    assert!(addin.join("NoemaBridge.py").exists() && addin.join("NoemaBridge.manifest").exists());
    assert!(!addin.join("tests").exists() && !addin.join("__pycache__").exists());
    let ev = t.get("/v1/events?after=0", Some(&token)).await;
    let outcomes: Vec<&str> = ev.body.as_array().unwrap().iter().filter_map(|e| e["outcome"].as_str()).collect();
    assert_eq!(outcomes, ["denied", "allowed"]);
    let r = t.post("/v1/programs/fusion/addin", Some(&token), json!({})).await;
    assert_eq!(r.body["state"], "installed");
    let r = t.get("/v1/programs", Some(&token)).await;
    assert_eq!(r.body[0]["bridge"], "installed");
    // an install that fails after a yes is `failed`, not `denied` (review C11): an older add-in held open by Fusion
    std::fs::write(addin.join("NoemaBridge.manifest"), br#"{"version":"0.0.1"}"#).unwrap();
    let r = t.post("/v1/programs/fusion/addin", Some(&token), json!({})).await;
    assert_eq!(r.body["state"], "pending");
    t.core.bridge_port.store(0, std::sync::atomic::Ordering::Relaxed);
    assert!(t.core.answer_addin(&t.waiting(), true));
    let ev = t.get("/v1/events?after=0", Some(&token)).await;
    assert_eq!(ev.body.as_array().unwrap().last().unwrap()["outcome"], "failed");
}

#[tokio::test]
async fn unknown_routes_and_methods() {
    let t = setup(Config::default());
    let r = t.get("/v1/nothing", None).await;
    assert_eq!(code_of(&r), "bad_request");
    let r = t.get("/", None).await;
    assert_eq!(code_of(&r), "bad_request");
}

/// A folder for a test grant. The system's temporary folder will not do on
/// Windows: it lies under the app-data folder, which a grant refuses.
fn grant_base() -> tempfile::TempDir {
    let under = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("grant-tests");
    std::fs::create_dir_all(&under).unwrap();
    // not tempdir_in: its ".tmp…" name is a hidden folder, which a grant under the home folder refuses
    tempfile::Builder::new().prefix("grant-").tempdir_in(under).unwrap()
}
