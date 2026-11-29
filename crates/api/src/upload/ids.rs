// SPDX-License-Identifier: GPL-3.0-or-later
//! Random ids of uploads and of what they make, in the legacy shapes.

use std::fmt::Write as _;

const LOWER: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
const UPPER: &[u8; 36] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/// `n` characters of `alphabet` (36), without bias.
fn pick(alphabet: &[u8; 36], n: usize) -> Result<String, getrandom::Error> {
    let mut out = String::with_capacity(n);
    while out.len() < n {
        let mut b = [0u8; 32];
        getrandom::fill(&mut b)?;
        // 252 = 7 × 36.
        for byte in b.into_iter().filter(|b| *b < 252) {
            if out.len() == n {
                break;
            }
            out.push(char::from(alphabet[usize::from(byte % 36)]));
        }
    }
    Ok(out)
}

fn groups(
    alphabet: &[u8; 36],
    prefix: &str,
    sep: char,
    n: usize,
) -> Result<String, getrandom::Error> {
    let chars = pick(alphabet, n * 5)?;
    let mut id = String::from(prefix);
    for (i, c) in chars.chars().enumerate() {
        if i % 5 == 0 {
            id.push(sep);
        }
        id.push(c);
    }
    Ok(id)
}

/// An upload id: 32 hex digits.
///
/// # Errors
/// No randomness.
pub fn upload_id() -> Result<String, getrandom::Error> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b)?;
    Ok(b.iter().fold(String::with_capacity(32), |mut s, x| {
        let _ = write!(s, "{x:02x}");
        s
    }))
}

/// A source id as legacy: `mx` and five groups of five, lower case.
///
/// # Errors
/// No randomness.
pub fn source_id() -> Result<String, getrandom::Error> {
    groups(LOWER, "mx", '_', 5)
}

/// A view id as legacy: `MX` and three groups of five, upper case.
///
/// # Errors
/// No randomness.
pub fn view_id() -> Result<String, getrandom::Error> {
    groups(UPPER, "MX", '-', 3)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_have_the_legacy_shapes() {
        let u = upload_id().expect("id");
        assert!(
            u.len() == 32
                && u.chars()
                    .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        );
        let s = source_id().expect("id");
        let parts: Vec<&str> = s.split('_').collect();
        assert_eq!(parts[0], "mx");
        assert!(parts.len() == 6 && parts[1..].iter().all(|p| p.len() == 5));
        assert!(
            s.chars()
                .all(|c| c == '_' || c.is_ascii_lowercase() || c.is_ascii_digit())
        );
        let v = view_id().expect("id");
        assert_eq!(v.len(), "MX-XXXXX-XXXXX-XXXXX".len());
        assert!(
            v.starts_with("MX-")
                && v.chars()
                    .all(|c| c == '-' || c.is_ascii_uppercase() || c.is_ascii_digit())
        );
        assert_ne!(source_id().expect("id"), s);
    }
}
