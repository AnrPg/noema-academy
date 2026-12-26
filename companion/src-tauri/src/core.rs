//! The Companion's core: everything the local API and the Companion's own windows do, without Tauri, so it runs (and is
//! tested) headless. The API (`api/`) calls it for a page; the window (`app.rs`) and the headless test mode answer what it
//! asks the learner (`Attention`).
use std::path::PathBuf;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use serde::Serialize;

use crate::bridge::BridgeHub;
use crate::error::{ApiError, ApiResult};
use crate::events::{Audience, EventLog};
use crate::limits::*;
use crate::origin::Origins;
use crate::pair::{Finish, Pairings, PendingPair};
use crate::paths;
use crate::probe::{budget, valid_nonce, ProbeLocks};
use crate::programs::{blender, fusion};
use crate::ratelimit::RateLimit;
use crate::secrets::Secrets;
use crate::shapes::*;
use crate::store::{GrantRecord, PairRecord, Store};
use crate::token::{self, now_ms};

/// How the Companion was started (main.rs reads it from the command line; debug-only parts are ignored in release).
#[derive(Debug, Clone, Default)]
pub struct Config {
    /// extra origins (debug builds: http://127.0.0.1:<port> and http://localhost:<port> only)
    pub test_origins: Vec<String>,
    /// debug builds: the packs host for downloads (tests)
    pub test_packs_url: Option<String>,
    /// the app's data folder (None: memory, debug builds' `--store memory`)
    pub data_dir: Option<PathBuf>,
    /// debug builds' headless test mode: answer consent asks so (true: yes), and folder asks with this folder
    pub auto_consent: Option<bool>,
    pub auto_grant: Option<PathBuf>,
    /// debug builds: the base for Fusion's add-in folders (tests; else %APPDATA% / ~/Library/Application Support)
    pub test_addin_base: Option<PathBuf>,
    /// debug builds: pretend Fusion is supported here (the Linux e2e, with a fake add-in)
    pub test_fusion: bool,
}

/// What needs the learner (the window comes forward, or the headless mode answers).
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Attention {
    /// show this origin and code
    Pair(PendingPair),
    /// a wrong code was typed for this pairing
    WrongCode { pairing_id: String, tries_left: u32 },
    /// the pairing is over (paired, locked, refused or expired)
    PairDone { pairing_id: String },
    /// a consent or folder request waits
    Request(RequestView),
    /// something the window shows changed (devices, grants, programs)
    Changed,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum RequestKind {
    /// install or update Fusion's add-in
    Addin { update: bool },
    /// pick a folder
    Grant { purpose: String, suggest: Option<String> },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestView {
    pub id: String,
    pub origin: String,
    pub device_label: Option<String>,
    pub kind: RequestKind,
    pub created_at: u64,
}

struct Request {
    view: RequestView,
    account_tag: String,
}

/// The caller of an authenticated call: one paired origin + account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Caller {
    pub pair_id: String,
    pub origin: String,
    pub account_tag: String,
}

impl Caller {
    fn audience(&self) -> Audience {
        Audience::Account { origin: self.origin.clone(), account_tag: self.account_tag.clone() }
    }
}

/// A paired device as the window lists it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceView {
    pub id: String,
    pub origin: String,
    pub device_label: Option<String>,
    pub created_at: u64,
    pub last_used_at: u64,
    pub grants: usize,
}

/// A grant as the window lists it (the full path is shown here, on the learner's own screen).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantView {
    pub id: String,
    pub origin: String,
    pub path: String,
    pub label: String,
    pub purpose: String,
    pub created_at: u64,
}

pub type AttentionSink = Arc<dyn Fn(Attention) + Send + Sync>;
/// A Blender found: its binary and its version (None: `--version` said nothing readable).
type FoundBlender = (PathBuf, Option<(u32, u32, u32)>);

pub struct Core {
    pub cfg: Config,
    pub origins: Origins,
    pub port: AtomicU16,
    pub bridge_port: AtomicU16,
    pub store: Store,
    pub secrets: Secrets,
    pub pairings: Pairings,
    pub events: EventLog,
    requests: Mutex<Vec<Request>>,
    pub per_token: RateLimit,
    pub per_origin: RateLimit,
    pub pair_starts: RateLimit,
    pub probes: ProbeLocks,
    pub http: reqwest::Client,
    bridge: OnceLock<Arc<BridgeHub>>,
    sink: OnceLock<AttentionSink>,
    blender_seen: Mutex<Option<FoundBlender>>,
}

