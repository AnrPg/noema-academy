//! The bridge listener (plan §1a, §3b; the protocol: companion/BRIDGE.md): a TCP listener on 127.0.0.1 that only our
//! add-in inside Fusion dials. Newline-delimited JSON, not HTTP. On connect the Companion sends a challenge; the add-in
//! answers with its hello and an HMAC-SHA256 proof of the bridge secret (from bridge.json, written at install) and its own
//! challenge; the Companion answers with its proof (`welcome`). The secret never crosses the socket, so a program squatting
//! the port learns nothing, and a browser can never use the listener (`GET / HTTP/1.1` is not a hello: closed without a
//! word). Then the Companion sends requests (`snapshot`, `ping`) with string ids and the add-in answers each with the same id.
//! One add-in at a time: a new authenticated connection replaces the old one, whose socket is shut down. At most
//! `BRIDGE_PENDING` connections may wait to authenticate at once (review C15), each for `BRIDGE_HELLO_MS` (1 s: the add-in
//! answers in milliseconds). A new connection over the cap closes the OLDEST waiting one, never itself (review D10): a local
//! program that holds idle connections cannot keep the real add-in out, since the add-in's own handshake is always the
//! newest and is done long before four more connections could push it out.
//! Each proof covers both challenges and the bridge port the add-in dialled (protocol 2), so a program squatting the port
//! that bridge.json names cannot relay the real Companion's challenge from another port.
use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot};

use crate::error::ApiError;
use crate::limits::{BRIDGE_HELLO_BYTES, BRIDGE_HELLO_MS, BRIDGE_PENDING, BRIDGE_VERSION, PROBE_BYTES};
use crate::shapes::BridgeState;

/// What the hub tells the rest of the Companion (an event for the page, a change for the window).
pub type OnChange = Arc<dyn Fn(BridgeState) + Send + Sync>;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Peer {
    /// Fusion's own version (app.version), as the add-in says it
    pub fusion: Option<String>,
    /// the add-in's version
    pub addin: Option<String>,
}

struct Conn {
    generation: u64,
    /// ends this connection (its socket is shut down) when a newer add-in replaces it
    stop: Option<oneshot::Sender<()>>,
    tx: mpsc::Sender<String>,
    waiting: Arc<Mutex<HashMap<String, oneshot::Sender<Value>>>>,
    peer: Peer,
}

pub struct BridgeHub {
    secret: String,
    conn: Mutex<Option<Conn>>,
    next: AtomicU64,
    on_change: OnChange,
    /// connections that have not authenticated yet, oldest first (by their number), each with its "close now"
    pending: Waiting,
    /// the port this listener has (the proofs cover it)
    port: AtomicU16,
}

#[derive(Deserialize)]
struct HelloMsg {
    hello: String,
    #[serde(default)]
    v: Option<u32>,
    proof: String,
    challenge: String,
    #[serde(default)]
    fusion: Option<String>,
    #[serde(default)]
    addin: Option<String>,
}

/// The protocol's name in the proofs.
pub const PROTOCOL: &str = "noema-bridge/2";

/// HMAC-SHA256 (lowercase hex), under the secret (UTF-8), of
/// `noema-bridge/2 <role> <the Companion's challenge> <the add-in's challenge> <the bridge port>` (companion/BRIDGE.md).
pub fn proof(secret: &str, role: &str, companion_challenge: &str, addin_challenge: &str, port: u16) -> String {
    use hmac::{KeyInit, Mac};
    let mut m = <hmac::Hmac<sha2::Sha256> as KeyInit>::new_from_slice(secret.as_bytes()).expect("any key length");
    m.update(format!("{PROTOCOL} {role} {companion_challenge} {addin_challenge} {port}").as_bytes());
    hex::encode(m.finalize().into_bytes())
}

/// Counts a connection that has not authenticated yet, for as long as it lives (or until it authenticates).
/// The connections waiting for their handshake, by number (oldest first), each with its "close now".
type Waiting = Mutex<BTreeMap<u64, oneshot::Sender<()>>>;

