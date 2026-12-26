//! Sliding-window rate limits (plan §1d: 60 calls/min per token, 10 pair starts/hour per origin).
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

pub struct RateLimit {
    max: u32,
    window_ms: u64,
    hits: Mutex<HashMap<String, VecDeque<u64>>>,
}

impl RateLimit {
    pub fn new(max: u32, window_ms: u64) -> Self {
        Self { max, window_ms, hits: Mutex::new(HashMap::new()) }
    }

    /// Count a call for `key` at `now`: Ok, or Err(seconds until the next call is allowed).
    pub fn hit(&self, key: &str, now: u64) -> Result<(), u64> {
        let mut all = self.hits.lock().unwrap_or_else(|e| e.into_inner());
        if all.len() > 1024 {
            // forget idle keys so the map stays small
            let w = self.window_ms;
            all.retain(|_, q| q.back().is_some_and(|t| now.saturating_sub(*t) < w));
        }
        let q = all.entry(key.to_string()).or_default();
        while q.front().is_some_and(|t| now.saturating_sub(*t) >= self.window_ms) {
            q.pop_front();
        }
        if q.len() as u32 >= self.max {
            let oldest = *q.front().unwrap_or(&now);
            let wait = (oldest + self.window_ms).saturating_sub(now);
            return Err(wait.div_ceil(1000).max(1));
        }
        q.push_back(now);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_max_then_refuses_until_the_window_moves() {
        let r = RateLimit::new(3, 60_000);
        for i in 0..3 {
            assert!(r.hit("k", 1000 + i).is_ok());
        }
        assert_eq!(r.hit("k", 1500), Err(60));
        assert!(r.hit("other", 1500).is_ok());
        assert!(r.hit("k", 61_000).is_ok());
    }
}