const BRIDGE_SECRET: &str = "bridge-secret";

impl Core {
    pub fn new(cfg: Config) -> std::io::Result<Arc<Self>> {
        let (store, secrets) = match &cfg.data_dir {
            Some(d) => (Store::file(d)?, Secrets::system(d.clone())),
            None => (Store::memory(), Secrets::memory()),
        };
        let core = Arc::new(Self {
            origins: Origins::new(&cfg.test_origins),
            cfg,
            port: AtomicU16::new(0),
            bridge_port: AtomicU16::new(0),
            store,
            secrets,
            pairings: Pairings::new(),
            events: EventLog::new(),
            requests: Mutex::new(Vec::new()),
            per_token: RateLimit::new(CALLS_PER_MINUTE, 60_000),
            per_origin: RateLimit::new(HELLO_PER_MINUTE, 60_000),
            pair_starts: RateLimit::new(PAIR_STARTS_PER_HOUR, 3_600_000),
            probes: ProbeLocks::default(),
            http: crate::files::client(),
            bridge: OnceLock::new(),
            sink: OnceLock::new(),
            blender_seen: Mutex::new(None),
        });
        Ok(core)
    }

    /// Who answers the learner's side (the window, or the headless test mode). Set once.
    pub fn set_sink(&self, sink: AttentionSink) {
        let _ = self.sink.set(sink);
    }

    fn attention(&self, a: Attention) {
        if let Some(s) = self.sink.get() {
            s(a);
        }
    }

    /// The bridge hub (made on first use, with the secret from the keychain).
    pub fn bridge(self: &Arc<Self>) -> Arc<BridgeHub> {
        self.bridge
            .get_or_init(|| {
                let secret = self.secrets.get_or_make(BRIDGE_SECRET).unwrap_or_else(|e| {
                    tracing::error!("no bridge secret could be kept ({e}); the add-in cannot connect this run");
                    token::new_secret()
                });
                let weak = Arc::downgrade(self);
                BridgeHub::new(
                    secret,
                    Arc::new(move |state| {
                        if let Some(core) = weak.upgrade() {
                            core.events.push(Audience::All, EventBody::Bridge { program: ProgramId::Fusion, state }, now_ms());
                            core.attention(Attention::Changed);
                        }
                    }),
                )
            })
            .clone()
    }

    pub fn bridge_secret(&self) -> Option<String> {
        self.secrets.get(BRIDGE_SECRET)
    }

    pub fn port(&self) -> u16 {
        self.port.load(Ordering::Relaxed)
    }

    // ---------------------------------------------------------------------------------------------------------- callers

    /// The caller of a call with `Authorization: Bearer <token>` from `origin` (the token is per origin).
    pub fn authenticate(&self, origin: &str, bearer: Option<&str>) -> ApiResult<Caller> {
        let t = bearer.filter(|t| token::looks_like_token(t)).ok_or_else(ApiError::unpaired)?;
        let now = now_ms();
        let found = self.store.read(|d| {
            // every record of the origin is compared (constant time each), so timing says nothing about which matched
            let mut hit: Option<&PairRecord> = None;
            for p in d.pairs.iter().filter(|p| p.origin == origin) {
                if token::token_matches(t, &p.token_sha256) && hit.is_none() {
                    hit = Some(p);
                }
            }
            hit.map(|p| {
                (Caller { pair_id: p.id.clone(), origin: p.origin.clone(), account_tag: p.account_tag.clone() }, p.last_used_at)
            })
        });
        let (caller, last) = found.ok_or_else(ApiError::unpaired)?;
        self.per_token.hit(&caller.pair_id, now).map_err(ApiError::rate_limited)?;
        if now.saturating_sub(last) > 60_000 {
            self.store.update(|d| {
                if let Some(p) = d.pairs.iter_mut().find(|p| p.id == caller.pair_id) {
                    p.last_used_at = now;
                }
            });
        }
        Ok(caller)
    }

