// SPDX-License-Identifier: GPL-3.0-or-later
//! Login codes and session tokens: generated from the OS random source,
//! stored only as SHA-256 digests.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

/// Digits of a login code.
pub const CODE_DIGITS: usize = 6;
const CODE_SPACE: u32 = 1_000_000;
/// Largest multiple of `CODE_SPACE` below `u32::MAX`: draws at or above it are
/// rejected, so every code is equally likely.
const CODE_LIMIT: u32 = (u32::MAX / CODE_SPACE) * CODE_SPACE;

/// Error from the OS random source.
#[derive(Debug)]
pub struct RandomError(getrandom::Error);

impl std::fmt::Display for RandomError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "random source: {}", self.0)
    }
}

impl std::error::Error for RandomError {}

/// A uniformly drawn 6-digit code, zero-padded.
///
/// # Errors
/// [`RandomError`] when the OS random source fails.
pub fn new_code() -> Result<String, RandomError> {
    loop {
        let mut b = [0u8; 4];
        getrandom::fill(&mut b).map_err(RandomError)?;
        let n = u32::from_le_bytes(b);
        if n < CODE_LIMIT {
            return Ok(format!("{:0width$}", n % CODE_SPACE, width = CODE_DIGITS));
        }
    }
}

/// A 256-bit session token, base64url without padding (43 characters).
///
/// # Errors
/// [`RandomError`] when the OS random source fails.
pub fn new_token() -> Result<String, RandomError> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(RandomError)?;
    Ok(URL_SAFE_NO_PAD.encode(b))
}

/// Whether `s` has the shape of a login code (exactly six ASCII digits).
#[must_use]
pub fn is_code(s: &str) -> bool {
    s.len() == CODE_DIGITS && s.bytes().all(|b| b.is_ascii_digit())
}

/// Digest of a code, bound to its email (case-folded, as `citext` compares).
#[must_use]
pub fn code_digest(email: &str, code: &str) -> Vec<u8> {
    let mut h = Sha256::new();
    h.update(email.to_lowercase().as_bytes());
    h.update(b":");
    h.update(code.as_bytes());
    h.finalize().to_vec()
}

/// Digest of a session token.
#[must_use]
pub fn token_digest(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_six_digits() {
        for _ in 0..200 {
            let c = new_code().expect("code");
            assert!(is_code(&c), "{c}");
        }
    }

    #[test]
    fn code_shape() {
        assert!(is_code("012345"));
        for s in ["12345", "1234567", "12a456", " 12345", "١٢٣٤٥٦"] {
            assert!(!is_code(s), "{s}");
        }
    }

    #[test]
    fn tokens_are_long_and_distinct() {
        let a = new_token().expect("token");
        let b = new_token().expect("token");
        assert_eq!(a.len(), 43);
        assert_ne!(a, b);
    }

    #[test]
    fn code_digest_ignores_email_case_only() {
        assert_eq!(
            code_digest("A@x.org", "123456"),
            code_digest("a@X.ORG", "123456")
        );
        assert_ne!(
            code_digest("a@x.org", "123456"),
            code_digest("b@x.org", "123456")
        );
        assert_ne!(
            code_digest("a@x.org", "123456"),
            code_digest("a@x.org", "123457")
        );
        assert_eq!(code_digest("a@x.org", "1").len(), 32);
    }
}
