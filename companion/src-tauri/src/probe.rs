//! What every program's probe shares (plan §1d, §3b, §4): the nonce rule, the time a probe gets, the one `NOEMA-PROBE` line
//! picked out of a program's output (exactly one, with this nonce, ≤ 1 MB), and one probe at a time per program.
use std::time::Duration;

use crate::error::ApiError;
use crate::limits::{PROBE_BYTES, PROBE_MIN_MS};
use crate::shapes::ProgramId;

/// The nonce of a local probe (LOCAL_NONCE_RE: 32 hex, as the runner's); the probes themselves take [A-Za-z0-9_-]{8,128}.
pub fn valid_nonce(n: &str) -> bool {
    n.len() == 32 && n.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The time a probe may take: what the page asks, at most the program's own, at least PROBE_MIN_MS.
pub fn budget(ms: u64, max_ms: u64) -> Duration {
    Duration::from_millis(ms.clamp(PROBE_MIN_MS, max_ms))
}

pub fn probe_failed(reason: &str) -> ApiError {
    ApiError::new("probe", format!("the program's probe gave no answer ({reason})"))
}

/// The one line `NOEMA-PROBE <nonce> <json>` of an output (no line, or two: the probe failed or the output was forged).
pub fn pick_line(out: &str, nonce: &str) -> Result<String, ApiError> {
    let lead = format!("NOEMA-PROBE {nonce} ");
    let mut found: Option<&str> = None;
    for line in out.split('\n') {
        let l = line.strip_suffix('\r').unwrap_or(line);
        if l.starts_with(&lead) {
            if found.is_some() {
                return Err(probe_failed("twice"));
            }
            found = Some(l);
        }
    }
    let l = found.ok_or_else(|| probe_failed("missing"))?;
    check_line(l, nonce)?;
    Ok(l.to_string())
}

/// A line handed over whole (Fusion's add-in): one line, this nonce, ≤ 1 MB.
pub fn check_line(l: &str, nonce: &str) -> Result<(), ApiError> {
    if l.len() > PROBE_BYTES {
        return Err(ApiError::too_large("the probe's line", PROBE_BYTES));
    }
    if l.contains('\n') || l.contains('\r') || !l.starts_with(&format!("NOEMA-PROBE {nonce} ")) {
        return Err(probe_failed("not-a-probe-line"));
    }
    Ok(())
}

/// One probe at a time per program (a second ask while one runs is refused, never queued).
#[derive(Default)]
pub struct ProbeLocks {
    fusion: tokio::sync::Mutex<()>,
    blender: tokio::sync::Mutex<()>,
}

impl ProbeLocks {
    pub fn try_lock(&self, p: ProgramId) -> Result<tokio::sync::MutexGuard<'_, ()>, ApiError> {
        match p {
            ProgramId::Fusion => &self.fusion,
            ProgramId::Blender => &self.blender,
        }
        .try_lock()
        .map_err(|_| ApiError::busy())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nonce_rule() {
        assert!(valid_nonce("0123456789abcdef0123456789abcdef"));
        for bad in ["short", "", "fixture-nonce-0001", &"A".repeat(32), &"a".repeat(31), &"a".repeat(33)] {
            assert!(!valid_nonce(bad), "{bad}");
        }
    }

    #[test]
    fn picks_exactly_one_line() {
        let out = "Blender 4.2\r\nRead blend\nNOEMA-PROBE abcdefgh {\"a\":1}\r\nbye\n";
        assert_eq!(pick_line(out, "abcdefgh").unwrap(), "NOEMA-PROBE abcdefgh {\"a\":1}");
        assert!(pick_line("nothing", "abcdefgh").unwrap_err().message.contains("missing"));
        let twice = "NOEMA-PROBE abcdefgh {}\nNOEMA-PROBE abcdefgh {}\n";
        assert!(pick_line(twice, "abcdefgh").unwrap_err().message.contains("twice"));
        assert!(pick_line("NOEMA-PROBE other123 {}", "abcdefgh").unwrap_err().message.contains("missing"));
    }

    #[test]
    fn line_cap() {
        let big = format!("NOEMA-PROBE abcdefgh {}", "x".repeat(PROBE_BYTES));
        assert_eq!(check_line(&big, "abcdefgh").unwrap_err().code, "too_large");
        assert!(check_line("NOEMA-PROBE abcdefgh {}", "abcdefgh").is_ok());
        assert!(check_line("NOEMA-PROBE abcdefgh {}\nNOEMA-PROBE abcdefgh {}", "abcdefgh").is_err());
    }

    #[test]
    fn budget_is_clamped() {
        assert_eq!(budget(8000, 30_000), Duration::from_millis(8000));
        assert_eq!(budget(100, 30_000), Duration::from_millis(1000));
        assert_eq!(budget(999_999, 30_000), Duration::from_millis(30_000));
    }

    #[tokio::test]
    async fn one_probe_at_a_time() {
        let l = ProbeLocks::default();
        let g = l.try_lock(ProgramId::Blender).unwrap();
        assert_eq!(l.try_lock(ProgramId::Blender).unwrap_err().code, "busy");
        assert!(l.try_lock(ProgramId::Fusion).is_ok());
        drop(g);
        assert!(l.try_lock(ProgramId::Blender).is_ok());
    }
}
