//! Autodesk Fusion on the learner's computer (plan §3): Windows and macOS only. The Companion finds Fusion and its add-in
//! folders, installs our read-only add-in `NoemaBridge` there (only after the learner says yes in the Companion's own
//! window, §1d), and writes `NoemaBridge/bridge.json` (the bridge's port and secret, mode 0600) so the add-in can dial the
//! bridge listener (`bridge.rs`, protocol in companion/BRIDGE.md). The Companion holds no Autodesk credential.
use std::path::{Path, PathBuf};

use serde_json::json;

use crate::shapes::BridgeState;

/// The add-in's files, embedded at build from companion/fusion-addin/NoemaBridge (build.rs; tests and caches left out).
pub use self::bundled::{ADDIN_FILES, ADDIN_VERSION};
mod bundled {
    include!(concat!(env!("OUT_DIR"), "/addin_files.rs"));
}

pub const ADDIN_NAME: &str = "NoemaBridge";

pub fn supported() -> bool {
    cfg!(any(target_os = "windows", target_os = "macos"))
}

/// The folders Fusion reads add-ins from (both spellings; the Companion installs into each whose `API` folder exists).
pub fn addin_dirs_under(base: &Path) -> Vec<PathBuf> {
    ["Autodesk Fusion 360", "Autodesk Fusion"].iter().map(|n| base.join("Autodesk").join(n).join("API").join("AddIns")).collect()
}

/// The base those folders hang from: %APPDATA% (Windows), ~/Library/Application Support (macOS).
pub fn addin_base() -> Option<PathBuf> {
    if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        dirs::home_dir().map(|h| h.join("Library/Application Support"))
    } else {
        None
    }
}

/// The add-in folders that Fusion has made on this computer (their `API` folder exists).
pub fn live_addin_dirs(base: &Path) -> Vec<PathBuf> {
    addin_dirs_under(base).into_iter().filter(|d| d.parent().is_some_and(|api| api.is_dir())).collect()
}

/// Is Fusion installed? Its app (macOS), its web-deploy folder (Windows), or the API folders it makes on first start.
pub fn found(base: Option<&Path>) -> bool {
    if !supported() {
        return false;
    }
    if base.is_some_and(|b| !live_addin_dirs(b).is_empty()) {
        return true;
    }
    if cfg!(target_os = "macos") {
        let mut apps = vec![PathBuf::from("/Applications")];
        if let Some(h) = dirs::home_dir() {
            apps.push(h.join("Applications"));
        }
        return apps.iter().any(|a| a.join("Autodesk Fusion.app").exists() || a.join("Autodesk Fusion 360.app").exists());
    }
    if cfg!(target_os = "windows") {
        if let Some(l) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
            return l.join("Autodesk").join("webdeploy").join("production").is_dir();
        }
    }
    false
}

/// macOS: the app's version from its Info.plist (CFBundleShortVersionString). Windows: known only once the add-in says it.
pub fn app_version() -> Option<String> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let re = regex::Regex::new(r"<key>CFBundleShortVersionString</key>\s*<string>([^<]{1,40})</string>").ok()?;
    for app in ["/Applications/Autodesk Fusion.app", "/Applications/Autodesk Fusion 360.app"] {
        if let Ok(t) = std::fs::read_to_string(Path::new(app).join("Contents/Info.plist")) {
            if let Some(c) = re.captures(&t) {
                return Some(c[1].to_string());
            }
        }
    }
    None
}

/// The version of the add-in installed in `addins` (its manifest), if any.
pub fn installed_version(addins: &Path) -> Option<String> {
    let m = std::fs::read(addins.join(ADDIN_NAME).join(format!("{ADDIN_NAME}.manifest"))).ok()?;
    let v: serde_json::Value = serde_json::from_slice(strip_bom(&m)).ok()?;
    v.get("version")?.as_str().map(str::to_string)
}

fn strip_bom(b: &[u8]) -> &[u8] {
    b.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(b)
}

/// "1.2.3" → (1, 2, 3); missing parts are 0, anything unreadable is (0, 0, 0).
pub fn semver(v: &str) -> (u32, u32, u32) {
    let mut it = v.trim().split(['.', '-', '+']).map(|p| p.parse::<u32>().unwrap_or(0));
    (it.next().unwrap_or(0), it.next().unwrap_or(0), it.next().unwrap_or(0))
}

/// The add-in's state across the live folders (connected is decided by the bridge, not here).
pub fn bridge_state(dirs: &[PathBuf]) -> BridgeState {
    let versions: Vec<String> = dirs.iter().filter_map(|d| installed_version(d)).collect();
    if versions.is_empty() {
        BridgeState::Absent
    } else if versions.iter().all(|v| semver(v) >= semver(ADDIN_VERSION)) {
        BridgeState::Installed
    } else {
        BridgeState::Outdated
    }
}

/// `bridge.json`: what the add-in needs to dial the Companion (mode 0600).
pub fn write_bridge_json(addin_dir: &Path, port: u16, secret: &str) -> std::io::Result<()> {
    let body = json!({
        "bridge": crate::limits::BRIDGE_VERSION,
        "auth": "hmac",
        "host": "127.0.0.1",
        "port": port,
        "secret": secret,
        "companion": env!("CARGO_PKG_VERSION"),
    });
    crate::store::write_private(&addin_dir.join("bridge.json"), &serde_json::to_vec_pretty(&body).expect("json"))
}

