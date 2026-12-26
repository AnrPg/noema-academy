//! The Noema Helper's shell (Tauri 2; the owner's mockup pick M6 B): no main window. Each thing that waits for the learner
//! (a pairing code, the Fusion add-in consent, a folder to choose) opens its own small dialog that names the site
//! (`ask-<id>`); everything else is in the tray menu: the status line, the programs, "Sites and devices…" and "Folders…"
//! (two small windows), Start at login and Quit. The windows' frontend (companion/app) may call only the commands below
//! (capabilities in src-tauri/capabilities/default.json): no shell, no file access, no dialog of its own; the native
//! folder and file pickers are opened here, in Rust.
//!
//! A start by hand (not the login start, which passes `--autostart`) opens a small "the Helper is running" window, so the
//! learner sees that it started and where to find it (review D8). Where there is no tray (a desktop without a tray area),
//! that window and "Sites and devices" are the way in: starting the Helper again opens "Sites and devices", which has
//! Quit. The pairing dialog opens without taking the focus and is not kept on top: the code is typed into the browser
//! (review D9); the consents (add-in, folder) are kept on top and focused.
use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::core::{Attention, Config, Core, DeviceView, GrantView, RequestKind, RequestView};
use crate::pair::PendingPair;
use crate::shapes::Outcome;
use crate::token::now_ms;

/// The name the learner sees (owner's pick O1); the binary, the data folder and the identifier keep "companion".
pub const PRODUCT: &str = "Noema Helper";

pub const COMMANDS: &[&str] = &[
    "window_state",
    "refuse_pairing",
    "answer_addin",
    "choose_folder",
    "deny_grant",
    "unpair",
    "revoke_grant",
    "close_window",
    "open_sites",
    "quit_app",
];

/// The tray icon was made this run (false: the windows are the only way in).
static TRAY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The argument the login start passes (tauri-plugin-autostart): no welcome window then.
pub const AUTOSTART_ARG: &str = "--autostart";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    version: String,
    locale: String,
    secrets_fallback: bool,
    /// this Helper's key, as the page shows it while pairing (review C4)
    key_fingerprint: String,
    /// another program holds the first port (pages look there first)
    port_taken: bool,
    /// false: the kept key could not be read this run (a locked keychain), so pages see a new key until the next start
    key_kept: bool,
    /// the tray icon exists this run
    tray: bool,
    /// the folder purposes said in the Helper's own words (x-grant-purposes)
    purposes: &'static [&'static str],
    port: u16,
    pairings: Vec<PendingPair>,
    requests: Vec<RequestView>,
    devices: Vec<DeviceView>,
    grants: Vec<GrantView>,
}

type C<'a> = State<'a, Arc<Core>>;

#[tauri::command]
fn window_state(core: C<'_>) -> WindowState {
    let c = core.inner();
    WindowState {
        version: env!("CARGO_PKG_VERSION").into(),
        locale: sys_locale::get_locale().unwrap_or_else(|| "en".into()),
        secrets_fallback: c.secrets.is_fallback(),
        key_fingerprint: c.identity().fingerprint().to_string(),
        port_taken: c.port_taken.load(std::sync::atomic::Ordering::Relaxed),
        key_kept: c.key_kept,
        tray: TRAY.load(std::sync::atomic::Ordering::Relaxed),
        purposes: crate::limits::GRANT_PURPOSES,
        port: c.port(),
        pairings: c.pairings.pending(now_ms()),
        requests: c.requests(),
        devices: c.devices(),
        grants: c.grant_views(),
    }
}

#[tauri::command]
fn refuse_pairing(core: C<'_>, id: String) {
    core.refuse_pairing(&id);
}

/// The add-in consent: "allowed", "denied", "failed" (the install failed: close Fusion and try again), or null (gone).
#[tauri::command]
fn answer_addin(core: C<'_>, id: String, allow: bool) -> Option<Outcome> {
    core.inner().answer_addin_outcome(&id, allow)
}

