//! Debug builds' headless mode (plan §8 e2e-linux): the API and the bridge with no window. What the window would ask the
//! learner is answered by the command line instead: pairing codes are printed (`NOEMA-TEST pair <pairingId> <code>`), the
//! add-in's consent is answered with `--auto-consent allow|deny`, and folder asks with `--auto-grant <dir>`.
//!
//! `--control` (review C10: the Companion contract run against this very Companion, companion/tests/e2e/contract.test.mjs)
//! takes the learner's side from stdin instead, one command a line, each answered on stdout in order:
//!   answer allow|deny [<folder>]   the oldest question waiting (an add-in install, a folder: the folder picked)
//!   unpair-all                     every site unpaired from the window's list
//!   clock <ms>                     the Companion's clock moves forward (pairing codes expire)
//!   rekey                          the Companion's key is lost and made again (review 2 D1: pages see "rekeyed")
//!   sync <n>                       → `NOEMA-TEST devices <count>` then `NOEMA-TEST synced <n>`: everything before it is done
use std::sync::{Arc, Weak};

use crate::core::{Attention, Core, RequestKind};

pub async fn run(core: Arc<Core>, first_port: Option<u16>) -> std::io::Result<()> {
    let weak: Weak<Core> = Arc::downgrade(&core);
    let consent = core.cfg.auto_consent;
    let grant_dir = core.cfg.auto_grant.clone();
    let control = core.cfg.control;
    core.set_sink(Arc::new(move |a: Attention| match a {
        Attention::Pair(p) => println!("NOEMA-TEST pair {} {}", p.id, p.code),
        Attention::WrongCode { pairing_id, tries_left } => println!("NOEMA-TEST wrong-code {pairing_id} {tries_left}"),
        Attention::Request(r) => {
            println!("NOEMA-TEST request {}", r.id);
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
                        // under --control, a folder ask waits for `answer` unless --auto-grant names the folder
                        if !control || grant_dir.is_some() {
                            core.answer_grant(&r.id, grant_dir);
                        }
                    }
                }
            });
        }
        _ => {}
    }));
    let ports = crate::server::start(core.clone(), &crate::server::ports(first_port)).await?;
    println!("NOEMA-TEST ready {} {}", ports.api, ports.bridge.map(|p| p.to_string()).unwrap_or_else(|| "-".into()));
    if control && cfg!(debug_assertions) {
        let c = core.clone();
        let rt = tokio::runtime::Handle::current();
        std::thread::spawn(move || {
            let _g = rt.enter();
            for l in std::io::stdin().lines() {
                let Ok(l) = l else { break };
                command(&c, l.trim());
            }
        });
    }
    tokio::signal::ctrl_c().await?;
    Ok(())
}

/// One `--control` command (debug builds).
fn command(core: &Arc<Core>, line: &str) {
    let mut words = line.splitn(3, ' ');
    match (words.next(), words.next(), words.next()) {
        (Some("answer"), Some(yes), folder) => {
            let allow = yes == "allow";
            let Some(r) = core.requests().into_iter().next() else {
                println!("NOEMA-TEST answered none");
                return;
            };
            let done = match r.kind {
                RequestKind::Addin { .. } => core.answer_addin(&r.id, allow),
                RequestKind::Grant { .. } => core.answer_grant(&r.id, folder.filter(|_| allow).map(std::path::PathBuf::from)),
            };
            println!("NOEMA-TEST answered {} {done}", r.id);
        }
        (Some("unpair-all"), _, _) => {
            for d in core.devices() {
                core.unpair_by_id(&d.id);
            }
        }
        (Some("clock"), Some(ms), _) => crate::token::advance_clock(ms.parse().unwrap_or(0)),
        (Some("rekey"), _, _) => core.rekey(),
        (Some("sync"), Some(n), _) => {
            println!("NOEMA-TEST devices {}", core.devices().len());
            println!("NOEMA-TEST synced {n}");
        }
        _ => println!("NOEMA-TEST unknown {line}"),
    }
}
