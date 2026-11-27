// SPDX-License-Identifier: GPL-3.0-or-later
//! Login codes and session tokens, from the OS random source. Codes are
//! 15 symbols of Crockford base32 (75 bits, shown as `XXX-XXX-XXX-XXX-XXX`
//! like the MapX single-use password), stored as HMAC-SHA-256 under a server
//! key kept outside the database; session tokens, 256 random bits, as SHA-256.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use hmac::{Hmac, Mac};
use sha2::{Digest, Sha256};

type HmacSha256 = Hmac<Sha256>;

/// Smallest server key accepted, in bytes.
pub const MIN_KEY_LEN: usize = 32;

/// Symbols of a login code.
pub const CODE_LEN: usize = 15;
/// Symbols per group in the displayed code.
const GROUP: usize = 3;
/// Crockford base32: digits and capitals without I, L, O, U (no look-alikes).
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Error from the OS random source.
#[derive(Debug)]
pub struct RandomError(getrandom::Error);

impl std::fmt::Display for RandomError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "random source: {}", self.0)
    }
}

impl std::error::Error for RandomError {}

/// A uniformly drawn code, canonical form (15 symbols, no separators).
///
/// # Errors
/// [`RandomError`] when the OS random source fails.
pub fn new_code() -> Result<String, RandomError> {
    let mut b = [0u8; CODE_LEN];
    getrandom::fill(&mut b).map_err(RandomError)?;
    // 32 divides 256: the low 5 bits of a byte are uniform.
    Ok(b.iter()
        .map(|x| char::from(ALPHABET[usize::from(x & 31)]))
        .collect())
}

/// A canonical code grouped for reading: `XXX-XXX-XXX-XXX-XXX`.
#[must_use]
pub fn display_code(code: &str) -> String {
    code.as_bytes()
        .chunks(GROUP)
        .map(|g| String::from_utf8_lossy(g).into_owned())
        .collect::<Vec<_>>()
        .join("-")
}

/// The canonical form of a typed code, or `None` when it is not one.
/// Dashes and spaces are ignored, case folded, and the look-alikes read as
/// Crockford does: O as 0, I and L as 1.
#[must_use]
pub fn canonical_code(s: &str) -> Option<String> {
    let mut out = String::with_capacity(CODE_LEN);
    for c in s.chars() {
        let c = match c.to_ascii_uppercase() {
            '-' | ' ' => continue,
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        };
        if !c.is_ascii() || !ALPHABET.contains(&(c as u8)) || out.len() == CODE_LEN {
            return None;
        }
        out.push(c);
    }
    (out.len() == CODE_LEN).then_some(out)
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

fn code_mac(key: &[u8], email: &str, code: &str) -> HmacSha256 {
    // Any key length is valid for HMAC; `new_from_slice` cannot fail here.
    let mut m = HmacSha256::new_from_slice(key)
        .unwrap_or_else(|_| unreachable!("HMAC accepts any key length"));
    m.update(email.to_lowercase().as_bytes());
    m.update(b"\0");
    m.update(code.as_bytes());
    m
}

/// MAC of a code, bound to its email (case-folded, as `citext` compares).
#[must_use]
pub fn code_digest(key: &[u8], email: &str, code: &str) -> Vec<u8> {
    code_mac(key, email, code).finalize().into_bytes().to_vec()
}

/// Whether `stored` is the MAC of `code` for `email`, compared in constant time.
#[must_use]
pub fn code_matches(key: &[u8], email: &str, code: &str, stored: &[u8]) -> bool {
    code_mac(key, email, code).verify_slice(stored).is_ok()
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
    fn codes_are_canonical_and_use_the_whole_alphabet() {
        let mut seen = std::collections::HashSet::new();
        for _ in 0..200 {
            let c = new_code().expect("code");
            assert_eq!(canonical_code(&c).as_deref(), Some(c.as_str()), "{c}");
            seen.extend(c.bytes());
        }
        assert_eq!(seen.len(), 32, "every symbol drawn");
    }

    #[test]
    fn display_groups_by_three() {
        assert_eq!(display_code("GBB28EKZ4CU8KHR"), "GBB-28E-KZ4-CU8-KHR");
    }

    #[test]
    fn typed_codes_are_read_leniently_but_exactly() {
        let c = Some("GBB28EKZ4C18KH0".to_owned());
        assert_eq!(canonical_code("GBB-28E-KZ4-C18-KH0"), c);
        assert_eq!(
            canonical_code(" gbb 28e kz4 cl8 kho "),
            c,
            "case, spaces, look-alikes"
        );
        assert_eq!(canonical_code("GBB-28E-KZ4-Ci8-KHo"), c);
        for s in [
            "",
            "GBB-28E-KZ4-C18-KH",   // short
            "GBB-28E-KZ4-C18-KH00", // long
            "GBB-28E-KZ4-CU8-KH0",  // U is not a symbol
            "GBB_28E-KZ4-C18-KH0",  // other separator
            "GBB-28E-KZ4-C18-KH٠",  // non-ASCII digit
        ] {
            assert_eq!(canonical_code(s), None, "{s}");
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
    fn code_mac_binds_key_email_and_code_but_not_email_case() {
        let k = [7u8; 32];
        let d = code_digest(&k, "A@x.org", "GBB28EKZ4C18KH0");
        assert_eq!(d.len(), 32);
        assert!(code_matches(&k, "a@X.ORG", "GBB28EKZ4C18KH0", &d));
        assert!(!code_matches(&k, "b@x.org", "GBB28EKZ4C18KH0", &d));
        assert!(!code_matches(&k, "a@x.org", "GBB28EKZ4C18KH1", &d));
        assert!(
            !code_matches(&[8u8; 32], "a@x.org", "GBB28EKZ4C18KH0", &d),
            "another key"
        );
        assert!(!code_matches(&k, "a@x.org", "GBB28EKZ4C18KH0", &d[..31]));
    }
}
