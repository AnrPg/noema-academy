//! Blender on the learner's computer (plan §4): the same `blender@1` and the same probe file as the server's desktop
//! (`cloud/runner/images/blender/probe/blender_probe.py`, embedded at build; CI checks the bytes are identical), run with a
//! fixed argv and no shell:
//!
//!   <blender> -b --factory-startup --disable-autoexec --offline-mode --python-exit-code 3 --python <probe> -- <nonce> <targets>
//!
//! in the task folder (inside a grant), with a HOME of its own (deleted after), a lower priority, a 30 s limit and a 1 MB cap
//! on the line. The probe writes its line to fd 3 (Unix; elsewhere stdout). As the runner's wrapper does (PROBE.md, review 2
//! Q4), when Blender fails with files named, each file is opened alone while time is left, and Blender runs once more with
//! the ones that failed alone named in NOEMA_PROBE_SKIP.
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use tokio::io::AsyncReadExt;

use crate::error::ApiError;
use crate::limits::{BLENDER_FALLBACK_MS, BLENDER_MIN, BLENDER_VERSION_MS, PROBE_BYTES};
use crate::probe::{pick_line, probe_failed};

/// The probe, byte for byte the server's (build.rs copies it into resources/ and CI compares the two).
pub const PROBE_PY: &[u8] = include_bytes!("../../resources/blender_probe.py");
/// Its SHA-256 (hex), checked again before each run.
pub const PROBE_SHA256: &str = env!("NOEMA_BLENDER_PROBE_SHA256");

/// Where Blender usually is (Linux: PATH only).
pub fn candidates() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if cfg!(target_os = "macos") {
        v.push(PathBuf::from("/Applications/Blender.app/Contents/MacOS/Blender"));
        if let Some(h) = dirs::home_dir() {
            v.push(h.join("Applications/Blender.app/Contents/MacOS/Blender"));
        }
    }
    if cfg!(target_os = "windows") {
        for pf in ["ProgramFiles", "ProgramW6432"] {
            if let Some(base) = std::env::var_os(pf).map(PathBuf::from) {
                let foundation = base.join("Blender Foundation");
                if let Ok(rd) = std::fs::read_dir(&foundation) {
                    let mut dirs: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).collect();
                    // newest first: "Blender 5.2" before "Blender 4.2"
                    dirs.sort_by_key(|d| std::cmp::Reverse(version_key(d)));
                    v.extend(dirs.into_iter().map(|d| d.join("blender.exe")));
                }
            }
        }
    }
    let exe = if cfg!(windows) { "blender.exe" } else { "blender" };
    if let Some(path) = std::env::var_os("PATH") {
        v.extend(std::env::split_paths(&path).map(|d| d.join(exe)));
    }
    v
}

fn version_key(p: &Path) -> (u32, u32) {
    let n = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    parse_version(&n).map(|(a, b, _)| (a, b)).unwrap_or((0, 0))
}

/// The Blender to use: the one the learner picked, else the first found.
pub fn detect(picked: Option<&Path>) -> Option<PathBuf> {
    if let Some(p) = picked {
        if p.is_file() {
            return Some(p.to_path_buf());
        }
    }
    candidates().into_iter().find(|p| p.is_file())
}

/// Is this file name a Blender? (A picked binary must be one: blender, blender.exe, Blender.)
pub fn looks_like_blender(p: &Path) -> bool {
    p.file_name().and_then(|n| n.to_str()).is_some_and(|n| matches!(n, "blender" | "blender.exe" | "Blender"))
}

/// "Blender 4.2.3 LTS" / "Blender 5.2" → (4, 2, 3) / (5, 2, 0).
pub fn parse_version(s: &str) -> Option<(u32, u32, u32)> {
    let re = regex::Regex::new(r"Blender\s+(\d+)\.(\d+)(?:\.(\d+))?").ok()?;
    let c = re.captures(s)?;
    let n = |i: usize| c.get(i).and_then(|m| m.as_str().parse().ok());
    Some((n(1)?, n(2)?, n(3).unwrap_or(0)))
}

