// SPDX-License-Identifier: GPL-3.0-or-later
//! Validation report: counts and verdicts only, never values or keys.

use std::collections::BTreeMap;
use std::fmt;

use serde_json::{Value, json};

/// Reconciliation of one check (see `crate::reconcile`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckResult {
    /// Check name (target table, or table plus aspect).
    pub name: String,
    /// Keys expected from the legacy database.
    pub legacy: i64,
    /// Keys found in the target.
    pub target: i64,
    /// Differing keys explained by an accepted exclusion.
    pub excluded: i64,
    /// Differing keys without explanation: validation failures.
    pub unexplained: i64,
    /// Excluded keys per reason.
    pub reasons: BTreeMap<&'static str, i64>,
}

/// Summary of the data layers copy.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Layers {
    /// Legacy data tables to copy (a current source with a table of its name).
    pub legacy_tables: i64,
    /// Tables copied into `layers`.
    pub copied_tables: i64,
    /// Total legacy rows.
    pub rows_legacy: i64,
    /// Total copied rows.
    pub rows_new: i64,
    /// Tables whose row count or bucketed row digests differ.
    pub mismatched_tables: i64,
    /// Tables whose digests were not computed.
    pub unchecked_tables: i64,
    /// Tables with a geometry column in SRID 0 (copied, not transformed).
    pub srid0_tables: i64,
    /// Tables with a geometry SRID other than 4326 or 0.
    pub other_srid_tables: i64,
    /// Tables without geometry column.
    pub no_geometry_tables: i64,
    /// Tables without a single-column primary key.
    pub no_primary_key_tables: i64,
    /// Vector or tabular sources without a data table.
    pub sources_without_table: i64,
    /// Join sources backed by a legacy DB view (not copied).
    pub view_backed_sources: i64,
    /// Public tables that are neither core tables nor current source data.
    pub unknown_tables: i64,
    /// Source ids not usable as a table name.
    pub invalid_names: i64,
    /// Stale tables dropped from `layers`.
    pub pruned_tables: i64,
}

/// Full import report.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Report {
    /// Reconciliation checks, sorted by name.
    pub checks: Vec<CheckResult>,
    /// Data layers copy.
    pub layers: Layers,
    /// Legacy tables not imported, with their row counts.
    pub skipped_tables: Vec<(&'static str, i64)>,
    /// Issue counters: dangling references, invalid values, normalisations.
    pub issues: BTreeMap<&'static str, i64>,
    /// Target content digests per check, for idempotency (never printed).
    pub fingerprint: BTreeMap<String, String>,
}

impl Report {
    /// Add `n` to an issue counter (zero counts are not recorded).
    pub fn issue(&mut self, key: &'static str, n: usize) {
        if n > 0 {
            *self.issues.entry(key).or_default() += i64::try_from(n).unwrap_or(i64::MAX);
        }
    }

    /// Number of failed validations: checks with unexplained differences,
    /// mismatched layers, and a layer copy that did not cover every table.
    #[must_use]
    pub fn failures(&self) -> i64 {
        let checks = self.checks.iter().filter(|c| c.unexplained > 0).count();
        let incomplete = i64::from(self.layers.copied_tables != self.layers.legacy_tables);
        i64::try_from(checks).unwrap_or(i64::MAX) + self.layers.mismatched_tables + incomplete
    }

    /// Process exit code: 0 when every check reconciles, else 1.
    #[must_use]
    pub fn exit_code(&self) -> i32 {
        i32::from(self.failures() > 0)
    }

    /// Counts for the `importer.import_runs` record.
    #[must_use]
    pub fn summary(&self) -> Value {
        let checks: serde_json::Map<String, Value> = self
            .checks
            .iter()
            .map(|c| {
                (
                    c.name.clone(),
                    json!({"legacy": c.legacy, "target": c.target,
                           "excluded": c.excluded, "unexplained": c.unexplained}),
                )
            })
            .collect();
        let l = &self.layers;
        json!({
            "checks": checks,
            "layers": {"legacy_tables": l.legacy_tables, "copied_tables": l.copied_tables,
                       "rows_legacy": l.rows_legacy, "rows_new": l.rows_new,
                       "mismatched_tables": l.mismatched_tables},
            "issues": self.issues,
        })
    }
}

impl fmt::Display for Report {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for c in &self.checks {
            writeln!(
                f,
                "{:<24} legacy={} target={} excluded={} unexplained={}",
                c.name, c.legacy, c.target, c.excluded, c.unexplained
            )?;
        }
        let l = &self.layers;
        writeln!(
            f,
            "{:<24} tables={}/{} rows={}/{} mismatched={} unchecked={}",
            "layers.copy",
            l.copied_tables,
            l.legacy_tables,
            l.rows_new,
            l.rows_legacy,
            l.mismatched_tables,
            l.unchecked_tables
        )?;
        writeln!(
            f,
            "{:<24} srid0={} other_srid={} no_geometry={} no_primary_key={}",
            "layers.geometry",
            l.srid0_tables,
            l.other_srid_tables,
            l.no_geometry_tables,
            l.no_primary_key_tables
        )?;
        writeln!(
            f,
            "{:<24} sources_without_table={} view_backed_sources={} unknown_tables={} \
             invalid_names={} pruned={}",
            "layers.sources",
            l.sources_without_table,
            l.view_backed_sources,
            l.unknown_tables,
            l.invalid_names,
            l.pruned_tables
        )?;
        for (name, rows) in &self.skipped_tables {
            writeln!(f, "{name:<24} not imported, legacy rows={rows}")?;
        }
        for c in &self.checks {
            for (reason, n) in &c.reasons {
                writeln!(f, "exclusion {}: {reason}={n}", c.name)?;
            }
        }
        for (key, n) in &self.issues {
            writeln!(f, "issue {key}={n}")?;
        }
        write!(f, "failures={}", self.failures())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(unexplained: i64) -> CheckResult {
        CheckResult {
            name: "users".into(),
            legacy: 2,
            target: 2,
            excluded: 0,
            unexplained,
            reasons: BTreeMap::new(),
        }
    }

    #[test]
    fn exit_code_reflects_unexplained_differences() {
        let mut r = Report::default();
        r.checks.push(check(0));
        r.issue("dangling", 3);
        r.issue("none", 0);
        assert_eq!(r.exit_code(), 0);
        assert_eq!(r.issues.len(), 1);
        r.checks[0].unexplained = 1;
        assert_eq!(r.exit_code(), 1);
        r.checks[0].unexplained = 0;
        r.layers.mismatched_tables = 1;
        assert_eq!(r.failures(), 1);
        r.layers.mismatched_tables = 0;
        r.layers.legacy_tables = 2;
        r.layers.copied_tables = 1;
        assert_eq!(r.failures(), 1);
    }

    #[test]
    fn display_prints_counts_only() {
        let mut r = Report::default();
        let mut c = check(0);
        c.reasons.insert("dangling user reference", 2);
        r.checks.push(c);
        r.fingerprint.insert("users".into(), "f00dfeed".into());
        let s = r.to_string();
        assert!(s.contains("exclusion users: dangling user reference=2"));
        assert!(s.ends_with("failures=0"));
        assert!(!s.contains("f00dfeed"));
        assert_eq!(r.summary()["checks"]["users"]["legacy"], json!(2));
    }
}
