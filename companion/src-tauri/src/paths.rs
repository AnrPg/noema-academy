//! Paths inside grants (plan §1d): a relative path follows `WORKSPACE_PATH_RE` (src/contracts/workspaces.ts: segments of
//! [A-Za-z0-9._+-], no `.` or `..`, not under `.noema/`, ≤ 200 characters, and here also not starting with `-`), and is
//! resolved inside a granted folder with symlinks resolved; a path that leaves the grant is refused.
use std::path::{Component, Path, PathBuf};

use crate::error::ApiError;
use crate::limits::PATH_CHARS;

/// Windows' device names: refused as a segment on every OS so a pack works everywhere.
const RESERVED: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1", "lpt2", "lpt3",
    "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// Is this a relative path of the pack rule (`WORKSPACE_PATH_RE`)?
pub fn valid_relative(p: &str) -> bool {
    if p.is_empty() || p.len() > PATH_CHARS || p.starts_with('-') {
        return false;
    }
    let mut first = true;
    for seg in p.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return false;
        }
        if !seg.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'+' | b'-')) {
            return false;
        }
        if first && seg == ".noema" {
            return false;
        }
        let stem = seg.split('.').next().unwrap_or("").to_ascii_lowercase();
        if RESERVED.contains(&stem.as_str()) || seg.ends_with('.') {
            return false;
        }
        first = false;
    }
    true
}

/// Is `p` inside `root` (both canonical)? Component-wise; case-insensitive where the file system usually is (Windows, macOS).
pub fn inside(root: &Path, p: &Path) -> bool {
    let fold = |c: Component| -> String {
        let s = c.as_os_str().to_string_lossy().into_owned();
        if cfg!(any(target_os = "windows", target_os = "macos")) {
            s.to_lowercase()
        } else {
            s
        }
    };
    let r: Vec<String> = root.components().map(fold).collect();
    let q: Vec<String> = p.components().map(fold).collect();
    q.len() >= r.len() && q[..r.len()] == r[..]
}

/// The canonical form of a granted folder (it must exist and be a folder).
pub fn canonical_dir(p: &Path) -> Result<PathBuf, ApiError> {
    let c = dunce_canonicalize(p).map_err(|_| ApiError::grant_missing())?;
    if !c.is_dir() {
        return Err(ApiError::grant_missing());
    }
    Ok(c)
}

/// An existing path inside the grant `root` (canonical), symlinks resolved.
pub fn resolve_existing(root: &Path, rel: &str) -> Result<PathBuf, ApiError> {
    if !valid_relative(rel) {
        return Err(ApiError::invalid(format!("not a relative path of the pack rule: {rel}")));
    }
    let c = dunce_canonicalize(&root.join(rel)).map_err(|_| ApiError::not_found("the file"))?;
    if !inside(root, &c) {
        return Err(ApiError::outside_grant());
    }
    Ok(c)
}

/// A path to write inside `root`: the folders on the way are made (inside the grant only), and the final name is checked
/// not to be a symlink that leaves it.
pub fn resolve_for_write(root: &Path, rel: &str) -> Result<PathBuf, ApiError> {
    if !valid_relative(rel) {
        return Err(ApiError::invalid(format!("not a relative path of the pack rule: {rel}")));
    }
    let mut at = root.to_path_buf();
    let segs: Vec<&str> = rel.split('/').collect();
    for seg in &segs[..segs.len() - 1] {
        at.push(seg);
        match std::fs::symlink_metadata(&at) {
            Ok(_) => {
                let c = dunce_canonicalize(&at).map_err(|_| ApiError::outside_grant())?;
                if !inside(root, &c) || !c.is_dir() {
                    return Err(ApiError::outside_grant());
                }
                at = c;
            }
            Err(_) => {
                std::fs::create_dir(&at).map_err(|e| ApiError::internal(format!("could not make a folder: {e}")))?;
            }
        }
    }
    let last = at.join(segs[segs.len() - 1]);
    if let Ok(m) = std::fs::symlink_metadata(&last) {
        if m.file_type().is_symlink() || m.is_dir() {
            return Err(ApiError::outside_grant());
        }
    }
    Ok(last)
}

/// std::fs::canonicalize without Windows' `\\?\` prefix where it is not needed (so labels and argv stay plain).
pub fn dunce_canonicalize(p: &Path) -> std::io::Result<PathBuf> {
    let c = std::fs::canonicalize(p)?;
    #[cfg(windows)]
    {
        let s = c.to_string_lossy();
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            if rest.len() >= 3 && rest.as_bytes()[1] == b':' && !rest.contains(r"\\") {
                return Ok(PathBuf::from(rest));
            }
        }
    }
    Ok(c)
}