/// A waiting connection's place in `pending`: given up when it authenticates, closes or is closed.
struct PendingSlot<'a>(Option<(&'a Waiting, u64)>);
impl PendingSlot<'_> {
    fn done(&mut self) {
        if let Some((m, id)) = self.0.take() {
            m.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
        }
    }
}
impl Drop for PendingSlot<'_> {
    fn drop(&mut self) {
        self.done();
    }
}

/// Read one line of at most `max` bytes (without its newline); None at the end, Err when it is longer.
async fn read_line<R: AsyncRead + Unpin>(r: &mut BufReader<R>, max: usize) -> std::io::Result<Option<String>> {
    let mut buf = Vec::new();
    loop {
        let avail = r.fill_buf().await?;
        if avail.is_empty() {
            return Ok(if buf.is_empty() { None } else { Some(String::from_utf8_lossy(&buf).into_owned()) });
        }
        if let Some(i) = avail.iter().position(|b| *b == b'\n') {
            buf.extend_from_slice(&avail[..i]);
            r.consume(i + 1);
            if buf.len() > max {
                return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "line too long"));
            }
            if buf.last() == Some(&b'\r') {
                buf.pop();
            }
            return String::from_utf8(buf)
                .map(Some)
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::InvalidData, "not UTF-8"));
        }
        let n = avail.len();
        buf.extend_from_slice(avail);
        r.consume(n);
        if buf.len() > max {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "line too long"));
        }
    }
}

impl BridgeHub {
    pub fn new(secret: String, on_change: OnChange) -> Arc<Self> {
        Arc::new(Self {
            secret,
            conn: Mutex::new(None),
            next: AtomicU64::new(1),
            on_change,
            pending: Mutex::new(BTreeMap::new()),
            port: AtomicU16::new(0),
        })
    }

