// SPDX-License-Identifier: GPL-3.0-or-later
//! In-memory sliding-window rate limits (one API instance; no Redis).

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Keys kept before stale ones are pruned, bounding memory.
const PRUNE_ABOVE: usize = 10_000;

/// At most `max` hits per key within `per`.
#[derive(Debug)]
pub struct Limiter {
    max: usize,
    per: Duration,
    hits: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl Limiter {
    #[must_use]
    pub fn new(max: usize, per: Duration) -> Self {
        Self {
            max,
            per,
            hits: Mutex::new(HashMap::new()),
        }
    }

    /// Count a hit for `key` at `now`; false when the key is over its limit
    /// (the refused hit is not counted).
    pub fn allow_at(&self, key: &str, now: Instant) -> bool {
        let mut hits = self
            .hits
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if hits.len() > PRUNE_ABOVE {
            hits.retain(|_, q| q.back().is_some_and(|t| now.duration_since(*t) < self.per));
        }
        let q = hits.entry(key.to_owned()).or_default();
        while q
            .front()
            .is_some_and(|t| now.duration_since(*t) >= self.per)
        {
            q.pop_front();
        }
        if q.len() >= self.max {
            return false;
        }
        q.push_back(now);
        true
    }

    pub fn allow(&self, key: &str) -> bool {
        self.allow_at(key, Instant::now())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_per_key_within_the_window() {
        let l = Limiter::new(2, Duration::from_secs(60));
        let t0 = Instant::now();
        assert!(l.allow_at("a", t0));
        assert!(l.allow_at("a", t0));
        assert!(!l.allow_at("a", t0 + Duration::from_secs(1)));
        assert!(l.allow_at("b", t0), "keys are independent");
        assert!(l.allow_at("a", t0 + Duration::from_secs(60)), "window slid");
    }

    #[test]
    fn prunes_stale_keys() {
        let l = Limiter::new(1, Duration::from_secs(1));
        let t0 = Instant::now();
        for i in 0..=PRUNE_ABOVE {
            l.allow_at(&i.to_string(), t0);
        }
        l.allow_at("new", t0 + Duration::from_secs(2));
        assert!(l.hits.lock().expect("lock").len() <= 2);
    }
}