    // ---------------------------------------------------------------------------------------------------------- hello

    pub fn hello(&self, origin: &str, account_tag: Option<&str>, bearer: Option<&str>) -> ApiResult<Hello> {
        self.per_origin.hit(origin, now_ms()).map_err(ApiError::rate_limited)?;
        let paired = match bearer {
            Some(_) => self.authenticate(origin, bearer).is_ok(),
            None => {
                account_tag.is_some_and(|a| self.store.read(|d| d.pairs.iter().any(|p| p.origin == origin && p.account_tag == a)))
            }
        };
        Ok(Hello {
            app: APP_NAME.into(),
            api: API_VERSION,
            version: env!("CARGO_PKG_VERSION").into(),
            os: Some(Os::this()),
            paired,
        })
    }

    // ---------------------------------------------------------------------------------------------------------- pairing

    pub fn pair_start(&self, origin: &str, req: PairStart) -> ApiResult<PairStarted> {
        let label = match req.device_label {
            Some(l) => {
                let l: String = l.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
                if l.chars().count() > LABEL_CHARS {
                    return Err(ApiError::invalid(format!("deviceLabel is at most {LABEL_CHARS} characters")));
                }
                (!l.is_empty()).then_some(l)
            }
            None => None,
        };
        self.pair_starts.hit(origin, now_ms()).map_err(ApiError::rate_limited)?;
        let p = self.pairings.start(origin, label, now_ms());
        let out = PairStarted { pairing_id: p.id.clone(), expires_at: Some(p.expires_at) };
        self.attention(Attention::Pair(p));
        Ok(out)
    }

    pub fn pair_finish(&self, origin: &str, req: PairFinish) -> ApiResult<Paired> {
        if !valid_account_tag(&req.account_tag) {
            return Err(ApiError::invalid("accountTag is 64 hex (companionAccountTag)"));
        }
        let now = now_ms();
        match self.pairings.finish(origin, &req.pairing_id, &req.code, now) {
            Ok(Finish::Ok { origin, device_label }) => {
                let t = token::new_token();
                let rec = PairRecord {
                    id: token::new_id(),
                    origin: origin.clone(),
                    account_tag: req.account_tag.clone(),
                    token_sha256: token::hash_hex(&t),
                    device_label,
                    created_at: now,
                    last_used_at: now,
                };
                self.store.update(|d| {
                    d.pairs.retain(|p| !(p.origin == origin && p.account_tag == req.account_tag));
                    while d.pairs.len() >= PAIRS_MAX {
                        // the one used least recently goes
                        if let Some(i) = d.pairs.iter().enumerate().min_by_key(|(_, p)| p.last_used_at).map(|(i, _)| i) {
                            let gone = d.pairs.remove(i);
                            d.grants.retain(|g| !(g.origin == gone.origin && g.account_tag == gone.account_tag));
                        }
                    }
                    d.pairs.push(rec);
                });
                self.attention(Attention::PairDone { pairing_id: req.pairing_id });
                self.attention(Attention::Changed);
                Ok(Paired { token: t })
            }
            Err(e) => {
                match e.code {
                    "pair_code" => {
                        self.attention(Attention::WrongCode { pairing_id: req.pairing_id, tries_left: e.left.unwrap_or(0) })
                    }
                    "pair_expired" => self.attention(Attention::PairDone { pairing_id: req.pairing_id }),
                    _ => {}
                }
                Err(e)
            }
        }
    }

    /// The learner refused a pairing in the window.
    pub fn refuse_pairing(&self, id: &str) {
        if self.pairings.refuse(id) {
            self.attention(Attention::PairDone { pairing_id: id.to_string() });
        }
    }

    /// `DELETE /v1/pair`: forget this pairing and its grants.
    pub fn unpair(&self, c: &Caller) {
        self.forget(&c.pair_id);
    }

    /// The window's Unpair: forget it and tell that page (its next call says unpaired; the event says it sooner).
    pub fn unpair_by_id(&self, id: &str) -> bool {
        match self.forget(id) {
            Some(c) => {
                self.events.push(c.audience(), EventBody::Unpaired, now_ms());
                true
            }
            None => false,
        }
    }

