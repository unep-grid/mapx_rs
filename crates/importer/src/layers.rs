// SPDX-License-Identifier: GPL-3.0-or-later
//! Data layers: one legacy table per source, copied into the `layers` schema.
//!
//! Table names are dynamic, so the copy runs server-side in
//! `importer.copy_layer()` (identifiers quoted with `format(%I)`, checked
//! against the catalog). Rust only lists the legacy catalog with typed
//! queries and decides which tables to copy.

use std::collections::{BTreeMap, HashSet};

use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::core::{ItemRow, Loaded};
use crate::report::Report;
use crate::{Error, Step};

/// Legacy core tables, never copied as layers.
const CORE_TABLES: [&str; 15] = [
    "mx_sources",
    "mx_views",
    "mx_projects",
    "mx_users",
    "mx_themes",
    "mx_config",
    "mx_dict_translate",
    "mx_countries",
    "mx_gemet",
    "mx_patches",
    "mx_views_tiles_check",
    "mx_logs",
    "mx_ip",
    "mx_pycsw_records",
    "spatial_ref_sys",
];

/// One relation of the legacy `public` schema.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Relation {
    pub(crate) name: String,
    /// `r` table, `v` view, `m` materialised view.
    pub(crate) kind: String,
    /// Single-column primary key, if any.
    pub(crate) pk: Option<String>,
    /// Distinct SRIDs of its geometry columns.
    pub(crate) srids: Vec<i32>,
}

/// What to do with the legacy relations, given the sources.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Plan {
    pub(crate) copy: Vec<Relation>,
    pub(crate) sources_without_table: usize,
    pub(crate) view_backed_sources: usize,
    pub(crate) unknown_tables: usize,
    pub(crate) invalid_names: usize,
    /// Legacy data tables deliberately not copied, with the reason.
    pub(crate) excluded: Vec<(String, &'static str)>,
}

const INVALID_NAME: &str = "source id not usable as a table name";
const NO_SUPPORTED_VERSION: &str = "source without a supported version";

/// A name usable as a layer table (same rule as `importer.copy_layer`).
pub(crate) fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 63
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// Match legacy relations with sources.
pub(crate) fn plan(
    relations: Vec<Relation>,
    sources: &[ItemRow],
    legacy_ids: &HashSet<String>,
) -> Plan {
    let mut out = Plan::default();
    let by_name: BTreeMap<&str, &ItemRow> = sources.iter().map(|s| (s.id.as_str(), s)).collect();
    let mut found = HashSet::new();
    for rel in relations {
        if CORE_TABLES.contains(&rel.name.as_str()) {
            continue;
        }
        let Some(source) = by_name.get(rel.name.as_str()) else {
            if rel.kind == "r" {
                out.unknown_tables += 1;
                if legacy_ids.contains(&rel.name) {
                    out.excluded.push((rel.name, NO_SUPPORTED_VERSION));
                }
            }
            continue;
        };
        found.insert(source.id.clone());
        if rel.kind != "r" {
            out.view_backed_sources += 1;
        } else if !valid_name(&rel.name) {
            out.invalid_names += 1;
            out.excluded.push((rel.name, INVALID_NAME));
        } else {
            out.copy.push(rel);
        }
    }
    out.sources_without_table = sources
        .iter()
        .filter(|s| matches!(s.kind.as_str(), "vector" | "tabular") && !found.contains(&s.id))
        .count();
    out
}

fn count(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}

