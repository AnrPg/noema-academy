//! Published starting files (plan §1e `POST /v1/files`): downloaded only from the packs host fixed at build
//! (NOEMA_PACKS_URL; debug builds may name a local test host), at
//! `<packs>/<publisher>/<subject>/tool-files/<sha256>`, never from a URL a page gives. Streamed with the size the pack names
//! as a cap, hash-checked, written beside the target first and renamed into place, so a wrong file leaves nothing behind.
//! Only starting files of the programs' own kinds are written (`FILE_EXTS`: never a script, a shortcut or an app), and
//! `replace` overwrites only a file the Companion downloaded itself (a ledger of their sha256 in the store): a learner's own
//! file of that name stays (review C16).
use std::path::Path;
use std::time::Duration;

use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

use crate::error::ApiError;
use crate::limits::{BLOB_BYTES, BLOB_MS};

/// The packs host of this build (none: downloads are not available).
pub fn packs_url(test_override: Option<&str>) -> Option<String> {
    if cfg!(debug_assertions) {
        if let Some(t) = test_override {
            return Some(t.trim_end_matches('/').to_string());
        }
    }
    option_env!("NOEMA_PACKS_URL").filter(|u| u.starts_with("https://")).map(|u| u.trim_end_matches('/').to_string())
}

/// The extensions /v1/files writes (COMPANION_FILE_EXTS of src/contracts/companion.ts; the schema's `x-file-exts`): scenes,
/// textures, meshes and their materials, CAD exchange files, vector drawings, data — what Blender and Fusion open or import.
/// Never a script, a shortcut or an app. Every `blobExtensions` of a local program's image is here (review D2).
pub const FILE_EXTS: &[&str] = &[
    // Blender and its textures
    "blend", "png", "jpg", "jpeg", "exr", "hdr", "tif", "tiff", "webp", "tga",
    // meshes and scenes (with a .obj's .mtl, a .gltf's .bin)
    "obj", "mtl", "fbx", "stl", "ply", "glb", "gltf", "bin", "dae", "abc", "usd", "usda", "usdc", "usdz", "3mf",
    // Fusion and CAD exchange
    "f3d", "f3z", "step", "stp", "iges", "igs", "dxf", "svg", // data
    "txt", "csv", "json",
];

/// Is `path`'s extension one /v1/files writes (case-insensitive; a name without one is refused).
pub fn ext_ok(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => FILE_EXTS.iter().any(|e| e.eq_ignore_ascii_case(ext)),
        _ => false,
    }
}

pub fn valid_publisher(p: &str) -> bool {
    let re = regex::Regex::new(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$").expect("re");
    re.is_match(p)
}
pub fn valid_subject(s: &str) -> bool {
    let re = regex::Regex::new(r"^[a-z0-9][a-z0-9-]{1,60}$").expect("re");
    re.is_match(s)
}
pub fn valid_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_millis(BLOB_MS))
        .user_agent(concat!("noema-companion/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("http client")
}

fn sha_of_file(p: &Path) -> std::io::Result<String> {
    use std::io::Read;
    let mut f = std::fs::File::open(p)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(h.finalize()))
}

fn unavailable(reason: &str) -> ApiError {
    ApiError::new("unavailable", format!("the packs host did not give the file ({reason})"))
}