    fn forget(&self, pair_id: &str) -> Option<Caller> {
        let gone = self.store.update(|d| {
            let i = d.pairs.iter().position(|p| p.id == pair_id)?;
            let p = d.pairs.remove(i);
            d.grants.retain(|g| !(g.origin == p.origin && g.account_tag == p.account_tag));
            Some(Caller { pair_id: p.id, origin: p.origin, account_tag: p.account_tag })
        });
        if let Some(c) = &gone {
            self.requests
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .retain(|r| !(r.view.origin == c.origin && r.account_tag == c.account_tag));
            self.attention(Attention::Changed);
        }
        gone
    }

    pub fn devices(&self) -> Vec<DeviceView> {
        self.store.read(|d| {
            d.pairs
                .iter()
                .map(|p| DeviceView {
                    id: p.id.clone(),
                    origin: p.origin.clone(),
                    device_label: p.device_label.clone(),
                    created_at: p.created_at,
                    last_used_at: p.last_used_at,
                    grants: d.grants.iter().filter(|g| g.origin == p.origin && g.account_tag == p.account_tag).count(),
                })
                .collect()
        })
    }

    // ---------------------------------------------------------------------------------------------------------- programs

    fn addin_base(&self) -> Option<PathBuf> {
        if cfg!(debug_assertions) {
            if let Some(b) = &self.cfg.test_addin_base {
                return Some(b.clone());
            }
        }
        fusion::addin_base()
    }

    fn fusion_supported(&self) -> bool {
        fusion::supported() || (cfg!(debug_assertions) && self.cfg.test_fusion)
    }

    pub fn fusion_dirs(&self) -> Vec<PathBuf> {
        self.addin_base().map(|b| fusion::live_addin_dirs(&b)).unwrap_or_default()
    }

    async fn blender(&self) -> Option<FoundBlender> {
        let picked = self.store.read(|d| d.settings.blender_path.clone());
        let bin = blender::detect(picked.as_deref())?;
        if let Some((p, v)) = self.blender_seen.lock().unwrap_or_else(|e| e.into_inner()).clone() {
            if p == bin {
                return Some((p, v));
            }
        }
        let v = blender::version(&bin).await;
        *self.blender_seen.lock().unwrap_or_else(|e| e.into_inner()) = Some((bin.clone(), v));
        Some((bin, v))
    }

    /// Forget the cached Blender (the learner picked another).
    pub fn blender_changed(&self) {
        *self.blender_seen.lock().unwrap_or_else(|e| e.into_inner()) = None;
        self.attention(Attention::Changed);
    }

    pub async fn programs(self: &Arc<Self>) -> Vec<LocalProgram> {
        let mut v = Vec::new();
        // Fusion
        let supported = self.fusion_supported();
        let dirs = self.fusion_dirs();
        let found = supported && (fusion::found(self.addin_base().as_deref()) || !dirs.is_empty());
        let peer = self.bridge().connected();
        let bridge = if !found {
            None
        } else if peer.is_some() {
            Some(BridgeState::Connected)
        } else {
            Some(fusion::bridge_state(&dirs))
        };
        v.push(LocalProgram {
            id: ProgramId::Fusion,
            found,
            version: peer.and_then(|p| p.fusion).or_else(fusion::app_version).filter(|v| valid_version(v)),
            label: found.then(|| "Autodesk Fusion".to_string()),
            bridge,
        });
        // Blender
        let b = self.blender().await;
        v.push(LocalProgram {
            id: ProgramId::Blender,
            found: b.is_some(),
            version: b.as_ref().and_then(|(_, v)| v.map(|(a, b, c)| format!("{a}.{b}.{c}"))),
            label: b.as_ref().map(|(_, v)| match v {
                Some((a, b, _)) => format!("Blender {a}.{b}"),
                None => "Blender".to_string(),
            }),
            bridge: None,
        });
        v
    }

    // ---------------------------------------------------------------------------------------------------------- requests