/// Copy every legacy data table, then drop stale ones.
pub(crate) async fn copy(
    legacy: &PgPool,
    target: &PgPool,
    loaded: &mut Loaded,
    verify: bool,
    report: &mut Report,
) -> Result<(), Error> {
    let rows = sqlx::query!(
        r#"select c.relname::text as "name!", c.relkind::text as "kind!",
             (select a.attname::text from pg_index i
                join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
              where i.indrelid = c.oid and i.indisprimary and i.indnatts = 1) as pk,
             array(select distinct g.srid from geometry_columns g
                   where g.f_table_schema = 'public' and g.f_table_name = c.relname
                   order by g.srid) as "srids!"
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
           order by c.relname"#
    )
    .fetch_all(legacy)
    .await
    .step("list legacy relations")?;
    let relations = rows
        .into_iter()
        .map(|r| Relation {
            name: r.name,
            kind: r.kind,
            pk: r.pk,
            srids: r.srids,
        })
        .collect();
    let plan = plan(relations, &loaded.sources, &loaded.legacy_source_ids);
    for (name, reason) in &plan.excluded {
        loaded.exclusions.insert(("layers", name.clone()), reason);
    }

    let l = &mut report.layers;
    l.legacy_tables = count(plan.copy.len());
    l.sources_without_table = count(plan.sources_without_table);
    l.view_backed_sources = count(plan.view_backed_sources);
    l.unknown_tables = count(plan.unknown_tables);
    l.invalid_names = count(plan.invalid_names);

    let mut fingerprint = Sha256::new();
    for rel in &plan.copy {
        let l = &mut report.layers;
        if rel.srids.is_empty() {
            l.no_geometry_tables += 1;
        }
        if rel.srids.contains(&0) {
            l.srid0_tables += 1;
        }
        if rel.srids.iter().any(|s| *s != 0 && *s != 4326) {
            l.other_srid_tables += 1;
        }
        if rel.pk.is_none() {
            l.no_primary_key_tables += 1;
        }
        let r = sqlx::query!(
            "select rows_legacy, rows_new, buckets_mismatched, digest_new \
             from importer.copy_layer($1, $2, $3)",
            rel.name,
            rel.pk,
            verify,
        )
        .fetch_one(target)
        .await
        .step("copy layer")?;
        l.copied_tables += 1;
        let (legacy_rows, new_rows) = (r.rows_legacy.unwrap_or(-1), r.rows_new.unwrap_or(-2));
        l.rows_legacy += legacy_rows.max(0);
        l.rows_new += new_rows.max(0);
        if verify {
            if legacy_rows != new_rows || r.buckets_mismatched != Some(0) {
                l.mismatched_tables += 1;
            }
            fingerprint.update(rel.name.as_bytes());
            fingerprint.update([0]);
            fingerprint.update(r.digest_new.unwrap_or_default().as_bytes());
            fingerprint.update([0]);
        } else {
            l.unchecked_tables += 1;
            if legacy_rows != new_rows {
                l.mismatched_tables += 1;
            }
        }
    }
    if verify {
        report.fingerprint.insert(
            "layers.rows".to_owned(),
            format!("{:x}", fingerprint.finalize()),
        );
    }

    let keep: Vec<String> = plan.copy.iter().map(|r| r.name.clone()).collect();
    let pruned = sqlx::query_scalar!("select importer.prune_layers($1) as \"n!\"", &keep)
        .fetch_one(target)
        .await
        .step("prune stale layers")?;
    report.layers.pruned_tables = i64::from(pruned);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rel(name: &str, kind: &str) -> Relation {
        Relation {
            name: name.into(),
            kind: kind.into(),
            pk: Some("gid".into()),
            srids: vec![4326],
        }
    }

    fn source(id: &str, kind: &str) -> ItemRow {
        ItemRow {
            id: id.into(),
            kind: kind.into(),
        }
    }

    #[test]
    fn valid_names_are_lower_snake_case() {
        assert!(valid_name("mx_vector_ab12"));
        assert!(!valid_name("MX_vector"));
        assert!(!valid_name("a-b"));
        assert!(!valid_name(""));
        assert!(!valid_name(&"a".repeat(64)));
    }

    #[test]
    fn plan_matches_tables_with_sources() {
        let relations = vec![
            rel("mx_users", "r"),
            rel("mx_a", "r"),
            rel("mx_b", "v"),
            rel("mx_orphan_table", "r"),
            rel("Mx_C", "r"),
        ];
        let sources = vec![
            source("mx_a", "vector"),
            source("mx_b", "join"),
            source("mx_missing", "vector"),
            source("mx_ext", "external"),
            source("Mx_C", "tabular"),
        ];
        let legacy_ids: HashSet<String> = ["mx_orphan_table".to_owned()].into();
        let p = plan(relations, &sources, &legacy_ids);
        assert_eq!(p.copy, vec![rel("mx_a", "r")]);
        assert_eq!(p.view_backed_sources, 1);
        assert_eq!(p.unknown_tables, 1);
        assert_eq!(p.invalid_names, 1);
        assert_eq!(p.sources_without_table, 1);
        assert_eq!(
            p.excluded,
            vec![
                ("mx_orphan_table".to_owned(), NO_SUPPORTED_VERSION),
                ("Mx_C".to_owned(), INVALID_NAME)
            ]
        );
    }
}
