// The Noema Companion's entry. Release builds: the tray app. Debug builds also take the test flags of plan §8:
//   --headless --store memory --test-origin http://127.0.0.1:<p> [--port <first>] [--test-packs-url <url>]
//   [--auto-consent allow|deny] [--auto-grant <dir>] [--test-addin-base <dir>] [--test-fusion] [--control]
// Any build: --print-schema (the local API's JSON schema, companion/schema/companion-api.v1.json).
// Any build: --autostart (the login item's start: no welcome window, review D8).
// A noema-companion:// link only brings the running Companion forward (single-instance + deep-link); it carries no data.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;

use noema_companion_lib::core::{Config, Core};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--print-schema") {
        print!("{}", noema_companion_lib::schema::pretty());
        return;
    }
    let mut cfg = Config::default();
    let mut headless = false;
    let mut memory = false;
    let mut port: Option<u16> = None;
    let mut at_login = false;
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let mut val = || it.next().cloned().unwrap_or_default();
        match a.as_str() {
            "--headless" => headless = true,
            "--store" => memory = val() == "memory",
            "--test-origin" => cfg.test_origins.push(val()),
            "--test-packs-url" => cfg.test_packs_url = Some(val()),
            "--auto-consent" => cfg.auto_consent = Some(val() == "allow"),
            "--auto-grant" => cfg.auto_grant = Some(PathBuf::from(val())),
            "--test-addin-base" => cfg.test_addin_base = Some(PathBuf::from(val())),
            "--test-fusion" => cfg.test_fusion = true,
            "--control" => cfg.control = true,
            "--port" => port = val().parse().ok(),
            // the login item's start (tauri-plugin-autostart passes it): no welcome window
            noema_companion_lib::app::AUTOSTART_ARG => at_login = true,
            // a deep link (noema-companion://…) or what an OS adds (-psn_… on old macOS): only brings the window forward
            _ => {}
        }
    }
    let test_flags = headless
        || memory
        || port.is_some()
        || !cfg.test_origins.is_empty()
        || cfg.test_packs_url.is_some()
        || cfg.auto_consent.is_some()
        || cfg.auto_grant.is_some()
        || cfg.test_addin_base.is_some()
        || cfg.test_fusion
        || cfg.control;
    if test_flags && !cfg!(debug_assertions) {
        eprintln!("the test flags exist in debug builds only");
        std::process::exit(2);
    }
    let filter = tracing_subscriber::EnvFilter::try_from_env("NOEMA_LOG").unwrap_or_else(|_| "info".into());
    if headless {
        tracing_subscriber::fmt().with_env_filter(filter).with_writer(std::io::stderr).init();
        cfg.data_dir = if memory { None } else { noema_companion_lib::app::data_dir() };
        let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("runtime");
        let core = Core::new(cfg).expect("store");
        if let Err(e) = rt.block_on(noema_companion_lib::headless::run(core, port)) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    // local, rotated logs (no tokens, no snapshots, no paths outside grants), 7 days kept
    let _guard = noema_companion_lib::app::data_dir().and_then(|d| {
        let w = tracing_appender::rolling::Builder::new()
            .rotation(tracing_appender::rolling::Rotation::DAILY)
            .filename_prefix("companion")
            .filename_suffix("log")
            .max_log_files(7)
            .build(d.join("logs"))
            .ok()?;
        let (nb, guard) = tracing_appender::non_blocking(w);
        tracing_subscriber::fmt().with_env_filter(filter).with_ansi(false).with_writer(nb).init();
        Some(guard)
    });
    cfg.data_dir = if memory { None } else { noema_companion_lib::app::data_dir() };
    noema_companion_lib::app::run(cfg, at_login);
}
