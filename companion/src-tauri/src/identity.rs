//! The Companion's own key (review C4: a signed hello). An Ed25519 key pair is made at the first start and kept with the
//! other secrets (the OS keychain, else a 0600 file: secrets.rs). Every `GET /v1/hello?nonce=` answer carries the public key
//! and a signature over `hello_message` — the page's nonce, the origin, the port the Companion listens on and the answer's
//! own fields — so:
//! - a program squatting a Companion port cannot answer as the Companion (it has no key), and cannot relay the real
//!   Companion's answer from another port (the port is signed);
//! - a page that paired pins the key (DeviceSecrets, with its token) and sends its token only to a port that signed with it;
//! - at the first pairing the learner compares the key's fingerprint in the page with the one in the Helper's dialog.
//!
//! The message and the fingerprint are `companionHelloMessage` / `companionKeyFingerprint` of src/contracts/companion.ts.
use aws_lc_rs::rand::SystemRandom;
use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair};
use base64::Engine;
use sha2::{Digest, Sha256};

use crate::secrets::Secrets;
use crate::shapes::{Hello, Os};

/// Where the key's PKCS#8 (base64url) is kept.
pub const SECRET_NAME: &str = "hello-key";
/// The domain of the signed text (a version of its own: a change of the text raises it).
pub const HELLO_DOMAIN: &str = "noema-companion/1 hello";

pub struct Identity {
    pair: Ed25519KeyPair,
    public: String,
    fingerprint: String,
}

fn b64(b: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

impl Identity {
    /// The key kept in `secrets`, or a new one (kept there) when none is kept. A kept value that is not a key is replaced.
    /// A store that fails (a locked keychain, access denied: tried a few times) is an error and nothing is written, so the
    /// kept key comes back at the next start (review D1); the caller then signs with an `ephemeral` key for this run.
    pub fn load_or_make(secrets: &Secrets) -> Result<Self, String> {
        if let Some(kept) = secrets.get_patiently(SECRET_NAME, 3, 400)? {
            match base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(kept.trim()).ok().and_then(|d| Self::from_pkcs8(&d)) {
                Some(me) => return Ok(me),
                None => tracing::warn!("the kept hello key is not readable; a new one is made (pages must pair again)"),
            }
        }
        let doc = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).map_err(|_| "no key could be made".to_string())?;
        secrets.set(SECRET_NAME, &b64(doc.as_ref()))?;
        Self::from_pkcs8(doc.as_ref()).ok_or_else(|| "the new key is not readable".to_string())
    }

    /// A key for this run only (when nothing can be kept: pages then see a new key at every start and must pair again).
    pub fn ephemeral() -> Self {
        let doc = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).expect("the OS random source");
        Self::from_pkcs8(doc.as_ref()).expect("a key just made")
    }

    fn from_pkcs8(der: &[u8]) -> Option<Self> {
        let pair = Ed25519KeyPair::from_pkcs8(der).ok()?;
        let raw = pair.public_key().as_ref().to_vec();
        Some(Self { public: b64(&raw), fingerprint: fingerprint(&raw), pair })
    }

    /// The public key, base64url (43 characters).
    pub fn public(&self) -> &str {
        &self.public
    }

    /// What the learner compares: "3F2A 91C0 7B1E 0D44".
    pub fn fingerprint(&self) -> &str {
        &self.fingerprint
    }

    /// The signature of `msg`, base64url (86 characters).
    pub fn sign(&self, msg: &str) -> String {
        b64(self.pair.sign(msg.as_bytes()).as_ref())
    }
}

/// The first 8 bytes of the SHA-256 of the raw public key, as 4 groups of 4 upper-case hex digits.
pub fn fingerprint(raw_public: &[u8]) -> String {
    let h = Sha256::digest(raw_public);
    h[..8].chunks(2).map(hex::encode_upper).collect::<Vec<_>>().join(" ")
}

/// The text a hello's signature covers (one field per line; `os` is "-" when absent).
pub fn hello_message(h: &Hello, origin: &str, port: u16, nonce: &str) -> String {
    let os = match h.os {
        Some(Os::Windows) => "windows",
        Some(Os::Mac) => "mac",
        Some(Os::Linux) => "linux",
        None => "-",
    };
    format!("{HELLO_DOMAIN}\n{origin}\n{port}\n{nonce}\n{}\n{}\n{}\n{os}\n{}", h.app, h.api, h.version, h.paired)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aws_lc_rs::signature::{UnparsedPublicKey, ED25519};

    fn hello() -> Hello {
        Hello {
            app: "noema-companion".into(),
            api: 1,
            version: "0.2.0".into(),
            os: Some(Os::Linux),
            paired: false,
            key: None,
            sig: None,
        }
    }

    #[test]
    fn kept_and_reread() {
        let s = Secrets::memory();
        let a = Identity::load_or_make(&s).unwrap();
        let b = Identity::load_or_make(&s).unwrap();
        assert_eq!(a.public(), b.public());
        assert_eq!(a.public().len(), 43);
        assert_eq!(a.fingerprint().len(), 19);
        assert!(a.fingerprint().chars().all(|c| c == ' ' || c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));
        s.set(SECRET_NAME, "not a key").unwrap();
        assert_ne!(Identity::load_or_make(&s).unwrap().public(), a.public(), "an unreadable key is replaced");
    }

    #[test]
    fn a_store_that_fails_keeps_its_key() {
        let dir = tempfile::tempdir().unwrap();
        // reading a folder as the secrets file fails (not "not found"): no key is made, nothing is written
        let s = Secrets::File(dir.path().to_path_buf(), std::sync::Mutex::new(()));
        assert!(Identity::load_or_make(&s).is_err());
        assert!(std::fs::read_dir(dir.path()).unwrap().next().is_none(), "nothing written over the kept key");
    }

    #[test]
    fn the_signature_covers_port_origin_and_nonce() {
        let me = Identity::ephemeral();
        let msg = hello_message(&hello(), "https://noema.anr.4kq.net", 47613, &"a".repeat(32));
        assert_eq!(
            msg,
            format!(
                "noema-companion/1 hello\nhttps://noema.anr.4kq.net\n47613\n{}\nnoema-companion\n1\n0.2.0\nlinux\nfalse",
                "a".repeat(32)
            )
        );
        let sig = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(me.sign(&msg)).unwrap();
        assert_eq!(me.sign(&msg).len(), 86);
        let pk = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(me.public()).unwrap();
        let k = UnparsedPublicKey::new(&ED25519, &pk);
        assert!(k.verify(msg.as_bytes(), &sig).is_ok());
        let other = hello_message(&hello(), "https://noema.anr.4kq.net", 47614, &"a".repeat(32));
        assert!(k.verify(other.as_bytes(), &sig).is_err(), "a relay from another port fails");
    }

    #[test]
    fn fingerprint_is_stable() {
        // sha256 of 32 zero bytes starts 66687aadf862bd77
        assert_eq!(fingerprint(&[0u8; 32]), "6668 7AAD F862 BD77");
    }
}