/// The native folder picker (in Rust), for request `id`. Answers "granted", "cancelled" (the request still waits), "tooWide"
/// (a drive, the root, the home folder or one of its parents, a system or app-data folder: the request still waits, the
/// dialog says why) or "gone".
#[tauri::command]
async fn choose_folder(app: AppHandle, core: C<'_>, id: String) -> Result<&'static str, String> {
    let Some(req) = core.requests().into_iter().find(|r| r.id == id) else { return Ok("gone") };
    let RequestKind::Grant { suggest, .. } = req.kind else { return Err("not a folder request".into()) };
    let mut d = app.dialog().file();
    if let Some(home) = dirs::home_dir() {
        let start = suggest
            .as_deref()
            .and_then(crate::core::suggested_folder)
            .map(|s| home.join(s))
            .filter(|p| p.is_dir())
            .unwrap_or(home);
        d = d.set_directory(start);
    }
    let picked = tauri::async_runtime::spawn_blocking(move || d.blocking_pick_folder()).await.map_err(|e| e.to_string())?;
    let Some(p) = picked.and_then(|p| p.into_path().ok()) else { return Ok("cancelled") };
    match crate::paths::canonical_dir(&p) {
        Ok(c) if crate::core::too_wide(&c) => Ok("tooWide"),
        Err(_) => Ok("cancelled"),
        Ok(_) if core.answer_grant(&id, Some(p)) => Ok("granted"),
        Ok(_) => Ok("gone"),
    }
}

#[tauri::command]
fn deny_grant(core: C<'_>, id: String) -> bool {
    core.answer_grant(&id, None)
}

#[tauri::command]
fn unpair(core: C<'_>, id: String) -> bool {
    core.unpair_by_id(&id)
}

#[tauri::command]
fn revoke_grant(core: C<'_>, id: String) -> bool {
    core.revoke_grant(&id)
}

/// A dialog closes itself (after its answer, or when what it asked about is over).
#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.close();
}

/// The welcome window's "Sites and devices…".
#[tauri::command]
fn open_sites(app: AppHandle) {
    open_window(&app, "sites");
}

/// Quit, from "Sites and devices" (the way out where there is no tray).
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

// --- words -------------------------------------------------------------------------------------------------------------

/// The Helper's words for its tray and window titles, from the frontend's catalogues (dist/i18n/<locale>.json), English
/// when missing. `{name}` placeholders only (no plurals here).
struct Words(serde_json::Map<String, serde_json::Value>);

impl Words {
    fn load(app: &AppHandle) -> Words {
        let loc = sys_locale::get_locale().unwrap_or_else(|| "en".into());
        let r = app.asset_resolver();
        let mut m = serde_json::Map::new();
        for cand in crate::i18n_candidates(&loc) {
            if let Some(a) = r.get(format!("i18n/{cand}.json")) {
                if let Ok(serde_json::Value::Object(j)) = serde_json::from_slice::<serde_json::Value>(&a.bytes) {
                    m.extend(j);
                }
            }
        }
        Words(m)
    }

    fn get(&self, key: &str, fallback: &str, values: &[(&str, &str)]) -> String {
        let mut s = self.0.get(key).and_then(|v| v.as_str()).unwrap_or(fallback).to_string();
        for (k, v) in values {
            s = s.replace(&format!("{{{k}}}"), v);
        }
        s
    }
}

// --- windows -----------------------------------------------------------------------------------------------------------

/// Open (or bring forward) one of the Helper's small windows: `ask-<id>`, `sites` or `folders`. The page reads its label.
fn open_window(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let words = app.state::<Words>();
    let (title, w, h, ask) = if label.starts_with("ask-") {
        (words.get("helper.title", PRODUCT, &[]), 420.0, 440.0, true)
    } else if label == "welcome" {
        (words.get("helper.title", PRODUCT, &[]), 420.0, 300.0, true)
    } else if label == "folders" {
        (words.get("helper.folders.title", "Folders", &[]), 460.0, 420.0, false)
    } else {
        (words.get("helper.devices.title", "Sites and devices", &[]), 460.0, 460.0, false)
    };
    let title = if ask { title } else { format!("{} · {title}", words.get("helper.title", PRODUCT, &[])) };
    // a pairing's code is typed into the browser: its dialog neither takes the focus nor stays on top of the page (D9)
    let pairing = label
        .strip_prefix("ask-")
        .is_some_and(|id| app.state::<Arc<Core>>().pairings.pending(now_ms()).iter().any(|p| p.id == id));
    let b = WebviewWindowBuilder::new(app, label, WebviewUrl::App(PathBuf::from("index.html")))
        .title(title)
        .inner_size(w, h)
        .min_inner_size(340.0, 260.0)
        .center()
        .focused(!pairing)
        // a consent names the site and must not hide behind the browser that asked for it
        .always_on_top(ask && !pairing && label != "welcome");
    if let Err(e) = b.build() {
        tracing::error!("a window could not open: {e}");
    }
}

