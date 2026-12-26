//! Secrets (plan §1a): the bridge secret goes in the OS keychain (macOS Keychain, Windows Credential Manager, the Secret
//! Service on Linux) through `keyring`. Where there is no keychain (a Linux without Secret Service), a file of mode 0600 in
//! the app's data folder, and the Companion's window says so (`Secrets::is_fallback`). Debug builds' `--store memory` keeps
//! them in memory. The pairing tokens are not secrets here: only their SHA-256 is kept (store.rs).
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;

const SERVICE: &str = "noema-companion";

pub enum Secrets {
    Keychain,
    File(PathBuf, Mutex<()>),
    Memory(Mutex<BTreeMap<String, String>>),
}

impl Secrets {
    pub fn memory() -> Self {
        Secrets::Memory(Mutex::new(BTreeMap::new()))
    }

    /// The keychain when it works on this computer, else the 0600 file in `dir`.
    pub fn system(dir: PathBuf) -> Self {
        if keyring::Entry::store_status().is_ok() {
            // a probe: some Linux sessions have the library but no running Secret Service
            match keyring::Entry::new(SERVICE, "probe").and_then(|e| match e.get_password() {
                Ok(_) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(e),
            }) {
                Ok(()) => return Secrets::Keychain,
                Err(e) => tracing::warn!("no usable keychain ({e}); secrets go in a private file"),
            }
        }
        Secrets::File(dir.join("secrets.json"), Mutex::new(()))
    }

    pub fn is_fallback(&self) -> bool {
        matches!(self, Secrets::File(..))
    }

    pub fn get(&self, name: &str) -> Option<String> {
        match self {
            Secrets::Keychain => keyring::Entry::new(SERVICE, name).ok()?.get_password().ok(),
            Secrets::File(p, lock) => {
                let _g = lock.lock().unwrap_or_else(|e| e.into_inner());
                let m: BTreeMap<String, String> = serde_json::from_slice(&std::fs::read(p).ok()?).ok()?;
                m.get(name).cloned()
            }
            Secrets::Memory(m) => m.lock().unwrap_or_else(|e| e.into_inner()).get(name).cloned(),
        }
    }

    pub fn set(&self, name: &str, value: &str) -> Result<(), String> {
        match self {
            Secrets::Keychain => {
                keyring::Entry::new(SERVICE, name).and_then(|e| e.set_password(value)).map_err(|e| e.to_string())
            }
            Secrets::File(p, lock) => {
                let _g = lock.lock().unwrap_or_else(|e| e.into_inner());
                let mut m: BTreeMap<String, String> =
                    std::fs::read(p).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
                m.insert(name.to_string(), value.to_string());
                if let Some(d) = p.parent() {
                    std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
                }
                crate::store::write_private(p, &serde_json::to_vec(&m).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
            }
            Secrets::Memory(m) => {
                m.lock().unwrap_or_else(|e| e.into_inner()).insert(name.to_string(), value.to_string());
                Ok(())
            }
        }
    }

    /// The secret `name`, made (random) and kept the first time.
    pub fn get_or_make(&self, name: &str) -> Result<String, String> {
        if let Some(v) = self.get(name) {
            return Ok(v);
        }
        let v = crate::token::new_secret();
        self.set(name, &v)?;
        Ok(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_fallback_keeps_secrets_private() {
        let dir = tempfile::tempdir().unwrap();
        let s = Secrets::File(dir.path().join("secrets.json"), Mutex::new(()));
        let a = s.get_or_make("bridge").unwrap();
        assert_eq!(s.get_or_make("bridge").unwrap(), a);
        assert_eq!(a.len(), 64);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let m = std::fs::metadata(dir.path().join("secrets.json")).unwrap().permissions().mode();
            assert_eq!(m & 0o777, 0o600);
        }
    }

    #[test]
    fn memory_secrets() {
        let s = Secrets::memory();
        assert!(s.get("x").is_none());
        s.set("x", "y").unwrap();
        assert_eq!(s.get("x").as_deref(), Some("y"));
    }
}