/// Download the blob into `target` (inside a grant, see paths::resolve_for_write). Ok(false): it was already there.
/// `replace`: overwrite a different file there, but only one whose sha256 `ours` knows (a file the Companion downloaded).
#[allow(clippy::too_many_arguments)]
pub async fn fetch(
    http: &reqwest::Client,
    base: &str,
    publisher: &str,
    subject: &str,
    sha256: &str,
    bytes: u64,
    target: &Path,
    replace: bool,
    ours: &(dyn Fn(&str) -> bool + Sync),
) -> Result<bool, ApiError> {
    if !valid_publisher(publisher) || !valid_subject(subject) || !valid_sha256(sha256) {
        return Err(ApiError::invalid("publisher, subject or sha256 is not of its form"));
    }
    if bytes > BLOB_BYTES {
        return Err(ApiError::too_large("the file", BLOB_BYTES as usize));
    }
    if !ext_ok(&target.to_string_lossy().replace('\\', "/")) {
        return Err(ApiError::invalid("the Companion writes only the programs' own files (.blend, textures, meshes)"));
    }
    if target.exists() {
        let have = sha_of_file(target).ok();
        // the contract's rule (companion.contract.ts): no write without `replace`, even of the same bytes, so the page
        // reads `exists` alike from every Companion; with `replace`, the same bytes are nothing to do
        if !replace {
            let same = have.as_deref() == Some(sha256);
            return Err(ApiError::new(
                "exists",
                if same { "the file is already there" } else { "a different file is already there" },
            ));
        }
        if have.as_deref() == Some(sha256) {
            return Ok(false);
        }
        if !have.as_deref().is_some_and(ours) {
            return Err(ApiError::new("exists", "the file there is the learner's own: it is never replaced"));
        }
    }
    let url = format!("{base}/{publisher}/{subject}/tool-files/{sha256}");
    let resp =
        http.get(&url).send().await.map_err(|e| if e.is_timeout() { ApiError::timeout() } else { unavailable("network") })?;
    if !resp.status().is_success() {
        return Err(unavailable(&format!("http-{}", resp.status().as_u16())));
    }
    if resp.content_length().is_some_and(|n| n != bytes) {
        return Err(ApiError::new("sha256", "the file is not the size the pack names"));
    }
    let dir = target.parent().ok_or_else(|| ApiError::internal("no parent folder"))?;
    let tmp = dir.join(format!(".noema-download-{}", crate::token::new_id()));
    let res = async {
        let mut f = tokio::fs::File::create(&tmp).await.map_err(|e| ApiError::internal(e.to_string()))?;
        let mut h = Sha256::new();
        let mut got: u64 = 0;
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| if e.is_timeout() { ApiError::timeout() } else { unavailable("network") })?;
            got += chunk.len() as u64;
            if got > bytes {
                return Err(ApiError::new("sha256", "the file is larger than the pack names"));
            }
            h.update(&chunk);
            f.write_all(&chunk).await.map_err(|e| ApiError::internal(e.to_string()))?;
        }
        f.sync_all().await.map_err(|e| ApiError::internal(e.to_string()))?;
        if got != bytes || hex::encode(h.finalize()) != sha256 {
            return Err(ApiError::new("sha256", "the file's sha256 is not the pack's"));
        }
        drop(f);
        tokio::fs::rename(&tmp, target).await.map_err(|e| ApiError::internal(e.to_string()))?;
        Ok(true)
    }
    .await;
    if res.is_err() {
        let _ = tokio::fs::remove_file(&tmp).await;
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forms() {
        assert!(valid_publisher("0f8e1c2a-1b2c-4d5e-8f90-123456789abc"));
        assert!(!valid_publisher("../../etc"));
        assert!(valid_subject("blender-basics"));
        assert!(!valid_subject("Blender"));
        assert!(!valid_subject("a"));
        assert!(valid_sha256(&"a".repeat(64)));
        assert!(!valid_sha256(&"A".repeat(64)));
    }

    #[test]
    fn release_builds_take_no_test_host() {
        let got = packs_url(Some("http://127.0.0.1:9/"));
        if cfg!(debug_assertions) {
            assert_eq!(got.as_deref(), Some("http://127.0.0.1:9"));
        } else {
            assert_ne!(got.as_deref(), Some("http://127.0.0.1:9"));
        }
    }

    /// A tiny HTTP server that answers one path with these bytes.
    async fn serve(body: Vec<u8>) -> String {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = l.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut s, _)) = l.accept().await {
                let body = body.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let _ = s.read(&mut buf).await;
                    let head = format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                    let _ = s.write_all(head.as_bytes()).await;
                    let _ = s.write_all(&body).await;
                });
            }
        });
        format!("http://127.0.0.1:{port}")
    }

    #[tokio::test]
    async fn downloads_checks_and_leaves_nothing_on_a_mismatch() {
        let body = b"a starting .blend".to_vec();
        let sha = hex::encode(Sha256::digest(&body));
        let base = serve(body.clone()).await;
        let dir = tempfile::tempdir().unwrap();
        let t = dir.path().join("start.blend");
        let http = client();
        let p = "0f8e1c2a-1b2c-4d5e-8f90-123456789abc";
        let none = |_: &str| false;
        assert!(fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t, false, &none).await.unwrap());
        assert_eq!(std::fs::read(&t).unwrap(), body);
        let e = fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t, false, &none).await.unwrap_err();
        assert_eq!(e.code, "exists", "no write without replace, as the contract says");
        assert!(
            !fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t, true, &none).await.unwrap(),
            "same file: nothing to do"
        );
        let wrong = "0".repeat(64);
        let t2 = dir.path().join("other.blend");
        let e = fetch(&http, &base, p, "mug", &wrong, body.len() as u64, &t2, false, &none).await.unwrap_err();
        assert_eq!(e.code, "sha256");
        let e = fetch(&http, &base, p, "mug", &sha, 3, &t2, false, &none).await.unwrap_err();
        assert_eq!(e.code, "sha256");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1, "nothing left behind");
        std::fs::write(&t2, b"mine").unwrap();
        let e = fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t2, false, &none).await.unwrap_err();
        assert_eq!(e.code, "exists");
        let e = fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t2, true, &none).await.unwrap_err();
        assert_eq!(e.code, "exists", "the learner's own file is never replaced");
        let mine = hex::encode(Sha256::digest(b"mine"));
        let ours = move |h: &str| h == mine;
        assert!(
            fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t2, true, &ours).await.unwrap(),
            "a file it downloaded is"
        );
        let t3 = dir.path().join("run.command");
        let e = fetch(&http, &base, p, "mug", &sha, body.len() as u64, &t3, false, &none).await.unwrap_err();
        assert_eq!(e.code, "bad_request");
    }

    #[test]
    fn only_the_programs_own_files() {
        for ok in ["start.blend", "tex/wood.PNG", "a.b.f3d", "data.json"] {
            assert!(ext_ok(ok), "{ok}");
        }
        for no in [
            "run.command",
            "x.desktop",
            "a.lnk",
            "a.bat",
            "a.exe",
            "Noema.app/Contents/MacOS/x",
            "blend",
            ".blend",
            "a.py",
            "a.sh",
        ] {
            assert!(!ext_ok(no), "{no}");
        }
    }
}
