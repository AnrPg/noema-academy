//! Tokens, codes and ids (plan §1c, §1d): random from the OS, a token kept only as its SHA-256, compared in constant time.
use base64::Engine;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::limits::TOKEN_BYTES;

/// `n` random bytes from the OS (panics only if the OS has no randomness, which no supported OS lacks).
pub fn random_bytes(n: usize) -> Vec<u8> {
    let mut b = vec![0u8; n];
    getrandom::fill(&mut b).expect("the OS random source");
    b
}

/// A new pairing token: 32 random bytes, base64url without padding (43 characters).
pub fn new_token() -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(random_bytes(TOKEN_BYTES))
}

/// A short random id (pairings, grants, requests): 16 hex characters.
pub fn new_id() -> String {
    hex::encode(random_bytes(8))
}

/// A secret for the bridge: 32 random bytes, hex.
pub fn new_secret() -> String {
    hex::encode(random_bytes(32))
}

/// A 6-digit code, uniform (rejection sampling, so no digit is more likely).
pub fn new_code() -> String {
    loop {
        let b = random_bytes(4);
        let n = u32::from_le_bytes([b[0], b[1], b[2], b[3]]);
        // 4_294_000_000 is the largest multiple of 1_000_000 below 2^32
        if n < 4_294_000_000 {
            return format!("{:06}", n % 1_000_000);
        }
    }
}

/// The SHA-256 of a token (what the store keeps).
pub fn hash(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes()).into()
}

pub fn hash_hex(token: &str) -> String {
    hex::encode(hash(token))
}

/// Do these two byte strings match? Constant time in their content (lengths are not secret).
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

/// The first line of the text a hello's `tokenCheck` hashes (review 1 C18).
pub const TOKEN_CHECK_DOMAIN: &str = "noema-companion/1 token-check";

/// What a page sends in its hello to ask about its own pairing: hex(SHA-256("<domain>\n" + hex(SHA-256(token)))), made
/// here from the stored hash. It does not let anyone call the API (that needs the token), so it may go to a port before
/// the hello's signature is checked.
pub fn token_check_of(stored_hex: &str) -> String {
    hex::encode(Sha256::digest(format!("{TOKEN_CHECK_DOMAIN}\n{stored_hex}").as_bytes()))
}

/// Does `token` hash to the stored hex hash? Constant time.
pub fn token_matches(token: &str, stored_hex: &str) -> bool {
    match hex::decode(stored_hex) {
        Ok(stored) => ct_eq(&hash(token), &stored),
        Err(_) => false,
    }
}

/// A token as the page sends it: base64url, 43 characters (anything else is not ours and is not hashed).
pub fn looks_like_token(t: &str) -> bool {
    t.len() == 43 && t.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

pub fn now_ms() -> u64 {
    let real = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    if cfg!(debug_assertions) {
        real + CLOCK_SKEW_MS.load(std::sync::atomic::Ordering::Relaxed)
    } else {
        real
    }
}

/// Debug builds' test clock (headless `--control`: `clock <ms>` moves the Companion's time forward, as the contract's
/// `advance`); release builds never read it.
static CLOCK_SKEW_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Moves the clock forward (debug builds only; a release build ignores it).
pub fn advance_clock(ms: u64) {
    if cfg!(debug_assertions) {
        CLOCK_SKEW_MS.fetch_add(ms, std::sync::atomic::Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_43_base64url_chars_and_differ() {
        let a = new_token();
        let b = new_token();
        assert_eq!(a.len(), 43);
        assert!(looks_like_token(&a));
        assert_ne!(a, b);
    }

    #[test]
    fn the_token_check_is_the_pages() {
        // the same value in companion/tests/schema.test.mjs (companionTokenCheck of src/contracts/companion.ts)
        assert_eq!(
            token_check_of(&hash_hex(&"A".repeat(43))),
            "96f2174756e9fa0b4b3f874ed380c0e6ef02030c441f58caea2292846124caa9"
        );
    }

    #[test]
    fn only_the_hash_matches() {
        let t = new_token();
        let h = hash_hex(&t);
        assert!(token_matches(&t, &h));
        assert!(!token_matches(&new_token(), &h));
        assert!(!token_matches(&t, "zz"));
        assert!(!token_matches(&t, &h[..62]));
        assert_ne!(h, t);
    }

    #[test]
    fn codes_are_six_digits() {
        for _ in 0..200 {
            let c = new_code();
            assert_eq!(c.len(), 6);
            assert!(c.bytes().all(|b| b.is_ascii_digit()));
        }
    }

    #[test]
    fn ct_eq_needs_same_length_and_bytes() {
        assert!(ct_eq(b"abc", b"abc"));
        assert!(!ct_eq(b"abc", b"abd"));
        assert!(!ct_eq(b"abc", b"abcd"));
    }

    #[test]
    fn looks_like_token_refuses_other_shapes() {
        assert!(!looks_like_token(""));
        assert!(!looks_like_token(&"a".repeat(44)));
        assert!(!looks_like_token(&format!("{}+", "a".repeat(42))));
    }
}
