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

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Whether a hit for `key` at `now` fits, counting nothing (stale hits
    /// and, when full, stale keys are dropped on the way).
    fn fits(&self, s: &mut State, key: &str, now: Instant) -> bool {
        if !s.hits.contains_key(key) && s.hits.len() >= self.capacity {
            if s.last_prune
                .is_none_or(|t| now.duration_since(t) >= PRUNE_EVERY)
            {
                let per = self.per;
                s.hits
                    .retain(|_, q| q.back().is_some_and(|t| now.duration_since(*t) < per));
                s.last_prune = Some(now);
            }
            return s.hits.len() < self.capacity;
        }
        let Some(q) = s.hits.get_mut(key) else {
            return true;
        };
        while q
            .front()
            .is_some_and(|t| now.duration_since(*t) >= self.per)
        {
            q.pop_front();
        }
        q.len() < self.max
    }

    fn record(s: &mut State, key: &str, now: Instant) {
        s.hits.entry(key.to_owned()).or_default().push_back(now);
    }

    /// Count a hit for `key` at `now`; false when the key is over its limit
    /// or a new key finds the limiter full (refused hits are not counted).
    pub fn allow_at(&self, key: &str, now: Instant) -> bool {
        let mut s = self.lock();
        let ok = self.fits(&mut s, key, now);
        if ok {
            Self::record(&mut s, key, now);
        }
        ok
    }

    pub fn allow(&self, key: &str) -> bool {
        self.allow_at(key, Instant::now())
    }
}

/// One hit for `a_key` in `a` and `b_key` in `b`, counted in both or in
/// neither, atomically: a refusal by one limiter spends nothing of the other.
/// Locks `a` then `b`; callers keep that order.
pub fn allow_both_at(a: &Limiter, a_key: &str, b: &Limiter, b_key: &str, now: Instant) -> bool {
    let mut sa = a.lock();
    let mut sb = b.lock();
    let ok = a.fits(&mut sa, a_key, now) && b.fits(&mut sb, b_key, now);
    if ok {
        Limiter::record(&mut sa, a_key, now);
        Limiter::record(&mut sb, b_key, now);
    }
    ok
}

pub fn allow_both(a: &Limiter, a_key: &str, b: &Limiter, b_key: &str) -> bool {
    allow_both_at(a, a_key, b, b_key, Instant::now())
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
    fn allow_both_counts_in_both_or_neither() {
        let per = Limiter::new(1, Duration::from_secs(60));
        let total = Limiter::new(2, Duration::from_secs(60));
        let t0 = Instant::now();
        assert!(allow_both_at(&per, "a", &total, "", t0));
        assert!(!allow_both_at(&per, "a", &total, "", t0), "a is limited");
        assert_eq!(
            total.state.lock().expect("lock").hits[""].len(),
            1,
            "the refusal spent none of the total"
        );
        assert!(allow_both_at(&per, "b", &total, "", t0));
        assert!(!allow_both_at(&per, "c", &total, "", t0), "total spent");
        assert!(
            !per.state.lock().expect("lock").hits.contains_key("c"),
            "the refusal spent none of c's limit"
        );
    }

    #[test]
    fn allow_both_is_atomic_under_concurrency() {
        let per = std::sync::Arc::new(Limiter::new(1, Duration::from_secs(60)));
        let total = std::sync::Arc::new(Limiter::new(100, Duration::from_secs(60)));
        let wins: usize = (0..16)
            .map(|_| {
                let (p, t) = (per.clone(), total.clone());
                std::thread::spawn(move || allow_both(&p, "a", &t, ""))
            })
            .map(|h| usize::from(h.join().expect("thread")))
            .sum();
        assert_eq!(wins, 1);
        assert_eq!(total.state.lock().expect("lock").hits[""].len(), 1);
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
