// SPDX-License-Identifier: GPL-3.0-or-later
//! Read-only lookup of `userdata/<user id>/<name>` references in the restored
//! legacy database. Static SQL through `sqlx::query_scalar`: no string-built
//! SQL, no compile-time database (the gate builds offline). SQL only
//! prefilters rows; `link::extract_refs` parses references with a boundary.

use std::collections::BTreeSet;

use futures_util::TryStreamExt;
use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgPool, Row};

use crate::link::extract_refs;

/// Comment set on the scratch database by scripts/legacy-restore.sh.
const SCRATCH_MARK: &str = "mapx legacy scratch";

/// Text of current records (latest view versions, projects) that mention
/// `userdata/` (absolute or relative, e.g. story map `srcset`); references
/// are parsed in Rust (`link::extract_refs`).
const CURRENT_TEXTS: &str = r"
select s.t from (
  select v.data::text as t from mx_views_latest v
  union all
  select p::text from mx_projects p
) s
where strpos(s.t, 'userdata/') > 0";

/// Text of every view version (history included) that mentions `userdata/`.
const HISTORY_TEXTS: &str = r"
select v.data::text from mx_views v
where strpos(v.data::text, 'userdata/') > 0";

/// References found in the legacy database.
#[derive(Debug, Default)]
pub struct Refs {
    pub current: BTreeSet<String>,
    pub history: BTreeSet<String>,
}

/// Database error, path- and value-free.
#[derive(Debug)]
pub struct DbError(pub &'static str);

impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.0)
    }
}

impl std::error::Error for DbError {}

/// Connect read-only and refuse any database not marked as legacy scratch.
///
/// # Errors
/// Returns [`DbError`] when the URL is invalid, the database is unreachable,
/// not marked as scratch, or a query fails.
pub async fn references(url: &str) -> Result<Refs, DbError> {
    let opts: PgConnectOptions = url.parse().map_err(|_| DbError("invalid database url"))?;
    let opts = opts.options([("default_transaction_read_only", "on")]);
    let pool: PgPool = PgPoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .map_err(|_| DbError("database unreachable"))?;
    let mark: Option<String> = sqlx::query(
        "select shobj_description(oid, 'pg_database') from pg_database where datname = current_database()",
    )
    .fetch_one(&pool)
    .await
    .and_then(|row| row.try_get(0))
    .map_err(|_| DbError("cannot read database comment"))?;
    if mark.as_deref() != Some(SCRATCH_MARK) {
        return Err(DbError("database is not marked 'mapx legacy scratch'"));
    }
    let refs = Refs {
        current: collect(&pool, CURRENT_TEXTS).await?,
        history: collect(&pool, HISTORY_TEXTS).await?,
    };
    pool.close().await;
    Ok(refs)
}

/// Stream the texts of `sql` (one text column) and collect their references.
async fn collect(pool: &PgPool, sql: &'static str) -> Result<BTreeSet<String>, DbError> {
    let mut rows = sqlx::query_scalar::<_, String>(sql).fetch(pool);
    let mut out = BTreeSet::new();
    while let Some(text) = rows
        .try_next()
        .await
        .map_err(|_| DbError("reference query failed"))?
    {
        out.extend(extract_refs(&text));
    }
    Ok(out)
}
