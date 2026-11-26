// SPDX-License-Identifier: GPL-3.0-or-later
//! Validation report: counts and checksum verdicts only, never values.

use std::collections::BTreeMap;
use std::fmt;

use serde::Serialize;
use sha2::{Digest, Sha256};

/// SHA-256 of a canonical JSON serialisation of `rows` (sorted by the caller).
#[must_use]
pub fn digest<T: Serialize>(rows: &[T]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    for row in rows {
        // Serialising plain structs and JSON values cannot fail.
        let bytes = serde_json::to_vec(row).unwrap_or_default();
        hasher.update(bytes.len().to_le_bytes());
        hasher.update(&bytes);
    }
    hasher.finalize().into()
}

/// Checksum verdict of one entity.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Check {
    /// Legacy (normalised) and target content are identical.
    Ok,
    /// Content differs.
    Mismatch,
    /// Not computed (`--no-verify`).
    Skipped,
}

impl Check {
    /// Compare two digests.
    #[must_use]
    pub fn compare(legacy: [u8; 32], target: [u8; 32]) -> Self {
        if legacy == target {
            Self::Ok
        } else {
            Self::Mismatch
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Mismatch => "MISMATCH",
            Self::Skipped => "skipped",
        }
    }
}

/// One imported entity (target table).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entity {
    /// Target table name.
    pub name: &'static str,
    /// Rows expected from the legacy database after normalisation.
    pub expected: i64,
    /// Rows found in the target table.
    pub imported: i64,
    /// Legacy rows or elements left out (invalid or dangling).
    pub skipped: i64,
    /// Checksum verdict.
    pub check: Check,
}

/// Summary of the data layers copy.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Layers {
    /// Legacy data tables (a source with a table of the same name).
    pub legacy_tables: i64,
    /// Tables copied into `layers`.
    pub copied_tables: i64,
    /// Total legacy rows.
    pub rows_legacy: i64,
    /// Total copied rows.
    pub rows_new: i64,
    /// Tables whose count or checksum differs.
    pub mismatched_tables: i64,
    /// Tables whose checksum was not computed.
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
    /// Public tables that are neither core tables nor source data.
    pub unknown_tables: i64,
    /// Source ids not usable as a table name.
    pub invalid_names: i64,
    /// Stale tables dropped from `layers`.
    pub pruned_tables: i64,
}

/// Full import report.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Report {
    /// Imported entities, in import order.
    pub entities: Vec<Entity>,
    /// Data layers copy.
    pub layers: Layers,
    /// Legacy tables not imported, with their row counts.
    pub skipped_tables: Vec<(&'static str, i64)>,
    /// Issue counters: dangling references, invalid values, normalisations.
    pub issues: BTreeMap<&'static str, i64>,
    /// Target content digests, for idempotency checks (never printed).
    pub fingerprint: BTreeMap<String, [u8; 32]>,
}

impl Report {
    /// Add `n` to an issue counter (zero counts are not recorded).
    pub fn issue(&mut self, key: &'static str, n: usize) {
        if n > 0 {
            *self.issues.entry(key).or_default() += i64::try_from(n).unwrap_or(i64::MAX);
        }
    }

    /// Number of failed validations (count or checksum mismatches).
    #[must_use]
    pub fn failures(&self) -> i64 {
        let entities = self
            .entities
            .iter()
            .filter(|e| e.expected != e.imported || e.check == Check::Mismatch)
            .count();
        i64::try_from(entities).unwrap_or(i64::MAX) + self.layers.mismatched_tables
    }

    /// Process exit code: 0 when every count and checksum matches, else 1.
    #[must_use]
    pub fn exit_code(&self) -> i32 {
        i32::from(self.failures() > 0)
    }
}

impl fmt::Display for Report {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for e in &self.entities {
            writeln!(
                f,
                "{:<24} expected={} imported={} skipped={} checksum={}",
                e.name,
                e.expected,
                e.imported,
                e.skipped,
                e.check.as_str()
            )?;
        }
        let l = &self.layers;
        writeln!(
            f,
            "{:<24} tables={}/{} rows={}/{} mismatched={} unchecked={}",
            "layers",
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
            "{:<24} sources_without_table={} view_backed_sources={} unknown_tables={} invalid_names={} pruned={}",
            "layers.sources",
            l.sources_without_table,
            l.view_backed_sources,
            l.unknown_tables,
            l.invalid_names,
            l.pruned_tables
        )?;
        for (name, rows) in &self.skipped_tables {
            writeln!(
                f,
                "{:<24} not imported, legacy rows={rows}",
                format!("{name}")
            )?;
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

    #[test]
    fn digest_depends_on_content_and_order() {
        let a = digest(&["x", "y"]);
        assert_eq!(a, digest(&["x", "y"]));
        assert_ne!(a, digest(&["y", "x"]));
        assert_ne!(digest(&["xy"]), digest(&["x", "y"]));
    }

    #[test]
    fn exit_code_reflects_mismatches() {
        let mut r = Report::default();
        r.entities.push(Entity {
            name: "users",
            expected: 2,
            imported: 2,
            skipped: 0,
            check: Check::Ok,
        });
        r.issue("dangling", 3);
        r.issue("none", 0);
        assert_eq!(r.exit_code(), 0);
        assert_eq!(r.issues.len(), 1);
        r.entities[0].check = Check::Mismatch;
        assert_eq!(r.exit_code(), 1);
        r.entities[0].check = Check::Ok;
        r.layers.mismatched_tables = 1;
        assert_eq!(r.failures(), 1);
    }

    #[test]
    fn display_prints_counts_only() {
        let mut r = Report::default();
        r.entities.push(Entity {
            name: "users",
            expected: 1,
            imported: 1,
            skipped: 0,
            check: Check::Ok,
        });
        r.fingerprint.insert("users".into(), [7; 32]);
        let s = r.to_string();
        assert!(s.contains("users"));
        assert!(s.ends_with("failures=0"));
        assert!(!s.contains("0707"));
    }
}
