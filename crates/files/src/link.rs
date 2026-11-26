// SPDX-License-Identifier: GPL-3.0-or-later
//! Link report: legacy files against references held by legacy records.
//!
//! A reference is `<user id>/<md5>` taken from a `/userdata/<user id>/<md5>`
//! URL inside a record. Counts only: names are never reported.

use std::collections::BTreeSet;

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

    #[test]
    fn empty_inputs() {
        let e = BTreeSet::new();
        assert_eq!(report(&e, 0, &e, &e), LinkReport::default());
    }
}