pub fn version_ok(v: (u32, u32, u32)) -> bool {
    (v.0, v.1) >= BLENDER_MIN
}

/// `blender --version` (fixed argv, 10 s).
pub async fn version(bin: &Path) -> Option<(u32, u32, u32)> {
    let mut c = tokio::process::Command::new(bin);
    c.arg("--version").env_clear().envs(super::base_env()).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    c.kill_on_drop(true);
    let out = tokio::time::timeout(Duration::from_millis(BLENDER_VERSION_MS), c.output()).await.ok()?.ok()?;
    let text = String::from_utf8_lossy(&out.stdout[..out.stdout.len().min(4096)]).into_owned();
    parse_version(&text)
}

/// The probe's argv after the program (no shell; the only strings from outside are the nonce, checked, and the targets,
/// relative paths of the pack rule).
pub fn probe_argv(probe: &Path, nonce: &str, targets: &[String]) -> Vec<OsString> {
    let mut a: Vec<OsString> =
        ["-b", "--factory-startup", "--disable-autoexec", "--offline-mode", "--python-exit-code", "3", "--python"]
            .iter()
            .map(OsString::from)
            .collect();
    a.push(probe.as_os_str().to_os_string());
    a.push("--".into());
    a.push(nonce.into());
    a.extend(targets.iter().map(OsString::from));
    a
}

/// One run's outcome: Blender's exit code, the probe's output (fd 3 or stdout), the tail of its log.
struct Run {
    code: Option<i32>,
    out: String,
    log: String,
}