    fn add_request(&self, c: &Caller, kind: RequestKind) -> ApiResult<String> {
        let now = now_ms();
        self.expire_requests(now);
        let label = self.store.read(|d| d.pairs.iter().find(|p| p.id == c.pair_id).and_then(|p| p.device_label.clone()));
        let id = token::new_id();
        let view = RequestView { id: id.clone(), origin: c.origin.clone(), device_label: label, kind, created_at: now };
        {
            let mut r = self.requests.lock().unwrap_or_else(|e| e.into_inner());
            // one of each kind per account: a new ask replaces the one waiting
            let same = |x: &Request| {
                x.view.origin == c.origin
                    && x.account_tag == c.account_tag
                    && std::mem::discriminant(&x.view.kind) == std::mem::discriminant(&view.kind)
            };
            r.retain(|x| !same(x));
            if r.len() >= REQUESTS_PENDING {
                return Err(ApiError::new("rate", "too many questions are waiting"));
            }
            r.push(Request { view: view.clone(), account_tag: c.account_tag.clone() });
        }
        self.attention(Attention::Request(view));
        Ok(id)
    }

    fn take_request(&self, id: &str) -> Option<Request> {
        let mut r = self.requests.lock().unwrap_or_else(|e| e.into_inner());
        let i = r.iter().position(|x| x.view.id == id)?;
        Some(r.remove(i))
    }

    fn expire_requests(&self, now: u64) {
        let gone: Vec<Request> = {
            let mut r = self.requests.lock().unwrap_or_else(|e| e.into_inner());
            let (old, keep): (Vec<Request>, Vec<Request>) =
                r.drain(..).partition(|x| now.saturating_sub(x.view.created_at) > REQUEST_MS);
            *r = keep;
            old
        };
        for q in gone {
            let to = Audience::Account { origin: q.view.origin.clone(), account_tag: q.account_tag.clone() };
            // no answer in time counts as no
            let about = match q.view.kind {
                RequestKind::Addin { .. } => ConsentAbout::Addin,
                RequestKind::Grant { .. } => ConsentAbout::Grant,
            };
            let body = EventBody::Consent { about, outcome: Outcome::Denied, grant: None };
            self.events.push(to, body, now);
        }
    }

