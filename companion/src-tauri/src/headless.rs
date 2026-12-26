//! Debug builds' headless mode (plan §8 e2e-linux): the API and the bridge with no window. What the window would ask the
//! learner is answered by the command line instead: pairing codes are printed (`NOEMA-TEST pair <pairingId> <code>`), the
//! add-in's consent is answered with `--auto-consent allow|deny`, and folder asks with `--auto-grant <dir>`.
use std::sync::{Arc, Weak};

use crate::core::{Attention, Core, RequestKind};

pub async fn run(core: Arc<Core>, first_port: Option<u16>) -> std::io::Result<()> {
    let weak: Weak<Core> = Arc::downgrade(&core);
    let consent = core.cfg.auto_consent;
    let grant_dir = core.cfg.auto_grant.clone();
    core.set_sink(Arc::new(move |a: Attention| match a {
        Attention::Pair(p) => println!("NOEMA-TEST pair {} {}", p.id, p.code),
        Attention::WrongCode { pairing_id, tries_left } => println!("NOEMA-TEST wrong-code {pairing_id} {tries_left}"),
        Attention::Request(r) => {
            let Some(core) = weak.upgrade() else { return };
            let grant_dir = grant_dir.clone();
            // answered a moment later, as a learner would, so the page first sees "pending"
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                match r.kind {
                    RequestKind::Addin { .. } => {
                        if let Some(allow) = consent {
                            core.answer_addin(&r.id, allow);
                        }
                    }
                    RequestKind::Grant { .. } => {
                        core.answer_grant(&r.id, grant_dir);
                    }
                }
            });
        }
        _ => {}
    }));
    let ports = crate::server::start(core.clone(), &crate::server::ports(first_port)).await?;
    println!("NOEMA-TEST ready {} {}", ports.api, ports.bridge.map(|p| p.to_string()).unwrap_or_else(|| "-".into()));
    tokio::signal::ctrl_c().await?;
    Ok(())
}
