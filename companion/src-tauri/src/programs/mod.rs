//! The program drivers (plan §3, §4; workstream W2): Blender (found, versioned, its probe run with a fixed argv) and Fusion
//! (its add-in folder found, the add-in installed with the learner's consent; snapshots through the bridge, `bridge.rs`).
pub mod blender;
pub mod fusion;

use std::ffi::OsString;

/// The environment a program the Companion runs gets: nothing of the Companion's own but what an OS needs to start a
/// program (no tokens, no proxies, no PYTHON* that could load code into Blender's Python).
pub fn base_env() -> Vec<(OsString, OsString)> {
    const KEEP: &[&str] = &[
        "PATH",
        "LANG",
        "LC_ALL",
        "TZ",
        "TMPDIR",
        "TEMP",
        "TMP",
        "SYSTEMROOT",
        "SystemRoot",
        "SYSTEMDRIVE",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
        "LOCALAPPDATA",
        "APPDATA",
        "PROGRAMFILES",
        "ProgramFiles",
    ];
    std::env::vars_os().filter(|(k, _)| k.to_str().is_some_and(|k| kept(KEEP, k, cfg!(windows)))).collect()
}

/// Is `name` on the list `keep`? On Windows names are case-insensitive (`Path`, `windir`, `SystemRoot` are the usual
/// spellings: review D14), elsewhere exact.
fn kept(keep: &[&str], name: &str, case_insensitive: bool) -> bool {
    if case_insensitive {
        keep.iter().any(|k| k.eq_ignore_ascii_case(name))
    } else {
        keep.contains(&name)
    }
}

/// The environment of a program the Companion opens for the learner in a window (Blender's `open`): `base_env()` and what a
/// desktop needs to show a window and find the learner's own settings (review C17), nothing else of the Companion's.
pub fn gui_env() -> Vec<(OsString, OsString)> {
    const KEEP: &[&str] = &[
        "HOME",
        "USER",
        "LOGNAME",
        "USERPROFILE",
        "HOMEDRIVE",
        "HOMEPATH",
        "USERNAME",
        "DISPLAY",
        "WAYLAND_DISPLAY",
        "XAUTHORITY",
        "XDG_RUNTIME_DIR",
        "XDG_SESSION_TYPE",
        "XDG_CURRENT_DESKTOP",
        "XDG_DATA_DIRS",
        "XDG_CONFIG_DIRS",
        "XDG_CONFIG_HOME",
        "XDG_DATA_HOME",
        "XDG_CACHE_HOME",
        "DBUS_SESSION_BUS_ADDRESS",
    ];
    let mut v = base_env();
    v.extend(std::env::vars_os().filter(|(k, _)| k.to_str().is_some_and(|k| kept(KEEP, k, cfg!(windows)))));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_match_without_case_on_windows_only() {
        assert!(kept(&["PATH", "WINDIR"], "Path", true));
        assert!(kept(&["PATH", "WINDIR"], "windir", true));
        assert!(!kept(&["PATH"], "Path", false));
        assert!(kept(&["PATH"], "PATH", false));
        assert!(!kept(&["PATH"], "PYTHONPATH", true));
    }

    /// The probe and the opened Blender get the PATH, however Windows spells its name (run by the rust-os job).
    #[test]
    fn the_path_is_passed() {
        if std::env::var_os("PATH").is_none() {
            return;
        }
        assert!(base_env().iter().any(|(k, _)| k.to_str().is_some_and(|k| k.eq_ignore_ascii_case("PATH"))));
        assert!(gui_env().iter().any(|(k, _)| k.to_str().is_some_and(|k| k.eq_ignore_ascii_case("PATH"))));
    }
}