    pub fn requests(&self) -> Vec<RequestView> {
        self.expire_requests(now_ms());
        self.requests.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|r| r.view.clone()).collect()
    }

    // ---------------------------------------------------------------------------------------------------------- add-in

    /// `POST /v1/programs/fusion/addin`: ask the learner in the Companion (never installed on the page's word alone).
    pub fn ask_addin(self: &Arc<Self>, c: &Caller) -> ApiResult<Addin> {
        if !self.fusion_supported() {
            return Err(ApiError::program_missing("Fusion runs on Windows and macOS only"));
        }
        let dirs = self.fusion_dirs();
        if dirs.is_empty() {
            return Err(ApiError::program_missing("Fusion is not installed (or never started)"));
        }
        if fusion::ADDIN_FILES.is_empty() {
            return Err(ApiError::unsupported("this Companion build carries no Fusion add-in"));
        }
        let state = fusion::bridge_state(&dirs);
        if state == BridgeState::Installed {
            return Ok(Addin { state: AddinState::Installed });
        }
        self.add_request(c, RequestKind::Addin { update: state == BridgeState::Outdated })?;
        Ok(Addin { state: AddinState::Pending })
    }

    /// The learner's answer to the add-in's consent (the window, or the headless test mode).
    pub fn answer_addin(self: &Arc<Self>, id: &str, allow: bool) -> bool {
        let Some(q) = self.take_request(id) else { return false };
        if !matches!(q.view.kind, RequestKind::Addin { .. }) {
            self.requests.lock().unwrap_or_else(|e| e.into_inner()).push(q);
            return false;
        }
        // an install that failed is told as "denied" (the contract has allowed/denied only); the log says why
        let outcome = if !allow {
            Outcome::Denied
        } else {
            let port = self.bridge_port.load(Ordering::Relaxed);
            match self.secrets.get_or_make(BRIDGE_SECRET) {
                Ok(secret) => match fusion::install(&self.fusion_dirs(), port, &secret) {
                    Ok(_) => Outcome::Allowed,
                    Err(e) => {
                        tracing::error!("add-in install failed: {e}");
                        Outcome::Denied
                    }
                },
                Err(e) => {
                    tracing::error!("no bridge secret: {e}");
                    Outcome::Denied
                }
            }
        };
        let to = Audience::Account { origin: q.view.origin, account_tag: q.account_tag };
        self.events.push(to, EventBody::Consent { about: ConsentAbout::Addin, outcome, grant: None }, now_ms());
        self.attention(Attention::Changed);
        true
    }

    // ---------------------------------------------------------------------------------------------------------- grants

    pub fn grants(&self, c: &Caller) -> Vec<Grant> {
        self.store.read(|d| {
            d.grants
                .iter()
                .filter(|g| g.origin == c.origin && g.account_tag == c.account_tag)
                .map(|g| Grant { id: g.id.clone(), purpose: g.purpose.clone(), label: paths::label_of(&g.path) })
                .collect()
        })
    }

    pub fn grant_views(&self) -> Vec<GrantView> {
        self.store.read(|d| {
            d.grants
                .iter()
                .map(|g| GrantView {
                    id: g.id.clone(),
                    origin: g.origin.clone(),
                    path: g.path.to_string_lossy().into_owned(),
                    label: paths::label_of(&g.path),
                    purpose: g.purpose.clone(),
                    created_at: g.created_at,
                })
                .collect()
        })
    }

    pub fn ask_grant(&self, c: &Caller, req: GrantRequest) -> ApiResult<Addin> {
        let purpose: String = req.purpose.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
        if purpose.is_empty() || purpose.chars().count() > PURPOSE_CHARS {
            return Err(ApiError::invalid(format!("purpose is 1–{PURPOSE_CHARS} characters")));
        }
        if let Some(s) = &req.suggest {
            if s.len() > LABEL_MAX || suggested_folder(s).is_none() {
                return Err(ApiError::invalid("suggest is a folder under the home folder (\"Noema\", \"~/Noema\")"));
            }
        }
        let n = self.store.read(|d| d.grants.iter().filter(|g| g.origin == c.origin && g.account_tag == c.account_tag).count());
        if n >= GRANTS_MAX {
            return Err(ApiError::invalid(format!("at most {GRANTS_MAX} folders per account")));
        }
        self.add_request(c, RequestKind::Grant { purpose, suggest: req.suggest })?;
        Ok(Addin { state: AddinState::Pending })
    }

    /// The learner's answer to a folder request: the folder they picked in the native dialog, or None (refused).
    pub fn answer_grant(&self, id: &str, picked: Option<PathBuf>) -> bool {
        let Some(q) = self.take_request(id) else { return false };
        let RequestKind::Grant { purpose, .. } = q.view.kind.clone() else {
            self.requests.lock().unwrap_or_else(|e| e.into_inner()).push(q);
            return false;
        };
        let to = Audience::Account { origin: q.view.origin.clone(), account_tag: q.account_tag.clone() };
        let canonical = picked.and_then(|p| paths::canonical_dir(&p).ok()).filter(|p| !too_wide(p));
        let (outcome, grant) = match canonical {
            None => (Outcome::Denied, None),
            Some(path) => {
                let now = now_ms();
                let rec = GrantRecord {
                    id: token::new_id(),
                    origin: q.view.origin.clone(),
                    account_tag: q.account_tag.clone(),
                    path: path.clone(),
                    purpose,
                    created_at: now,
                };
                let g = Grant { id: rec.id.clone(), purpose: rec.purpose.clone(), label: paths::label_of(&path) };
                self.store.update(|d| {
                    // the same folder twice for one account: keep one
                    d.grants.retain(|x| !(x.origin == rec.origin && x.account_tag == rec.account_tag && x.path == rec.path));
                    d.grants.push(rec);
                });
                (Outcome::Allowed, Some(g))
            }
        };
        self.events.push(to, EventBody::Consent { about: ConsentAbout::Grant, outcome, grant }, now_ms());
        self.attention(Attention::Changed);
        true
    }

    pub fn revoke_grant(&self, id: &str) -> bool {
        let gone = self.store.update(|d| {
            let before = d.grants.len();
            d.grants.retain(|g| g.id != id);
            d.grants.len() < before
        });
        if gone {
            self.attention(Attention::Changed);
        }
        gone
    }

    /// A grant of this caller, as its canonical folder (it must still exist).
    fn grant_root(&self, c: &Caller, id: &str) -> ApiResult<PathBuf> {
        let p = self
            .store
            .read(|d| {
                d.grants
                    .iter()
                    .find(|g| g.id == id && g.origin == c.origin && g.account_tag == c.account_tag)
                    .map(|g| g.path.clone())
            })
            .ok_or_else(ApiError::grant_missing)?;
        paths::canonical_dir(&p)
    }

    // ---------------------------------------------------------------------------------------------------------- observe

    pub async fn observe(self: &Arc<Self>, c: &Caller, req: Observe) -> ApiResult<Observed> {
        if !valid_nonce(&req.nonce) {
            return Err(ApiError::invalid("the nonce is 32 hex"));
        }
        if let Some(parts) = &req.parts {
            if parts.len() > PARTS_MAX || !parts.iter().all(|p| valid_part(p)) {
                return Err(ApiError::invalid(format!("parts is a list of at most {PARTS_MAX} snapshot keys")));
            }
        }
        if req.ms == 0 {
            return Err(ApiError::invalid("ms is a whole number of milliseconds"));
        }
        match req.program {
            ProgramId::Fusion => {
                if req.targets.is_some() || req.grant.is_some() || req.folder.is_some() {
                    return Err(ApiError::invalid("Fusion reads the open design: no targets, grant or folder"));
                }
                if !self.fusion_supported() {
                    return Err(ApiError::program_missing("Fusion runs on Windows and macOS only"));
                }
                let _g = self.probes.try_lock(ProgramId::Fusion)?;
                let limit = budget(req.ms, FUSION_MS);
                // `until` is this budget in ms; the add-in answers within it (with `partial` for what it had no time to
                // read), and the Companion waits a little longer for the wire (companion/BRIDGE.md)
                let line = self
                    .bridge()
                    .snapshot(
                        &req.nonce,
                        req.parts.as_deref(),
                        limit.as_millis() as u64,
                        limit + std::time::Duration::from_millis(crate::limits::BRIDGE_SLACK_MS),
                    )
                    .await?;
                Ok(Observed { line })
            }
            ProgramId::Blender => {
                let grant =
                    req.grant.as_deref().ok_or_else(|| ApiError::invalid("grant: the id of a folder the learner picked"))?;
                let folder =
                    req.folder.as_deref().ok_or_else(|| ApiError::invalid("folder: the task folder inside the grant"))?;
                let root = self.grant_root(c, grant)?;
                let home = paths::resolve_existing(&root, folder)?;
                if !home.is_dir() {
                    return Err(ApiError::invalid("folder: the task folder inside the grant"));
                }
                let targets = req.targets.unwrap_or_default();
                if targets.len() > PROBE_TARGETS {
                    return Err(ApiError::invalid(format!("targets: at most {PROBE_TARGETS}")));
                }
                for t in &targets {
                    // the probe resolves them too (outside-home); a missing file is the probe's entry, not an error
                    if !paths::valid_relative(t) {
                        return Err(ApiError::invalid(format!("the target {t:?} is not a safe path")));
                    }
                    if let Ok(p) = paths::dunce_canonicalize(&home.join(t)) {
                        if !paths::inside(&home, &p) {
                            return Err(ApiError::outside_grant());
                        }
                    }
                }
                let _g = self.probes.try_lock(ProgramId::Blender)?;
                let (bin, v) =
                    self.blender().await.ok_or_else(|| ApiError::program_missing("Blender was not found on this computer"))?;
                if !v.is_some_and(blender::version_ok) {
                    return Err(ApiError::program_missing("this Blender is older than 4.2"));
                }
                let line = blender::probe(&bin, &home, &req.nonce, &targets, budget(req.ms, BLENDER_MS)).await?;
                Ok(Observed { line })
            }
        }
    }

    /// The task folder `<grant>/<folder>` of this caller (it must exist), and the grant's root.
    fn task_folder(&self, c: &Caller, grant: &str, folder: &str) -> ApiResult<PathBuf> {
        let root = self.grant_root(c, grant)?;
        let home = paths::resolve_existing(&root, folder)?;
        if !home.is_dir() {
            return Err(ApiError::invalid("folder: the task folder inside the grant"));
        }
        Ok(home)
    }

    // ---------------------------------------------------------------------------------------------------------- files

    pub async fn fetch_file(&self, c: &Caller, req: FileFetch) -> ApiResult<()> {
        let base = crate::files::packs_url(self.cfg.test_packs_url.as_deref())
            .ok_or_else(|| ApiError::unsupported("this Companion build has no packs host"))?;
        let root = self.grant_root(c, &req.grant)?;
        // the task folder is made when missing (inside the grant only), then the file inside it
        if !paths::valid_relative(&req.folder) || !paths::valid_relative(&req.path) {
            return Err(ApiError::invalid("folder and path are safe relative paths"));
        }
        let target = paths::resolve_for_write(&root, &format!("{}/{}", req.folder, req.path))?;
        crate::files::fetch(
            &self.http,
            &base,
            &req.publisher,
            &req.subject,
            &req.sha256,
            req.bytes,
            &target,
            req.replace.unwrap_or(false),
        )
        .await?;
        Ok(())
    }

    // ---------------------------------------------------------------------------------------------------------- open

    pub async fn open(&self, c: &Caller, req: OpenFile) -> ApiResult<()> {
        let home = self.task_folder(c, &req.grant, &req.folder)?;
        let file = paths::resolve_existing(&home, &req.path)?;
        let root = self.grant_root(c, &req.grant)?;
        if !paths::inside(&root, &file) {
            return Err(ApiError::outside_grant());
        }
        match req.program {
            ProgramId::Blender => {
                if !file.extension().is_some_and(|e| e.eq_ignore_ascii_case("blend")) {
                    return Err(ApiError::invalid("Blender opens .blend files"));
                }
                let (bin, _) =
                    self.blender().await.ok_or_else(|| ApiError::program_missing("Blender was not found on this computer"))?;
                blender::open(&bin, &file)
            }
            // opening a starting .f3d makes a new Fusion document (Personal Use: 10 active documents): phase 6b (O3, O12)
            ProgramId::Fusion => Err(ApiError::unsupported("opening a file in Fusion comes in a later version")),
        }
    }

    // ---------------------------------------------------------------------------------------------------------- events

    pub fn events_for(&self, c: &Caller, after: u64) -> Vec<Event> {
        self.expire_requests(now_ms());
        self.events.since(after, &c.origin, &c.account_tag).0
    }

    /// A new version is ready (the updater, when it is on: O2).
    pub fn update_ready(&self, version: String) {
        self.events.push(Audience::All, EventBody::Update { version }, now_ms());
    }
}