/// Everything that waits for the learner, each in its own dialog; when nothing waits, the list of sites.
fn show(app: &AppHandle) {
    let core = app.state::<Arc<Core>>();
    let mut ids: Vec<String> = core.pairings.pending(now_ms()).into_iter().map(|p| p.id).collect();
    ids.extend(core.requests().into_iter().map(|r| r.id));
    if ids.is_empty() {
        open_window(app, "sites");
    }
    for id in ids {
        open_window(app, &format!("ask-{id}"));
    }
}

// --- the tray ----------------------------------------------------------------------------------------------------------

async fn tray_menu(app: &AppHandle, core: &Arc<Core>) -> tauri::Result<Menu<tauri::Wry>> {
    let w = app.state::<Words>();
    let programs = core.programs().await;
    let sites = core.devices().iter().map(|d| d.origin.clone()).collect::<std::collections::BTreeSet<_>>().len();
    let waiting = core.pairings.pending(now_ms()).len() + core.requests().len();
    let autostart = core.store.read(|d| d.settings.autostart);
    let version = env!("CARGO_PKG_VERSION");
    let menu = Menu::new(app)?;
    let off = |id: &str, text: String| MenuItem::with_id(app, id, text, false, None::<&str>);
    menu.append(&off("about", w.get("helper.tray.about", "Noema Helper {version}", &[("version", version)]))?)?;
    menu.append(&off(
        "status",
        w.get("helper.tray.status", "Paired sites: {n} · reachable from this computer only", &[("n", &sites.to_string())]),
    )?)?;
    if !core.key_kept {
        menu.append(&off(
            "keyNotKept",
            w.get(
                "helper.tray.keyNotKept",
                "Couldn’t read the Noema Helper’s key from your keychain, so sites need to pair again. Unlock the keychain and restart the Noema Helper to keep your pairings.",
                &[],
            ),
        )?)?;
    }
    if core.port_taken.load(std::sync::atomic::Ordering::Relaxed) {
        menu.append(&off(
            "portTaken",
            w.get("helper.tray.portTaken", "Another program uses port 47613, so pages may take longer to find the Helper.", &[]),
        )?)?;
    }
    if waiting > 0 {
        let n = waiting.to_string();
        menu.append(&MenuItem::with_id(
            app,
            "waiting",
            w.get("helper.tray.waiting", "Waiting for you: {n}…", &[("n", &n)]),
            true,
            None::<&str>,
        )?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&off("programs", w.get("helper.programs.title", "Programs", &[]))?)?;
    for p in &programs {
        let name = if p.id == crate::shapes::ProgramId::Fusion { "Autodesk Fusion" } else { "Blender" };
        let id = format!("program-{}", p.id.as_str());
        let mut line = if p.found {
            w.get(
                "helper.programs.found",
                "{program} {version}",
                &[("program", name), ("version", p.version.as_deref().unwrap_or(""))],
            )
        } else {
            w.get("helper.programs.missing", "{program}: not found", &[("program", name)])
        };
        if let (true, Some(b)) = (p.found, p.bridge) {
            let key = format!(
                "helper.programs.addin.{}",
                serde_json::to_value(b).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default()
            );
            line = format!("{line} · {}", w.get(&key, "", &[]));
        }
        menu.append(&off(&id, line.trim_end_matches(" · ").to_string())?)?;
    }
    menu.append(&MenuItem::with_id(
        app,
        "blender",
        w.get("helper.programs.chooseBlender", "Locate Blender…", &[]),
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "sites", w.get("helper.tray.sites", "Sites and devices…", &[]), true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "folders", w.get("helper.tray.folders", "Folders…", &[]), true, None::<&str>)?)?;
    menu.append(&CheckMenuItem::with_id(
        app,
        "autostart",
        w.get("helper.settings.autostart", "Start at login", &[]),
        true,
        autostart,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "quit", w.get("helper.tray.quit", "Quit Noema Helper", &[]), true, None::<&str>)?)?;
    Ok(menu)
}

/// Rebuild the tray menu (after each event, and every half minute for the programs and the add-in).
fn refresh_tray(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let core = app.state::<Arc<Core>>().inner().clone();
        match tray_menu(&app, &core).await {
            Ok(menu) => {
                if let Some(t) = app.tray_by_id("main") {
                    let _ = t.set_menu(Some(menu));
                }
            }
            Err(e) => tracing::error!("the tray menu: {e}"),
        }
    });
}