    pub fn connected(&self) -> Option<Peer> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|c| c.peer.clone())
    }

    /// Accept add-ins until the listener fails.
    pub async fn serve(self: Arc<Self>, listener: TcpListener) {
        if let Ok(a) = listener.local_addr() {
            self.port.store(a.port(), Ordering::Relaxed);
        }
        loop {
            match listener.accept().await {
                Ok((stream, addr)) => {
                    if !addr.ip().is_loopback() {
                        continue;
                    }
                    // connections that never authenticate: at most BRIDGE_PENDING wait, the oldest is closed for a new one
                    let id = self.next.fetch_add(1, Ordering::Relaxed);
                    let (close_tx, close_rx) = oneshot::channel();
                    {
                        let mut p = self.pending.lock().unwrap_or_else(|e| e.into_inner());
                        while p.len() >= BRIDGE_PENDING {
                            if let Some((_, oldest)) = p.pop_first() {
                                let _ = oldest.send(());
                            }
                        }
                        p.insert(id, close_tx);
                    }
                    let hub = self.clone();
                    tokio::spawn(async move {
                        if let Err(e) = hub.handle(stream, id, close_rx).await {
                            tracing::debug!("bridge connection closed: {e}");
                        }
                    });
                }
                Err(e) => {
                    tracing::warn!("bridge accept: {e}");
                    tokio::time::sleep(Duration::from_millis(200)).await;
                }
            }
        }
    }

    async fn handle(self: Arc<Self>, stream: TcpStream, id: u64, closed: oneshot::Receiver<()>) -> std::io::Result<()> {
        let mut slot = PendingSlot(Some((&self.pending, id)));
        let _ = stream.set_nodelay(true);
        let port = self.port.load(Ordering::Relaxed);
        let (rd, mut wr) = stream.into_split();
        let mut rd = BufReader::with_capacity(64 * 1024, rd);
        let challenge = crate::token::new_secret()[..32].to_string();
        // the challenge and the hello, within BRIDGE_HELLO_MS, unless a newer connection pushes this one out first
        let first = tokio::select! {
            _ = closed => return Ok(()),
            r = tokio::time::timeout(Duration::from_millis(BRIDGE_HELLO_MS), async {
                wr.write_all(format!("{}\n", json!({ "challenge": challenge })).as_bytes()).await?;
                read_line(&mut rd, BRIDGE_HELLO_BYTES).await
            }) => r.map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "no hello"))??,
        };
        let Some(hello) = first.as_deref().and_then(|l| serde_json::from_str::<HelloMsg>(l).ok()) else {
            // not our add-in (a browser's request line, a port scan): close without a word
            return Ok(());
        };
        // protocol 2 only (an older add-in shows as outdated, and the learner updates it); a challenge of its form
        if hello.hello != "fusion" || hello.v != Some(BRIDGE_VERSION) || !valid_challenge(&hello.challenge) {
            return Ok(());
        }
        let want = proof(&self.secret, "fusion", &challenge, &hello.challenge, port);
        if !crate::token::ct_eq(hello.proof.as_bytes(), want.as_bytes()) {
            return Ok(());
        }
        let welcome = json!({
            "welcome": proof(&self.secret, "companion", &challenge, &hello.challenge, port),
            "companion": env!("CARGO_PKG_VERSION"),
        });
        wr.write_all(format!("{welcome}\n").as_bytes()).await?;
        slot.done();

        let (tx, mut rx) = mpsc::channel::<String>(16);
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();
        let waiting: Arc<Mutex<HashMap<String, oneshot::Sender<Value>>>> = Arc::default();
        let generation = self.next.fetch_add(1, Ordering::Relaxed);
        let replaced = {
            let mut c = self.conn.lock().unwrap_or_else(|e| e.into_inner());
            c.replace(Conn {
                generation,
                stop: Some(stop_tx),
                tx,
                waiting: waiting.clone(),
                peer: Peer { fusion: hello.fusion.map(|s| cap(&s, 64)), addin: hello.addin.map(|s| cap(&s, 32)) },
            })
        };
        // the add-in this one replaces: its socket is shut down now, not when its peer hangs up
        if let Some(mut old) = replaced {
            if let Some(s) = old.stop.take() {
                let _ = s.send(());
            }
        }
        (self.on_change)(BridgeState::Connected);

        let writer = tokio::spawn(async move {
            while let Some(line) = rx.recv().await {
                if wr.write_all(line.as_bytes()).await.is_err() || wr.write_all(b"\n").await.is_err() {
                    break;
                }
            }
            let _ = wr.shutdown().await;
        });
        // answers: {"id": n, ...}; a line past the cap closes the connection; a newer add-in ends this one
        let res = loop {
            tokio::select! {
                _ = &mut stop_rx => break Ok(()),
                r = read_line(&mut rd, PROBE_BYTES + 64 * 1024) => match r {
                    Ok(Some(l)) => {
                        let Ok(v) = serde_json::from_str::<Value>(&l) else { continue };
                        let Some(id) = v.get("id").and_then(Value::as_str).map(str::to_string) else { continue };
                        if let Some(w) = waiting.lock().unwrap_or_else(|e| e.into_inner()).remove(&id) {
                            let _ = w.send(v);
                        }
                    }
                    Ok(None) => break Ok(()),
                    Err(e) => break Err(e),
                },
            }
        };
        writer.abort();
        // dropping the read half and the aborted writer's write half closes the socket
        let mine = {
            let mut c = self.conn.lock().unwrap_or_else(|e| e.into_inner());
            if c.as_ref().is_some_and(|c| c.generation == generation) {
                *c = None;
                true
            } else {
                false
            }
        };
        if mine {
            (self.on_change)(BridgeState::Installed);
        }
        res
    }

    /// Send a request to the add-in and wait for its answer (the answer's JSON, with its `id`).
    pub async fn request(&self, op: &str, mut fields: Value, limit: Duration) -> Result<Value, ApiError> {
        let id = format!("r{}", self.next.fetch_add(1, Ordering::Relaxed));
        let (tx, waiting) = {
            let c = self.conn.lock().unwrap_or_else(|e| e.into_inner());
            let Some(c) = c.as_ref() else {
                return Err(ApiError::new(
                    "bridge_missing",
                    "Fusion's Noema add-in is not connected: start Fusion, or run the add-in from Utilities › Add-Ins",
                ));
            };
            (c.tx.clone(), c.waiting.clone())
        };
        let (otx, orx) = oneshot::channel();
        waiting.lock().unwrap_or_else(|e| e.into_inner()).insert(id.clone(), otx);
        if let Value::Object(m) = &mut fields {
            m.insert("id".into(), id.clone().into());
            m.insert("op".into(), op.into());
        }
        if tx.send(fields.to_string()).await.is_err() {
            waiting.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
            return Err(ApiError::new("bridge_missing", "the add-in went away"));
        }
        match tokio::time::timeout(limit, orx).await {
            Ok(Ok(v)) => Ok(v),
            Ok(Err(_)) => Err(ApiError::new("bridge_missing", "the add-in went away")),
            Err(_) => {
                waiting.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                Err(ApiError::timeout())
            }
        }
    }

    /// Fusion's snapshot: the add-in's `NOEMA-PROBE <nonce> <json>` line, checked (one line, this nonce, ≤ 1 MB).
    /// `budget_ms`: the add-in's own time box, sent as `until` (always a budget in ms, never a deadline: BRIDGE.md); it
    /// answers within it, with `partial` for what it had no time to read. `limit`: how long the Companion waits.
    pub async fn snapshot(
        &self,
        nonce: &str,
        parts: Option<&[String]>,
        budget_ms: u64,
        limit: Duration,
    ) -> Result<String, ApiError> {
        let mut req = json!({"nonce": nonce, "until": budget_ms});
        if let Some(p) = parts {
            req["parts"] = json!(p);
        }
        let v = self.request("snapshot", req, limit).await?;
        if let Some(e) = v.get("error") {
            let code = e.as_str().unwrap_or("failed");
            return Err(crate::probe::probe_failed(&cap(code, 40)));
        }
        let line = v.get("line").and_then(Value::as_str).ok_or_else(|| crate::probe::probe_failed("no-line"))?;
        let line = line.strip_suffix('\n').unwrap_or(line);
        crate::probe::check_line(line, nonce)?;
        Ok(line.to_string())
    }
}

