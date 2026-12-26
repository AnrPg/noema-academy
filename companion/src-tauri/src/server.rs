//! Binding (plan §1a): the API on the first free port of 47613–47616, on 127.0.0.1 and [::1] only (never 0.0.0.0); the
//! bridge listener on 127.0.0.1, on another free port of the same range (else 47617–47620). bridge.json is rewritten where
//! the add-in is installed, since the port may differ from the last run.
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::atomic::Ordering;
use std::sync::Arc;

use tokio::net::TcpListener;

use crate::core::Core;
use crate::limits::{BRIDGE_FALLBACK_PORTS, PORTS};

pub struct Ports {
    pub api: u16,
    pub bridge: Option<u16>,
}

async fn bind_v4(port: u16) -> Option<TcpListener> {
    TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))).await.ok()
}

/// Start the API and the bridge. `ports`: the API's ports in order (debug builds may move them for tests).
pub async fn start(core: Arc<Core>, ports: &[u16]) -> std::io::Result<Ports> {
    let mut api = None;
    for p in ports {
        if let Some(l) = bind_v4(*p).await {
            api = Some((l, *p));
            break;
        }
    }
    let (v4, port) = api.ok_or_else(|| std::io::Error::new(std::io::ErrorKind::AddrInUse, "every Companion port is taken"))?;
    core.port.store(port, Ordering::Relaxed);
    // another program holds the first port: a page looks there first, so the window and the tray say so (C18)
    core.port_taken.store(ports.first().is_some_and(|p| *p != port), Ordering::Relaxed);
    let v6 = TcpListener::bind(SocketAddr::from((Ipv6Addr::LOCALHOST, port))).await.ok();
    let app = crate::api::router(core.clone()).layer(tower::limit::ConcurrencyLimitLayer::new(32));
    for l in std::iter::once(v4).chain(v6) {
        let app = app.clone();
        tokio::spawn(async move {
            if let Err(e) = axum::serve(l, app).await {
                tracing::error!("the API stopped: {e}");
            }
        });
    }
    let mut bridge = None;
    for p in ports.iter().chain(BRIDGE_FALLBACK_PORTS.iter()).filter(|p| **p != port) {
        if let Some(l) = bind_v4(*p).await {
            bridge = Some((l, *p));
            break;
        }
    }
    let bridge_port = match bridge {
        Some((l, p)) => {
            core.bridge_port.store(p, Ordering::Relaxed);
            tokio::spawn(core.bridge().serve(l));
            if let Some(secret) = core.bridge_secret() {
                crate::programs::fusion::refresh_bridge_json(&core.fusion_dirs(), p, &secret);
            }
            Some(p)
        }
        None => {
            tracing::warn!("no port for the bridge: Fusion cannot connect this run");
            None
        }
    };
    tracing::info!("API on 127.0.0.1:{port}, bridge on {bridge_port:?}");
    Ok(Ports { api: port, bridge: bridge_port })
}

/// The ports of this run: PORTS, or (debug builds) four from `--port`.
pub fn ports(first: Option<u16>) -> Vec<u16> {
    match first {
        Some(p) if cfg!(debug_assertions) => (0..4).map(|i| p.saturating_add(i)).collect(),
        _ => PORTS.to_vec(),
    }
}
