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
    std::env::vars_os().filter(|(k, _)| k.to_str().is_some_and(|k| KEEP.contains(&k))).collect()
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
    v.extend(std::env::vars_os().filter(|(k, _)| k.to_str().is_some_and(|k| KEEP.contains(&k))));
    v
}
