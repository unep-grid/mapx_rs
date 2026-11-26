// SPDX-License-Identifier: GPL-3.0-or-later
//! Reconciliation: legacy expectations versus target content, per check.
//!
//! `importer.expected` derives keys and payload digests from the legacy
//! foreign tables in SQL, independently of the Rust normalisation;
//! `importer.actual` projects the target the same way. Their full join gives
//! the differing keys; each must be an accepted exclusion recorded during the
//! load, else it is unexplained and the run fails.

use std::collections::BTreeMap;

use sqlx::PgPool;

use crate::core::Exclusions;
use crate::report::{CheckResult, Report};
use crate::{Error, Step};

/// Split the differing keys of one check into accepted and unexplained.
pub(crate) fn classify(
    chk: &str,
    legacy: i64,
    target: i64,
    diff: &[String],
    exclusions: &Exclusions,
) -> CheckResult {
    let mut reasons: BTreeMap<&'static str, i64> = BTreeMap::new();
    let mut unexplained = 0;
    for key in diff {
        match exclusions.get(&(chk_static(chk), key.clone())) {
            Some(reason) => *reasons.entry(reason).or_default() += 1,
            None => unexplained += 1,
        }
    }
    CheckResult {
        name: chk.to_owned(),
        legacy,
        target,
        excluded: reasons.values().sum(),
        unexplained,
        reasons,
    }
}

/// Exclusion keys use static check names; map a database name onto them.
fn chk_static(chk: &str) -> &'static str {
    CHECKS.iter().find(|c| **c == chk).copied().unwrap_or("")
}

/// Every check of `importer.expected` / `importer.actual`.
pub(crate) const CHECKS: [&str; 21] = [
    "config",
    "countries",
    "gemet_terms",
    "layers",
    "project_contacts",
    "project_external_views",
    "project_members",
    "projects",
    "projects.creator",
    "source_grants",
    "source_versions",
    "source_versions.refs",
    "sources",
    "themes",
    "themes.refs",
    "translations",
    "users",
    "view_grants",
    "view_versions",
    "view_versions.refs",
    "views",
];

/// Reconcile every check and record target fingerprints.
pub(crate) async fn run(
    target: &PgPool,
    exclusions: &Exclusions,
    report: &mut Report,
) -> Result<(), Error> {
    let rows = sqlx::query!(
        r#"select coalesce(l.chk, t.chk) as "chk!",
             count(l.k) as "legacy!", count(t.k) as "target!",
             coalesce(array_agg(coalesce(l.k, t.k)) filter (
               where l.k is null or t.k is null or l.v is distinct from t.v), '{}')
               as "diff!: Vec<String>"
           from importer.expected l
           full join importer.actual t on t.chk = l.chk and t.k = l.k
           group by 1 order by 1"#
    )
    .fetch_all(target)
    .await
    .step("reconcile legacy and target")?;
    let mut seen = Vec::new();
    for r in rows {
        seen.push(r.chk.clone());
        report
            .checks
            .push(classify(&r.chk, r.legacy, r.target, &r.diff, exclusions));
    }
    // A check with no row on either side still reports zero counts.
    for chk in CHECKS {
        if !seen.iter().any(|s| s == chk) {
            report.checks.push(classify(chk, 0, 0, &[], exclusions));
        }
    }
    report.checks.sort_by(|a, b| a.name.cmp(&b.name));

    let digests = sqlx::query!(
        r#"select chk as "chk!",
             md5(string_agg(md5(k || '=' || coalesce(v, '')), '' order by k)) as "digest!"
           from importer.actual group by chk"#
    )
    .fetch_all(target)
    .await
    .step("fingerprint target")?;
    for d in digests {
        report.fingerprint.insert(d.chk, d.digest);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn differences_need_an_exclusion() {
        let mut ex = Exclusions::new();
        ex.insert(("users", "3".into()), "missing email");
        ex.insert(("projects", "3".into()), "other check");
        let diff = vec!["3".to_owned(), "4".to_owned()];
        let r = classify("users", 4, 2, &diff, &ex);
        assert_eq!((r.excluded, r.unexplained), (1, 1));
        assert_eq!(r.reasons.get("missing email"), Some(&1));
        let r = classify("unknown", 1, 1, &diff, &ex);
        assert_eq!(r.unexplained, 2);
    }

    #[test]
    fn check_names_are_sorted_and_unique() {
        assert!(CHECKS.windows(2).all(|w| w[0] < w[1]));
    }
}