/// Run the probe once in `home` (the task folder).
async fn run_once(
    bin: &Path,
    scratch: &Path,
    home: &Path,
    nonce: &str,
    targets: &[String],
    skip: &str,
    left: Duration,
) -> Result<Run, ApiError> {
    let probe = scratch.join("blender_probe.py");
    let mut c = tokio::process::Command::new(bin);
    c.args(probe_argv(&probe, nonce, targets))
        .current_dir(home)
        .env_clear()
        .envs(super::base_env())
        .env("HOME", scratch)
        .env("XDG_CONFIG_HOME", scratch.join(".config"))
        .env("XDG_CACHE_HOME", scratch.join(".cache"))
        .env("BLENDER_USER_RESOURCES", scratch.join("blender"))
        .env("NOEMA_PROBE_HOME", home)
        .env("NOEMA_PROBE_SKIP", skip)
        .stdin(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    {
        // BELOW_NORMAL_PRIORITY_CLASS | CREATE_NO_WINDOW
        c.creation_flags(0x0000_4000 | 0x0800_0000);
    }
    #[cfg(unix)]
    let (mut fd3_reader, fd3_writer) = std::io::pipe().map_err(|e| ApiError::internal(format!("pipe: {e}")))?;
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let w = fd3_writer.as_raw_fd();
        c.stdout(Stdio::null());
        // SAFETY: only async-signal-safe calls (nice, dup2, fcntl) between fork and exec.
        unsafe {
            c.pre_exec(move || {
                // a process group of its own, so a time-out stops whatever Blender started too
                libc::setpgid(0, 0);
                libc::nice(10);
                if w == 3 {
                    let f = libc::fcntl(3, libc::F_GETFD);
                    if f < 0 || libc::fcntl(3, libc::F_SETFD, f & !libc::FD_CLOEXEC) < 0 {
                        return Err(std::io::Error::last_os_error());
                    }
                } else if libc::dup2(w, 3) < 0 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
    }
    #[cfg(not(unix))]
    c.stdout(Stdio::piped());

    let mut child = c.spawn().map_err(|e| {
        tracing::warn!("blender did not start: {e}");
        ApiError::program_missing("Blender could not be started")
    })?;
    #[cfg(unix)]
    drop(fd3_writer);

    let mut err = child.stderr.take().expect("piped stderr");
    let log_task = tokio::spawn(async move {
        let mut tail: Vec<u8> = Vec::new();
        let mut buf = [0u8; 8192];
        while let Ok(n) = err.read(&mut buf).await {
            if n == 0 {
                break;
            }
            tail.extend_from_slice(&buf[..n]);
            if tail.len() > 64 * 1024 {
                tail.drain(..tail.len() - 32 * 1024);
            }
        }
        tail
    });
    #[cfg(unix)]
    let out_task = tokio::task::spawn_blocking(move || {
        use std::io::Read;
        let mut v = Vec::new();
        let _ = (&mut fd3_reader).take(PROBE_BYTES as u64 + 2).read_to_end(&mut v);
        v
    });
    #[cfg(not(unix))]
    let out_task = {
        let mut so = child.stdout.take().expect("piped stdout");
        tokio::spawn(async move {
            // Blender's own chatter shares stdout here: keep the probe's line plus some room
            let mut v = Vec::new();
            let _ = (&mut so).take((PROBE_BYTES * 2) as u64).read_to_end(&mut v).await;
            v
        })
    };

    let status = match tokio::time::timeout(left, child.wait()).await {
        Ok(s) => s.map_err(|e| ApiError::internal(format!("wait: {e}")))?,
        Err(_) => {
            #[cfg(unix)]
            if let Some(pid) = child.id() {
                // SAFETY: a plain kill(2) of the probe's own process group
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGKILL);
                }
            }
            let _ = child.kill().await;
            return Err(ApiError::timeout());
        }
    };
    let out = out_task.await.unwrap_or_default();
    let log = log_task.await.unwrap_or_default();
    Ok(Run {
        code: status.code(),
        out: String::from_utf8_lossy(&out).into_owned(),
        log: String::from_utf8_lossy(&log[log.len().saturating_sub(2000)..]).into_owned(),
    })
}

/// A failed probe in the log: its exit code; Blender's own stderr (which names files, and the Blender's own folder outside
/// any grant) only in debug builds (review C25).
fn log_failure(code: Option<i32>, log: &str) {
    if cfg!(debug_assertions) {
        tracing::warn!("blender probe failed ({code:?}): {log}");
    } else {
        tracing::warn!("blender probe failed ({code:?})");
    }
}

fn memory_error(log: &str) -> bool {
    let l = log.to_ascii_lowercase();
    ["malloc returns null", "memoryerror", "out of memory", "bad_alloc", "cannot allocate"].iter().any(|k| l.contains(k))
}

/// The probe's line for these targets in `home` (the task folder, canonical, inside a grant).
pub async fn probe(bin: &Path, home: &Path, nonce: &str, targets: &[String], limit: Duration) -> Result<String, ApiError> {
    use sha2::Digest;
    if hex::encode(sha2::Sha256::digest(PROBE_PY)) != PROBE_SHA256 {
        return Err(ApiError::internal("the embedded probe does not match its hash"));
    }
    let scratch = tempfile_dir()?;
    std::fs::write(scratch.path().join("blender_probe.py"), PROBE_PY).map_err(|e| ApiError::internal(e.to_string()))?;
    let start = Instant::now();
    let left = || limit.saturating_sub(start.elapsed());
    let mut run = run_once(bin, scratch.path(), home, nonce, targets, "", left()).await?;
    if !matches!(run.code, Some(0) | Some(2)) && !targets.is_empty() {
        log_failure(run.code, &run.log);
        let mut skip = String::new();
        for (i, t) in targets.iter().enumerate() {
            let r = if targets.len() == 1 {
                run.code
            } else if start.elapsed() >= Duration::from_millis(BLENDER_FALLBACK_MS) {
                skip.push_str(&format!("{i}=noTime,"));
                continue;
            } else {
                let alone = run_once(bin, scratch.path(), home, nonce, std::slice::from_ref(t), "", left()).await?;
                run.log = alone.log;
                alone.code
            };
            if r != Some(0) {
                skip.push_str(&format!("{i}={},", if memory_error(&run.log) { "too-big" } else { "unreadable" }));
            }
        }
        run = run_once(bin, scratch.path(), home, nonce, targets, &skip, left()).await?;
    }
    match run.code {
        Some(0) => pick_line(&run.out, nonce),
        Some(2) => Err(ApiError::invalid("the probe refused its arguments")),
        _ => {
            log_failure(run.code, &run.log);
            Err(probe_failed("blender-failed"))
        }
    }
}

fn tempfile_dir() -> Result<TempDir, ApiError> {
    TempDir::new().map_err(|e| ApiError::internal(format!("temp dir: {e}")))
}

/// A private temporary folder, deleted when dropped (the probe's own HOME).
pub struct TempDir(PathBuf);

impl TempDir {
    pub fn new() -> std::io::Result<Self> {
        let p = std::env::temp_dir().join(format!("noema-probe-{}", crate::token::new_id()));
        let mut b = std::fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            b.mode(0o700);
        }
        b.create(&p)?;
        Ok(Self(p))
    }
    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Open a granted .blend in the learner's Blender (its own window; scripts in the file stay off). Review C17: the program
/// gets `gui_env()` (what a desktop program needs, nothing else of the Companion's), a process group of its own (Unix; a
/// signal to the Companion does not reach it), and a thread that waits for it, so it never stays a zombie.
pub fn open(bin: &Path, file: &Path) -> Result<(), ApiError> {
    let mut c = std::process::Command::new(bin);
    c.arg("--disable-autoexec")
        .arg(file)
        .env_clear()
        .envs(super::gui_env())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(dir) = file.parent() {
        c.current_dir(dir);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        c.process_group(0);
    }
    let mut child = c.spawn().map_err(|e| {
        tracing::warn!("blender did not open the file: {e}");
        ApiError::program_missing("Blender could not be started")
    })?;
    std::thread::Builder::new()
        .name("blender-reaper".into())
        .spawn(move || {
            let _ = child.wait();
        })
        .map_err(|e| ApiError::internal(format!("thread: {e}")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions() {
        assert_eq!(parse_version("Blender 4.2.3 LTS\n\tbuild date: x"), Some((4, 2, 3)));
        assert_eq!(parse_version("Blender 5.2"), Some((5, 2, 0)));
        assert_eq!(parse_version("blender"), None);
        assert!(version_ok((4, 2, 0)));
        assert!(version_ok((5, 0, 1)));
        assert!(!version_ok((4, 1, 9)));
        assert!(!version_ok((3, 6, 0)));
    }

    #[test]
    fn argv_is_fixed_and_has_no_shell() {
        let a = probe_argv(Path::new("/tmp/p/blender_probe.py"), "nonce1234", &["mug.blend".into(), "x/y.blend".into()]);
        let s: Vec<String> = a.iter().map(|x| x.to_string_lossy().into_owned()).collect();
        assert_eq!(
            s,
            [
                "-b",
                "--factory-startup",
                "--disable-autoexec",
                "--offline-mode",
                "--python-exit-code",
                "3",
                "--python",
                "/tmp/p/blender_probe.py",
                "--",
                "nonce1234",
                "mug.blend",
                "x/y.blend"
            ]
        );
    }

    #[test]
    fn the_embedded_probe_is_the_servers() {
        use sha2::Digest;
        assert_eq!(hex::encode(sha2::Sha256::digest(PROBE_PY)), PROBE_SHA256);
        let server =
            std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../cloud/runner/images/blender/probe/blender_probe.py");
        if let Ok(b) = std::fs::read(&server) {
            assert!(b == PROBE_PY, "resources/blender_probe.py differs from {}: rebuild (build.rs copies it)", server.display());
        }
    }

    #[test]
    fn picked_binary_names() {
        assert!(looks_like_blender(Path::new("/opt/blender-4.2/blender")));
        assert!(looks_like_blender(Path::new("C:/B/blender.exe")));
        assert!(!looks_like_blender(Path::new("/bin/sh")));
    }

    #[test]
    fn memory_errors() {
        assert!(memory_error("Error: Malloc returns null: len=1"));
        assert!(!memory_error("Error: Not a blend file"));
    }

    /// A fake "Blender" (a script that behaves as the probe would) checks the fd 3 plumbing, the env and the cwd.
    #[cfg(unix)]
    #[tokio::test]
    async fn runs_a_fake_blender_through_fd3() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("task");
        std::fs::create_dir(&home).unwrap();
        let bin = dir.path().join("blender");
        // prints chatter on stdout, the line on fd 3; b.blend "stops Blender" unless NOEMA_PROBE_SKIP names it (index 1),
        // so the fallback path runs too
        std::fs::write(
            &bin,
            "#!/bin/sh\nshift 9\nnonce=$1\necho chatter\ncase \" $* \" in *\" b.blend \"*) case \"$NOEMA_PROBE_SKIP\" in *1=*) ;; *) exit 3;; esac;; esac\nprintf 'NOEMA-PROBE %s {\"cwd\":\"%s\",\"home\":\"%s\",\"skip\":\"%s\",\"n\":%s}\\n' \"$nonce\" \"$(pwd)\" \"$NOEMA_PROBE_HOME\" \"$NOEMA_PROBE_SKIP\" \"$#\" >&3\n",
        )
        .unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let home = crate::paths::dunce_canonicalize(&home).unwrap();
        let line = probe(&bin, &home, "nonce-abc-123", &["a.blend".into()], Duration::from_secs(10)).await.unwrap();
        assert!(line.starts_with("NOEMA-PROBE nonce-abc-123 {"), "{line}");
        assert!(line.contains(&format!("\"cwd\":\"{}\"", home.display())), "{line}");
        assert!(line.contains(&format!("\"home\":\"{}\"", home.display())));
        let line =
            probe(&bin, &home, "nonce-abc-123", &["a.blend".into(), "b.blend".into()], Duration::from_secs(10)).await.unwrap();
        assert!(line.contains("\"skip\":\"1=unreadable,\""), "{line}");
    }

    /// `open` leaves no zombie and passes only the desktop's environment (review C17).
    #[cfg(unix)]
    #[test]
    fn open_reaps_and_passes_only_the_desktops_environment() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("blender");
        let out = dir.path().join("env.txt");
        std::fs::write(&bin, format!("#!/bin/sh\nenv > '{}'\necho \"$@\" >> '{}'\n", out.display(), out.display())).unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let file = dir.path().join("mug.blend");
        std::fs::write(&file, b"x").unwrap();
        std::env::set_var("NOEMA_SECRET_OF_THE_COMPANION", "1");
        open(&bin, &file).unwrap();
        for _ in 0..200 {
            if std::fs::read_to_string(&out).is_ok_and(|t| t.contains("mug.blend")) {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let env = std::fs::read_to_string(&out).unwrap();
        assert!(env.contains("--disable-autoexec"), "{env}");
        assert!(!env.contains("NOEMA_SECRET_OF_THE_COMPANION"), "the Companion's own environment stays out");
        // reaped: no <defunct> child of this process is left
        std::thread::sleep(Duration::from_millis(200));
        let me = std::process::id();
        let zombies = std::process::Command::new("ps")
            .args(["-o", "stat=,ppid="])
            .arg("-e")
            .output()
            .map(|o| {
                String::from_utf8_lossy(&o.stdout)
                    .lines()
                    .filter(|l| l.trim_start().starts_with('Z') && l.trim_end().ends_with(&format!(" {me}")))
                    .count()
            })
            .unwrap_or(0);
        assert_eq!(zombies, 0);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_slow_blender_times_out() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("blender");
        std::fs::write(&bin, "#!/bin/sh\nsleep 30\n").unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let e = probe(&bin, dir.path(), "nonce-abc-123", &[], Duration::from_millis(1000)).await.unwrap_err();
        assert_eq!(e.code, "timeout");
    }
}