/// The learner shows the Helper where Blender is (a picked Blender.app means its binary inside); a file that is not
/// Blender 4.2 or newer is said in a native message.
fn locate_blender(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let d = app.dialog().file();
        let Ok(picked) = tauri::async_runtime::spawn_blocking(move || d.blocking_pick_file()).await else { return };
        let Some(mut p) = picked.and_then(|p| p.into_path().ok()) else { return };
        if p.extension().is_some_and(|e| e == "app") {
            p = p.join("Contents/MacOS/Blender");
        }
        let v = if crate::programs::blender::looks_like_blender(&p) { crate::programs::blender::version(&p).await } else { None };
        if !v.is_some_and(crate::programs::blender::version_ok) {
            let text = app.state::<Words>().get("helper.programs.notBlender", "That isn’t Blender 4.2 or newer.", &[]);
            app.dialog().message(text).title(PRODUCT).kind(MessageDialogKind::Warning).show(|_| {});
            return;
        }
        let core = app.state::<Arc<Core>>();
        core.store.update(|d| d.settings.blender_path = Some(p));
        core.blender_changed();
    });
}

fn toggle_autostart(app: &AppHandle) {
    let core = app.state::<Arc<Core>>();
    let on = !core.store.read(|d| d.settings.autostart);
    let m = app.autolaunch();
    match if on { m.enable() } else { m.disable() } {
        Ok(()) => core.store.update(|d| d.settings.autostart = on),
        Err(e) => tracing::error!("start at login: {e}"),
    }
    refresh_tray(app);
}

/// The Helper with its tray. `at_login`: started by the login item (no welcome window).
pub fn run(cfg: Config, at_login: bool) {
    let core = Core::new(cfg).expect("the Helper's data folder");
    let ports = crate::server::ports(None);
    let c2 = core.clone();
    let res = tauri::Builder::default()
        // registered first, so a second start (or a noema-companion:// link) only brings this one forward
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec![AUTOSTART_ARG])))
        .manage(core.clone())
        .invoke_handler(tauri::generate_handler![
            window_state,
            refuse_pairing,
            answer_addin,
            choose_folder,
            deny_grant,
            unpair,
            revoke_grant,
            close_window,
            open_sites,
            quit_app
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            app.manage(Words::load(&handle));
            let h2 = handle.clone();
            c2.set_sink(Arc::new(move |a: Attention| {
                match &a {
                    Attention::Pair(p) => open_window(&h2, &format!("ask-{}", p.id)),
                    Attention::Request(r) => open_window(&h2, &format!("ask-{}", r.id)),
                    _ => {}
                }
                let _ = h2.emit("companion://attention", &a);
                refresh_tray(&h2);
            }));
            let words = app.state::<Words>();
            let quit =
                MenuItem::with_id(app, "quit", words.get("helper.tray.quit", "Quit Noema Helper", &[]), true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .menu(&menu)
                .tooltip(words.get("helper.title", PRODUCT, &[]))
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "waiting" => show(app),
                    "sites" => open_window(app, "sites"),
                    "folders" => open_window(app, "folders"),
                    "blender" => locate_blender(app),
                    "autostart" => toggle_autostart(app),
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            match tray.build(app) {
                Ok(_) => {
                    TRAY.store(true, std::sync::atomic::Ordering::Relaxed);
                    refresh_tray(&handle);
                }
                // no tray on this desktop: "Sites and devices" (with Quit) is the way in, and a second start opens it
                Err(e) => {
                    tracing::warn!("no tray icon ({e}); the Sites window is the way in");
                    open_window(&handle, "sites");
                }
            }
            if !at_login {
                open_window(&handle, "welcome");
            }
            let core = c2.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = crate::server::start(core, &ports).await {
                    tracing::error!("the API could not start: {e}");
                }
            });
            let h3 = handle.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(30)).await;
                    refresh_tray(&h3);
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!());
    match res {
        // the Helper lives in the tray: closing its last window does not quit it (only Quit does, with a code)
        Ok(app) => app.run(|_app, e| {
            if let RunEvent::ExitRequested { api, code: None, .. } = e {
                api.prevent_exit();
            }
        }),
        Err(e) => tracing::error!("the Helper stopped: {e}"),
    }
}

/// The data folder: the OS's per-user app data (no admin rights needed).
pub fn data_dir() -> Option<PathBuf> {
    dirs::data_local_dir().map(|d| d.join("noema-companion"))
}