/// The add-in's challenge: 16–256 characters of `[A-Za-z0-9_-]` (it is part of the text the proofs cover).
fn valid_challenge(c: &str) -> bool {
    (16..=256).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn cap(s: &str, n: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(n).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncReadExt;

    const SECRET: &str = "secret-1-secret-1";

    async fn hub() -> (Arc<BridgeHub>, u16, Arc<Mutex<Vec<BridgeState>>>) {
        let seen: Arc<Mutex<Vec<BridgeState>>> = Arc::default();
        let s2 = seen.clone();
        let hub = BridgeHub::new(SECRET.into(), Arc::new(move |s| s2.lock().unwrap().push(s)));
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(hub.clone().serve(l));
        (hub, port, seen)
    }

    async fn line(s: &mut BufReader<TcpStream>) -> String {
        let mut l = String::new();
        s.read_line(&mut l).await.unwrap();
        l
    }

    /// The add-in's side of the handshake, as companion/fusion-addin/NoemaBridge/bridge_client.py does it.
    async fn dial(port: u16, secret: &str) -> (BufReader<TcpStream>, Option<Value>) {
        dial_as(port, port, secret, 2).await
    }

    /// The handshake with the proof made for `seen_port` (the port bridge.json named) and protocol `v`.
    async fn dial_as(port: u16, seen_port: u16, secret: &str, v: u32) -> (BufReader<TcpStream>, Option<Value>) {
        let mut s = BufReader::new(TcpStream::connect(("127.0.0.1", port)).await.unwrap());
        let first: Value = serde_json::from_str(&line(&mut s).await).unwrap();
        let ch = first["challenge"].as_str().unwrap().to_string();
        let mine = "0123456789abcdef0123456789abcdef";
        let hello = json!({"hello": "fusion", "v": v, "fusion": "2.0.21000", "addin": "1.1.0", "proof": proof(secret, "fusion", &ch, mine, seen_port), "challenge": mine});
        s.get_mut().write_all(format!("{hello}\n").as_bytes()).await.unwrap();
        let reply = line(&mut s).await;
        let v: Option<Value> = serde_json::from_str(&reply).ok();
        if let Some(w) = v.as_ref().and_then(|v| v["welcome"].as_str()) {
            assert_eq!(w, proof(secret, "companion", &ch, mine, seen_port), "the Companion proves the secret too");
        }
        (s, v)
    }

    async fn until_connected(hub: &BridgeHub, yes: bool) {
        for _ in 0..100 {
            if hub.connected().is_some() == yes {
                return;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }

    #[test]
    fn proof_is_the_add_ins() {
        // python3 -c 'import hmac,hashlib;print(hmac.new(b"k",b"noema-bridge/2 fusion c a 47617",hashlib.sha256).hexdigest())'
        assert_eq!(proof("k", "fusion", "c", "a", 47617), "409a62305521e92f4796891359ec4a8961dd83b6bb0befa74751fc3b698e896b");
    }

    #[tokio::test]
    async fn a_relay_from_another_port_and_an_old_add_in_are_refused() {
        let (hub, port, _) = hub().await;
        // a squatter on the port bridge.json names relays the real listener's challenge: the add-in's proof covers that port
        let (_s, reply) = dial_as(port, port.wrapping_add(1), SECRET, 2).await;
        assert!(reply.is_none(), "a proof for another port is refused");
        let (_s, reply) = dial_as(port, port, SECRET, 1).await;
        assert!(reply.is_none(), "protocol 1 is refused (the add-in shows as outdated)");
        assert!(hub.connected().is_none());
    }

    #[tokio::test]
    async fn waiting_connections_are_capped_and_a_replaced_add_in_is_closed() {
        let (hub, port, _) = hub().await;
        let opened = std::time::Instant::now();
        let mut idle = Vec::new();
        for _ in 0..BRIDGE_PENDING {
            let mut s = BufReader::new(TcpStream::connect(("127.0.0.1", port)).await.unwrap());
            line(&mut s).await;
            idle.push(s);
        }
        // the add-in comes while BRIDGE_PENDING idle connections wait: it is let in, and the oldest idle one is closed
        // (review D10: idle connections cannot keep the add-in out)
        let (mut first, reply) = dial(port, SECRET).await;
        assert!(reply.is_some(), "the add-in is never locked out by idle connections");
        let mut rest = Vec::new();
        let n = tokio::time::timeout(Duration::from_secs(2), idle[0].read_to_end(&mut rest)).await.expect("the oldest closes");
        assert_eq!(n.unwrap_or(0), 0);
        assert!(opened.elapsed() < Duration::from_millis(BRIDGE_HELLO_MS * 3 / 4), "pushed out, not timed out");
        until_connected(&hub, true).await;
        let (_second, reply) = dial(port, SECRET).await;
        assert!(reply.is_some());
        // the first add-in's socket is shut down by the Companion
        let mut rest = Vec::new();
        let n = tokio::time::timeout(Duration::from_secs(2), first.read_to_end(&mut rest)).await.expect("the old socket closes");
        assert_eq!(n.unwrap_or(0), 0);
        assert!(hub.connected().is_some(), "the newer add-in stays");
        // an idle connection is closed after BRIDGE_HELLO_MS
        let mut last = idle.pop().unwrap();
        let mut rest = Vec::new();
        let waited = std::time::Instant::now();
        let n = tokio::time::timeout(Duration::from_millis(BRIDGE_HELLO_MS + 1_500), last.read_to_end(&mut rest))
            .await
            .expect("an idle connection is closed after its time");
        assert_eq!(n.unwrap_or(0), 0);
        assert!(waited.elapsed() < Duration::from_millis(BRIDGE_HELLO_MS + 1_000));
    }

    #[tokio::test]
    async fn a_wrong_secret_or_a_browser_is_refused() {
        let (hub, port, _) = hub().await;
        let (_s, reply) = dial(port, "not-the-secret").await;
        assert!(reply.is_none(), "closed without a welcome");
        let mut b = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        b.write_all(b"GET /v1/hello HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: https://evil.example\r\n\r\n").await.unwrap();
        let mut out = Vec::new();
        b.read_to_end(&mut out).await.unwrap();
        let text = String::from_utf8_lossy(&out);
        assert!(text.starts_with("{\"challenge\"") && text.lines().count() == 1, "only the challenge: {text}");
        assert!(hub.connected().is_none());
        assert_eq!(hub.request("ping", json!({}), Duration::from_secs(1)).await.unwrap_err().code, "bridge_missing");
    }

    #[tokio::test]
    async fn the_add_in_answers_a_snapshot() {
        let (hub, port, seen) = hub().await;
        let (mut s, reply) = dial(port, SECRET).await;
        assert!(reply.unwrap()["welcome"].is_string());
        until_connected(&hub, true).await;
        assert_eq!(hub.connected().unwrap().fusion.as_deref(), Some("2.0.21000"));
        let h2 = hub.clone();
        let parts = vec!["parameters".to_string()];
        let ask = tokio::spawn(async move { h2.snapshot("nonce-0001", Some(&parts), 8000, Duration::from_secs(5)).await });
        let req: Value = serde_json::from_str(&line(&mut s).await).unwrap();
        assert_eq!(req["op"], "snapshot");
        assert_eq!(req["nonce"], "nonce-0001");
        assert_eq!(req["parts"], json!(["parameters"]));
        assert!(req["id"].is_string());
        let answer = json!({"id": req["id"], "line": "NOEMA-PROBE nonce-0001 {\"app\":{}}"});
        s.get_mut().write_all(format!("{answer}\n").as_bytes()).await.unwrap();
        assert_eq!(ask.await.unwrap().unwrap(), "NOEMA-PROBE nonce-0001 {\"app\":{}}");
        // a line for another nonce is refused; an error string is a failed probe
        let h3 = hub.clone();
        let ask = tokio::spawn(async move { h3.snapshot("nonce-0002", None, 8000, Duration::from_secs(5)).await });
        let req: Value = serde_json::from_str(&line(&mut s).await).unwrap();
        assert!(req.get("parts").is_none());
        let answer = json!({"id": req["id"], "line": "NOEMA-PROBE nonce-0001 {}"});
        s.get_mut().write_all(format!("{answer}\n").as_bytes()).await.unwrap();
        assert_eq!(ask.await.unwrap().unwrap_err().code, "probe");
        let h4 = hub.clone();
        let ask = tokio::spawn(async move { h4.snapshot("nonce-0003", None, 8000, Duration::from_secs(5)).await });
        let req: Value = serde_json::from_str(&line(&mut s).await).unwrap();
        s.get_mut().write_all(format!("{}\n", json!({"id": req["id"], "error": "bad-nonce"})).as_bytes()).await.unwrap();
        assert_eq!(ask.await.unwrap().unwrap_err().code, "probe");
        drop(s);
        until_connected(&hub, false).await;
        assert!(hub.connected().is_none());
        assert_eq!(*seen.lock().unwrap(), vec![BridgeState::Connected, BridgeState::Installed]);
    }

    #[tokio::test]
    async fn a_silent_add_in_times_out() {
        let (hub, port, _) = hub().await;
        let (_s, _) = dial(port, SECRET).await;
        until_connected(&hub, true).await;
        let e = hub.snapshot("nonce-0001", None, 8000, Duration::from_millis(200)).await.unwrap_err();
        assert_eq!(e.code, "timeout");
    }

    /// The cross test (companion/BRIDGE.md; CI job e2e-linux runs it with NOEMA_BRIDGE_CROSS=require): the add-in itself —
    /// NoemaBridge.py, bridge_client.py and snapshot.py in the fake adsk with the fake bracket
    /// (companion/fusion-addin/fakes/fake_fusion.py) — reads the bridge.json the Companion writes, dials this listener,
    /// passes the HMAC handshake both ways and answers ping and snapshots within the `until` budget. Without python3 it is
    /// skipped, unless NOEMA_BRIDGE_CROSS=require.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn bridge_cross_the_add_in_itself() {
        use std::process::Stdio;
        let python = std::env::var("NOEMA_PYTHON").unwrap_or_else(|_| "python3".into());
        let required = std::env::var("NOEMA_BRIDGE_CROSS").is_ok_and(|v| v == "require");
        let has_python = std::process::Command::new(&python)
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|s| s.success());
        if !has_python {
            assert!(!required, "NOEMA_BRIDGE_CROSS=require but {python} does not run");
            eprintln!("bridge_cross: skipped ({python} does not run)");
            return;
        }
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let (hub, port, seen) = hub().await;
        let dir = tempfile::tempdir().unwrap();
        crate::programs::fusion::write_bridge_json(dir.path(), port, SECRET).unwrap();
        let mut fusion = tokio::process::Command::new(&python)
            .arg("-I")
            .arg("-B")
            .arg(root.join("fusion-addin/fakes/fake_fusion.py"))
            .arg(dir.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .unwrap();
        for _ in 0..500 {
            if hub.connected().is_some() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let peer = hub.connected().expect("the add-in connected and passed the handshake");
        assert_eq!(peer, Peer { fusion: Some("2.0.24518".into()), addin: Some("1.1.0".into()) });

        let pong = hub.request("ping", json!({}), Duration::from_secs(5)).await.unwrap();
        assert_eq!(pong["pong"], true);
        assert_eq!(pong["fusion"], "2.0.24518");

        // the whole snapshot: the add-in's fixture of the same fake bracket (made with os "windows")
        let fixture: Value =
            serde_json::from_str(&std::fs::read_to_string(root.join("fusion-addin/fakes/bracket-snapshot.json")).unwrap())
                .unwrap();
        let nonce = "0123456789abcdef0123456789abcdef";
        let line = hub.snapshot(nonce, None, 8000, Duration::from_millis(8000 + 1500)).await.unwrap();
        let lead = format!("NOEMA-PROBE {nonce} ");
        let mut got: Value = serde_json::from_str(line.strip_prefix(&lead).expect("this nonce's line")).unwrap();
        got["app"]["os"] = fixture["app"]["os"].clone();
        assert_eq!(got, fixture, "the snapshot over the bridge is the fixture");

        // parts, and the smallest budget the Companion sends (probe::budget: at least 1 s)
        let nonce = "fedcba9876543210fedcba9876543210";
        let parts = vec!["parameters".to_string()];
        let line = hub.snapshot(nonce, Some(&parts), 1000, Duration::from_millis(1000 + 1500)).await.unwrap();
        let got: Value = serde_json::from_str(line.strip_prefix(&format!("NOEMA-PROBE {nonce} ")).unwrap()).unwrap();
        assert_eq!(got["parameters"], fixture["parameters"]);
        assert!(got.get("features").is_none() && got.get("partial").is_none(), "{got}");

        // an op the add-in does not know is its error, which the Companion reads as a failed probe
        let v = hub.request("save", json!({}), Duration::from_secs(5)).await.unwrap();
        assert_eq!(v["error"], "unknown-op");

        // Fusion closes: the add-in stops, the bridge is back to installed
        drop(fusion.stdin.take());
        let _ = tokio::time::timeout(Duration::from_secs(10), fusion.wait()).await;
        until_connected(&hub, false).await;
        assert!(hub.connected().is_none());
        assert_eq!(*seen.lock().unwrap(), vec![BridgeState::Connected, BridgeState::Installed]);
    }

    #[tokio::test]
    async fn a_long_hello_is_dropped() {
        let (hub, port, _) = hub().await;
        let mut s = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let _ = s.write_all(&vec![b'a'; BRIDGE_HELLO_BYTES * 2]).await;
        let mut out = Vec::new();
        let _ = s.read_to_end(&mut out).await;
        assert!(String::from_utf8_lossy(&out).lines().count() <= 1);
        assert!(hub.connected().is_none());
    }
}
