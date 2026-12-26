//! What the Companion keeps (plan §1a `store.rs`): paired origins (the token's SHA-256 only), folder grants, settings. A
//! JSON file of mode 0600 in the app's data folder, written whole and atomically; `--store memory` (debug builds) keeps it in
//! memory for the e2e test. Secrets (the bridge secret) are not here: see `secrets.rs`.
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairRecord {
    pub id: String,
    pub origin: String,
    /// a keyed hash of the Noema account (never an e-mail)
    pub account_tag: String,
    /// SHA-256 of the token, hex
    pub token_sha256: String,
    pub device_label: Option<String>,
    pub created_at: u64,
    pub last_used_at: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GrantRecord {
    pub id: String,
    pub origin: String,
    pub account_tag: String,
    /// the folder, absolute and canonical
    pub path: PathBuf,
    pub purpose: String,
    pub created_at: u64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// the Blender the learner picked, when not found by itself
    pub blender_path: Option<PathBuf>,
    /// start at login (O8: off by default)
    pub autostart: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Data {
    #[serde(default)]
    pub pairs: Vec<PairRecord>,
    #[serde(default)]
    pub grants: Vec<GrantRecord>,
    #[serde(default)]
    pub settings: Settings,
    /// the sha256 of the starting files the Companion wrote (files.rs: only these may be replaced), newest last
    #[serde(default)]
    pub downloaded: Vec<String>,
}

enum Backend {
    Memory,
    File(PathBuf),
}

pub struct Store {
    data: Mutex<Data>,
    backend: Backend,
}

impl Store {
    pub fn memory() -> Self {
        Self { data: Mutex::new(Data::default()), backend: Backend::Memory }
    }

    /// The store in `dir/store.json` (a file that is unreadable is kept aside as store.json.bad and a new one starts).
    pub fn file(dir: &Path) -> std::io::Result<Self> {
        std::fs::create_dir_all(dir)?;
        let path = dir.join("store.json");
        let data = match std::fs::read(&path) {
            Ok(b) => match serde_json::from_slice::<Data>(&b) {
                Ok(d) => d,
                Err(e) => {
                    tracing::warn!("store.json unreadable ({e}); starting a new one");
                    let _ = std::fs::rename(&path, dir.join("store.json.bad"));
                    Data::default()
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Data::default(),
            Err(e) => return Err(e),
        };
        Ok(Self { data: Mutex::new(data), backend: Backend::File(path) })
    }

    pub fn read<R>(&self, f: impl FnOnce(&Data) -> R) -> R {
        f(&self.data.lock().unwrap_or_else(|e| e.into_inner()))
    }

    /// Change the data and save it (a failed save is logged; the change stays in memory).
    pub fn update<R>(&self, f: impl FnOnce(&mut Data) -> R) -> R {
        let mut d = self.data.lock().unwrap_or_else(|e| e.into_inner());
        let r = f(&mut d);
        if let Backend::File(p) = &self.backend {
            match serde_json::to_vec_pretty(&*d) {
                Ok(bytes) => {
                    if let Err(e) = write_private(p, &bytes) {
                        tracing::error!("could not save the store: {e}");
                    }
                }
                Err(e) => tracing::error!("could not encode the store: {e}"),
            }
        }
        r
    }
}

/// Write a file only its owner can read (0600 on Unix), atomically (a temporary file beside it, then a rename).
pub fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let dir = path.parent().unwrap_or(Path::new("."));
    let tmp = dir.join(format!(".{}.{}.tmp", path.file_name().and_then(|n| n.to_str()).unwrap_or("f"), crate::token::new_id()));
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    let res = (|| {
        let mut f = o.open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        drop(f);
        std::fs::rename(&tmp, path)
    })();
    if res.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_store_round_trips_and_is_private() {
        let dir = tempfile::tempdir().unwrap();
        let s = Store::file(dir.path()).unwrap();
        s.update(|d| d.settings.autostart = true);
        let again = Store::file(dir.path()).unwrap();
        assert!(again.read(|d| d.settings.autostart));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let m = std::fs::metadata(dir.path().join("store.json")).unwrap().permissions().mode();
            assert_eq!(m & 0o777, 0o600);
        }
    }

    #[test]
    fn a_broken_file_is_kept_aside() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("store.json"), b"{not json").unwrap();
        let s = Store::file(dir.path()).unwrap();
        assert!(s.read(|d| d.pairs.is_empty()));
        assert!(dir.path().join("store.json.bad").exists());
    }
}
