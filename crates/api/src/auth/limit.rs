// SPDX-License-Identifier: GPL-3.0-or-later
//! In-memory sliding-window rate limits (one API instance; no Redis).

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Keys tracked at most; a new key beyond it is refused (bounded memory).
pub const DEFAULT_CAPACITY: usize = 10_000;
/// Stale keys are swept at most this often, and only when at capacity.
const PRUNE_EVERY: Duration = Duration::from_secs(1);

#[derive(Debug, Default)]
struct State {
    hits: HashMap<String, VecDeque<Instant>>,
    last_prune: Option<Instant>,
}

/// At most `max` hits per key within `per`, for at most `capacity` keys.
#[derive(Debug)]
pub struct Limiter {
    max: usize,
    per: Duration,
    capacity: usize,
    state: Mutex<State>,
}

impl Limiter {
    #[must_use]
    pub fn new(max: usize, per: Duration) -> Self {
        Self::with_capacity(max, per, DEFAULT_CAPACITY)
    }

    #[must_use]
    pub fn with_capacity(max: usize, per: Duration, capacity: usize) -> Self {
        Self {
            max,
            per,
            capacity,
            state: Mutex::new(State::default()),
        }
    }

    /// Count a hit for `key` at `now`; false when the key is over its limit
    /// or a new key finds the limiter full (refused hits are not counted).
    pub fn allow_at(&self, key: &str, now: Instant) -> bool {
        let mut s = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if !s.hits.contains_key(key) && s.hits.len() >= self.capacity {
            if s.last_prune
                .is_none_or(|t| now.duration_since(t) >= PRUNE_EVERY)
            {
                let per = self.per;
                s.hits
                    .retain(|_, q| q.back().is_some_and(|t| now.duration_since(*t) < per));
                s.last_prune = Some(now);
            }
            if s.hits.len() >= self.capacity {
                return false;
            }
        }
        let q = s.hits.entry(key.to_owned()).or_default();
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

    /// Whether a hit for `key` would be allowed now, counting nothing.
    pub fn would_allow_at(&self, key: &str, now: Instant) -> bool {
        let s = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        match s.hits.get(key) {
            Some(q) => {
                q.iter()
                    .filter(|t| now.duration_since(**t) < self.per)
                    .count()
                    < self.max
            }
            // A new key is under its own limit; capacity is `allow_at`'s call.
            None => true,
        }
    }

    pub fn would_allow(&self, key: &str) -> bool {
        self.would_allow_at(key, Instant::now())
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
    fn would_allow_counts_nothing() {
        let l = Limiter::new(1, Duration::from_secs(60));
        let t0 = Instant::now();
        assert!(l.would_allow_at("a", t0));
        assert!(l.would_allow_at("a", t0), "nothing counted");
        assert!(
            l.state.lock().expect("lock").hits.is_empty(),
            "no key added"
        );
        assert!(l.allow_at("a", t0));
        assert!(!l.would_allow_at("a", t0));
        assert!(l.would_allow_at("a", t0 + Duration::from_secs(60)));
    }

    #[test]
    fn a_full_limiter_refuses_new_keys_until_old_ones_expire() {
        let l = Limiter::with_capacity(1, Duration::from_secs(10), 3);
        let t0 = Instant::now();
        for k in ["a", "b", "c"] {
            assert!(l.allow_at(k, t0));
        }
        assert!(
            !l.allow_at("d", t0 + Duration::from_secs(1)),
            "full of live keys"
        );
        assert_eq!(l.state.lock().expect("lock").hits.len(), 3, "bounded");
        assert!(
            l.allow_at("d", t0 + Duration::from_secs(11)),
            "stale keys swept"
        );
        assert!(l.state.lock().expect("lock").hits.len() <= 3);
    }

    #[test]
    fn a_sweep_frees_room_only_from_stale_keys() {
        let l = Limiter::with_capacity(1, Duration::from_secs(10), 1);
        let t0 = Instant::now();
        assert!(l.allow_at("a", t0));
        assert!(!l.allow_at("b", t0));
        // "a" is stale at t0+10.5s: the sweep removes it.
        assert!(l.allow_at("b", t0 + Duration::from_millis(10_500)));
        assert!(
            !l.allow_at("c", t0 + Duration::from_millis(10_600)),
            "no sweep within a second, and b is live"
        );
    }
}
