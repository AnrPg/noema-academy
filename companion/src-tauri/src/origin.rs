//! Who may call (plan §1d): an exact allow-list of origins, and a `Host` header that names loopback and our port (DNS
//! rebinding: a page on evil.example that resolves to 127.0.0.1 still sends `Host: evil.example`).
use axum::http::{HeaderMap, HeaderValue};

/// The origins of this build: the production ones, plus (debug builds only) the test origins given on the command line.
#[derive(Debug, Clone)]
pub struct Origins {
    list: Vec<String>,
}

impl Origins {
    pub fn new(extra: &[String]) -> Self {
        let mut list: Vec<String> = crate::limits::ORIGINS.iter().map(|s| s.to_string()).collect();
        if cfg!(debug_assertions) {
            list.extend(extra.iter().filter(|o| is_local_test_origin(o)).cloned());
        }
        Self { list }
    }

    /// The origin, if it is allowed (exact, case-sensitive match of the serialized origin).
    pub fn allowed<'a>(&self, origin: Option<&'a str>) -> Option<&'a str> {
        let o = origin?;
        self.list.iter().any(|a| a == o).then_some(o)
    }

    pub fn list(&self) -> &[String] {
        &self.list
    }
}

/// A test origin may only be http://localhost:<port> or http://127.0.0.1:<port> (debug builds, §1d).
pub fn is_local_test_origin(o: &str) -> bool {
    let rest = o.strip_prefix("http://localhost:").or_else(|| o.strip_prefix("http://127.0.0.1:"));
    rest.is_some_and(|p| !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()))
}

/// Is the `Host` header loopback with our port? (`127.0.0.1:<port>`, `[::1]:<port>`, `localhost:<port>`.)
pub fn host_ok(headers: &HeaderMap, port: u16) -> bool {
    let Some(h) = headers.get(axum::http::header::HOST).and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let h = h.to_ascii_lowercase();
    let p = port.to_string();
    [format!("127.0.0.1:{p}"), format!("[::1]:{p}"), format!("localhost:{p}")].contains(&h)
}

/// The CORS headers for an allowed origin (never `*`).
pub fn cors(headers: &mut HeaderMap, origin: &str) {
    if let Ok(v) = HeaderValue::from_str(origin) {
        headers.insert("access-control-allow-origin", v);
    }
    headers.insert("vary", HeaderValue::from_static("Origin"));
}

/// The preflight's answer headers (only for an allowed origin).
pub fn preflight(headers: &mut HeaderMap, origin: &str, private_network: bool) {
    cors(headers, origin);
    headers.insert("access-control-allow-methods", HeaderValue::from_static("GET, POST, DELETE"));
    headers.insert("access-control-allow-headers", HeaderValue::from_static("authorization, content-type"));
    headers.insert("access-control-max-age", HeaderValue::from_static("600"));
    if private_network {
        // the legacy Private Network Access preflight (Chrome's LNA replaces it with a permission, §1b)
        headers.insert("access-control-allow-private-network", HeaderValue::from_static("true"));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn h(host: &str) -> HeaderMap {
        let mut m = HeaderMap::new();
        m.insert("host", HeaderValue::from_str(host).unwrap());
        m
    }

    #[test]
    fn allow_list_is_exact() {
        let o = Origins::new(&[]);
        assert!(o.allowed(Some("https://noema.anr.4kq.net")).is_some());
        assert!(o.allowed(Some("https://noema-staging.anr.4kq.net")).is_some());
        for bad in [
            "https://noema.anr.4kq.net.evil.example",
            "https://evil.noema.anr.4kq.net",
            "http://noema.anr.4kq.net",
            "https://noema.anr.4kq.net/",
            "https://NOEMA.anr.4kq.net",
            "null",
            "",
        ] {
            assert!(o.allowed(Some(bad)).is_none(), "{bad}");
        }
        assert!(o.allowed(None).is_none());
    }

    #[test]
    fn test_origins_only_local_and_only_in_debug() {
        let o = Origins::new(&["http://127.0.0.1:5173".into(), "https://evil.example".into(), "http://localhost:".into()]);
        assert_eq!(o.allowed(Some("http://127.0.0.1:5173")).is_some(), cfg!(debug_assertions));
        assert!(o.allowed(Some("https://evil.example")).is_none());
        assert!(o.allowed(Some("http://localhost:")).is_none());
    }

    #[test]
    fn host_must_be_loopback_with_our_port() {
        assert!(host_ok(&h("127.0.0.1:47613"), 47613));
        assert!(host_ok(&h("[::1]:47613"), 47613));
        assert!(host_ok(&h("localhost:47613"), 47613));
        assert!(host_ok(&h("LOCALHOST:47613"), 47613));
        assert!(!host_ok(&h("127.0.0.1:47614"), 47613));
        assert!(!host_ok(&h("evil.example:47613"), 47613));
        assert!(!host_ok(&h("127.0.0.1"), 47613));
        assert!(!host_ok(&h("127.0.0.2:47613"), 47613));
        assert!(!host_ok(&HeaderMap::new(), 47613));
    }

    #[test]
    fn preflight_headers() {
        let mut m = HeaderMap::new();
        preflight(&mut m, "https://noema.anr.4kq.net", true);
        assert_eq!(m["access-control-allow-origin"], "https://noema.anr.4kq.net");
        assert_eq!(m["vary"], "Origin");
        assert_eq!(m["access-control-allow-private-network"], "true");
        assert!(m["access-control-allow-headers"].to_str().unwrap().contains("authorization"));
    }
}
