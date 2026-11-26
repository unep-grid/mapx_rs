// SPDX-License-Identifier: GPL-3.0-or-later
//! Importer of legacy MapX databases into the MapX 2.0 schema.
//!
//! The target schema comes from the sqlx migrations of `mapx-core`; the
//! importer adds its own bridge (`crates/importer/migrations`): a
//! `postgres_fdw` server to the legacy database and typed foreign tables.
//! Every legacy read is a typed sqlx query against those foreign tables, in
//! the same transaction as the writes.
//!
//! Idempotency: the core tables are truncated and reloaded inside one
//! transaction; each data layer is dropped and copied again in its own
//! transaction, and stale layers are pruned. Running twice yields the same
//! state (docs/schema.md).

use std::fmt;

use sqlx::migrate::Migrator;
use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions};

pub mod conn;
mod core;
mod layers;
pub mod normalise;
pub mod report;

pub use conn::{DbUrl, FdwTarget};
pub use report::Report;

/// Importer error. Messages never carry data values.
#[derive(Debug)]
pub enum Error {
    /// Invalid settings.
    Config(String),
    /// Refused for safety (wrong database, concurrent run).
    Refused(String),
    /// Database error, with the step it happened in.
    Db(&'static str, sqlx::Error),
    /// Migration error.
    Migrate(sqlx::migrate::MigrateError),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(m) => write!(f, "configuration: {m}"),
            Self::Refused(m) => write!(f, "refused: {m}"),
            // sqlx prints the server message only, never the DETAIL line
            // that may quote key values.
            Self::Db(step, e) => write!(f, "{step}: {e}"),
            Self::Migrate(e) => write!(f, "migrations: {e}"),
        }
    }
}

impl std::error::Error for Error {}

/// Attach a step name to a sqlx error.
pub(crate) trait Step<T> {
    fn step(self, step: &'static str) -> Result<T, Error>;
}

impl<T> Step<T> for Result<T, sqlx::Error> {
    fn step(self, step: &'static str) -> Result<T, Error> {
        self.map_err(|e| Error::Db(step, e))
    }
}

/// Import settings.
#[derive(Debug, Clone)]
pub struct Options {
    /// Legacy database (read-only).
    pub legacy: DbUrl,
    /// Target database (MapX 2.0 schema, created or migrated).
    pub target: DbUrl,
    /// Host the target server uses to reach the legacy one (`postgres_fdw`).
    pub fdw_host: Option<String>,
    /// Port the target server uses to reach the legacy one.
    pub fdw_port: Option<u16>,
    /// Checksum every data layer (core tables are always checksummed;
    /// layer row counts are always compared).
    pub layer_checksums: bool,
}

/// Comment that marks the scratch legacy database (scripts/legacy-restore.sh).
const LEGACY_SCRATCH_COMMENT: &str = "mapx legacy scratch";

/// Advisory lock key held by a running import ("mapximpt").
const IMPORT_LOCK: i64 = 0x6d61_7078_696d_7074;

/// Migrator of the importer bridge (`crates/importer/migrations`).
#[must_use]
pub fn bridge_migrator() -> Migrator {
    let mut migrator = sqlx::migrate!("./migrations");
    migrator.set_ignore_missing(true);
    migrator
}

async fn pool(url: &DbUrl, read_only: bool, max: u32) -> Result<PgPool, sqlx::Error> {
    let mut options: PgConnectOptions = url.as_str().parse()?;
    options = options.application_name("mapx-importer");
    if read_only {
        options = options.options([("default_transaction_read_only", "on")]);
    }
    PgPoolOptions::new()
        .max_connections(max)
        .connect_with(options)
        .await
}

/// Run one import and return its validation report.
///
/// # Errors
/// On invalid settings, connection or database errors, or when a safety
/// check refuses the target database.
pub async fn run(opts: &Options) -> Result<Report, Error> {
    let fdw = conn::plan_fdw(
        &opts.legacy,
        &opts.target,
        opts.fdw_host.clone(),
        opts.fdw_port,
    )?;
    let legacy = pool(&opts.legacy, true, 1)
        .await
        .step("connect to legacy database")?;
    let target = pool(&opts.target, false, 4)
        .await
        .step("connect to target database")?;

    let comment = sqlx::query_scalar!(
        "select shobj_description(oid, 'pg_database') from pg_database \
         where datname = current_database()"
    )
    .fetch_one(&target)
    .await
    .step("read target database comment")?;
    if comment.as_deref() == Some(LEGACY_SCRATCH_COMMENT) {
        return Err(Error::Refused(
            "target is the legacy scratch database".into(),
        ));
    }

    // One import at a time per target; the lock lives as long as `lock`.
    let mut lock = target.acquire().await.step("acquire lock connection")?;
    let locked = sqlx::query_scalar!("select pg_try_advisory_lock($1) as \"ok!\"", IMPORT_LOCK)
        .fetch_one(&mut *lock)
        .await
        .step("take import lock")?;
    if !locked {
        return Err(Error::Refused("another import runs on this target".into()));
    }

    mapx_core::db::migrator()
        .run(&target)
        .await
        .map_err(Error::Migrate)?;
    bridge_migrator()
        .run(&target)
        .await
        .map_err(Error::Migrate)?;

    sqlx::query_scalar!(
        "select true as \"ok!\" from importer.connect_legacy($1, $2, $3, $4, $5)",
        fdw.host,
        fdw.port.map(i32::from),
        fdw.dbname,
        fdw.user,
        fdw.password,
    )
    .fetch_one(&target)
    .await
    .step("configure legacy bridge")?;

    let result = import(&legacy, &target, opts.layer_checksums).await;

    let cleanup = sqlx::query_scalar!("select true as \"ok!\" from importer.disconnect_legacy()")
        .fetch_one(&target)
        .await
        .step("remove legacy bridge credentials");
    sqlx::query_scalar!("select pg_advisory_unlock($1) as \"ok!\"", IMPORT_LOCK)
        .fetch_one(&mut *lock)
        .await
        .step("release import lock")?;
    let report = result?;
    cleanup?;
    Ok(report)
}

async fn import(legacy: &PgPool, target: &PgPool, verify: bool) -> Result<Report, Error> {
    let mut report = Report::default();
    let loaded = core::load(target, &mut report).await?;
    layers::copy(legacy, target, &loaded.sources, verify, &mut report).await?;
    core::verify(target, &loaded, &mut report).await?;
    Ok(report)
}
