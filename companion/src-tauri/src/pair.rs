//! Pairing (plan §1c): a page asks (`pair/start`), the Companion shows the origin and a 6-digit code in its own window, the
//! learner types the code into the page (`pair/finish`), and the page gets a token that the Companion keeps only as its
//! SHA-256. At most `PAIR_TRIES` wrong codes and `PAIR_MS` per pairing; the learner may also refuse it in the window.
use std::sync::Mutex;

use serde::Serialize;

use crate::error::ApiError;
use crate::limits::{PAIR_MS, PAIR_PENDING, PAIR_PENDING_PER_ORIGIN, PAIR_TRIES};
use crate::token;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingPair {
    pub id: String,
    pub origin: String,
    pub code: String,
    pub device_label: Option<String>,
    pub created_at: u64,
    pub expires_at: u64,
    pub wrong: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Finish {
    /// the code is right: the pairing is over, make the token
    Ok { origin: String, device_label: Option<String> },
}

#[derive(Default)]
pub struct Pairings {
    pending: Mutex<Vec<PendingPair>>,
    /// pairings the learner refused (their ids), so the page hears "denied" rather than "not found"
    refused: Mutex<Vec<String>>,
}

impl Pairings {
    pub fn new() -> Self {
        Self::default()
    }

    fn gc(v: &mut Vec<PendingPair>, now: u64) {
        v.retain(|p| p.expires_at > now);
    }

    /// A new pairing for `origin` (two may wait per origin, as two tabs pairing at once; a third replaces the oldest).
    pub fn start(&self, origin: &str, device_label: Option<String>, now: u64) -> PendingPair {
        let mut v = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        Self::gc(&mut v, now);
        while v.iter().filter(|p| p.origin == origin).count() >= PAIR_PENDING_PER_ORIGIN {
            if let Some(i) = v.iter().position(|p| p.origin == origin) {
                v.remove(i);
            }
        }
        while v.len() >= PAIR_PENDING {
            v.remove(0);
        }
        let p = PendingPair {
            id: token::new_id(),
            origin: origin.to_string(),
            code: token::new_code(),
            device_label,
            created_at: now,
            expires_at: now + PAIR_MS,
            wrong: 0,
        };
        v.push(p.clone());
        p
    }

    /// Check the code typed in the page. Wrong codes count; the `PAIR_TRIES`-th wrong one locks the pairing.
    pub fn finish(&self, origin: &str, id: &str, code: &str, now: u64) -> Result<Finish, ApiError> {
        let mut v = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        let Some(i) = v.iter().position(|p| p.id == id && p.origin == origin) else {
            if self.refused.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|r| r == id) {
                return Err(ApiError::new("denied", "the learner refused this pairing"));
            }
            return Err(ApiError::new("pair_expired", "this pairing is over: start again"));
        };
        if v[i].expires_at <= now {
            v.remove(i);
            return Err(ApiError::new("pair_expired", "the code has expired: start again"));
        }
        let ok = code.len() == 6 && token::ct_eq(code.as_bytes(), v[i].code.as_bytes());
        if ok {
            let p = v.remove(i);
            return Ok(Finish::Ok { origin: p.origin, device_label: p.device_label });
        }
        v[i].wrong += 1;
        if v[i].wrong >= PAIR_TRIES {
            v.remove(i);
            return Err(ApiError { left: Some(0), ..ApiError::new("pair_expired", "too many wrong codes: start again") });
        }
        let left = PAIR_TRIES - v[i].wrong;
        Err(ApiError { left: Some(left), ..ApiError::new("pair_code", "a wrong code was typed") })
    }

    /// The learner refused the pairing in the Companion's window.
    pub fn refuse(&self, id: &str) -> bool {
        let mut v = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        let before = v.len();
        v.retain(|p| p.id != id);
        let gone = v.len() < before;
        if gone {
            let mut r = self.refused.lock().unwrap_or_else(|e| e.into_inner());
            r.push(id.to_string());
            if r.len() > 32 {
                r.remove(0);
            }
        }
        gone
    }

    /// The pairings waiting (for the window).
    pub fn pending(&self, now: u64) -> Vec<PendingPair> {
        let mut v = self.pending.lock().unwrap_or_else(|e| e.into_inner());
        Self::gc(&mut v, now);
        v.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const O: &str = "https://noema.anr.4kq.net";

    #[test]
    fn right_code_pairs_once() {
        let p = Pairings::new();
        let s = p.start(O, Some("Chrome".into()), 0);
        assert_eq!(p.finish(O, &s.id, &s.code, 1).unwrap(), Finish::Ok { origin: O.into(), device_label: Some("Chrome".into()) });
        assert_eq!(p.finish(O, &s.id, &s.code, 2).unwrap_err().code, "pair_expired");
    }

    #[test]
    fn five_wrong_codes_lock() {
        let p = Pairings::new();
        let s = p.start(O, None, 0);
        let wrong = if s.code == "000000" { "000001" } else { "000000" };
        for left in (1..PAIR_TRIES).rev() {
            let e = p.finish(O, &s.id, wrong, 1).unwrap_err();
            assert_eq!(e.code, "pair_code");
            assert_eq!(e.left, Some(left));
            assert_eq!(p.pending(1)[0].wrong, PAIR_TRIES - left);
        }
        assert_eq!(p.finish(O, &s.id, wrong, 1).unwrap_err().code, "pair_expired");
        assert_eq!(p.finish(O, &s.id, &s.code, 1).unwrap_err().code, "pair_expired", "the right code no longer works");
    }

    #[test]
    fn expiry_and_origin() {
        let p = Pairings::new();
        let s = p.start(O, None, 0);
        assert_eq!(p.finish("https://noema-staging.anr.4kq.net", &s.id, &s.code, 1).unwrap_err().code, "pair_expired");
        assert_eq!(p.finish(O, &s.id, &s.code, PAIR_MS).unwrap_err().code, "pair_expired");
    }

    #[test]
    fn refused_and_replaced() {
        let p = Pairings::new();
        let a = p.start(O, None, 0);
        let two = p.start(O, None, 0);
        assert_eq!(p.pending(0).len(), 2, "two tabs may pair at once");
        let b = p.start(O, None, 0);
        assert_eq!(p.pending(0).len(), 2, "a third replaces the oldest");
        assert_eq!(p.finish(O, &a.id, &a.code, 1).unwrap_err().code, "pair_expired");
        assert!(matches!(p.finish(O, &two.id, &two.code, 1), Ok(Finish::Ok { .. })));
        assert!(p.refuse(&b.id));
        assert_eq!(p.finish(O, &b.id, &b.code, 1).unwrap_err().code, "denied");
    }

    #[test]
    fn malformed_codes_are_wrong() {
        let p = Pairings::new();
        let s = p.start(O, None, 0);
        for c in ["", "12345", "1234567", &format!("{} ", s.code)] {
            assert_eq!(p.finish(O, &s.id, c, 1).unwrap_err().code, "pair_code");
        }
    }
}
