//! The Companion's shell (Tauri 2): a tray icon and one small window, hidden until something needs the learner (a pairing
//! code, a consent, a folder). The window's frontend (companion/app) may call only the commands below (capabilities in
//! src-tauri/capabilities/default.json): no shell, no file access, no dialog of its own; the native folder picker is
//! opened here, in Rust. The window's layout waits for the owner's mockup pick (M6).
use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_dialog::DialogExt;

use crate::core::{Attention, Config, Core, DeviceView, GrantView, RequestKind, RequestView};
use crate::pair::PendingPair;
use crate::shapes::LocalProgram;
use crate::token::now_ms;

pub const COMMANDS: &[&str] = &[
    "window_state",
    "refuse_pairing",
    "answer_addin",
    "choose_folder",
    "deny_grant",
    "unpair",
    "revoke_grant",
    "choose_blender",
    "set_autostart",
    "hide_window",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowState {
    version: String,
    port: u16,
    bridge_port: u16,
    locale: String,
    secrets_fallback: bool,
    autostart: bool,
    pairings: Vec<PendingPair>,
    requests: Vec<RequestView>,
    devices: Vec<DeviceView>,
    grants: Vec<GrantView>,
    programs: Vec<LocalProgram>,
}

type C<'a> = State<'a, Arc<Core>>;

#[tauri::command]
async fn window_state(core: C<'_>) -> Result<WindowState, String> {
    let c = core.inner().clone();
    Ok(WindowState {
        version: env!("CARGO_PKG_VERSION").into(),
        port: c.port(),
        bridge_port: c.bridge_port.load(std::sync::atomic::Ordering::Relaxed),
        locale: sys_locale::get_locale().unwrap_or_else(|| "en".into()),
        secrets_fallback: c.secrets.is_fallback(),
        autostart: c.store.read(|d| d.settings.autostart),
        pairings: c.pairings.pending(now_ms()),
        requests: c.requests(),
        devices: c.devices(),
        grants: c.grant_views(),
        programs: c.programs().await,
    })
}

#[tauri::command]
fn refuse_pairing(core: C<'_>, id: String) {
    core.refuse_pairing(&id);
}

#[tauri::command]
fn answer_addin(core: C<'_>, id: String, allow: bool) -> bool {
    core.inner().answer_addin(&id, allow)
}

/// The native folder picker (in Rust), for request `id`. Answers "granted", "cancelled" (the request still waits), "tooWide"
/// (a drive, the root, the home folder or one of its parents: the request still waits, the window says why) or "gone".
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

/// The learner shows the Companion where Blender is (a picked Blender.app means its binary inside).
#[tauri::command]
async fn choose_blender(app: AppHandle, core: C<'_>) -> Result<bool, String> {
    let d = app.dialog().file();
    let picked = tauri::async_runtime::spawn_blocking(move || d.blocking_pick_file()).await.map_err(|e| e.to_string())?;
    let Some(mut p) = picked.and_then(|p| p.into_path().ok()) else { return Ok(false) };
    if p.extension().is_some_and(|e| e == "app") {
        p = p.join("Contents/MacOS/Blender");
    }
    if !crate::programs::blender::looks_like_blender(&p) || crate::programs::blender::version(&p).await.is_none() {
        return Ok(false);
    }
    core.store.update(|d| d.settings.blender_path = Some(p));
    core.blender_changed();
    Ok(true)
}

#[tauri::command]
fn set_autostart(app: AppHandle, core: C<'_>, on: bool) -> Result<(), String> {
    let m = app.autolaunch();
    if on { m.enable() } else { m.disable() }.map_err(|e| e.to_string())?;
    core.store.update(|d| d.settings.autostart = on);
    Ok(())
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The tray menu's words, from the frontend's catalogues (dist/i18n/<locale>.json), English when missing.
fn tray_words(app: &AppHandle) -> (String, String) {
    let loc = sys_locale::get_locale().unwrap_or_else(|| "en".into());
    let pick = |json: &serde_json::Value, k: &str| json.get(k).and_then(|v| v.as_str()).map(str::to_string);
    let mut open = "Open Noema Companion".to_string();
    let mut quit = "Quit".to_string();
    let r = app.asset_resolver();
    for cand in crate::i18n_candidates(&loc).iter().rev() {
        if let Some(a) = r.get(format!("i18n/{cand}.json")) {
            if let Ok(j) = serde_json::from_slice::<serde_json::Value>(&a.bytes) {
                if let Some(v) = pick(&j, "helper.tray.open") {
                    open = v;
                }
                if let Some(v) = pick(&j, "helper.tray.quit") {
                    quit = v;
                }
            }
        }
    }
    (open, quit)
}

pub fn run(cfg: Config) {
    let core = Core::new(cfg).expect("the Companion's data folder");
    let ports = crate::server::ports(None);
    let c2 = core.clone();
    let res = tauri::Builder::default()
        // registered first, so a second start (or a noema-companion:// link) only brings this one forward
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| show(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
        .manage(core.clone())
        .invoke_handler(tauri::generate_handler![
            window_state,
            refuse_pairing,
            answer_addin,
            choose_folder,
            deny_grant,
            unpair,
            revoke_grant,
            choose_blender,
            set_autostart,
            hide_window
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let h2 = handle.clone();
            c2.set_sink(Arc::new(move |a: Attention| {
                if matches!(a, Attention::Pair(_) | Attention::Request(_)) {
                    show(&h2);
                }
                let _ = h2.emit("companion://attention", &a);
            }));
            let (open_label, quit_label) = tray_words(&handle);
            let open = MenuItem::with_id(app, "open", open_label, true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray =
                TrayIconBuilder::with_id("main").menu(&menu).tooltip("Noema Companion").on_menu_event(|app, e| {
                    match e.id().as_ref() {
                        "open" => show(app),
                        "quit" => app.exit(0),
                        _ => {}
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            let core = c2.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = crate::server::start(core, &ports).await {
                    tracing::error!("the API could not start: {e}");
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            // closing the window hides it; the Companion keeps running in the tray
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = w.hide();
            }
        })
        .run(tauri::generate_context!());
    if let Err(e) = res {
        tracing::error!("the Companion stopped: {e}");
    }
}

/// The data folder: the OS's per-user app data (no admin rights needed).
pub fn data_dir() -> Option<PathBuf> {
    dirs::data_local_dir().map(|d| d.join("noema-companion"))
}
