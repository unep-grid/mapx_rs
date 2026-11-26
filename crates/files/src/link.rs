// SPDX-License-Identifier: GPL-3.0-or-later
//! Link report: legacy files against references held by legacy records.
//!
//! A reference is `<user id>/<name>` taken from a `userdata/<user id>/<name>`
//! URL inside a record, absolute (`/userdata/…`) or relative (story map
//! `srcset="userdata/…"`). `<name>` is a content md5, or an image variant
//! `<md5>@<size>.<ext>` (`@sm.jpg`, `@md.jpg`, `@lg.jpg`; see
//! `key::legacy_name_len`). Counts only: names are never reported.

use std::collections::BTreeSet;

use crate::key::legacy_name_len;

const MARKER: &str = "userdata/";

/// Characters that can continue a file name: a reference must not be followed
/// by one, so `.../<md5>` matches but `.../<md5>x` or `.../<md5>.png` does not.
fn continues_name(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-' | b'@')
}

/// References `<user id>/<name>` in `text`: `userdata/` not preceded by a
/// name character, 1 to 18 digits, `/`, a legacy name, then the end of the
/// text or a character that cannot continue a file name (`?`, `#`, `/`, a
/// quote, a backslash, space…).
pub fn extract_refs(text: &str) -> impl Iterator<Item = String> + '_ {
    text.match_indices(MARKER).filter_map(move |(i, _)| {
        if i > 0
            && text
                .as_bytes()
                .get(i - 1)
                .is_some_and(|&b| continues_name(b))
        {
            return None;
        }
        let rest = text.get(i + MARKER.len()..)?.as_bytes();
        let digits = rest.iter().take_while(|b| b.is_ascii_digit()).count();
        if digits == 0 || digits > 18 || rest.get(digits) != Some(&b'/') {
            return None;
        }
        let name = legacy_name_len(rest.get(digits + 1..)?)?;
        let end = digits + 1 + name;
        if rest.get(end).is_some_and(|&b| continues_name(b)) {
            return None;
        }
        let r = std::str::from_utf8(rest.get(..end)?).ok()?;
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
    fn extracts_relative_srcset_and_image_variants() {
        let text = format!(
            r#"<img src=\"userdata/91/{H}@sm.jpg\" srcset=\"userdata/91/{H}@sm.jpg 400w, userdata/91/{H}@md.jpg 800w, userdata/91/{H}@lg.jpg 1200w\">"#
        );
        let got: BTreeSet<String> = extract_refs(&text).collect();
        assert_eq!(
            got,
            set(&[
                &format!("91/{H}@lg.jpg"),
                &format!("91/{H}@md.jpg"),
                &format!("91/{H}@sm.jpg"),
            ])
        );
        assert_eq!(
            refs(&format!("/userdata/98/{H}@lg.jpg?x=1")),
            vec![format!("98/{H}@lg.jpg")]
        );
    }

    #[test]
    fn rejects_bad_variants_and_glued_markers() {
        assert!(refs(&format!("xuserdata/98/{H}")).is_empty());
        assert!(refs(&format!("my_userdata/98/{H}")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}@")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}@sm")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}@SM.jpg")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}@sm.jpg.bak")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}@sm.jpg@x")).is_empty());
        assert!(refs(&format!("/userdata/98/{H}@toolongsize.jpg")).is_empty());
    }

    #[test]
    fn empty_inputs() {
        let e = BTreeSet::new();
        assert_eq!(report(&e, 0, &e, &e), LinkReport::default());
    }
}