/// A label for a folder: "~/Noema" under the home folder, else its last name.
pub fn label_of(p: &Path) -> String {
    if let Some(h) = dirs::home_dir().and_then(|h| dunce_canonicalize(&h).ok()) {
        if inside(&h, p) {
            let rest: Vec<String> =
                p.components().skip(h.components().count()).map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
            return if rest.is_empty() { "~".into() } else { format!("~/{}", rest.join("/")) };
        }
    }
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relative_rule() {
        for ok in ["a.blend", "mug/start.blend", "a_b+c-d.e", "x/y/z/w.f3d", ".hidden"] {
            assert!(valid_relative(ok), "{ok}");
        }
        for bad in [
            "",
            "/abs",
            "a//b",
            "a/../b",
            "..",
            ".",
            "./a",
            "a/./b",
            ".noema/x",
            ".noema",
            "-rf",
            "a b",
            "a\\b",
            "C:/x",
            "nul",
            "con.txt",
            "a/aux.blend",
            "trailing.",
            "é.blend",
        ] {
            assert!(!valid_relative(bad), "{bad}");
        }
        assert!(!valid_relative(&"a".repeat(201)));
        assert!(valid_relative("x/.noema"), "only a first .noema is refused, as in the contract");
    }

    #[test]
    fn resolve_inside_and_symlink_escape() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("grant");
        std::fs::create_dir_all(root.join("task")).unwrap();
        std::fs::write(root.join("task/a.blend"), b"x").unwrap();
        let outside = base.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), b"s").unwrap();
        let root = canonical_dir(&root).unwrap();
        assert!(resolve_existing(&root, "task/a.blend").is_ok());
        assert_eq!(resolve_existing(&root, "task/none.blend").unwrap_err().code, "bad_request");
        assert_eq!(resolve_existing(&root, "../outside/secret.txt").unwrap_err().code, "bad_request");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, root.join("link")).unwrap();
            std::os::unix::fs::symlink(outside.join("secret.txt"), root.join("task/s.txt")).unwrap();
            assert_eq!(resolve_existing(&root, "link/secret.txt").unwrap_err().code, "outside_grant");
            assert_eq!(resolve_existing(&root, "task/s.txt").unwrap_err().code, "outside_grant");
            assert_eq!(resolve_for_write(&root, "link/new.blend").unwrap_err().code, "outside_grant");
            assert_eq!(resolve_for_write(&root, "task/s.txt").unwrap_err().code, "outside_grant");
        }
        let w = resolve_for_write(&root, "new/deep/file.blend").unwrap();
        assert!(inside(&root, &w));
        assert!(root.join("new/deep").is_dir());
    }

    #[test]
    fn inside_is_component_wise() {
        assert!(inside(Path::new("/a/b"), Path::new("/a/b/c")));
        assert!(inside(Path::new("/a/b"), Path::new("/a/b")));
        assert!(!inside(Path::new("/a/b"), Path::new("/a/bc")));
        assert!(!inside(Path::new("/a/b"), Path::new("/a")));
    }

    #[test]
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    fn inside_ignores_case_where_the_fs_does() {
        assert!(inside(Path::new("/Users/Ann/Noema"), Path::new("/users/ann/noema/x")));
    }

    /// On a real Windows file system (CI job rust-os, review C10): a junction (no admin rights needed, unlike a symlink)
    /// that leaves the grant is refused for reading and writing, and a case variant of the grant is still inside it.
    #[test]
    #[cfg(windows)]
    fn a_junction_out_of_the_grant_and_a_case_variant_on_windows() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("Grant");
        std::fs::create_dir_all(root.join("task")).unwrap();
        std::fs::write(root.join("task/a.blend"), b"x").unwrap();
        let outside = base.path().join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), b"s").unwrap();
        let ok = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(root.join("link"))
            .arg(&outside)
            .status()
            .unwrap()
            .success();
        assert!(ok, "mklink /J");
        let root = canonical_dir(&root).unwrap();
        assert!(!root.to_string_lossy().starts_with(r"\\?\"), "no verbatim prefix: {root:?}");
        assert_eq!(resolve_existing(&root, "link/secret.txt").unwrap_err().code, "outside_grant");
        assert_eq!(resolve_for_write(&root, "link/new.blend").unwrap_err().code, "outside_grant");
        let upper = PathBuf::from(root.to_string_lossy().to_uppercase());
        assert!(inside(&root, &upper.join("TASK").join("A.BLEND")));
        assert!(resolve_existing(&root, "TASK/A.blend").is_ok());
    }
}
