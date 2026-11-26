// SPDX-License-Identifier: GPL-3.0-or-later
//! Link report: legacy files against references held by legacy records.
//!
//! A reference is `<user id>/<md5>` taken from a `/userdata/<user id>/<md5>`
//! URL inside a record. Counts only: names are never reported.

use std::collections::BTreeSet;

const MARKER: &str = "/userdata/";

/// Characters that can continue a file name: a reference must not be followed
/// by one, so `.../<md5>` matches but `.../<md5>x` or `.../<md5>.png` does not.
fn continues_name(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')
}

/// References `<user id>/<md5>` in `text`: `/userdata/`, 1 to 18 digits, `/`,
/// 32 lowercase hex digits, then the end of the text or a character that
/// cannot continue a file name (`?`, `#`, `/`, a quote, a backslash, space…).
pub fn extract_refs(text: &str) -> impl Iterator<Item = String> + '_ {
    text.match_indices(MARKER).filter_map(move |(i, _)| {
        let rest = text.get(i + MARKER.len()..)?.as_bytes();
        let digits = rest.iter().take_while(|b| b.is_ascii_digit()).count();
        if digits == 0 || digits > 18 || rest.get(digits) != Some(&b'/') {
            return None;
        }
        let hash = rest.get(digits + 1..digits + 33)?;
        if !hash.iter().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
            return None;
        }
        if rest.get(digits + 33).is_some_and(|&b| continues_name(b)) {
            return None;
        }
        let r = std::str::from_utf8(rest.get(..digits + 33)?).ok()?;
        Some(r.to_owned())
    })
}

/// Counts of the link report.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct LinkReport {
    /// Files referenced by a current record (latest view versions, projects).
    pub linked: usize,
    /// Files referenced only by older view versions.
    pub history_only: usize,
    /// Files referenced by no record.
    pub orphans: usize,
    /// Files whose path does not follow the legacy layout (cannot be referenced).
    pub nonstandard: usize,
    /// Distinct current references with no file.
    pub dangling: usize,
    /// Distinct current references.
    pub references: usize,
}

/// Build the report. `files` holds the legacy reference of every file in the
/// legacy layout, `nonstandard` the count of other files; `current` and
/// `history` the distinct references found in current and all records.
#[must_use]
pub fn report(
    files: &BTreeSet<String>,
    nonstandard: usize,
    current: &BTreeSet<String>,
    history: &BTreeSet<String>,
) -> LinkReport {
    let mut r = LinkReport {
        nonstandard,
        references: current.len(),
        ..LinkReport::default()
    };
    for f in files {
        if current.contains(f) {
            r.linked += 1;
        } else if history.contains(f) {
            r.history_only += 1;
        } else {
            r.orphans += 1;
        }
    }
    r.dangling = current.difference(files).count();
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(items: &[&str]) -> BTreeSet<String> {
        items.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn counts_linked_history_orphans_dangling() {
        let files = set(&["1/a", "1/b", "1/c", "2/d"]);
        let current = set(&["1/a", "3/x", "3/y"]);
        let history = set(&["1/a", "1/b", "3/x"]);
        let r = report(&files, 2, &current, &history);
        assert_eq!(
            r,
            LinkReport {
                linked: 1,
                history_only: 1,
                orphans: 2,
                nonstandard: 2,
                dangling: 2,
                references: 3,
            }
        );
    }

    const H: &str = "0123456789abcdef0123456789abcdef";

    fn refs(text: &str) -> Vec<String> {
        extract_refs(text).collect()
    }

    #[test]
    fn extracts_exact_path_query_and_fragment() {
        let want = vec![format!("98/{H}")];
        assert_eq!(refs(&format!("/userdata/98/{H}")), want);
        assert_eq!(refs(&format!("https://x.org/userdata/98/{H}?w=200")), want);
        assert_eq!(refs(&format!("/userdata/98/{H}#top")), want);
        assert_eq!(refs(&format!("/userdata/98/{H}/")), want);
        assert_eq!(
            refs(&format!(r#"{{"src":"<img src=\\"/userdata/98/{H}\\">"}}"#)),
            want
        );
        assert_eq!(
            refs(&format!("a /userdata/1/{H} b /userdata/2/{H}\"")).len(),
            2
        );
    }

    #[test]
    fn rejects_longer_names_and_bad_shapes() {
        assert!(refs(&format!("/userdata/98/{H}0")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}.png")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}_x")).is_empty());
        assert!(refs(&format!("/userdata/98/{}", H.to_uppercase())).is_empty());
        assert!(refs(&format!("/userdata/x/{H}")).is_empty());
        assert!(refs(&format!("/userdata//{H}")).is_empty());
        assert!(refs("/userdata/98/0123").is_empty());
        assert!(refs(&format!("/userdata/1234567890123456789/{H}")).is_empty());
    }

    #[test]
    fn empty_inputs() {
        let e = BTreeSet::new();
        assert_eq!(report(&e, 0, &e, &e), LinkReport::default());
    }
}
