// SPDX-License-Identifier: GPL-3.0-or-later
//! Read-only lookup of `/userdata/<user id>/<md5>` references in the restored
//! legacy database. Static SQL through `sqlx::query_scalar`: no string-built
//! SQL and no compile-time database (the gate builds offline).

use std::collections::BTreeSet;

use sqlx::postgres::{PgConnectOptions, PgPoolOptions};
use sqlx::{PgPool, Row};

/// Comment set on the scratch database by scripts/legacy-restore.sh.
const SCRATCH_MARK: &str = "mapx legacy scratch";

/// References held by current records: latest view versions and projects.
const CURRENT_REFS: &str = r"
select distinct m[1] || '/' || m[2]
from (
  select v.data::text as t from mx_views_latest v
  union all
  select p::text from mx_projects p
) s,
regexp_matches(s.t, '/userdata/([0-9]+)/([0-9a-f]{32})', 'g') as m";

/// References held by any view version (history included).
const HISTORY_REFS: &str = r"
select distinct m[1] || '/' || m[2]
from mx_views v,
regexp_matches(v.data::text, '/userdata/([0-9]+)/([0-9a-f]{32})', 'g') as m";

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
    let fetch = |sql: &'static str| {
        let pool = pool.clone();
        async move {
            sqlx::query_scalar::<_, String>(sql)
                .fetch_all(&pool)
                .await
                .map(|v| v.into_iter().collect::<BTreeSet<_>>())
                .map_err(|_| DbError("reference query failed"))
        }
    };
    let refs = Refs {
        current: fetch(CURRENT_REFS).await?,
        history: fetch(HISTORY_REFS).await?,
    };
    pool.close().await;
    Ok(refs)
}