/// The folder a page suggests, relative to the home folder: "Noema", "~/Noema", "~/Noema/blender" (a safe relative path).
pub fn suggested_folder(s: &str) -> Option<&str> {
    let rel = s.strip_prefix("~/").unwrap_or(s);
    paths::valid_relative(rel).then_some(rel)
}

/// An account tag (ACCOUNT_TAG_RE: 64 hex, companionAccountTag), never an e-mail.
pub fn valid_account_tag(t: &str) -> bool {
    t.len() == 64 && t.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// A snapshot key (PART_RE: [A-Za-z_][A-Za-z0-9_-]{0,63}).
pub fn valid_part(p: &str) -> bool {
    let b = p.as_bytes();
    (1..=64).contains(&b.len())
        && (b[0].is_ascii_alphabetic() || b[0] == b'_')
        && b.iter().all(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'-')
}

/// A version as the contract reads it (VERSION_RE: [0-9A-Za-z.+-]{1,40}).
pub fn valid_version(v: &str) -> bool {
    (1..=40).contains(&v.len()) && v.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'+' | b'-'))
}

/// A grant may not be a whole drive, the file system's root or the home folder itself (a folder of its own, §4).
pub fn too_wide(p: &std::path::Path) -> bool {
    if p.parent().is_none() {
        return true;
    }
    if let Some(h) = dirs::home_dir().and_then(|h| paths::dunce_canonicalize(&h).ok()) {
        if paths::inside(p, &h) {
            return true;
        }
    }
    false
}