/// Install (or update) the add-in into each live add-in folder: the files go to a new folder beside it first, then replace
/// the old one, so Fusion never sees half an add-in.
pub fn install(dirs: &[PathBuf], port: u16, secret: &str) -> std::io::Result<usize> {
    if ADDIN_FILES.is_empty() {
        return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "this build carries no add-in"));
    }
    let mut n = 0;
    for addins in dirs {
        std::fs::create_dir_all(addins)?;
        let id = crate::token::new_id();
        let tmp = addins.join(format!(".{ADDIN_NAME}.new-{id}"));
        let old = addins.join(format!(".{ADDIN_NAME}.old-{id}"));
        let res = (|| -> std::io::Result<()> {
            for (rel, bytes) in ADDIN_FILES {
                let p = tmp.join(rel);
                if let Some(d) = p.parent() {
                    std::fs::create_dir_all(d)?;
                }
                std::fs::write(&p, bytes)?;
            }
            write_bridge_json(&tmp, port, secret)?;
            let target = addins.join(ADDIN_NAME);
            if target.exists() {
                std::fs::rename(&target, &old)?;
            }
            std::fs::rename(&tmp, &target)?;
            let _ = std::fs::remove_dir_all(&old);
            Ok(())
        })();
        if res.is_err() {
            let _ = std::fs::remove_dir_all(&tmp);
        }
        res?;
        n += 1;
    }
    Ok(n)
}

/// At each start the bridge's port may differ: rewrite bridge.json where the add-in is installed.
pub fn refresh_bridge_json(dirs: &[PathBuf], port: u16, secret: &str) {
    for d in dirs {
        let a = d.join(ADDIN_NAME);
        if a.is_dir() {
            if let Err(e) = write_bridge_json(&a, port, secret) {
                tracing::warn!("could not refresh bridge.json: {e}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_and_states() {
        let base = tempfile::tempdir().unwrap();
        assert!(live_addin_dirs(base.path()).is_empty());
        let api = base.path().join("Autodesk/Autodesk Fusion 360/API");
        std::fs::create_dir_all(&api).unwrap();
        let live = live_addin_dirs(base.path());
        assert_eq!(live, vec![api.join("AddIns")]);
        assert_eq!(bridge_state(&live), BridgeState::Absent);
        let a = api.join("AddIns").join(ADDIN_NAME);
        std::fs::create_dir_all(&a).unwrap();
        std::fs::write(a.join("NoemaBridge.manifest"), b"\xEF\xBB\xBF{\"version\":\"0.0.1\"}").unwrap();
        assert_eq!(installed_version(&api.join("AddIns")).as_deref(), Some("0.0.1"));
        let expect = if semver("0.0.1") >= semver(ADDIN_VERSION) { BridgeState::Installed } else { BridgeState::Outdated };
        assert_eq!(bridge_state(&live), expect);
    }

    #[test]
    fn semver_order() {
        assert!(semver("1.10.0") > semver("1.9.9"));
        assert_eq!(semver("2"), (2, 0, 0));
        assert_eq!(semver("x"), (0, 0, 0));
    }

    #[test]
    fn install_replaces_whole_and_writes_a_private_bridge_json() {
        let base = tempfile::tempdir().unwrap();
        let api = base.path().join("Autodesk/Autodesk Fusion/API");
        std::fs::create_dir_all(api.join("AddIns").join(ADDIN_NAME)).unwrap();
        std::fs::write(api.join("AddIns").join(ADDIN_NAME).join("stale.py"), b"old").unwrap();
        let live = live_addin_dirs(base.path());
        match install(&live, 47614, "s3cret") {
            Ok(n) => {
                assert_eq!(n, 1);
                let a = api.join("AddIns").join(ADDIN_NAME);
                assert!(!a.join("stale.py").exists());
                for (rel, bytes) in ADDIN_FILES {
                    assert_eq!(std::fs::read(a.join(rel)).unwrap(), *bytes);
                }
                let j: serde_json::Value = serde_json::from_slice(&std::fs::read(a.join("bridge.json")).unwrap()).unwrap();
                assert_eq!(j["port"], 47614);
                assert_eq!(j["secret"], "s3cret");
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let m = std::fs::metadata(a.join("bridge.json")).unwrap().permissions().mode();
                    assert_eq!(m & 0o777, 0o600);
                }
                refresh_bridge_json(&live, 47615, "s3cret");
                let j: serde_json::Value = serde_json::from_slice(&std::fs::read(a.join("bridge.json")).unwrap()).unwrap();
                assert_eq!(j["port"], 47615);
                let leftovers: Vec<_> = std::fs::read_dir(api.join("AddIns")).unwrap().filter_map(|e| e.ok()).collect();
                assert_eq!(leftovers.len(), 1, "no temporary folders left");
            }
            Err(e) => assert!(ADDIN_FILES.is_empty(), "{e}"),
        }
    }
}
