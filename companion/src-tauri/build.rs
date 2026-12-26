//! The Companion's build (plan §7):
//! - resources/blender_probe.py is the server's probe, byte for byte (cloud/runner/images/blender/probe/blender_probe.py):
//!   the build FAILS when they differ (it never edits a tracked file: review C25; copy it by hand), and its SHA-256 is given
//!   to the code (NOEMA_BLENDER_PROBE_SHA256); CI also compares them.
//! - the Fusion add-in (companion/fusion-addin/NoemaBridge, workstream W3) is embedded file by file ($OUT_DIR/addin_files.rs),
//!   without its tests, caches and .pyc (Fusion's Python 3.14 refuses other versions' .pyc).
//! - the frontend (../dist, made by `npm run build` in companion/) must exist for Tauri's context: a placeholder page is made
//!   when it is missing, so `cargo test` works before the frontend is built.
use std::path::{Path, PathBuf};

use sha2::Digest;

fn main() {
    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    probe(&manifest);
    addin(&manifest);
    dist(&manifest);
    println!("cargo:rerun-if-env-changed=NOEMA_PACKS_URL");
    // the window may call only these commands (each needs its permission in capabilities/default.json); keep in step with
    // app.rs COMMANDS
    const COMMANDS: &[&str] = &[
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
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("tauri build");
}

fn probe(manifest: &Path) {
    let server = manifest.join("../../cloud/runner/images/blender/probe/blender_probe.py");
    let ours = manifest.join("resources/blender_probe.py");
    println!("cargo:rerun-if-changed={}", server.display());
    println!("cargo:rerun-if-changed={}", ours.display());
    // the server's probe is not there in a source package without the rest of the repository: ours is then the one
    if let Ok(b) = std::fs::read(&server) {
        if std::fs::read(&ours).ok().as_deref() != Some(&b[..]) {
            panic!(
                "companion/src-tauri/resources/blender_probe.py differs from cloud/runner/images/blender/probe/blender_probe.py: \
                 copy the server's probe (cp cloud/runner/images/blender/probe/blender_probe.py companion/src-tauri/resources/) \
                 and commit both"
            );
        }
    }
    let bytes = std::fs::read(&ours).expect("resources/blender_probe.py (copied from cloud/runner/images/blender/probe/)");
    println!("cargo:rustc-env=NOEMA_BLENDER_PROBE_SHA256={}", hex::encode(sha2::Sha256::digest(&bytes)));
}

fn addin(manifest: &Path) {
    let root = manifest.join("../fusion-addin/NoemaBridge");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut files = Vec::new();
    if root.is_dir() {
        walk(&root, &mut files);
    }
    files.sort();
    let version = std::fs::read(root.join("NoemaBridge.manifest"))
        .ok()
        .and_then(|b| serde_json_version(&b))
        .unwrap_or_else(|| "0.0.0".to_string());
    let mut out = String::from("/// The add-in's files (relative path, bytes).\npub static ADDIN_FILES: &[(&str, &[u8])] = &[\n");
    for f in &files {
        let rel = f.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
        println!("cargo:rerun-if-changed={}", f.display());
        out.push_str(&format!("    ({:?}, include_bytes!({:?})),\n", rel, f.canonicalize().unwrap().to_string_lossy()));
    }
    out.push_str("];\n");
    out.push_str(&format!("/// The bundled add-in's version (its manifest).\npub const ADDIN_VERSION: &str = {version:?};\n"));
    let dest = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("addin_files.rs");
    std::fs::write(dest, out).unwrap();
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name == "__pycache__" || name == "tests" || name == "bridge.json" {
            continue;
        }
        if p.is_dir() {
            walk(&p, out);
        } else if !name.ends_with(".pyc") && !name.ends_with(".pyo") && name != "MANUAL_TEST.md" {
            out.push(p);
        }
    }
}

/// The "version" of a JSON manifest, without a JSON crate in the build (a plain scan is enough for one string field).
fn serde_json_version(b: &[u8]) -> Option<String> {
    let t = String::from_utf8_lossy(b);
    let i = t.find("\"version\"")?;
    let rest = &t[i + 9..];
    let q1 = rest.find('"')?;
    let rest = &rest[q1 + 1..];
    let q2 = rest.find('"')?;
    Some(rest[..q2].to_string())
}

fn dist(manifest: &Path) {
    let d = manifest.join("../dist");
    if !d.join("index.html").exists() {
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(
            d.join("index.html"),
            "<!doctype html><meta charset=utf-8><title>Noema Helper</title><p>Run npm run build in companion/.</p>",
        )
        .unwrap();
        println!("cargo:warning=companion/dist was missing: a placeholder page was made (run `npm run build` in companion/)");
    }
}
