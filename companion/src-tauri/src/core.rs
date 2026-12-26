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
use crate::identity::{hello_message, Identity};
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
    /// debug builds' headless mode: take the learner's answers and the test's knobs from stdin (headless.rs `--control`)
    pub control: bool,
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
    /// the key that signs every hello (review C4); replaced only by `rekey` (debug builds' --control: review 2 D1, D11)
    identity: std::sync::RwLock<Arc<Identity>>,
    /// false: the kept key could not be read this run (`identity` is a key of this run only; pages see a new key)
    pub key_kept: bool,
    /// the first Companion port was taken by another program when the API started (the window and the tray warn)
    pub port_taken: std::sync::atomic::AtomicBool,
}

const BRIDGE_SECRET: &str = "bridge-secret";

/// A task folder that is not there is said as such (`not_found`: the page says where to put the files), not as "the file".
fn task_folder_missing(e: ApiError) -> ApiError {
    if e.code == "not_found" {
        ApiError::not_found("the task folder")
    } else {
        e
    }
}

impl Core {
    pub fn new(cfg: Config) -> std::io::Result<Arc<Self>> {
        let (store, secrets) = match &cfg.data_dir {
            Some(d) => (Store::file(d)?, Secrets::system(d.clone())),
            None => (Store::memory(), Secrets::memory()),
        };
        // a key that could not be read (a locked keychain) is not replaced: this run signs with a key of its own, the tray
        // and the Sites window say so, and the kept key comes back at the next start (review D1)
        let (identity, key_kept) = match Identity::load_or_make(&secrets) {
            Ok(k) => (k, true),
            Err(e) => {
                tracing::error!("the hello key could not be read or kept ({e}); this run signs with a key of its own");
                (Identity::ephemeral(), false)
            }
        };
        let core = Arc::new(Self {
            identity: std::sync::RwLock::new(Arc::new(identity)),
            key_kept,
            port_taken: std::sync::atomic::AtomicBool::new(false),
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
        self.secrets.get(BRIDGE_SECRET).ok().flatten()
    }

    /// The key that signs hellos now.
    pub fn identity(&self) -> Arc<Identity> {
        self.identity.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// The key is lost and made again (debug builds' `--control rekey`: what a keychain error or a reinstall does; the
    /// contract's "rekeyed" case). The pairings are kept, as they are when only the key is lost.
    pub fn rekey(&self) {
        if cfg!(debug_assertions) {
            *self.identity.write().unwrap_or_else(|e| e.into_inner()) = Arc::new(Identity::ephemeral());
        }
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

    /// `GET /v1/hello`: who answers, signed over the page's `nonce` with the Companion's key (identity.rs).
    pub fn hello(
        &self,
        origin: &str,
        account_tag: Option<&str>,
        token_check: Option<&str>,
        bearer: Option<&str>,
        nonce: Option<&str>,
    ) -> ApiResult<Hello> {
        if nonce.is_some_and(|n| !valid_nonce(n)) {
            return Err(ApiError::invalid("the nonce is 32 hex"));
        }
        if token_check.is_some_and(|t| !valid_account_tag(t)) {
            return Err(ApiError::invalid("the tokenCheck is 64 hex"));
        }
        self.per_origin.hit(origin, now_ms()).map_err(ApiError::rate_limited)?;
        // this browser's own pairing when the page names it (review 1 C18), else any of the account's on this site
        let paired = match (bearer, token_check) {
            (Some(_), _) => self.authenticate(origin, bearer).is_ok(),
            (None, Some(t)) => self.store.read(|d| {
                d.pairs
                    .iter()
                    .any(|p| p.origin == origin && token::ct_eq(token::token_check_of(&p.token_sha256).as_bytes(), t.as_bytes()))
            }),
            (None, None) => {
                account_tag.is_some_and(|a| self.store.read(|d| d.pairs.iter().any(|p| p.origin == origin && p.account_tag == a)))
            }
        };
        let mut h = Hello {
            app: APP_NAME.into(),
            api: API_VERSION,
            version: env!("CARGO_PKG_VERSION").into(),
            os: Some(Os::this()),
            paired,
            key: Some(self.identity().public().to_string()),
            sig: None,
        };
        if let Some(n) = nonce {
            h.sig = Some(self.identity().sign(&hello_message(&h, origin, self.port(), n)));
        }
        Ok(h)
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
                    // several browsers (or profiles) of one account pair on their own (review C18): each has its token;
                    // past PAIRS_PER_ACCOUNT the one of this account used least recently goes (its grants stay: they are
                    // the account's)
                    let mine = |p: &PairRecord| p.origin == origin && p.account_tag == req.account_tag;
                    while d.pairs.iter().filter(|p| mine(p)).count() >= PAIRS_PER_ACCOUNT {
                        if let Some(i) = d
                            .pairs
                            .iter()
                            .enumerate()
                            .filter(|(_, p)| mine(p))
                            .min_by_key(|(_, p)| p.last_used_at)
                            .map(|(i, _)| i)
                        {
                            d.pairs.remove(i);
                        }
                    }
                    while d.pairs.len() >= PAIRS_MAX {
                        // the one used least recently goes
                        if let Some(i) = d.pairs.iter().enumerate().min_by_key(|(_, p)| p.last_used_at).map(|(i, _)| i) {
                            let gone = d.pairs.remove(i);
                            let left = d.pairs.iter().any(|p| p.origin == gone.origin && p.account_tag == gone.account_tag);
                            if !left {
                                d.grants.retain(|g| !(g.origin == gone.origin && g.account_tag == gone.account_tag));
                            }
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
            // the account's folders go with its last pairing on this computer
            if !d.pairs.iter().any(|x| x.origin == p.origin && x.account_tag == p.account_tag) {
                d.grants.retain(|g| !(g.origin == p.origin && g.account_tag == p.account_tag));
            }
            Some(Caller { pair_id: p.id, origin: p.origin, account_tag: p.account_tag })
        });
        if let Some(c) = &gone {
            let left = self.store.read(|d| d.pairs.iter().any(|p| p.origin == c.origin && p.account_tag == c.account_tag));
            if !left {
                self.requests
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .retain(|r| !(r.view.origin == c.origin && r.account_tag == c.account_tag));
            }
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
        if self.bridge_port.load(Ordering::Relaxed) == 0 {
            // an add-in told port 0 could never dial: ask only once the bridge listens (a restart of the Helper)
            return Err(ApiError::internal("the bridge has no port this run: restart the Noema Helper"));
        }
        self.add_request(c, RequestKind::Addin { update: state == BridgeState::Outdated })?;
        Ok(Addin { state: AddinState::Pending })
    }

    /// The learner's answer to the add-in's consent (the window, or the headless test mode).
    pub fn answer_addin(self: &Arc<Self>, id: &str, allow: bool) -> bool {
        self.answer_addin_outcome(id, allow).is_some()
    }

    /// As answer_addin, with what came of it (the Helper's dialog says it: installed, or "close Fusion and try again").
    pub fn answer_addin_outcome(self: &Arc<Self>, id: &str, allow: bool) -> Option<Outcome> {
        let q = self.take_request(id)?;
        if !matches!(q.view.kind, RequestKind::Addin { .. }) {
            self.requests.lock().unwrap_or_else(|e| e.into_inner()).push(q);
            return None;
        }
        // an install that failed is `failed` (review C11: the learner said yes; usually Fusion holds the folder open, so
        // "close Fusion and try again"); the log says why
        let outcome = if !allow {
            Outcome::Denied
        } else {
            let port = self.bridge_port.load(Ordering::Relaxed);
            if port == 0 {
                tracing::error!("add-in install refused: the bridge has no port this run");
                Outcome::Failed
            } else {
                match self.secrets.get_or_make(BRIDGE_SECRET) {
                    Ok(secret) => match fusion::install(&self.fusion_dirs(), port, &secret) {
                        Ok(_) => Outcome::Allowed,
                        Err(e) => {
                            tracing::error!("add-in install failed: {e}");
                            Outcome::Failed
                        }
                    },
                    Err(e) => {
                        tracing::error!("no bridge secret: {e}");
                        Outcome::Failed
                    }
                }
            }
        };
        let to = Audience::Account { origin: q.view.origin, account_tag: q.account_tag };
        self.events.push(to, EventBody::Consent { about: ConsentAbout::Addin, outcome, grant: None }, now_ms());
        self.attention(Attention::Changed);
        Some(outcome)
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
                // a missing program is said first, as for Fusion (the contract: before the request's own fields)
                let (bin, v) =
                    self.blender().await.ok_or_else(|| ApiError::program_missing("Blender was not found on this computer"))?;
                if !v.is_some_and(blender::version_ok) {
                    return Err(ApiError::program_missing("this Blender is older than 4.2"));
                }
                let grant =
                    req.grant.as_deref().ok_or_else(|| ApiError::invalid("grant: the id of a folder the learner picked"))?;
                let folder =
                    req.folder.as_deref().ok_or_else(|| ApiError::invalid("folder: the task folder inside the grant"))?;
                let root = self.grant_root(c, grant)?;
                let home = paths::resolve_existing(&root, folder).map_err(task_folder_missing)?;
                if !home.is_dir() {
                    return Err(ApiError::not_found("the task folder"));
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
                let line = blender::probe(&bin, &home, &req.nonce, &targets, budget(req.ms, BLENDER_MS)).await?;
                Ok(Observed { line })
            }
        }
    }

    /// The task folder `<grant>/<folder>` of this caller (it must exist), and the grant's root.
    fn task_folder(&self, c: &Caller, grant: &str, folder: &str) -> ApiResult<PathBuf> {
        let root = self.grant_root(c, grant)?;
        let home = paths::resolve_existing(&root, folder).map_err(task_folder_missing)?;
        if !home.is_dir() {
            return Err(ApiError::not_found("the task folder"));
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
        if !crate::files::ext_ok(&req.path) {
            return Err(ApiError::invalid("the Companion writes only the programs' own files (.blend, textures, meshes)"));
        }
        // the request's own forms first: a bad request makes no folder inside the grant (review 2 D13)
        if !crate::files::valid_publisher(&req.publisher)
            || !crate::files::valid_subject(&req.subject)
            || !crate::files::valid_sha256(&req.sha256)
        {
            return Err(ApiError::invalid("publisher, subject or sha256 is not of its form"));
        }
        if req.bytes > BLOB_BYTES {
            return Err(ApiError::too_large("the file", BLOB_BYTES as usize));
        }
        let target = paths::resolve_for_write(&root, &format!("{}/{}", req.folder, req.path))?;
        let ledger = self.store.read(|d| d.downloaded.clone());
        let ours = move |h: &str| ledger.iter().any(|x| x == h);
        let wrote = crate::files::fetch(
            &self.http,
            &base,
            &req.publisher,
            &req.subject,
            &req.sha256,
            req.bytes,
            &target,
            req.replace.unwrap_or(false),
            &ours,
        )
        .await?;
        if wrote {
            self.store.update(|d| {
                if !d.downloaded.contains(&req.sha256) {
                    d.downloaded.push(req.sha256.clone());
                }
                let over = d.downloaded.len().saturating_sub(DOWNLOADS_KEPT);
                d.downloaded.drain(..over);
            });
        }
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

/// A grant may not be a whole drive, the file system's root, the home folder itself or one of its parents (a folder of its
/// own, §4), nor a hidden or system folder (review C25): a dot-folder under the home folder (`~/.ssh`, `~/.config`), the
/// programs' own data (`~/Library`, `%APPDATA%`, `%LOCALAPPDATA%`, `~/.local/share`), or a system folder outside the home
/// folder (`/etc`, `C:\Windows`, `/Applications`, `C:\Program Files`).
pub fn too_wide(p: &std::path::Path) -> bool {
    if p.parent().is_none() {
        return true;
    }
    let home = dirs::home_dir().and_then(|h| paths::dunce_canonicalize(&h).ok());
    if let Some(h) = &home {
        if paths::inside(p, h) {
            return true;
        }
    }
    // a hidden folder of the home folder (~/.ssh, ~/.config/…), at any depth under it
    if let Some(h) = &home {
        if let Ok(rel) = p.strip_prefix(h) {
            if rel.components().any(|c| matches!(c, std::path::Component::Normal(n) if n.to_string_lossy().starts_with('.'))) {
                return true;
            }
        }
    }
    let app_data = [dirs::data_dir(), dirs::data_local_dir(), dirs::config_dir(), dirs::cache_dir()]
        .into_iter()
        .flatten()
        .chain(home.iter().map(|h| h.join("Library")))
        .filter_map(|d| paths::dunce_canonicalize(&d).ok());
    for d in app_data {
        // inside the programs' data, or one of its parents
        if paths::inside(&d, p) || paths::inside(p, &d) {
            return true;
        }
    }
    // outside the home folder: a folder of a data drive or volume, never the system's own
    home.as_ref().is_none_or(|h| !paths::inside(h, p)) && system_folder(p)
}

/// A folder of the operating system or of installed programs (its first part under the root or the drive).
fn system_folder(p: &std::path::Path) -> bool {
    let top = p.components().find_map(|c| match c {
        std::path::Component::Normal(n) => Some(n.to_string_lossy().to_ascii_lowercase()),
        _ => None,
    });
    const SYSTEM: &[&str] = &[
        // POSIX and macOS
        "bin",
        "boot",
        "dev",
        "etc",
        "lib",
        "lib32",
        "lib64",
        "libx32",
        "proc",
        "sbin",
        "sys",
        "usr",
        "system",
        "library",
        "applications",
        // Windows
        "windows",
        "program files",
        "program files (x86)",
        "programdata",
    ];
    top.is_some_and(|t| SYSTEM.contains(&t.as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn too_wide_refuses_roots_home_hidden_app_data_and_system_folders() {
        let home = dirs::home_dir().and_then(|h| paths::dunce_canonicalize(&h).ok()).unwrap();
        assert!(too_wide(std::path::Path::new("/")));
        assert!(too_wide(&home));
        assert!(too_wide(&home.join(".ssh")), "a hidden folder of the home folder");
        assert!(too_wide(&home.join(".config/noema")), "under a hidden folder");
        assert!(!too_wide(&home.join("Noema")), "a folder of its own");
        assert!(!too_wide(&home.join("Noema/blender")));
        if let Some(d) = dirs::data_local_dir() {
            assert!(too_wide(&d), "the programs' data");
            assert!(too_wide(&d.join("x")));
        }
        if cfg!(unix) {
            assert!(too_wide(std::path::Path::new("/etc")));
            assert!(too_wide(std::path::Path::new("/usr/share")));
            let t = tempfile::tempdir().unwrap();
            let t = paths::dunce_canonicalize(t.path()).unwrap();
            assert!(!too_wide(&t), "a temporary folder (tests) may be granted");
        }
        if cfg!(windows) {
            assert!(too_wide(std::path::Path::new(r"C:\Windows\System32")));
            assert!(too_wide(std::path::Path::new(r"C:\Program Files\Blender Foundation")));
            assert!(!too_wide(std::path::Path::new(r"D:\Courses")));
        }
    }

    #[test]
    fn a_signed_hello_and_several_pairings_per_account() {
        let core = Core::new(Config::default()).unwrap();
        let o = crate::limits::ORIGINS[0];
        let h = core.hello(o, None, None, None, Some(&"0".repeat(32))).unwrap();
        assert_eq!(h.key.as_deref(), Some(core.identity().public()));
        assert_eq!(h.sig.as_ref().map(String::len), Some(86));
        assert!(core.hello(o, None, None, None, None).unwrap().sig.is_none(), "no nonce, nothing to sign");
        assert_eq!(core.hello(o, None, None, None, Some("xyz")).unwrap_err().code, "bad_request");
        let tag = "a".repeat(64);
        let pair = |label: &str| {
            let s = core.pair_start(o, PairStart { device_label: Some(label.into()) }).unwrap();
            let code = core.pairings.pending(now_ms()).into_iter().find(|p| p.id == s.pairing_id).unwrap().code;
            core.pair_finish(o, PairFinish { pairing_id: s.pairing_id, code, account_tag: tag.clone() }).unwrap().token
        };
        let a = pair("Chrome");
        let b = pair("Edge");
        assert!(core.authenticate(o, Some(&a)).is_ok(), "pairing a second browser leaves the first paired");
        assert!(core.authenticate(o, Some(&b)).is_ok());
        for i in 0..PAIRS_PER_ACCOUNT {
            pair(&format!("p{i}"));
        }
        assert_eq!(core.devices().len(), PAIRS_PER_ACCOUNT, "at most PAIRS_PER_ACCOUNT per account");
    }
}
