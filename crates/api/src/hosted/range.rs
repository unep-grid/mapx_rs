// SPDX-License-Identifier: GPL-3.0-or-later
//! The `Range` of a read of a hosted file (RFC 9110 §14): one byte range,
//! bounded, so a read never holds more than [`MAX_RANGE`] bytes. Map clients
//! (pmtiles, geotiff) read headers, directories and tiles this way; a whole
//! file is a download, not a map read.

/// Most bytes served by one read.
pub const MAX_RANGE: u64 = 16 * 1024 * 1024;

/// Why a `Range` is not served.
#[derive(Debug, PartialEq, Eq)]
pub enum RangeError {
    /// Absent, several ranges, another unit or malformed: 400 `range_required`.
    Required,
    /// Starts past the file: 416, with the size.
    Unsatisfiable,
    /// Longer than [`MAX_RANGE`]: 416 `range_too_large`.
    TooLarge,
}

/// The inclusive byte range `(first, last)` of `header` in a file of `size`
/// bytes (`bytes=a-b`, `bytes=a-`, `bytes=-n`), the last clipped to the file.
///
/// # Errors
/// What makes it unserved.
pub fn parse(header: Option<&str>, size: u64) -> Result<(u64, u64), RangeError> {
    // The unit is case-insensitive (RFC 9110 §14.1).
    let spec = header
        .map(str::trim)
        .and_then(|h| {
            h.get(..6)
                .filter(|u| u.eq_ignore_ascii_case("bytes="))
                .map(|_| &h[6..])
        })
        .filter(|s| !s.contains(','))
        .ok_or(RangeError::Required)?;
    let (a, b) = spec.trim().split_once('-').ok_or(RangeError::Required)?;
    let num = |s: &str| {
        (!s.is_empty() && s.bytes().all(|c| c.is_ascii_digit()))
            .then(|| s.parse::<u64>().ok())
            .flatten()
    };
    let (first, last) = match (a.is_empty(), b.is_empty()) {
        // The last n bytes.
        (true, false) => {
            let n = num(b).ok_or(RangeError::Required)?;
            if n == 0 || size == 0 {
                return Err(RangeError::Unsatisfiable);
            }
            (size.saturating_sub(n), size - 1)
        }
        (false, true) => (num(a).ok_or(RangeError::Required)?, u64::MAX),
        (false, false) => {
            let (first, last) = (
                num(a).ok_or(RangeError::Required)?,
                num(b).ok_or(RangeError::Required)?,
            );
            if last < first {
                return Err(RangeError::Required);
            }
            (first, last)
        }
        (true, true) => return Err(RangeError::Required),
    };
    if first >= size {
        return Err(RangeError::Unsatisfiable);
    }
    let last = last.min(size - 1);
    if last - first + 1 > MAX_RANGE {
        return Err(RangeError::TooLarge);
    }
    Ok((first, last))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_three_forms_clipped_to_the_file() {
        assert_eq!(parse(Some("bytes=0-126"), 1000), Ok((0, 126)));
        assert_eq!(parse(Some("bytes=900-"), 1000), Ok((900, 999)));
        assert_eq!(parse(Some("bytes=-100"), 1000), Ok((900, 999)));
        assert_eq!(parse(Some("bytes=-5000"), 1000), Ok((0, 999)));
        assert_eq!(parse(Some("bytes=990-2000"), 1000), Ok((990, 999)));
        assert_eq!(parse(Some("Bytes=0-9"), 1000), Ok((0, 9)));
    }

    #[test]
    fn needs_one_well_formed_byte_range() {
        for h in [
            None,
            Some(""),
            Some("bytes=0-1,4-5"),
            Some("items=0-1"),
            Some("bytes=-"),
            Some("bytes=5-1"),
            Some("bytes=a-1"),
            Some("bytes=+1-2"),
        ] {
            assert_eq!(parse(h, 1000), Err(RangeError::Required), "{h:?}");
        }
    }

    #[test]
    fn refuses_a_start_past_the_file_and_long_reads() {
        assert_eq!(
            parse(Some("bytes=1000-"), 1000),
            Err(RangeError::Unsatisfiable)
        );
        assert_eq!(
            parse(Some("bytes=-0"), 1000),
            Err(RangeError::Unsatisfiable)
        );
        assert_eq!(parse(Some("bytes=0-"), 0), Err(RangeError::Unsatisfiable));
        let big = 64 * 1024 * 1024;
        assert_eq!(parse(Some("bytes=0-"), big), Err(RangeError::TooLarge));
        assert_eq!(
            parse(Some(&format!("bytes=0-{}", MAX_RANGE - 1)), big),
            Ok((0, MAX_RANGE - 1))
        );
    }
}
