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
//! state (docs/schema.md). Each run is recorded in `importer.import_runs`.

use std::fmt;

use sqlx::migrate::{MigrateError, Migrator};
use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions};

pub mod conn;
mod core;
mod layers;
pub mod normalise;
mod reconcile;
pub mod report;

pub use conn::{DbUrl, FdwTarget};
pub use report::Report;

/// Importer error. Messages never carry data values nor server messages.
#[derive(Debug)]
pub enum Error {
    /// Invalid settings.
    Config(String),
    /// Refused for safety (unmarked target, wrong database, collisions...).
    Refused(String),
    /// Database error, with the step it happened in.
    Db(&'static str, sqlx::Error),
    /// Migration error.
    Migrate(MigrateError),
}

/// Describe a sqlx error by kind and SQLSTATE only: server messages and
/// details may quote data values.
fn sql_error(e: &sqlx::Error) -> String {
    match e {
        sqlx::Error::Database(d) => {
            format!("sqlstate {}", d.code().as_deref().unwrap_or("unknown"))
        }
        sqlx::Error::Io(_) => "i/o error (database unreachable?)".to_owned(),
        sqlx::Error::Tls(_) => "tls error".to_owned(),
        sqlx::Error::PoolTimedOut => "connection pool timed out".to_owned(),
        sqlx::Error::Configuration(_) => "invalid connection settings".to_owned(),
        sqlx::Error::Protocol(_) => "protocol error".to_owned(),
        sqlx::Error::RowNotFound => "row not found".to_owned(),
        sqlx::Error::ColumnDecode { .. } | sqlx::Error::Decode(_) => "decode error".to_owned(),
        _ => "database client error".to_owned(),
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(m) => write!(f, "configuration: {m}"),
            Self::Refused(m) => write!(f, "refused: {m}"),
            Self::Db(step, e) => write!(f, "{step}: {}", sql_error(e)),
            Self::Migrate(MigrateError::Execute(e) | MigrateError::ExecuteMigration(e, _)) => {
                write!(f, "migrations: {}", sql_error(e))
            }
            Self::Migrate(_) => write!(f, "migrations: migration history does not match"),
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
    /// Target database (MapX 2.0 schema, created or migrated). Must carry
    /// the comment [`TARGET_MARKER`].
    pub target: DbUrl,
    /// Host the target server uses to reach the legacy one (`postgres_fdw`).
    pub fdw_host: Option<String>,
    /// Port the target server uses to reach the legacy one.
    pub fdw_port: Option<u16>,
    /// Checksum every data layer (row counts are always compared).
    pub layer_checksums: bool,
    /// Merge accounts whose emails collide case-insensitively into the
    /// lowest id instead of refusing the import.
    pub merge_email_collisions: bool,
}

/// Comment a target database must carry before the importer writes to it:
/// `comment on database <name> is 'mapx import target'`.
pub const TARGET_MARKER: &str = "mapx import target";

/// Advisory lock key held by a running import ("mapximpt").
const IMPORT_LOCK: i64 = 0x6d61_7078_696d_7074;

/// Migrator of the importer bridge (`crates/importer/migrations`).
#[must_use]
pub fn bridge_migrator() -> Migrator {
    let mut migrator = sqlx::migrate!("./migrations");
    migrator.set_ignore_missing(true);
    migrator
}

async fn pool(url: &DbUrl, read_only: bool, max: u32, app: &str) -> Result<PgPool, sqlx::Error> {
    let mut options: PgConnectOptions = url.as_str().parse()?;
    options = options.application_name(app);
    if read_only {
        options = options.options([("default_transaction_read_only", "on")]);
    }
    PgPoolOptions::new()
        .max_connections(max)
        .connect_with(options)
        .await
}

/// Prove the bridge reaches the database of the direct legacy connection:
/// the bridge must see that connection's session (unique application name)
/// in the same database, and report the same current database itself.
async fn verify_same_database(legacy: &PgPool, target: &PgPool, nonce: &str) -> Result<(), Error> {
    let mut conn = legacy.acquire().await.step("hold legacy connection")?;
    let db = sqlx::query_scalar!("select current_database() as \"db!\"")
        .fetch_one(&mut *conn)
        .await
        .step("read legacy database name")?;
    let seen = sqlx::query_scalar!(
        "select count(*) as \"n!\" from legacy.pg_stat_activity \
         where application_name = $1 and datname = $2",
        nonce,
        db
    )
    .fetch_one(target)
    .await
    .step("find legacy session through the bridge")?;
    let bridged = sqlx::query_scalar!("select catalog_name from legacy.catalog_name")
        .fetch_optional(target)
        .await
        .step("read bridged database name")?
        .flatten();
    drop(conn);
    if seen == 0 || bridged.as_deref() != Some(db.as_str()) {
        return Err(Error::Refused(
            "the bridge and the legacy connection reach different databases \
             (check --legacy-fdw-host/--legacy-fdw-port)"
                .into(),
        ));
    }
    Ok(())
}

/// Refuse a target database that is not explicitly marked as an import target.
async fn check_marker(target: &PgPool) -> Result<(), Error> {
    let comment = sqlx::query_scalar!(
        "select shobj_description(oid, 'pg_database') from pg_database \
         where datname = current_database()"
    )
    .fetch_one(target)
    .await
    .step("read target database comment")?;
    if comment.as_deref() != Some(TARGET_MARKER) {
        return Err(Error::Refused(format!(
            "target database is not marked as an import target \
             (comment on database ... is '{TARGET_MARKER}')"
        )));
    }
    Ok(())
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
    let nonce = format!(
        "mapx-importer-{}-{}",
        std::process::id(),
        time::OffsetDateTime::now_utc().unix_timestamp_nanos()
    );
    let legacy = pool(&opts.legacy, true, 1, &nonce)
        .await
        .step("connect to legacy database")?;
    let target = pool(&opts.target, false, 4, "mapx-importer")
        .await
        .step("connect to target database")?;

    check_marker(&target).await?;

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

    let mut report = Report::default();
    // Credentials left by an interrupted run go first.
    sqlx::query_scalar!("select true as \"ok!\" from importer.disconnect_legacy()")
        .fetch_one(&target)
        .await
        .step("remove stale legacy bridge credentials")?;
    let interrupted = sqlx::query!(
        "update importer.import_runs set status = 'failed', finished_at = now() \
         where status = 'running'"
    )
    .execute(&target)
    .await
    .step("close interrupted runs")?
    .rows_affected();
    report.issue(
        "import_runs.interrupted",
        usize::try_from(interrupted).unwrap_or(0),
    );
    let run_id = sqlx::query_scalar!(
        "insert into importer.import_runs (status) values ('running') returning id"
    )
    .fetch_one(&target)
    .await
    .step("record import run")?;

    let result = async {
        sqlx::query_scalar!(
            "select true as \"ok!\" from importer.connect_legacy($1, $2, $3, $4, $5, $6, $7)",
            fdw.host,
            fdw.port.map(i32::from),
            fdw.dbname,
            fdw.user,
            fdw.password,
            fdw.sslmode,
            fdw.sslrootcert,
        )
        .fetch_one(&target)
        .await
        .step("configure legacy bridge")?;
        verify_same_database(&legacy, &target, &nonce).await?;
        import(&legacy, &target, opts, &mut report).await
    }
    .await;

    let cleanup = sqlx::query_scalar!("select true as \"ok!\" from importer.disconnect_legacy()")
        .fetch_one(&target)
        .await
        .step("remove legacy bridge credentials");
    finish_run(&target, run_id, result.is_ok(), &report).await?;
    sqlx::query_scalar!("select pg_advisory_unlock($1) as \"ok!\"", IMPORT_LOCK)
        .fetch_one(&mut *lock)
        .await
        .step("release import lock")?;
    result?;
    cleanup?;
    Ok(report)
}

/// Close the run record: `ok` only when the import completed and reconciled.
async fn finish_run(
    target: &PgPool,
    run_id: i64,
    completed: bool,
    report: &Report,
) -> Result<(), Error> {
    let (status, failures) = match (completed, report.failures()) {
        (true, 0) => ("ok", Some(0)),
        (true, n) => ("failed", Some(n)),
        (false, _) => ("failed", None),
    };
    sqlx::query!(
        "update importer.import_runs set status = $2, finished_at = now(), failures = $3, \
         summary = $4 where id = $1",
        run_id,
        status,
        failures,
        report.summary(),
    )
    .execute(target)
    .await
    .step("finish import run")?;
    Ok(())
}

async fn import(
    legacy: &PgPool,
    target: &PgPool,
    opts: &Options,
    report: &mut Report,
) -> Result<(), Error> {
    let mut loaded = core::load(target, opts.merge_email_collisions, report).await?;
    layers::copy(legacy, target, &mut loaded, opts.layer_checksums, report).await?;
    reconcile::run(target, &loaded.exclusions, report).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_errors_are_described_without_details() {
        let e = Error::Db("step", sqlx::Error::Configuration("secret-value".into()));
        let s = e.to_string();
        assert_eq!(s, "step: invalid connection settings");
        let e = Error::Db("step", sqlx::Error::Protocol("secret-value".into()));
        assert!(!e.to_string().contains("secret"));
    }
}
